#!/usr/bin/env bash
# Termius install for the original Wildwood web image. No local build.
set -euo pipefail
cd "$HOME/wildlife-observatory"
exec 9>.journal-release.lock
flock -n 9 || { echo "Web release in progress"; exit 1; }
svc=wildlife-observatory-web-1
url=http://100.96.126.126:3000
base=$PWD/docker-compose.yml
[[ $(hostname -s) == wildwood && -f $base ]]
[[ $(docker inspect -f '{{.Config.Image}}' "$svc") == observatory-web:latest ]]
if [[ $(docker inspect -f '{{len .Mounts}}' "$svc") != 0 ]]; then
  echo 'Web already has mounts. No changes made.'
  exit 1
fi
old=$(docker inspect -f '{{.Image}}' "$svc")
[[ $old == "$(docker image inspect -f '{{.Id}}' observatory-web:latest)" ]]
net=$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$svc")
[[ $net == wildlife-observatory_* ]] || { echo "Unexpected web network: $net"; exit 1; }
curl -fsS --max-time 20 "$url/" >/dev/null
dir=$(mktemp -d "$PWD/.web-XXXXXXXX")
echo "Preparing dashboard in $dir"
curl -fsSL --retry 3 --max-time 90 https://raw.githubusercontent.com/abhinavs-27/wildlife-observatory/5ba0804db061ff2911660e09baf47341accca15a/dist/journal.tar.gz -o "$dir/site.tgz"
echo "258e43edd01284b5e0e836749e90fb5c422fbcfe124da66e01feaed3cba2b41d  $dir/site.tgz" | sha256sum -c -
tar -xzf "$dir/site.tgz" -C "$dir"
chmod -R a+rX "$dir/.next" "$dir/server.js"
cat >"$dir/patch.yml" <<YAML
services:
  web:
    volumes:
      - "$dir/.next:/app/.next:ro"
      - "$dir/server.js:/app/server.js:ro"
YAML
echo 'Checking the new site privately before switching...'
docker run --rm --network "$net" --memory 384m --cpus 1 \
  -v "$dir/.next:/app/.next:ro" -v "$dir/server.js:/app/server.js:ro" \
  -e HOSTNAME=127.0.0.1 -e EDGE_INTERNAL_URL=http://edge:8000 "$old" sh -ec '
    node -p "require(\"next/package.json\").version" | grep -Fx 15.5.29
    node server.js &
    pid=$!
    for i in $(seq 1 30); do
      kill -0 "$pid" || exit 1
      if wget -T 10 -qO- http://127.0.0.1:3000/ | grep -F "Filter sightings" >/dev/null; then
        wget -T 10 -qO- http://127.0.0.1:3000/api/health/details >/dev/null
        exit 0
      fi
      sleep 1
    done
    exit 1'
backup=observatory-web:before-$(date +%s)
docker tag "$old" "$backup"
compose=(docker compose --profile pi -f "$base")
up=(up --no-deps --no-build --wait --wait-timeout 120 -d web)
rollback() {
  trap - ERR INT TERM HUP
  echo "Check failed. Restoring previous web service."
  "${compose[@]}" "${up[@]}" </dev/null
  echo "Previous web service restored."
  exit 1
}
trap rollback ERR INT TERM HUP
"${compose[@]}" -f "$dir/patch.yml" "${up[@]}" </dev/null
curl -fsS --max-time 20 "$url/" | grep -F 'Filter sightings' >/dev/null
curl -fsS --max-time 20 "$url/api/health/details" >/dev/null
trap - ERR INT TERM HUP
echo "Sightings online. Keep $dir in place. Previous image: $backup"
