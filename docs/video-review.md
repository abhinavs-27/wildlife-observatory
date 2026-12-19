# Reviewing video encounters

On a Pi already using the video and serial worker overlays, run
`bash scripts/pi-review.sh` in the Pi shell while the worker is idle. The
installer checks pinned source hashes, runs application imports, requests
a database backup, then recreates edge and worker. FTP and web stay up.
Keep all overlay directories. For service rollback run
`bash scripts/pi-review.sh rollback` when idle. This retains the additive
database columns and correction history. Older code does not understand
estimated counts. Avoid editing estimates on old versions.

The optional arguments are media ID, exact captured_at UTC value, species
and count. Only supply them for a historical, manually reviewed recording.
The command refuses ambiguous matches, person media and existing corrections.
An estimate is marked uncertain. It does not rewrite classification rows or
resubmit the video. Automated counts are simultaneous minimums based on tracks,
not the number of individual animals that ever crossed the scene.

The worker inspects all normal samples and up to eight extra regions where
neighboring frames show displacement. Motion never creates an animal on its own.
Inspect timings_json.motion_crops on a new detection job. Expect higher CPU time.
A single video classification, conflicting labels, or close raw alternatives
are flagged for review. Track scores are weighted evidence, not probabilities.

The dashboard controls require a web rebuild with the matching edge API.
The Pi overlay is a temporary deployment. A standard Compose recreation can
drop it. Preserve .pi-serial.yml and all patch files until replacing the services
with updated images built off the Pi. Test on real footage after deployment.

## Separate animal predictions and review evidence

For an existing Pi review deployment only, run `bash scripts/pi-evidence.sh`
when the worker is idle. This adds .evidence.yml after .review.yml and
recreates edge and worker. Keep all overlay files. Use
`bash scripts/pi-evidence.sh rollback` before rolling back the review layer.
The script requests a backup and checks imports and worker connectivity.
It does not replay old media or change historical estimates. Real Pi timings
and installation remain unverified until tested on hardware.

Build the dashboard separately on the Mac. The encounter page links to
classified frames and distinguishes tracks from counts. The canid shortcut
prepares an estimate for manual saving. One model runs separately for each
animal, which may take longer for crowded frames. No footage leaves the Pi
for an external model.
