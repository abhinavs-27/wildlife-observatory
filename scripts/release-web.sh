#!/usr/bin/env bash
# Run from a trusted Mac checkout with Docker Desktop and Tailscale connected.
set -euo pipefail
cd "$(dirname "$0")/.."
git diff --quiet HEAD -- web || { echo "Uncommitted web changes"; exit 1; }
remote=(ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 wildwood@100.96.126.126)
tag="journal-$(git rev-parse --short=12 HEAD)-$(date +%s)"
"${remote[@]}" 'set -eu
cd ~/wildlife-observatory
test "$(hostname -s)" = wildwood
test "$(docker inspect -f "{{.Config.Image}}" wildlife-observatory-web-1)" = observatory-web:latest
test "$(df -Pk /var/lib/docker | tail -1 | tr -s " " | cut -d " " -f4)" -gt 2097152
curl --max-time 15 -fsS http://100.96.126.126:3000/ >/dev/null'
git archive HEAD:web | docker buildx build --platform linux/arm64 -t "observatory-web:$tag" \
  --output type=docker,dest=- - | "${remote[@]}" 'docker load'
"${remote[@]}" "bash -s -- $tag" <<'REMOTE'
set -euo pipefail
cd ~/wildlife-observatory
exec 9>.journal-release.lock
flock -n 9
tag=$1
svc=wildlife-observatory-web-1
image=observatory-web
previous=$(docker inspect -f '{{.Image}}' "$svc")
test "$previous" = "$(docker image inspect -f '{{.Id}}' "$image:latest")"
next=$(docker image inspect -f '{{.Id}}' "$image:$tag")
docker tag "$previous" "$image:before-$tag"
restart_web() {
  docker compose --profile pi up --no-build --no-deps -d --wait --wait-timeout 120 web </dev/null
}
rollback() {
  trap - ERR
  echo "Web check failed. Restoring previous image." >&2
  docker tag "$image:before-$tag" "$image:latest"
  restart_web
  exit 1
}
trap rollback ERR
docker tag "$image:$tag" "$image:latest"
restart_web
test "$(docker inspect -f '{{.Image}}' "$svc")" = "$next"
page=$(curl -fsS --max-time 20 http://100.96.126.126:3000/)
grep -F 'Field journal' <<<"$page" >/dev/null
trap - ERR
echo "Field journal online. Previous image retained as $image:before-$tag"
REMOTE
