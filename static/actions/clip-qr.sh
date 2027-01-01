#!/usr/bin/env bash
# Clip QR: encode the clipboard as a PNG and open it.
set -euo pipefail

_grkbot_dir="$(cd "$(dirname "$0")" && pwd)"
if [ -f "${HOME}/.config/grkbot-actions-lib.sh" ]; then
  # Installed helper.
  # shellcheck source=/dev/null
  . "${HOME}/.config/grkbot-actions-lib.sh"
elif [ -f "${_grkbot_dir}/lib.sh" ]; then
  # Repo / download helper sitting beside this script.
  # shellcheck source=/dev/null
  . "${_grkbot_dir}/lib.sh"
else
  printf '%s\n' "Missing grkbot-actions-lib.sh. Re-run the installer."
  exit 1
fi

grkbot_load_config
grkbot_need qrencode "Re-run the installer so pkg install qrencode can finish."
grkbot_need_api termux-clipboard-get
grkbot_need_storage

clip="$(grkbot_clipboard)"
outdir="${HOME}/storage/pictures/GrkBot"
mkdir -p "$outdir"
outfile="${outdir}/clip-qr.png"

if ! printf '%s' "$clip" | qrencode -o "$outfile" -s 8 -m 2; then
  grkbot_fail "Could not make a QR. The clipboard may be too long for a QR code."
fi

if command -v termux-open >/dev/null 2>&1; then
  termux-open "$outfile" >/dev/null 2>&1 || true
fi
grkbot_toast "Clip QR saved and opened."
