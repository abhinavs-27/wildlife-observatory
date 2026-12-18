#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/wildlife-observatory"
exec 9>.video-release.lock
flock -n 9
exec 8>"$HOME/.wildwood-check.lock"
flock -n 8
svc=wildlife-observatory-worker-1
base="$PWD/docker-compose.yml"
patch=unset
overlay="$PWD/.pi-serial.yml"
image=$(docker image inspect -f '{{.Id}}' observatory-worker:latest)
read -r current files <<<"$(docker inspect -f '{{.Image}} {{index .Config.Labels "com.docker.compose.project.config_files"}}' "$svc")"
patch=${files#*,}
patch=${patch%%,*}
[[ "$patch" == "$PWD"/.video-*/patch.yml && -f "$patch" ]] || { echo "Video overlay missing"; exit 1; }
old=(docker compose --profile pi -f "$base" -f "$patch")
new=("${old[@]}" -f "$overlay")
up=(up -d --no-deps --no-build --pull never --force-recreate worker)
[[ "$current" == "$image" && "$image" == sha256:879237728f5f* ]] || { echo 'Unexpected worker image'; exit 1; }
if [[ ${1:-} == rollback ]]; then
  [[ "$files" == "$base,$patch,$overlay" ]]
  "${old[@]}" "${up[@]}"
  unlink "$overlay"
  exit 0
fi
[[ "$files" == "$base,$patch" ]] || { echo 'Unexpected Compose files or already installed'; exit 1; }
docker exec "$svc" python -c 'import os; assert all(os.getenv(k) for k in ("EDGE_URL","WORKER_TOKEN","WORKER_ID"))'
dir=$(mktemp -d "$PWD/.serial-XXXXXXXX")
cat > "$dir/serial_worker.py" <<'PY'
"""One model per process. Use Runner's normal leases and authenticated callbacks."""
import logging
import os
import sys
from observatory_worker.client import EdgeClient
from observatory_worker.models import SpeciesNetModels
from observatory_worker.runner import Runner


def recycle():
    os.execv(sys.executable, [sys.executable, __file__])


class SerialRunner(Runner):
    def load(self, kind):
        import torch
        torch.set_num_threads(int(os.getenv("TORCH_THREADS", "3")) if kind == "detect" else 1)
        torch.set_num_interop_threads(1)
        self.models = SpeciesNetModels(os.getenv("SPECIESNET_MODEL"), load_detector=kind == "detect",
                                       load_classifier=kind == "classify", device="cpu")

    def process_detect(self, job):
        self.load("detect")
        return super().process_detect(job)

    def process_classify(self, job):
        self.load("classify")
        return super().process_classify(job)

    def run_once(self):
        if super().run_once():
            recycle()
        return False


class Idle:
    detector_info = {"name": "MegaDetector"}
    classifier_info = {"name": "SpeciesNet"}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    client = EdgeClient(os.environ["EDGE_URL"], os.environ["WORKER_TOKEN"])
    SerialRunner(client, Idle(), ["detect", "classify"], os.environ["WORKER_ID"],
                 float(os.getenv("VIDEO_FPS","1")), int(os.getenv("VIDEO_MAX_FRAMES","30"))).run_forever()
PY
chmod 644 "$dir/serial_worker.py"
docker run --rm --network none --memory 256m -v "$dir/serial_worker.py:/serial_worker.py:ro" "$image" python -c 'import runpy; runpy.run_path("/serial_worker.py")'
cat > "$dir/config.yml" <<YAML
services:
  worker:
    command: ["python", "-u", "/serial_worker.py"]
    environment:
      WORKER_KINDS: detect,classify
    volumes:
      - $dir/serial_worker.py:/serial_worker.py:ro
YAML
ln "$dir/config.yml" "$overlay" || { echo 'Existing overlay retained'; exit 1; }
trap 'unlink "$overlay"' EXIT
"${new[@]}" config -q
last=$(docker logs --since 40s --tail 40 "$svc" 2>&1 | grep -F '/jobs/claim ' | tail -1 || true)
[[ "$last" == *"204 No Content"* ]] || { echo 'No idle poll. Try later.'; exit 2; }
rollback() {
  trap - ERR HUP INT TERM
  echo 'Restoring video detector'
  "${old[@]}" "${up[@]}"
  exit 1
}
trap rollback ERR HUP INT TERM
"${new[@]}" "${up[@]}"
for ((n=0;n<30;n++)); do
  if docker logs --tail 60 "$svc" 2>&1 | grep -E 'POST .*/jobs/claim "?HTTP/1[.]1 20[04] ' >/dev/null; then
    trap - ERR HUP INT TERM EXIT
    echo 'Serial worker connected. Keep .serial-* and .video-* directories.'
    exit 0
  fi
  sleep 3
done
rollback
