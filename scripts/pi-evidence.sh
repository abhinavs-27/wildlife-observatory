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
overlay="$PWD/.evidence.yml"
serial="$PWD/.pi-serial.yml"
url=https://raw.githubusercontent.com/abhinavs-27/wildlife-observatory/413b158c64e20dc19b1277771484286865eaea6f
files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$worker")
video=${files#*,}
video=${video%%,*}
[[ "$video" == "$PWD"/.video-*/patch.yml && -f "$video" && -f "$serial" ]] || { echo "Serial video setup missing"; exit 2; }
old=(docker compose --profile pi -f "$base" -f "$video" -f "$serial" -f "$review")
new=("${old[@]}" -f "$overlay")
up=(up --no-build --pull never --no-deps --wait --wait-timeout 120 -d edge worker)
idle() {
  local last
  last=$(docker logs --since 45s --tail 60 "$worker" 2>&1 | grep -F '/jobs/claim ' | tail -1 || true)
  [[ "$last" == *'204 No Content'* ]] || { echo 'Worker busy or offline. Retry when idle.'; exit 2; }
}
if [[ "$files" == "$base,$video,$serial,$review,$overlay" ]]; then
  if [[ ${1:-} == rollback ]]; then
    idle
    "${old[@]}" "${up[@]}"
    mv "$overlay" "$(mktemp -d "$PWD/.retired-XXXXXXXX")/evidence.yml"
    echo "Previous review services restored."
    exit 0
  fi
  echo "Evidence overlay already installed"
  exit 0
fi
[[ $# == 0 && -f "$review" && "$files" == "$base,$video,$serial,$review" && ! -e "$overlay" ]] || {
  echo "Expected the existing review deployment. Nothing changed."; exit 2
}
idle
dir=$(mktemp -d "$PWD/.evidence-XXXXXXXX")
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
  if [[ $service == edge ]]; then modules="tracking"; else modules="models"; fi
  for mod in $modules; do
    curl -fsS --max-time 30 --retry 2 "$url/$service/src/$pkg/$mod.py" -o "$dir/$mod.py"
    chmod 644 "$dir/$mod.py"
    echo "      - $dir/$mod.py:$dest/$mod.py:ro" >> "$cfg"
  done
done
(cd "$dir" && sha256sum -c - <<'HASH'
da8711a44694f49108df326859290e4faf3bd03240873cfc2f34e5afee2eaac4  tracking.py
6c24e295086a4e827b9e6a15256bb1398fcc5751ac4584787eacefb7ec8c4c90  models.py
HASH
)
ln "$cfg" "$overlay"
trap 'unlink "$overlay"' EXIT
"${new[@]}" config -q
# Load both patched applications offline against scratch data.
"${new[@]}" run --rm -T --no-deps -e DATA_DIR=/tmp/test-edge edge python -c 'from observatory_edge.api import create_app; from observatory_edge.tracking import TRACKER_VERSION; assert TRACKER_VERSION=="1.2"; create_app()'
"${new[@]}" run --rm -T --no-deps worker python -c 'import observatory_worker.motion,observatory_worker.runner; from observatory_worker.models import SpeciesNetModels; assert hasattr(SpeciesNetModels,"_classify_crop")'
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
    echo 'Evidence update installed. Worker connected.'
    exit 0
  fi
  sleep 3
done
rollback
