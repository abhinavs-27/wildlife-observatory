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
overlay="$PWD/.review.yml"
serial="$PWD/.pi-serial.yml"
url=https://raw.githubusercontent.com/abhinavs-27/wildlife-observatory/088e0690bae496aef3949b8165e69e5444cbb475
files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$worker")
video=${files#*,}
video=${video%%,*}
[[ "$video" == "$PWD"/.video-*/patch.yml && -f "$video" && -f "$serial" ]] || { echo "Serial video setup missing"; exit 2; }
old=(docker compose --profile pi -f "$base" -f "$video" -f "$serial")
new=("${old[@]}" -f "$overlay")
up=(up --no-build --pull never --no-deps --wait --wait-timeout 120 -d edge worker)
idle() {
  local last
  last=$(docker logs --since 45s --tail 60 "$worker" 2>&1 | grep -F '/jobs/claim ' | tail -1 || true)
  [[ "$last" == *'204 No Content'* ]] || { echo 'Worker busy or offline. Retry when idle.'; exit 2; }
}
estimate() {
  [[ $# == 0 ]] && return 0
  docker exec -i "$edge" python - "$@" <<'PY'
import json,sys
from observatory_edge.config import get_settings
from observatory_edge.db import connect
from observatory_edge.corrections import add_correction
_,mid,at,label,count=sys.argv
s=get_settings()
c=connect(s.db_path)
rows=c.execute("""SELECT e.id,e.species_json FROM encounter e JOIN encounter_media em
 ON em.encounter_id=e.id JOIN media m ON m.id=em.media_id WHERE m.id=?
 AND m.captured_at=? AND m.kind='video' AND m.suppress_alerts=1 AND m.has_person=0
 AND e.status='classified'""",(int(mid),at)).fetchall()
if len(rows)!=1:
    sys.exit("No single matching historical clip. No correction saved.")
eid=rows[0]["id"]
if c.execute("SELECT 1 FROM correction WHERE target_type='encounter' AND target_id=?",(eid,)).fetchone():
    sys.exit("Existing review retained. No correction saved.")
if c.execute("SELECT 1 FROM encounter_media em JOIN media m ON m.id=em.media_id WHERE em.encounter_id=? AND (m.has_person OR (m.kind='video' AND m.id<>?))",(eid,int(mid))).fetchone():
    sys.exit("Mixed visit requires manual review.")
print("Previous summary:",rows[0]["species_json"])
add_correction(c,s,"encounter",eid,"relabel",label,"Observer estimate from video, needs review",
               animal_count=int(count),estimated=True)
print("Encounter",eid,c.execute("SELECT species_json FROM encounter WHERE id=?",(eid,)).fetchone()[0])
PY
}
if [[ "$files" == "$base,$video,$serial,$overlay" ]]; then
  if [[ ${1:-} == rollback ]]; then
    idle
    "${old[@]}" "${up[@]}"
    mv "$overlay" "$(mktemp -d "$PWD/.retired-XXXXXXXX")/review.yml"
    echo 'Previous services restored. Database retained.'
    exit 0
  fi
  echo 'Review already installed'
  estimate "$@"
  exit
fi
[[ $# == 0 || $# == 4 ]] || exit 2
[[ "$files" == "$base,$video,$serial" && ! -e "$overlay" ]] || { echo 'Unexpected worker configuration'; exit 2; }
idle
dir=$(mktemp -d "$PWD/.review-XXXXXXXX")
cfg="$dir/config.yml"
echo 'services:' > "$cfg"
for service in edge worker; do
  container="wildlife-observatory-$service-1"
  image=$(docker inspect -f '{{.Image}}' "$container")
  [[ "$(docker image inspect -f '{{.Id}}' "observatory-$service:latest")" == "$image" ]]
  pkg=observatory_$service
  dest=$(docker exec "$container" python -c "import $pkg; print(next(iter($pkg.__path__)))")
  [[ "$dest" == /usr/local/lib/python*/site-packages/"$pkg" ]]
  printf '  %s:\n    volumes:\n' "$service" >> "$cfg"
  if [[ $service == edge ]]; then modules="api db corrections tracking"; else modules="runner motion"; fi
  for mod in $modules; do
    curl -fsS --max-time 30 --retry 2 "$url/$service/src/$pkg/$mod.py" -o "$dir/$mod.py"
    chmod 644 "$dir/$mod.py"
    echo "      - $dir/$mod.py:$dest/$mod.py:ro" >> "$cfg"
  done
done
(cd "$dir" && sha256sum -c - <<'HASH'
dccf545cae4212ce9940eafd78acd709c7ee1cd53f4e2ff6903dc9e36a06b81b  api.py
c9d97e3fa3cc83defa5b701aacd14cca9045dea9d81f4f9ff38ee9c65613151b  db.py
ff86645aa88e226f38f774aa3f184bf629b0497354924f4883e661b3344fb381  corrections.py
1cb6a125a590baaab913000d9cd7eb829ad5ac5fd8525842811b559e778d64d5  tracking.py
53698da68989077bd1fdd5cec238ce3a1a03064b47eb9dcae15722f54730ddac  motion.py
bb9fa724f5cd8320c014ede9d702a2fba8061f652c23d910017d0e30a6346da6  runner.py
HASH
)
ln "$cfg" "$overlay"
trap 'unlink "$overlay"' EXIT
"${new[@]}" config -q
# Load both patched applications offline against scratch data.
"${new[@]}" run --rm -T --no-deps --pull never -e DATA_DIR=/tmp/test-edge edge python -c 'from observatory_edge.api import create_app; create_app()'
"${new[@]}" run --rm -T --no-deps --pull never worker python -c 'import observatory_worker.motion,observatory_worker.runner; from observatory_worker.frames import iter_video'
docker exec "$edge" observatory backup
idle
rollback() {
  trap - ERR HUP INT TERM EXIT
  echo 'Deployment check failed, restoring previous services'
  "${old[@]}" "${up[@]}"
  unlink "$overlay"
  exit 1
}
trap rollback ERR HUP INT TERM
"${new[@]}" "${up[@]}"
for ((i=0;i<45;i++)); do
  if docker logs --tail 50 "$worker" 2>&1 | grep -E '/jobs/claim "?HTTP/1[.]1 20[04] ' >/dev/null; then
    trap - ERR HUP INT TERM EXIT
    echo 'Review installed. Worker connected.'
    estimate "$@"
    exit 0
  fi
  sleep 3
done
rollback
