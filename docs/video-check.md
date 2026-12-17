# Video on Wildwood

On a Mac with Docker Desktop and Tailscale connected, run
`bash scripts/release-video.sh` from the updated branch while the worker is idle.
This streams an ARM64 image to the Pi, recreates just the worker and checks for
a successful claim request. The old image is tagged for rollback. Avoid interrupting
the SSH connection. The command does not change the camera or reprocess old files.

The worker streams the clip into a temporary file, decodes samples sequentially
and retains JPEGs for upload. Defaults are approximately one frame per second
and at most 30 frames. At the cap, samples span the first through last frames.
Short appearances between samples can still be missed. Species counts measure
the maximum visible together. The original clip remains the reference for review.

Check the next real event in All captures, including clips flagged for people.
Watch for an MP4 upload, a completed detection job and its frames_sampled count.
The FTP Test button sends a text file. Pi memory use, real camera codec compatibility
and wildlife counts require validation on the installed hardware.
