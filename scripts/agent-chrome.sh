#!/bin/bash
# The main agent's browser (27 Dec 2026). The engine starts it itself, not agent-users.sh, so it gets the same browser as the
# other agents here: the engine runs this instead of its own Chrome (AGENT_BROWSER_EXECUTABLE_PATH in ~/.hermes/.env), and so
# does "Open a browser" in the app (server.mjs). With "default" in ~/.aqeelos-agent-chrome it is regular Google Chrome.
# On the agent's own profile it listens on one fixed port, like every other agent's browser. The engine asks for port 0, which
# makes Chrome tell every website that a program drives it, also while a person signs in; the engine then looks for the port in
# DevToolsActivePort, which Chrome only writes for port 0, so it is written here.
H=${AQEELOS_HOME:-$(getent passwd "$(id -u)" | cut -d: -f6)}
P=$H/.hermes/bot-desktop/browser-profile PORT=${AQ_MAIN_CDP:-9599}
say(){ echo "agent-chrome: $*" >&2; exit 1; }
own=0; for a; do [ "$a" = "--user-data-dir=$P" ] && own=1; done
if grep -qxF default "$H/.aqeelos-agent-chrome" 2>/dev/null; then
  bin=${AQ_REGULAR:-/opt/google/chrome/chrome}
  [ -x "$bin" ] || say "regular Chrome is not installed yet (a rebuilt box installs it in a few minutes)"
  # a profile cannot go back to an older Chrome: a copy is made first, then the mark
  [ "$own" = 0 ] || [ -e "$P/.aq-regular" ] || say "copy $P to $P.before-regular first, then make the file $P/.aq-regular"
else
  bin=$(ls -d "$H"/.hermes/tools/chromium-*/chrome-linux64/chrome 2>/dev/null | sort | tail -1)
  bin=${bin:-$(command -v chromium)}; [ -n "$bin" ] || say "no browser found"
  [ "$own" = 0 ] || [ ! -e "$P/.aq-regular" ] || say "regular Chrome used this profile: put $P.before-regular back first"
fi
[ "$own" = 1 ] || exec "$bin" "$@"
args=(); for a; do case "$a" in --remote-debugging-port=*|--remote-debugging-address=*) ;; *) args+=("$a") ;; esac; done
# only when this very process (exec keeps its number) holds the profile: a second start only opens a window in the running one
( for _ in $(seq 150); do
    sleep 0.2; [[ "$(readlink "$P/SingletonLock")" == *-$$ ]] || continue
    ws=$(curl -s --max-time 2 "http://127.0.0.1:$PORT/json/version" | sed -n 's#.*"webSocketDebuggerUrl": *"ws://[^/]*\(/[^"]*\)".*#\1#p')
    [ -n "$ws" ] && { printf '%s\n%s' "$PORT" "$ws" > "$P/DevToolsActivePort"; exit; }
  done ) >/dev/null 2>&1 </dev/null &
exec "$bin" --remote-debugging-address=127.0.0.1 --remote-debugging-port="$PORT" "${args[@]}"
