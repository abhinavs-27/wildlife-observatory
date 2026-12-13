import importlib.util
from pathlib import Path

import pytest


@pytest.fixture
def agent():
    script = Path(__file__).resolve().parents[2] / "scripts" / "mac_agent.py"
    spec = importlib.util.spec_from_file_location("agent", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("bad", ["", "dev-token", "warning\nsecret"])
def test_agent_rejects_unsafe_token(agent, monkeypatch, bad):
    monkeypatch.setattr(agent.subprocess, "check_output", lambda *a, **kw: bad)
    with pytest.raises(RuntimeError):
        agent.worker_token()


def test_agent_jobs_have_no_token(agent, monkeypatch):
    monkeypatch.setenv("WORKER_TOKEN", "never-store-this")
    worker = agent.plist("classify")
    backup = agent.plist("backup")
    assert worker["KeepAlive"] and worker["ThrottleInterval"] >= 30
    assert backup["RunAtLoad"] and backup["StartInterval"] <= 86400
    assert "never-store-this" not in repr([worker, backup])
    assert "classify" in worker["ProgramArguments"]
    assert "backup" in backup["ProgramArguments"]


def test_backup_uses_fixed_tailnet_and_private_destination(agent, monkeypatch, tmp_path):
    import os
    from observatory_edge import backup
    calls = []
    monkeypatch.setattr(agent, "DEST", tmp_path)
    monkeypatch.setattr(agent, "worker_token", lambda: "fixture")
    monkeypatch.setattr(backup, "pull_backup", lambda *args: calls.append(args))
    old = os.umask(0o077)
    try:
        with monkeypatch.context() as m:
            m.setattr(agent.os, "environ", dict(os.environ))
            agent.main("backup")
    finally:
        os.umask(old)
    assert calls == [("http://100.96.126.126:8000", "fixture", tmp_path)]
