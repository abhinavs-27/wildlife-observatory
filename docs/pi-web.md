# Updating the website from a Pi shell

For the original unmounted observatory-web:latest runtime, run
`bash scripts/pi-web.sh` from a verified checkout or copy of the script on wildwood.
The installer downloads a checksummed standalone Next build from release/pi-web-053aa4f
(source 053aa4f), with browser rewrites targeting http://edge:8000.
The package contains server.js and .next including static assets. The existing
Node 22 Alpine container supplies the ARM dependencies. No image build runs on the Pi.

Keep the reported .web-* folder. Its patch.yml adds read-only mounts for web only.
Docker restarts retain the mounts. A future Compose recreate without this patch
will revert the site to the version in the image. For intentional rollback
while the original latest tag is unchanged, run from ~/wildlife-observatory

```bash
docker compose --profile pi -f docker-compose.yml up --no-deps --no-build --wait --wait-timeout 120 -d web
```

The installer stops before activation if the original image, network, Next version,
or private test fails. Failed activation triggers the base web command above.
Keep all other overlays intact. For the next full web image release use release-web.sh
on the Mac. Do not run a whole-stack Compose recreate.
