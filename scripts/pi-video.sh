#!/usr/bin/env bash
# Temporary worker-only overlay. Normal Compose recreation removes it.
set -euo pipefail
cd "$HOME/wildlife-observatory"
exec 9>.video-release.lock
flock -n 9
svc=wildlife-observatory-worker-1
base="$PWD/docker-compose.yml"
image=$(docker image inspect -f '{{.Id}}' observatory-worker:latest)
running=$(docker inspect -f '{{.Image}} {{index .Config.Labels "com.docker.compose.project.config_files"}}' "$svc")
if [[ "$image" != sha256:879237728f5f* || "$running" != "$image $base" ]]; then
  echo 'Unexpected worker image or Compose files. No changes made.'
  exit 1
fi
dir=$(mktemp -d "$PWD/.video-XXXXXXXX")
pkg=/usr/local/lib/python3.12/site-packages/observatory_worker
url=https://raw.githubusercontent.com/abhinavs-27/wildlife-observatory/8d67fdd2b87784ea5ffcf8cbb778f1e3c0ee4ea4/worker/src/observatory_worker
patch="$dir/patch.yml"
printf 'services:\n  worker:\n    volumes:\n' > "$patch"
mounts=()
for f in client.py frames.py runner.py; do
  curl -fsS "$url/$f" -o "$dir/$f" --max-time 30 --retry 2
  chmod 644 "$dir/$f"
  mounts+=(-v "$dir/$f:$pkg/$f:ro")
  echo "      - $dir/$f:$pkg/$f:ro" >> "$patch"
done
(cd "$dir" && sha256sum -c - <<'SUM'
4311671e3794a5e3abc94267828ab043d00c386887771813137ead656bda27e8  runner.py
4abb749e1b70c2c87807dbb2a09043eba678d60f2fea15a59963609859d26d81  client.py
f092e42842c831180b071dbda0504efe6883e941f7af7185314f9333d161f2d4  frames.py
SUM
)
docker run --rm --network none --memory 1400m "${mounts[@]}" "$image" python -c 'import cv2, observatory_worker.main, observatory_worker.runner; from observatory_worker.frames import iter_video'
compose=(docker compose --profile pi -f "$base")
up=(up -d --no-deps --no-build --pull never --force-recreate worker)
"${compose[@]}" -f "$patch" config -q
last=$(docker logs --tail 30 "$svc" 2>&1 | grep -F "/jobs/claim " | tail -1 || true)
if [[ "$last" != *"204 No Content"* ]]; then
  echo 'No idle claim found. Try again when idle.'
  exit 1
fi
rollback() {
  trap - ERR HUP INT TERM
  echo 'Restoring original worker'
  "${compose[@]}" "${up[@]}"
  exit 1
}
trap rollback ERR HUP INT TERM
"${compose[@]}" -f "$patch" "${up[@]}"
for ((i=0;i<45;i++)); do
  if docker logs --tail 60 "$svc" 2>&1 | grep -E 'POST .*/jobs/claim "?HTTP/1[.]1 20[04] ' >/dev/null; then
    trap - ERR HUP INT TERM
    echo "Video worker connected. Keep $dir in place."
    exit 0
  fi
  sleep 4
done
rollback
