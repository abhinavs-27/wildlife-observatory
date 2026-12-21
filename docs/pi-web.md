# Updating the website from a Pi shell

For the original observatory-web:latest runtime or a prior pi-web.sh install, run
`bash scripts/pi-web.sh` from a verified checkout or copy of the script on wildwood.
The installer downloads a checksummed standalone Next build from release/pi-web-edition-a986c53
(package a986c53), with browser rewrites targeting http://edge:8000.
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
or private test fails. Failed activation restores the detected prior overlay or the base image. To restore a previous overlay manually, add -f .web-XXXXXXXX/patch.yml after -f docker-compose.yml in the rollback command, using the previous directory name.
Keep all other overlays intact. For the next full web image release use release-web.sh
on the Mac. Do not run a whole-stack Compose recreate.
