#!/usr/bin/env bash
# Run via SSH on the Pi. No camera data, edge credentials, job claims or service changes.
set -euo pipefail
available=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
echo "Available before probe: $available MiB"
if (( available < 2100 )); then
  echo 'Skipped: insufficient spare RAM alongside the detector.'
  exit 2
fi
info=$(docker inspect -f '{{.Image}} {{range .Mounts}}{{if eq .Destination "/models"}}{{.Name}}{{end}}{{end}}' wildlife-observatory-worker-1)
read -r image cache <<<"$info"
[[ "$image" == sha256:* && -n "$cache" ]] || { echo 'Missing worker image or cache'; exit 2; }
thermal=/sys/class/thermal/thermal_zone0/temp
sample() {
  if [[ -r "$thermal" ]]; then cat "$thermal"; else echo 0; fi
}
peak=$(sample)
if (( peak >= 70000 )); then echo 'Skipped: Pi already warm'; exit 2; fi
echo 'Running a synthetic CPU and memory test. The first run may download weights.'
docker run -i --rm --name wildwood-classifier-check --memory=1500m --memory-swap=1500m \
  --cpus=1 --pids-limit=128 --cap-drop=ALL --security-opt=no-new-privileges \
  -v "$cache:/models" "$image" python -u - <<'PY' &
import resource
import time
from pathlib import Path
from PIL import Image
import torch
from observatory_worker.models import SpeciesNetModels

torch.set_num_threads(1)
torch.set_num_interop_threads(1)
start = time.monotonic()
models = SpeciesNetModels(load_detector=False, load_classifier=True, device="cpu")
print("Load seconds:", round(time.monotonic()-start, 2))
img = Image.new("RGB", (1280, 720), (70, 90, 70))
for i in range(3):
    start = time.monotonic()
    result = models.classify(img, [{"detection_id": 1, "conf": .9,
        "bbox": [.2, .2, .5, .5]}], "USA", "NJ")
    if len(result) != 1 or not result[0].get("label"):
        raise RuntimeError("No classifier result")
    print("Pass", i+1, "seconds:", round(time.monotonic()-start, 2))
print("Peak process MiB:", round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024))
cg = Path("/sys/fs/cgroup/memory.peak")
if cg.exists():
    print("Peak container MiB including file cache:", int(cg.read_text()) // 1048576)
print("Classifier smoke test passed")
PY
pid=$!
while kill -0 "$pid" 2>/dev/null; do
  temp=$(sample)
  if (( temp > peak )); then peak=$temp; fi
  sleep 2
done
status=0
wait "$pid" || status=$?
if (( peak > 0 )); then echo "Peak sampled CPU temperature: $((peak/1000)) C"; fi
if (( status == 137 )); then echo 'Probe killed. Check memory pressure before enabling classification.'; fi
exit "$status"
