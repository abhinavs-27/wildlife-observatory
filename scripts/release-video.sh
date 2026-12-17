#!/usr/bin/env bash
# Build on the Mac, stream over SSH, replace only the Pi worker.
set -euo pipefail
cd "$(dirname "$0")/.."
git diff --quiet HEAD -- worker || { echo "Uncommitted worker changes"; exit 1; }
remote=(ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 wildwood@100.96.126.126)
tag="video-$(git rev-parse --short=12 HEAD)-$(date +%s)"
"${remote[@]}" 'set -eu
cd ~/wildlife-observatory
test "$(hostname -s)" = wildwood
test "$(docker inspect -f "{{.Config.Image}}" wildlife-observatory-worker-1)" = observatory-worker:latest
test "$(df -Pk /var/lib/docker | tail -1 | tr -s " " | cut -d " " -f4)" -gt 6291456'
git archive HEAD:worker | docker buildx build --platform linux/arm64 -t "observatory-worker:$tag" \
  --output type=docker,dest=- - | "${remote[@]}" 'docker load'
"${remote[@]}" "bash -s -- $tag" <<'REMOTE'
set -euo pipefail
cd ~/wildlife-observatory
tag=$1
svc=wildlife-observatory-worker-1
image=observatory-worker
previous=$(docker inspect -f '{{.Image}}' "$svc")
docker run --rm --network none "$image:$tag" python -c 'from observatory_worker.frames import iter_video; import cv2'
docker tag "$previous" "$image:before-$tag"
restart_worker() {
  docker compose --profile pi up --no-build --pull never --no-deps -d worker </dev/null
}
rollback() {
  trap - ERR
  echo "Worker check failed. Restoring previous image." >&2
  docker tag "$image:before-$tag" "$image:latest"
  restart_worker
  exit 1
}
trap rollback ERR
docker tag "$image:$tag" "$image:latest"
restart_worker
test "$(docker inspect -f '{{.Image}}' "$svc")" = "$(docker image inspect -f '{{.Id}}' "$image:$tag")"
for attempt in $(seq 1 45); do
  if docker logs --tail 60 "$svc" 2>&1 | grep -E 'POST .*/jobs/claim HTTP/1.1 20[04]' >/dev/null; then
    trap - ERR
    echo "Worker connected. Previous image retained as $image:before-$tag"
    exit 0
  fi
  sleep 4
done
rollback
REMOTE
