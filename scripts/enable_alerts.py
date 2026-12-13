"""Opt-in text notifications for a previously unconfigured ntfy.sh owner topic."""
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

compose = ["docker", "compose", "--profile", "pi"]


def configure():
    from preflight import check
    services = json.loads(subprocess.check_output(compose + ["config", "--format", "json"]))["services"]
    check(services)
    env = services["edge"]["environment"]
    if env.get("NTFY_URL", "https://ntfy.sh").rstrip("/") != "https://ntfy.sh":
        raise SystemExit("Custom notification service configured. No changes made.")
    path = Path(".env")
    previous = path.read_bytes()
    if path.is_symlink() or not previous or env.get("NTFY_TOPIC") or env.get("NTFY_FAMILY_TOPIC"):
        raise SystemExit("Existing configuration requires manual review. No changes made.")
    if subprocess.run(compose + ["exec", "-T", "edge", "python", "-c",
            "from observatory_edge.config import Settings; assert hasattr(Settings(),'ntfy_images')"],
            stdin=subprocess.DEVNULL).returncode:
        raise SystemExit("Deploy this release before enabling text notifications.")
    topic = "wildwood-" + secrets.token_hex(20)
    block = ("\n# Wildwood text notifications\nNTFY_IMAGES=false\n"
             f"NTFY_TOPIC={topic}\nDASHBOARD_URL=http://100.96.126.126:3000\n").encode()
    backup = Path("secrets") / ("pre-alerts-" + secrets.token_hex(6) + ".txt")
    with backup.open("xb") as f:
        f.write(previous)
    if path.read_bytes() != previous:
        raise SystemExit("Configuration changed during setup")
    with path.open("ab") as f:
        f.write(block)
    up = compose + ["up", "-d", "--no-build", "--no-deps", "--pull", "never", "--wait", "edge"]
    try:
        subprocess.run(up, check=True, stdout=sys.stderr, stdin=subprocess.DEVNULL)
        active = subprocess.check_output(compose + ["exec", "-T", "edge", "printenv", "NTFY_TOPIC"],
                                         stdin=subprocess.DEVNULL, text=True).strip()
        if active != topic or not re.fullmatch(r"wildwood-[0-9a-f]{40}", active):
            raise RuntimeError("Topic was not applied")
    except Exception:
        if path.read_bytes() == previous + block:
            with path.open("r+b") as f:
                f.truncate(len(previous))
            subprocess.run(up, stdout=sys.stderr, stdin=subprocess.DEVNULL)
        raise
    return topic


if __name__ == "__main__":
    os.umask(0o077)
    if sys.stdout.isatty():
        raise SystemExit("Pipe the topic to the Mac clipboard")
    sys.stdout.write(configure())
