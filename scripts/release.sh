#!/usr/bin/env bash
# Run in a clean release checkout on the Mac. Never build images on the Pi.
set -euo pipefail
cd "$(dirname "$0")/.."
remote=(ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=12 wildwood@100.96.126.126)
case ${1:-deploy} in
  alerts)
    { sed '/^if __name__/,$d' scripts/preflight.py
      sed '/^    from preflight import check/d' scripts/enable_alerts.py
    } |
      "${remote[@]}" "cd ~/wildlife-observatory && python3 -" | pbcopy
    echo 'Owner topic copied. Subscribe in ntfy on ntfy.sh and clear the clipboard.'
    exit ;;
  agents)
    (cd edge && uv sync --locked --python 3.12)
    (cd worker && uv sync --locked --python 3.12)
    edge/.venv/bin/python scripts/mac_agent.py backup
    edge/.venv/bin/python scripts/mac_agent.py install
    exit ;;
  deploy) ;;
  *) echo "Expected deploy, agents or alerts"; exit 2 ;;
esac
test -z "$(git status --porcelain)" || { echo "Use a clean release checkout"; exit 1; }
tag="ww-$(git rev-parse --short=12 HEAD)-$(date +%s)"
docker buildx version
"${remote[@]}" 'set -eu
cd ~/wildlife-observatory
test "$(hostname -s)" = wildwood
test "$(docker inspect -f "{{.Config.Image}}" wildlife-observatory-edge-1)" = observatory-edge:latest
test "$(docker inspect -f "{{.Config.Image}}" wildlife-observatory-web-1)" = observatory-web:latest
test "$(docker inspect -f "{{range .Mounts}}{{if eq .Destination \"/data\"}}{{.Source}}{{end}}{{end}}" wildlife-observatory-edge-1)" = /srv/observatory
docker compose --profile pi config --images | grep -qx observatory-edge:latest
docker compose --profile pi config --images | grep -qx observatory-web:latest
docker compose --profile pi up --help | grep -q -- --wait
test "$(df -Pk /srv/observatory | tail -1 | tr -s " " | cut -d " " -f4)" -gt 3145728'
"${remote[@]}" "cd ~/wildlife-observatory && python3 -" < scripts/preflight.py
for svc in edge web; do
  docker buildx build --platform linux/arm64 -t "observatory-$svc:$tag" \
    --output type=docker,dest=- "./$svc" | "${remote[@]}" 'docker load'
done
"${remote[@]}" "bash -s -- $tag" < scripts/activate.sh
