import os
from pathlib import Path
import subprocess

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/pi-classifier-check.sh"


@pytest.mark.parametrize("memory,exit_code", [(1600, 2), (2300, 0), (2300, 137)])
def test_probe_isolation(tmp_path, memory, exit_code):
    def stub(name, body):
        p = tmp_path / name
        p.write_text("#!/bin/bash\n" + body)
        p.chmod(0o700)
    stub("awk", f"echo {memory}")
    stub("docker", """
case "$1" in
  inspect) echo 'sha256:fixture wildwood_model-cache' ;;
  run) echo "$*" > "$OUT"; cat > "$OUT.py"; exit "$CODE" ;;
  *) exit 99 ;;
esac
""")
    out = tmp_path / "args"
    result = subprocess.run(["bash", str(SCRIPT)], env=dict(os.environ, OUT=str(out),
        CODE=str(exit_code), PATH=f"{tmp_path}:{os.environ['PATH']}"))
    assert result.returncode == exit_code
    if memory < 2100:
        assert not out.exists()
        return
    args = out.read_text()
    assert "--memory=1500m" in args and "--memory-swap=1500m" in args
    assert "--rm" in args and "--cpus=1" in args
    assert "--env-file" not in args and "/data" not in args
    code = Path(str(out)+".py").read_text()
    compile(code, "<probe>", "exec")
    assert "load_detector=False" in code and "EdgeClient" not in code
