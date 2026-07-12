#!/usr/bin/env bash
# Extracts review frames from a showcase recording (spec 003 US4).
#
#   scripts/extract-frames.sh <recording.mp4> [outdir]
#
# Emits 1 frame every 3 seconds (matches the shortest step dwell of 2.4 s +
# lead, so every cast/item window gets at least one frame) into
# <outdir|<mp4 dir>/frames>/frame_%04d.png. Frame N ≈ (N-1)*3 s into the video.
# These frames ARE the acceptance gate — the run verdict is issued only after
# they are read (specs/003-e2e-visual-evidence/contracts/log-markers.md).
set -euo pipefail

MP4="${1:-}"
if [ -z "$MP4" ] || [ ! -f "$MP4" ]; then
  echo "usage: scripts/extract-frames.sh <recording.mp4> [outdir]" >&2
  exit 2
fi
OUTDIR="${2:-$(dirname "$MP4")/frames}"
mkdir -p "$OUTDIR"

ffmpeg -hide_banner -loglevel error -i "$MP4" -vf fps=1/3 "$OUTDIR/frame_%04d.png"

COUNT="$(ls "$OUTDIR" | grep -c '^frame_' || true)"
echo "extracted $COUNT frames (1 per 3s) -> $OUTDIR"
