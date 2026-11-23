#!/usr/bin/env bash
# Run both deploy gates against THIS checkout. Development only; not part of
# the build and not shipped (see AGENTS.md, "Tests").
#
#   tools/run-checks.sh
#
#   PORT=8361 tools/run-checks.sh
#
# Environment:
#   PORT    HTTP port (default 8123). The script serves the checkout it lives
#           in, so two checkouts can run at once. A server already answering
#           on that port is REUSED only if it serves this same tree; a server
#           for another checkout (or a deployed site) is refused, because the
#           old version of this script silently tested whatever was there.
#   CHROME  the Chrome/Chromium binary (default: `google-chrome` on PATH).
#           A container's Chromium often needs its own shared libraries, and
#           they are machine-specific - set them here rather than baking a
#           developer's home directory into the repository:
#
#             export CHROME=/path/to/chrome
#             export LD_LIBRARY_PATH=/path/to/chromium-deps/usr/lib/x86_64-linux-gnu
#
#           (Playwright and similar ship such a directory next to the browser;
#           `ldd "$CHROME"` names the missing libraries.)
set -uo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
PORT=${PORT:-8123}
CHROME=${CHROME:-google-chrome}

[ -f "$ROOT/v2/index.html" ] || {
    echo "run me from the checkout root (v2/index.html not found in $ROOT)" >&2
    exit 2
}

if ! command -v "$CHROME" >/dev/null 2>&1; then
    echo "Chrome not found: $CHROME" >&2
    echo "  Set CHROME=/path/to/chrome, or put google-chrome on PATH." >&2
    exit 2
fi

tmp=$(mktemp -d)
server=""
cleanup() {
    [ -n "$server" ] && kill "$server" 2>/dev/null
    rm -rf "$tmp"
}
trap cleanup EXIT

# Reusing an already-running server is only safe when it is serving this very
# tree. The known file is compared byte for byte, which also rejects a deployed
# copy (same page, different build) - the point is that the suite below must run
# against the code in this checkout, not whatever happens to answer.
if curl -sf -o /dev/null "http://127.0.0.1:$PORT/"; then
    if curl -sf --max-time 5 "http://127.0.0.1:$PORT/v2/index.html" -o "$tmp/served.html" \
        && cmp -s "$tmp/served.html" "$ROOT/v2/index.html"; then
        echo "--- :$PORT already serves $ROOT; reusing it"
    else
        echo "port $PORT is answering, but it does not serve $ROOT." >&2
        echo "Refusing to test somebody else's checkout. Pick a free port:" >&2
        echo "    PORT=<free port> tools/run-checks.sh" >&2
        exit 2
    fi
else
    python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT" >"$tmp/http.log" 2>&1 &
    server=$!
    for _ in $(seq 1 40); do
        curl -sf -o /dev/null "http://127.0.0.1:$PORT/" && break
        sleep 0.25
    done
    if ! curl -sf -o /dev/null "http://127.0.0.1:$PORT/"; then
        echo "the HTTP server on :$PORT did not come up:" >&2
        cat "$tmp/http.log" >&2
        exit 2
    fi
fi

fail=0

echo "--- node: unit tests"
node --test tests/*.test.mjs >"$tmp/node.txt" 2>&1 || fail=1
grep -E '^# (tests|pass|fail)' "$tmp/node.txt"
grep -E '^not ok' "$tmp/node.txt" | head -20

echo "--- browser: integration"
# A throwaway profile every time: the page writes to localStorage, so a warm
# one starts from the previous run's drills and fails unrelated checks.
# --no-sandbox / --disable-dev-shm-usage are for unprivileged containers; they
# do not change what the page does.
profile="$tmp/profile"
"$CHROME" --headless --no-sandbox --disable-gpu --disable-dev-shm-usage \
    --disable-crash-reporter --disable-breakpad --no-first-run \
    --window-size=430,932 --user-data-dir="$profile" \
    --virtual-time-budget=20000 --dump-dom \
    "http://127.0.0.1:$PORT/tests/integration.html" >"$tmp/dom.html" 2>/dev/null
title=$(grep -o '<title>[^<]*' "$tmp/dom.html" | head -1)
echo "$title"
grep -E '^FAIL ' "$tmp/dom.html" | head -30
case "$title" in
    *PASS*) ;;
    *) fail=1 ;;
esac

exit "$fail"
