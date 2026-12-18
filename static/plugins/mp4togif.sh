#!/usr/bin/env bash
# mp4togif.sh: a video to a looping GIF with ffmpeg, for Termux on Android.
# The same settings as codemonkey.games/gif and /plugins/mp4togif.js:
# 640 px wide, 12 fps, a palette from the pixels that move, a light Bayer
# dither, looping forever.
#
#   ./mp4togif.sh ~/storage/downloads/gameplay2.mp4   # that video
#   ./mp4togif.sh                                     # your newest MP4
#   ./mp4togif.sh clip.mp4 clip-small.gif             # name the GIF
#   WIDTH=800 FPS=10 ./mp4togif.sh clip.mp4           # other settings
#
# Get it:  curl -fsSLO https://codemonkey.games/plugins/mp4togif.sh && chmod +x mp4togif.sh
# Needs:   pkg install ffmpeg   and   termux-setup-storage   (once each)

INPUT="${1:-}"
WIDTH="${WIDTH:-640}"
FPS="${FPS:-12}"

if [ -z "$INPUT" ]; then
  # No file named: the newest MP4 here, in Downloads, the camera or Movies
  # (where Android keeps screen recordings).
  INPUT=$(find -H . ~/storage/downloads ~/storage/dcim ~/storage/movies \
      ~/storage/shared/Movies ~/storage/shared/DCIM -maxdepth 3 -type f \
      -iname '*.mp4' -printf '%T@\t%p\n' 2>/dev/null |
    sort -rn | head -n 1 | cut -f2-)
  if [ -z "$INPUT" ]; then
    echo "❌ No MP4 found. Name one: ./mp4togif.sh ~/storage/downloads/gameplay.mp4"
    exit 1
  fi
  echo "🆕 Newest MP4: $INPUT"
fi

if [ ! -f "$INPUT" ]; then
  echo "❌ $INPUT not found."
  exit 1
fi

NAME=$(basename "$INPUT")
OUTPUT="${2:-${NAME%.*}.gif}"

echo "🚀 Converting..."
echo "   Input : $INPUT"
echo "   Size  : ${WIDTH}px wide"
echo "   FPS   : $FPS"
echo "   Output: $OUTPUT"

ffmpeg -hide_banner -loglevel error -stats -i "$INPUT" \
  -vf "fps=$FPS,scale=$WIDTH:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5" \
  -loop 0 -y "$OUTPUT"

if [ $? -eq 0 ]; then
  echo "✅ DONE! Your GIF is ready:"
  ls -lh "$OUTPUT"
  echo "📁 File saved as: $(cd "$(dirname "$OUTPUT")" && pwd)/$(basename "$OUTPUT")"
else
  echo "❌ Conversion failed. Check the error above."
  exit 1
fi
