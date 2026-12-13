#!/usr/bin/env bash
# Invoked by release.sh after both images have loaded.
set -euo pipefail
tag=$1
cd ~/wildlife-observatory
compose=(docker compose --profile pi)
for svc in edge web; do
  docker image inspect "observatory-$svc:$tag" >/dev/null
  id=$(docker inspect -f '{{.Image}}' "wildlife-observatory-$svc-1")
  docker tag "$id" "observatory-$svc:before-$tag"
done
"${compose[@]}" exec -T edge observatory backup </dev/null
rollback() {
  trap - ERR
  echo "Release check failed. Restoring previous image tags." >&2
  for svc in edge web; do
    docker tag "observatory-$svc:before-$tag" "observatory-$svc:latest"
  done
  "${compose[@]}" up --no-build --pull never --no-deps --wait --wait-timeout 150 -d edge web </dev/null
  exit 1
}
trap rollback ERR
for svc in edge web; do
  docker tag "observatory-$svc:$tag" "observatory-$svc:latest"
done
"${compose[@]}" up --no-build --pull never --no-deps --wait --wait-timeout 150 -d edge web </dev/null
python3 - <<'PY'
import json
from urllib.request import urlopen
base = 'http://100.96.126.126:3000'
def get(path):
    with urlopen(base + path, timeout=15) as response:
        return response.read()
if b"All captures" not in get('/gallery'):
    raise RuntimeError("Gallery update missing")
rows = json.loads(get('/api/media?include_person=true&review=people&limit=48'))
if any(not row["has_person"] or "person_score" not in row for row in rows):
    raise RuntimeError("Unexpected review response")
print("People gallery checked. Records on first page:", len(rows))
print("Capture #1 present:", any(row["id"] == 1 for row in rows))
if any(row["has_person"] for row in json.loads(get('/api/media'))):
    raise RuntimeError("Privacy check failed")
PY
trap - ERR
echo "Deployment verified. Previous image tags retained as before-$tag."
"${compose[@]}" ps
