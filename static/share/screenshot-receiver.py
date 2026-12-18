#!/usr/bin/env python3
"""Screenshot receiver for Termux: the other half of codemonkey.games/share.

Share a Screenshot PNG to "To Termux" (the app codemonkey.games/share installs)
and the page posts it here, on this phone only (127.0.0.1). This saves it to
~/screenshots and runs your script with the file's path as its one argument:

    ~/bin/screenshot-receiver ~/YOUR_SCRIPT.sh

Setup, once, in Termux:

    pkg install -y python curl
    mkdir -p ~/bin
    curl -fsSL https://codemonkey.games/share/screenshot-receiver.py -o ~/bin/screenshot-receiver
    chmod +x ~/bin/screenshot-receiver
    termux-wake-lock
    ~/bin/screenshot-receiver ~/YOUR_SCRIPT.sh

Options (or the environment variables in brackets):
    SCRIPT             your script [SCREENSHOT_SCRIPT]; with none, files are
                       only saved
    --port N           port to listen on, 8765 [SCREENSHOT_PORT]; the page's
                       Settings must use the same one
    --dir PATH         where files go, ~/screenshots [SCREENSHOT_DIR]
    --all              take every PNG, not only names with "screenshot" in them

Only https://codemonkey.games can send (the Origin check below), it listens on
127.0.0.1 only, it takes PNG files only (checked by their first bytes, not the
name), and your script gets the path as an argument, never through a shell.
Standard library only.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

VERSION = 1
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MAX_BYTES = 64 * 1024 * 1024
# How long a reply waits for the script before saying it is still running.
WAIT_SECONDS = 25
ORIGINS = {
    "https://codemonkey.games",
    "https://www.codemonkey.games",
}


def parse_args(argv):
    p = argparse.ArgumentParser(
        prog="screenshot-receiver",
        description="Receive Screenshot PNGs from codemonkey.games/share and run a script on each.",
    )
    p.add_argument("script", nargs="?", default=os.environ.get("SCREENSHOT_SCRIPT", ""))
    p.add_argument("--port", type=int, default=int(os.environ.get("SCREENSHOT_PORT", "8765")))
    p.add_argument(
        "--dir",
        default=os.environ.get("SCREENSHOT_DIR", os.path.join(os.path.expanduser("~"), "screenshots")),
    )
    p.add_argument("--all", action="store_true", help="take every PNG, not only Screenshot names")
    p.add_argument("--origin", action="append", default=[], help=argparse.SUPPRESS)
    return p.parse_args(argv)


def safe_name(raw):
    """A plain file name from whatever the page sent: no folders, no odd characters."""
    name = os.path.basename(unquote(raw or "").replace("\\", "/")).strip()
    name = re.sub(r"[^A-Za-z0-9._ ()+-]", "_", name).strip(" .")
    if not name:
        name = time.strftime("Screenshot_%Y%m%d-%H%M%S")
    if not name.lower().endswith(".png"):
        name += ".png"
    return name[:180]


def free_path(folder, name):
    """folder/name, or folder/name-2.png and so on when that is taken."""
    stem, ext = os.path.splitext(name)
    path = os.path.join(folder, name)
    n = 2
    while os.path.exists(path):
        path = os.path.join(folder, f"{stem}-{n}{ext}")
        n += 1
    return path


def command_for(script, path):
    if os.access(script, os.X_OK):
        return [script, path]
    return ["sh", script, path]


def tail(text, limit=4000):
    text = text or ""
    return text if len(text) <= limit else "…" + text[-limit:]


def make_handler(cfg):
    class Handler(BaseHTTPRequestHandler):
        server_version = "screenshot-receiver/%d" % VERSION

        def log_message(self, fmt, *args):
            sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

        def origin_ok(self):
            return self.headers.get("Origin", "") in cfg.origins

        def cors(self):
            origin = self.headers.get("Origin", "")
            if origin in cfg.origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Filename")
                # Chrome's Private Network Access preflight asks for this.
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Vary", "Origin")

        def reply(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            self.send_response(204 if self.origin_ok() else 403)
            self.cors()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            if not self.origin_ok():
                return self.reply(403, {"ok": False, "error": "Only codemonkey.games can use this."})
            if self.path.split("?")[0] != "/ping":
                return self.reply(404, {"ok": False, "error": "Not here."})
            self.reply(200, {
                "ok": True,
                "version": VERSION,
                "script": os.path.basename(cfg.script) if cfg.script else "",
                "dir": cfg.dir,
                "all": cfg.all,
            })

        def do_POST(self):
            if not self.origin_ok():
                return self.reply(403, {"ok": False, "error": "Only codemonkey.games can use this."})
            if self.path.split("?")[0] != "/shot":
                return self.reply(404, {"ok": False, "error": "Not here."})
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if length <= 0 or length > MAX_BYTES:
                return self.reply(413, {"ok": False, "error": "The file is empty or over 64 MB."})
            data = self.rfile.read(length)
            if not data.startswith(PNG_MAGIC):
                return self.reply(415, {"ok": False, "error": "That isn't a PNG."})
            name = safe_name(self.headers.get("X-Filename", ""))
            if not cfg.all and "screenshot" not in name.lower():
                return self.reply(422, {
                    "ok": False,
                    "skipped": True,
                    "error": "Not a Screenshot name (start the receiver with --all to take every PNG).",
                })
            os.makedirs(cfg.dir, exist_ok=True)
            path = free_path(cfg.dir, name)
            with open(path, "wb") as f:
                f.write(data)
            self.log_message("saved %s", path)
            result = {"ok": True, "saved": path, "name": os.path.basename(path)}
            if cfg.script:
                result.update(run_script(cfg.script, path, cfg.dir))
            self.reply(200, result)

    return Handler


def run_script(script, path, folder):
    try:
        proc = subprocess.Popen(
            command_for(script, path),
            cwd=folder,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
        )
    except OSError as err:
        return {"ok": False, "error": "Couldn't start %s: %s" % (script, err)}
    try:
        out, _ = proc.communicate(timeout=WAIT_SECONDS)
    except subprocess.TimeoutExpired:
        # Leave it running and drain its output so it never blocks on a full pipe.
        threading.Thread(target=proc.communicate, daemon=True).start()
        return {"running": True, "pid": proc.pid}
    return {"exit": proc.returncode, "output": tail(out), "ok": proc.returncode == 0}


def main(argv=None):
    cfg = parse_args(sys.argv[1:] if argv is None else argv)
    cfg.origins = set(ORIGINS) | set(cfg.origin)
    if cfg.script:
        cfg.script = os.path.abspath(os.path.expanduser(cfg.script))
        if not os.path.isfile(cfg.script):
            sys.exit("No script at %s" % cfg.script)
    cfg.dir = os.path.abspath(os.path.expanduser(cfg.dir))
    server = ThreadingHTTPServer(("127.0.0.1", cfg.port), make_handler(cfg))
    print("Screenshot receiver on 127.0.0.1:%d" % cfg.port, flush=True)
    print("Saving to %s" % cfg.dir, flush=True)
    print("Running %s" % cfg.script if cfg.script else "No script set: files are only saved", flush=True)
    print("Share a screenshot to 'To Termux' now. Ctrl+C stops this.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
