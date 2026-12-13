"""Wildwood user LaunchAgents. Run with the matching project's Python 3.12 venv."""
import os
import plistlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOST = "100.96.126.126"
EDGE = f"http://{HOST}:8000"
DEST = Path.home() / "WildlifeObservatoryBackups"


def worker_token():
    # Capture only in memory over the existing authenticated SSH connection.
    value = subprocess.check_output([
        "/usr/bin/ssh", "-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
        "-oConnectTimeout=10", f"wildwood@{HOST}",
        "docker exec wildlife-observatory-edge-1 printenv WORKER_TOKEN",
    ], text=True, timeout=20).rstrip("\r\n")
    if not value or value == "dev-token" or not value.isascii() or not value.isprintable():
        raise RuntimeError("Missing or invalid production worker credential")
    return value


def plist(kind):
    project = "worker" if kind == "classify" else "edge"
    python = ROOT / project / ".venv/bin/python"
    return {
        "Label": f"local.wildwood.{kind}",
        "ProgramArguments": [str(python), str(Path(__file__).resolve()), kind],
        "WorkingDirectory": str(ROOT / project),
        "RunAtLoad": True,
        **({"KeepAlive": True, "ThrottleInterval": 60} if kind == "classify"
           else {"StartInterval": 21600}),
    }


def install():
    if sys.platform != "darwin":
        raise RuntimeError("LaunchAgents require macOS")
    directory = Path.home() / "Library/LaunchAgents"
    directory.mkdir(exist_ok=True, parents=True)
    domain = f"gui/{os.getuid()}"
    jobs = []
    for kind in ("backup", "classify"):
        job = plist(kind)
        path = directory / (job["Label"] + ".plist")
        if not Path(job["ProgramArguments"][0]).is_file():
            raise RuntimeError("Sync both virtual environments with uv first")
        if path.exists() and plistlib.loads(path.read_bytes()) != job:
            raise RuntimeError(f"Refusing to replace {path}")
        jobs.append((job, path))
    worker_token()
    for job, path in jobs:
        if not path.exists():
            with path.open("xb") as stream:
                plistlib.dump(job, stream)
        if subprocess.run(["launchctl", "print", domain + "/" + job["Label"]],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
            subprocess.run(["launchctl", "bootstrap", domain, str(path)], check=True)
        print(job["Label"], "registered")


def main(kind):
    os.umask(0o077)
    if kind == "install":
        install()
        return
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        os.environ.pop(key, None)
    if kind == "backup":
        from observatory_edge.backup import pull_backup
        print("Verified", pull_backup(EDGE, worker_token(), DEST))
    elif kind == "classify":
        from observatory_worker.main import main as worker
        # Python arguments only. No secret in OS process arguments or the plist.
        return worker(["--edge-url", EDGE, "--token", worker_token(),
                       "--worker-id", "wildwood-mac", "--kinds", "classify"])
    else:
        raise SystemExit("Use install, classify or backup")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
