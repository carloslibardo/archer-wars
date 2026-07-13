#!/usr/bin/env bash
# Extracts review frames from a showcase recording (spec 003 US4 + spec 004).
#
#   scripts/extract-frames.sh <recording.mp4> [outdir]
#   scripts/extract-frames.sh <recording.mp4> --window <startSec> <durSec> <outdir>
#
# Default mode: 1 frame every 3 seconds (matches the shortest step dwell of
# 2.4 s + lead, so every cast/item window gets at least one frame) into
# <outdir|<mp4 dir>/frames>/frame_%04d.png. Frame N ≈ (N-1)*3 s into the video.
#
# --window mode (spec 004 FR-012): 15 fps over one proc window — dense enough
# to catch a 1.3 s arrow flight and the landed status FX — into
# <outdir>/dense_%04d.png. Windows come from scripts/denseWindows.ts.
#
# These frames ARE the acceptance gate — the run verdict is issued only after
# they are read (specs/003-e2e-visual-evidence/contracts/log-markers.md).
set -euo pipefail

MP4="${1:-}"
if [ -z "$MP4" ] || [ ! -f "$MP4" ]; then
  echo "usage: scripts/extract-frames.sh <recording.mp4> [outdir]" >&2
  echo "       scripts/extract-frames.sh <recording.mp4> --window <startSec> <durSec> <outdir>" >&2
  exit 2
fi

if [ "${2:-}" = "--window" ]; then
  START="${3:-}"
  DUR="${4:-}"
  OUTDIR="${5:-}"
  if [ -z "$START" ] || [ -z "$DUR" ] || [ -z "$OUTDIR" ]; then
    echo "usage: scripts/extract-frames.sh <recording.mp4> --window <startSec> <durSec> <outdir>" >&2
    exit 2
  fi
  mkdir -p "$OUTDIR"
  # -nostdin: this mode runs inside vm.sh's while-read loop — without it
  # ffmpeg eats stdin bytes from the NEXT window line (run 20260713T014504Z
  # mangled dir names: "otnar_warbow").
  ffmpeg -nostdin -hide_banner -loglevel error -ss "$START" -t "$DUR" -i "$MP4" -vf fps=15 "$OUTDIR/dense_%04d.png"
  COUNT="$(ls "$OUTDIR" | grep -c '^dense_' || true)"
  echo "extracted $COUNT dense frames (15 fps, t=${START}s +${DUR}s) -> $OUTDIR"
  exit 0
fi

OUTDIR="${2:-$(dirname "$MP4")/frames}"
mkdir -p "$OUTDIR"

ffmpeg -nostdin -hide_banner -loglevel error -i "$MP4" -vf fps=1/3 "$OUTDIR/frame_%04d.png"

COUNT="$(ls "$OUTDIR" | grep -c '^frame_' || true)"
echo "extracted $COUNT frames (1 per 3s) -> $OUTDIR"
