# Raspberry Pi 400 deployment

The Pi is a low-power, always-on edge server at your parents' house. It runs the **edge**,
**dashboard**, **FTP receiver** and a **detection worker**. Species classification runs on
your Mac whenever it's online. The Pi can do it too if benchmarks say it fits; see
[benchmarks.md](benchmarks.md).

## 1. Prepare the Pi (once, while you're there)

1. Flash **Raspberry Pi OS Lite (64-bit)** with Raspberry Pi Imager. In the imager settings,
   set the hostname to `observatory`, enable SSH with your key, and add the Wi-Fi details.
2. **Storage: microSD.** Use a **high-endurance** card (sold for dashcams and security
   cameras), 128 GB or more. The system is built to be gentle on it:
   - SQLite in WAL mode
   - capped container logs
   - no annotated images written to disk
   - automatic cleanup (§7 below)
   - nightly verified backups that you pull to the Mac (`backup-pull`), because when a microSD
     card dies it usually takes everything on it.
3. On the Pi:

```bash
sudo apt-get update && sudo apt-get -y upgrade
curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER
sudo systemctl enable docker                # containers come back after reboot
curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up --ssh
sudo mkdir -p /srv/observatory && sudo chown $USER /srv/observatory
git clone https://github.com/abhinavs-27/wildlife-observatory ~/wildlife-observatory
```

4. Turn on unattended security updates. Installing the package isn't enough on its own; the
   periodic switch must be on:

```bash
sudo apt-get install -y unattended-upgrades
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' \
  | sudo tee /etc/apt/apt.conf.d/20auto-upgrades
sudo unattended-upgrade --dry-run -d | grep -E "Allowed origins|upgraded"   # no errors
```

5. **Enable the memory cgroup**, or every `mem_limit` in `docker-compose.yml` is silently
   ignored. `docker compose up` warns *"Your kernel does not support memory limit capabilities"*,
   containers get no limit, and a worker OOM can take down the edge and dashboard with it.

   The Pi firmware/bootloader **injects `cgroup_disable=memory`** into the kernel command line at
   boot. It isn't in `/boot/firmware/cmdline.txt`, so there's nothing to delete. Instead, append
   `cgroup_enable=memory` to that file; the later parameter wins. The file must stay a single line.

```bash
F=/boot/firmware/cmdline.txt
sudo cp -p $F $F.bak-$(date +%Y%m%d)                      # backup
grep -q cgroup_enable=memory $F || sudo sed -i '1 s/$/ cgroup_memory=1 cgroup_enable=memory/' $F
awk 'END{print NR, "line(s)"}' $F                         # must be 1
cat $F                                                    # original params intact, root=PARTUUID unchanged
sudo reboot
```

   After the reboot, verify the effective configuration:

```bash
tr ' ' '\n' < /proc/cmdline | grep cgroup       # cgroup_disable=memory (injected) THEN cgroup_enable=memory
cat /sys/fs/cgroup/cgroup.controllers           # must list "memory"
docker info --format '{{.MemoryLimit}}'         # true
```

   Containers created *before* the fix keep "no limit" even after a reboot, so recreate them,
   then check that the limits reached the kernel and are enforced:

```bash
docker compose --profile pi up -d --no-build --force-recreate      # data and volumes are kept
for c in edge web worker ftp; do docker inspect -f "$c {{.HostConfig.Memory}}" wildlife-observatory-$c-1; done
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'        # "x / 512MiB" etc., not "/ 3.7GiB"
# Enforcement probe: must be OOM-killed (exit 137), not print "ALLOCATED"
docker run --rm -m 64m --memory-swap 64m observatory-edge:latest \
  python -c "b=bytearray(200*1024*1024); print('ALLOCATED')"; echo "exit $?"
```

## 2. Build images on the Mac (never on the Pi)

```bash
docker buildx create --use --name obs 2>/dev/null || true
for svc in edge worker web; do
  docker buildx build --platform linux/arm64 -t "observatory-${svc}:latest" --output type=docker,dest=/tmp/$svc.tar ./$svc
done
scp /tmp/{edge,worker,web}.tar observatory:/tmp/          # over Tailscale
ssh observatory 'for f in /tmp/{edge,worker,web}.tar; do docker load -i $f; done'
```

You could push to a registry instead and set `REGISTRY=` in `.env`.

## 3. Configure and start

```bash
cd ~/wildlife-observatory
cp .env.example .env
#   WORKER_TOKEN=$(openssl rand -hex 24)
#   NTFY_TOPIC=<something unguessable>; subscribe to it in the ntfy phone app
#   BIND_ADDR=100.96.126.126 (Wildwood Tailscale IP; do NOT port-forward)
#   DATA_PATH=/srv/observatory
openssl rand -base64 18 > secrets/ftp_password.txt
docker compose --profile pi up -d
docker compose ps                     # edge/web should become "healthy"
```

The dashboard is at `http://observatory:3000` from any device on your tailnet, including your
phone with the Tailscale app.

## 4. Point the camera at the FTP receiver (to verify on real hardware)

Check **Device Settings → Device Info** for model, hardware and firmware. The
[Reolink support matrix](https://support.reolink.com/articles/900000625446-Which-Reolink-Devices-Support-FTP-Uploading/)
lists Argus Solar / B340S. Confirm the LAN address on the Pi with `ip -4 -br addr show scope global`.
Use the address on the camera's LAN, excluding Docker and Tailscale interfaces.

In the [Reolink app](https://support.reolink.com/articles/360020081034-How-to-Set-up-FTP-for-Reolink-Products/),
open **gear → More Features → FTP → FTP Upload → Set Up Now**.
- Enter the Pi LAN address, port `2121`, user `camera`, and the existing password from
  `secrets/ftp_password.txt` privately. Leave the remote directory empty. Use Passive when offered.
- Start with pictures, save, and use Test if available. Under Alarm Schedule enable all hours
  every day and include the relevant motion types. Battery models do not need a Timer schedule.
- Trigger a real motion event. Compare its local time to the FTP and edge logs and confirm a
  matching media record before adding video. A connection test alone cannot prove ingestion.
  Person-only events should be hidden from the default gallery.

Uploads land in `data/inbox/.incoming/`. They're moved to `inbox/ready/` only when complete, and
then ingested. If the camera hangs on upload, set `FTP_MASQUERADE_ADDRESS` to the Pi's LAN IP.
**The camera's actual FTP behavior is unverified.** See [hardware-untestable.md](hardware-untestable.md).

## 5. Run species classification on the Mac

```bash
cd worker
uv run observatory-worker --edge-url http://observatory:8000 --token "$WORKER_TOKEN" --kinds classify
```

Until the Mac connects, sightings show "Identifying…". To start the worker automatically, use a
launchd agent (example in [next-steps.md](next-steps.md)). To classify on the Pi instead, set
`WORKER_KINDS=detect,classify` and raise `WORKER_MEM_LIMIT`, but only after checking the Pi
benchmark.

## 6. Backups

- The edge makes a verified SQLite backup nightly at 03:00 into `$DATA_PATH/backups` and keeps 7.
  Set `BACKUP_DIR` to a USB stick to survive SD-card death.
- Copy backups off the Pi from the Mac (manually or on a schedule):

```bash
cd edge && uv run observatory backup-pull --edge-url http://observatory:8000 --token "$WORKER_TOKEN"
```

- Restore: `docker compose stop edge`, then
  `docker compose run --rm edge observatory restore /data/backups/<file>.sqlite`, then start it.

## 7. What keeps it alive for a month

- Docker starts at boot, and every container restarts on failure.
- Workers retry the edge with backoff, and ingest works offline.
- Alerts queue in an outbox and send when the network returns.
- **Disk cleanup runs hourly.** Database rows are never deleted, only original files:
  1. empty captures after 14 days
  2. person-only photos after 30 days
  3. above `DISK_HIGH_PCT` (85%): original video files older than 7 days (the small animal
     frames are kept, so visits still replay)
  4. then the oldest animal photos older than 30 days

  Visits you corrected or confirmed, milestone and digest photos, and species portraits are never
  cleaned up.
- At `DISK_FLOOR_PCT` (95%), ingest pauses and the FTP receiver refuses uploads with `452`, so the
  camera keeps its clips. A failure alert is sent.
- **Camera went quiet:** if no upload arrives for `CAMERA_SILENT_HOURS` (36 h), you get a push to
  check the battery, Wi-Fi or FTP settings.
- You get a daily "Observatory OK" push at 08:00, plus pushes when something breaks (worker
  offline with jobs waiting, disk, backups, quarantined files).
- Health: `curl http://observatory:8000/api/health/details`, or the dashboard's **System** page.
- Logs are JSON lines, capped at 3 × 10 MB per container: `docker compose logs -f edge`.

## CPU and memory budget (Pi 400, 4 GB)

| Service | Limit | Measured on Mac (proxy) |
|---|---|---|
| edge | 512 MB | ~25 MB RSS (idle, measured) |
| web | 384 MB | ~70 MB RSS (measured, `next start`) |
| worker, detect only | 1.8 GB | ~0.9 GB model + runtime (measured: detector load added 914 MB) |
| worker, detect + classify | needs ~2.5 GB | 2.4 GB peak on CPU |
| OS + Docker | — | ~0.5–0.7 GB (estimate) |

Detect-only fits comfortably. Running both models on the Pi is borderline and needs a Pi
benchmark first. The Mac measured 0.9 s/image for detection on 4 CPU threads. The Pi 400's
Cortex-A72 is roughly 5–8× slower, so expect about 5–8 s per photo. That's an estimate until
measured: run `scripts/benchmark.py` inside the worker container on the Pi.

## Wildwood release from a Mac

Use a clean checkout of this release, Docker Desktop with ARM64 buildx, and the Mac's existing
verified SSH login to wildwood@100.96.126.126. No new key, port forwarding, or registry is needed.
The scripts target this installation's hostname, Tailscale bindings, latest image tags, project
directory and /srv/observatory. They stop if those assumptions fail.

1. Run `bash scripts/release.sh deploy`. The Mac builds edge and web, streaming each image over
   SSH. The Pi retains rollback tags and takes an online verified SQLite backup before activation.
   Edge and web restart briefly. FTP and the detection worker keep running. A failed health or
   gallery check triggers a return to the saved images. An interrupted SSH session may require a
   manual status check. Pi source files are unchanged. Use this checkout for subsequent builds.
2. Open the dashboard at http://100.96.126.126:3000/gallery and choose People. All captures
   also includes people. These are display filters, not access controls. Anyone with network
   access to this dashboard can select them. Uncertain includes below-threshold animal candidates
   without an accepted animal or person. Empty includes these too. The default is Wildlife.
3. For text alerts, run `bash scripts/release.sh alerts` with the ntfy app ready. This opts into
   the public ntfy.sh service. Anyone with the topic can read or send messages. The script saves
   a protected copy of the Pi environment under secrets, adds text-only notification settings,
   restarts edge and puts the random topic on the Mac clipboard. Existing topics or a custom
   server are left alone. Subscribe on the phone, then clear the clipboard. Avoid sharing the
   topic or logs containing it. This option sends alert text and internal links, without photos.
4. For off-device database backups and classification, keep this checkout at a stable path.
   Install uv first, then run `bash scripts/release.sh agents` while logged into the Mac.
   It syncs locked dependencies, checks a backup, and registers per-user launchd agents.
   The classifier may need a large first model download. A noninteractive SSH login must work.
   Tokens are obtained at startup through verified SSH. Backups run at login and every six hours
   while available, into ~/WildlifeObservatoryBackups. These copies are not automatically pruned
   and do not contain original footage. Check space periodically. The classifier retries
   transport failures, and launchd relaunches exited workers. The Pi keeps detecting on its own.
   To inspect either service, use `launchctl print gui/$(id -u)/local.wildwood.classify` or
   `launchctl print gui/$(id -u)/local.wildwood.backup`. Use `launchctl bootout` with the same
   service target to stop it, then move the corresponding plist out of ~/Library/LaunchAgents
   to prevent loading on the next login.
