#!/usr/bin/env bash
# Install over the serial worker. Only verified, pinned files enter the containers.
set -euo pipefail
cd "$HOME/wildlife-observatory"
exec 9>.video-release.lock
flock -n 9
exec 8>"$HOME/.wildwood-check.lock"
flock -n 8
worker=wildlife-observatory-worker-1
edge=wildlife-observatory-edge-1
base="$PWD/docker-compose.yml"
review="$PWD/.review.yml"
evidence="$PWD/.evidence.yml"
overlay="$PWD/.tail.yml"
serial="$PWD/.pi-serial.yml"
url=https://raw.githubusercontent.com/abhinavs-27/wildlife-observatory/34c9512dc189232f02847551b018f92b53951c66
files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$worker")
video=${files#*,}
video=${video%%,*}
[[ "$video" == "$PWD"/.video-*/patch.yml && -f "$video" && -f "$serial" ]] || { echo "Serial video setup missing"; exit 2; }
old=(docker compose --profile pi -f "$base" -f "$video" -f "$serial" -f "$review" -f "$evidence")
new=("${old[@]}" -f "$overlay")
up=(up --no-build --pull never --no-deps --wait --wait-timeout 120 -d edge worker)
idle() {
  local last
  last=$(docker logs --since 45s --tail 60 "$worker" 2>&1 | grep -F '/jobs/claim ' | tail -1 || true)
  [[ "$last" == *'204 No Content'* ]] || { echo 'Worker busy or offline. Retry when idle.'; exit 2; }
}
recover() {
  docker exec -i "$edge" python - <<'PYTHON'
import json
from types import SimpleNamespace
from observatory_edge.config import get_settings
from observatory_edge.db import connect, tx, utcnow
from observatory_edge.jobs import enqueue
from observatory_edge.tracking import Track, _species_counts, TRACKER_VERSION
if TRACKER_VERSION != '1.3':
    raise SystemExit('Unexpected tracker version')
s = get_settings()
c = connect(s.db_path)
with tx(c):
    enc = c.execute("""SELECT e.* FROM encounter e JOIN encounter_media em ON e.id=em.encounter_id
        JOIN media m ON em.media_id=m.id WHERE e.id=2 AND m.id=7 AND m.kind='video'
        AND m.captured_at='2026-12-19T06:32:20.000000Z' AND e.status='classified'
        AND NOT EXISTS (SELECT 1 FROM correction WHERE target_type='encounter' AND target_id=e.id)
        AND NOT EXISTS (SELECT 1 FROM encounter_media WHERE encounter_id=e.id AND media_id<>7)""").fetchone()
    if enc and any(x["species"] in ("animal","blank") for x in json.loads(enc["species_json"])):
        tracks = {}
        for r in c.execute("""SELECT t.*, d.frame_id FROM track t JOIN encounter_track et ON t.id=et.track_id
            JOIN track_detection td ON td.track_id=t.id JOIN detection d ON td.detection_id=d.id
            WHERE et.encounter_id=2"""):
            t = tracks.setdefault(r["id"], Track([],r["species"],r["confidence"] or 0,bool(r["is_uncertain"])))
            t.dets.append(SimpleNamespace(frame_id=r["frame_id"]))
        summary = _species_counts(list(tracks.values()))
        if summary:
            c.execute("UPDATE encounter SET species_json=?, updated_at=? WHERE id=2",(json.dumps(summary),utcnow()))
            print("Encounter 2", summary)
    row = c.execute("""SELECT original_path FROM media WHERE id=4 AND kind='video'
        AND captured_at='2026-12-17T17:19:38.000000Z' AND status='failed'
        AND error='ValueError: short video at frame 120 of 122' AND purged_at IS NULL
        AND active_detection_run_id IS NULL AND NOT EXISTS (SELECT 1 FROM frame WHERE media_id=4)
        AND NOT EXISTS (SELECT 1 FROM job WHERE media_id=4 AND status IN ('queued','running'))""").fetchone()
    if row and (s.data_dir/row[0]).is_file():
        c.execute("UPDATE media SET status='pending', error=NULL, suppress_alerts=1 WHERE id=4")
        print("Queued silent retry for video 4, job", enqueue(c,"detect",4))
    else:
        print("Video 4 no longer eligible for automatic retry. No new job.")
PYTHON
}
if [[ "$files" == "$base,$video,$serial,$review,$evidence,$overlay" ]]; then
  if [[ ${1:-} == rollback ]]; then
    idle
    "${old[@]}" "${up[@]}"
    mv "$overlay" "$(mktemp -d "$PWD/.retired-XXXXXXXX")/tail.yml"
    echo "Previous evidence services restored."
    exit 0
  fi
  echo "Tail update already installed"
  exit 0
fi
[[ $# == 0 && -f "$review" && "$files" == "$base,$video,$serial,$review,$evidence" && ! -e "$overlay" ]] || {
  echo "Expected the existing evidence deployment. Nothing changed."; exit 2
}
idle
dir=$(mktemp -d "$PWD/.tail-XXXXXXXX")
cfg="$dir/config.yml"
echo 'services:' > "$cfg"
for service in edge worker; do
  container="wildlife-observatory-$service-1"
  image=$(docker inspect -f '{{.Image}}' "$container")
  [[ "$(docker image inspect -f '{{.Id}}' "observatory-$service:latest")" == "$image" ]]
  pkg=observatory_$service
  dest=$(docker exec "$container" python -c "import $pkg; print(next(iter($pkg.__path__)))")
  [[ "$dest" == /usr/local/lib/python*/site-packages/"$pkg" ]]
  printf '  %s:\n    pull_policy: never\n    volumes:\n' "$service" >> "$cfg"
  if [[ $service == edge ]]; then modules="tracking"; else modules="frames"; fi
  for mod in $modules; do
    curl -fsS --max-time 30 --retry 2 "$url/$service/src/$pkg/$mod.py" -o "$dir/$mod.py"
    chmod 644 "$dir/$mod.py"
    echo "      - $dir/$mod.py:$dest/$mod.py:ro" >> "$cfg"
  done
done
(cd "$dir" && sha256sum -c - <<'HASH'
7e51f4c7d5f18de08251b2d5a817419d0b9e52765177f62ae2bc7195c5f75093  tracking.py
4ad2acc1c26d73ba99a39c39d7016c9940cb21f6d1d4c668edbf23117af895ee  frames.py
HASH
)
ln "$cfg" "$overlay"
trap 'unlink "$overlay"' EXIT
"${new[@]}" config -q
# Load both patched applications offline against scratch data.
"${new[@]}" run --rm -T --no-deps -e DATA_DIR=/tmp/test-edge edge python -c 'from observatory_edge.api import create_app; from observatory_edge.tracking import TRACKER_VERSION; assert TRACKER_VERSION=="1.3"; create_app()'
"${new[@]}" run --rm -T --no-deps worker python -c 'import observatory_worker.motion,observatory_worker.runner; from observatory_worker.frames import MAX_MISSING_TAIL; assert MAX_MISSING_TAIL==2'
docker exec "$edge" observatory backup
idle
rollback() {
  trap - ERR HUP INT TERM EXIT
  echo 'Deployment check failed, restoring previous services'
  "${old[@]}" "${up[@]}" || { echo "Rollback failed. Keep both overlays."; exit 1; }
  unlink "$overlay"
  exit 1
}
trap rollback ERR HUP INT TERM
"${new[@]}" "${up[@]}"
for ((i=0;i<45;i++)); do
  if docker logs --tail 50 "$worker" 2>&1 | grep -E '/jobs/claim "?HTTP/1[.]1 20[04] ' >/dev/null; then
    trap - ERR HUP INT TERM EXIT
    echo 'Tail update installed. Worker connected.'
    recover
    exit 0
  fi
  sleep 3
done
rollback
