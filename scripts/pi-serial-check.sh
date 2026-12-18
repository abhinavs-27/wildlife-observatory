#!/usr/bin/env bash
# Launch under nohup. Stop only the idle detector, retaining all its mounts.
set -euo pipefail
worker=wildlife-observatory-worker-1
exec 9>"$HOME/.wildwood-check.lock"
flock -n 9 || { echo "Test already running"; exit 2; }
dir=$(mktemp -d "$HOME/.classifier-check.XXXXXXXX")
probe=wildwood-probe-${dir##*.}
source_file=${1:-/tmp/classifier-check.sh}
if [[ -f "$source_file" ]]; then
  cp "$source_file" "$dir/original"
else
  curl -fsS --max-time 30 https://raw.githubusercontent.com/abhinavs-27/wildlife-observatory/fix/pi-ftp-healthcheck-zsh-tags/scripts/pi-classifier-check.sh -o "$dir/original"
fi
echo "80b26029b2747c3634a319e118ac2bf00d829c3c6212ba07b920d542ff4a3529  $dir/original" | sha256sum -c -
sed "s/--name wildwood-classifier-check /--name $probe /" "$dir/original" > "$dir/check"
test "$(docker inspect -f '{{.State.Running}}' "$worker")" = true
idle() {
  local line
  line=$(docker logs --since 35s --tail 40 "$worker" 2>&1 | grep -F '/jobs/claim ' | tail -1) || return 1
  [[ "$line" == *'204 No Content'* ]]
}
idle || { echo "No recent idle poll. Detector left running."; exit 2; }
restore() {
  timeout 15 docker rm -f "$probe" >/dev/null 2>&1 || :
  for attempt in 1 2 3; do
    if timeout 25 docker start "$worker" >/dev/null && [[ $(docker inspect -f '{{.State.Running}}' "$worker") == true ]]; then
      touch "$dir/restored"
      echo "Detector container running."
      return 0
    fi
    sleep 3
  done
  echo "Recovery failed. Run: docker start $worker"
  return 1
}
# A separate process can recover even if the main shell dies.
(
  exec 9>&-
  sleep 780
  if [[ ! -f "$dir/restored" ]]; then restore; fi
) </dev/null &
guard=$!
cleanup() {
  trap - EXIT INT TERM
  if restore; then kill "$guard" 2>/dev/null || :; else exit 1; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
echo "Stopping idle detector for a synthetic test."
docker stop -t 15 "$worker" >/dev/null
rc=0
timeout -k 10s 10m bash "$dir/check" 9>&- || rc=$?
echo "Probe exit code: $rc"
cleanup
for ((i=0;i<45;i++)); do
  if docker logs --since "$(docker inspect -f '{{.State.StartedAt}}' "$worker")" --tail 60 "$worker" 2>&1 | grep -E '/jobs/claim "?HTTP/1[.]1 20[04] ' >/dev/null; then
    echo "Detector reconnected to queue."
    exit "$rc"
  fi
  sleep 4
done
echo "Check worker logs: queue reconnection unconfirmed."
exit 1
