import os
from pathlib import Path
import subprocess

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"


@pytest.mark.parametrize("fail", ["none", "probe", "backup"])
def test_activation_guards(tmp_path, fail):
    (tmp_path / "wildlife-observatory").mkdir()
    for name, body in [
        ("docker", 'echo "$*" >> "$HOME/calls"\n'
         'case "$*" in *"observatory backup"*) [ "$FAIL" != backup ];; esac'),
        ("python3", 'cat >/dev/null; [ "$FAIL" != probe ]'),
    ]:
        f = tmp_path / name
        f.write_text("#!/bin/bash\n" + body + "\n")
        f.chmod(0o700)
    env = dict(os.environ, HOME=str(tmp_path), PATH=f"{tmp_path}:{os.environ['PATH']}", FAIL=fail)
    result = subprocess.run(["bash", "-s", "--", "fixture"], input=(SCRIPTS/"activate.sh").read_bytes(),
                            env=env)
    calls = (tmp_path / "calls").read_text()
    assert (result.returncode == 0) == (fail == "none")
    assert ("up --no-build" in calls) == (fail != "backup")
    assert ("tag observatory-edge:before-fixture observatory-edge:latest" in calls) == (fail == "probe")
    assert ("tag observatory-web:before-fixture observatory-web:latest" in calls) == (fail == "probe")


@pytest.mark.parametrize("fail", [False, True])
def test_alert_setup_and_rollback(tmp_path, monkeypatch, fail):
    import json
    monkeypatch.syspath_prepend(str(SCRIPTS))
    import enable_alerts
    monkeypatch.chdir(tmp_path)
    config = Path(".env")
    config.write_text("NTFY_TOPIC=\n")
    Path("secrets").mkdir()
    services = {name: {"image": f"observatory-{name}:latest",
                       "ports": [{"host_ip": "100.96.126.126", "published": port}]}
                for name, port in (("web",3000), ("edge",8000))}
    services["edge"].update(environment={"WORKER_TOKEN": "fixture"},
                            volumes=[{"target": "/data", "source": "/srv/observatory"}])
    def output(cmd, **kw):
        if "config" in cmd:
            return json.dumps({"services": services})
        return "wrong" if fail else config.read_text().split("NTFY_TOPIC=")[-1].splitlines()[0]
    monkeypatch.setattr(subprocess, "check_output", output)
    monkeypatch.setattr(subprocess, "run", lambda *a, **kw: subprocess.CompletedProcess([], 0))
    if fail:
        with pytest.raises(RuntimeError):
            enable_alerts.configure()
        assert config.read_text() == "NTFY_TOPIC=\n"
    else:
        assert enable_alerts.configure().startswith("wildwood-")
        assert "NTFY_IMAGES=false" in config.read_text()
    assert next(Path("secrets").glob("*.txt")).read_text() == "NTFY_TOPIC=\n"
