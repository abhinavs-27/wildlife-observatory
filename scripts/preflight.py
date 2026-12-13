"""Validate resolved Compose config locally on the Pi. Never emit environment values."""
import json
import subprocess


def check(services):
    for name, port in (("web", 3000), ("edge", 8000)):
        svc = services[name]
        ports = svc.get("ports", [])
        if len(ports) != 1 or ports[0].get("host_ip") != "100.96.126.126" or str(
                ports[0]["published"]) != str(port) or svc.get("network_mode") == "host":
            raise SystemExit("Unexpected network binding for " + name)
        if svc["image"] != f"observatory-{name}:latest":
            raise SystemExit("Unexpected image tag for " + name)
    mounts = [m for m in services["edge"]["volumes"] if m["target"] == "/data"]
    if len(mounts) != 1 or mounts[0]["source"] != "/srv/observatory":
        raise SystemExit("Data mount mismatch")
    if services["edge"]["environment"].get("WORKER_TOKEN") in (None, "", "dev-token"):
        raise SystemExit("A dedicated worker token is required")


if __name__ == "__main__":
    config = subprocess.check_output(["docker", "compose", "--profile", "pi", "config",
                                      "--format", "json"])
    check(json.loads(config)["services"])
