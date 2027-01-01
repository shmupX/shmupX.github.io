#!/usr/bin/env bash
# Clip to Gist: clipboard -> secret gist, URL copied back to the clipboard.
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
grkbot_need gh "Re-run the installer so pkg install gh can finish."
grkbot_need_api termux-clipboard-get
grkbot_need_api termux-clipboard-set

clip="$(grkbot_clipboard)"
stamp="$(date +%Y%m%d-%H%M%S)"
fname="clip-${stamp}.md"

if ! gh auth status >/dev/null 2>&1; then
  grkbot_fail "gh is not logged in. Run: gh auth login"
fi

url=""
if [ -n "${GIST_ACCOUNT}" ]; then
  token="$(gh auth token -u "${GIST_ACCOUNT}" 2>/dev/null || true)"
  if [ -z "$token" ]; then
    grkbot_fail "No gh token for ${GIST_ACCOUNT}. Run: gh auth login"
  fi
  url="$(printf '%s' "$clip" | GH_TOKEN="$token" gh gist create -f "$fname" - 2>/dev/null || true)"
else
  url="$(printf '%s' "$clip" | gh gist create -f "$fname" - 2>/dev/null || true)"
fi

if [ -z "$url" ]; then
  grkbot_fail "Could not create the gist. Check gh auth and the network."
fi

printf '%s' "$url" | termux-clipboard-set
if command -v termux-notification >/dev/null 2>&1; then
  termux-notification --title "Clip to Gist" --content "$url" >/dev/null 2>&1 || true
fi
grkbot_toast "Gist URL copied: ${url}"
