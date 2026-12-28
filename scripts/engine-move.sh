#!/bin/bash
# Runs ON THE BOX: moves the engine to ONE named version, or back (27 Dec 2026).
# Why: the engine's own update (System › Health › Update) only ever goes to the newest release. On 27 Dec that is v1.1.1, which 22
# of our engine changes do not fit yet, while v0.23.3 fits and is what P&P runs. This does what engine-updates.mjs rollback() does
# (stop, check out, prepare the packages, put our changes on, start), for a version we name, and guards the three things that made
# Elkiya's try of 21 Nov fail (AU-47, AU-48): a temporary engine or a watch started one in the middle, the old WhatsApp bridge kept
# its port, and the old dashboard lived on. It also waits longer than the 10 minutes the update allows.
#   bash scripts/engine-move.sh check v0.23.3   changes nothing: does every aqeelOS change fit, is nothing at work
#   bash scripts/engine-move.sh go v0.23.3      moves; goes back by itself when the engine does not come up whole
#   bash scripts/engine-move.sh back            back to the version before the last move
#   bash scripts/engine-move.sh pack            on the test copy: keeps all this version needs in ~/engine-packs, to bring to the box
# Never run it without the owner's yes: the agents are away while it runs.
# Env (the test copy): MOVE_START (what starts the engine, default ~/services.sh), MOVE_CHANNELS=0 (do not wait for channels),
# MOVE_WAIT (seconds to wait for the engine, default 1500).
set -o pipefail
export PATH=$HOME/.local/bin:$PATH
REPO=$(cd "$(dirname "$0")/.." && pwd); H=$HOME/.hermes; E=$H/hermes-agent
DATA=${UI_DATA_DIR:-$HOME/apps/hermes-ui-data}; REC=$DATA/engine-move; HOLD=$DATA/restart-hold.json; CRON=$H/aqeelos-hold-cron
START=${MOVE_START:-$HOME/services.sh}; WAIT=${MOVE_WAIT:-1500}
say(){ echo "$(date -u +%H:%M:%S) $*"; }
die(){ say "✗ $*"; exit 1; }
# one value of the gateway's own state file: pid, state, version, or its connected channels
gw(){ python3 -I - "$H/gateway_state.json" "$1" <<'P' 2>/dev/null
import json,sys
try: s=json.load(open(sys.argv[1]))
except Exception: s={}
k=sys.argv[2]
if k=='channels': print('\n'.join(sorted(n for n,v in (s.get('platforms') or {}).items() if (v or {}).get('state')=='connected')))
elif k=='active': print(s.get('active_agents',''))
else: print(s.get({'pid':'pid','state':'gateway_state','version':'code_version'}[k]) or '')
P
}
# (a finished process nobody collected yet still answers kill -0)
alive(){ [ -n "$1" ] && kill -0 "$1" 2>/dev/null && ! grep -q "^State:.Z" "/proc/$1/status" 2>/dev/null; }
dash(){ curl -s -m 8 http://127.0.0.1:9119/api/status | python3 -I -c 'import json,sys;print(json.load(sys.stdin).get("active_agents",0))' 2>/dev/null; }
# how many agents are at work, from the running engine itself. The number in its state file (the dashboard shows the same one) is only
# written again when a chat turn starts or ends: on 28 Dec it said 2 for minutes after the last schedule was done, and a move waits at
# most 30 minutes. It can be too low the same way, while a schedule runs.
asked(){ local p py sp; p=$(gw pid); alive "$p" || return 1; py=$(tr '\0' '\n' < "/proc/$p/cmdline" | head -1)
 sp=$(grep -oE '/[^ ]*/venv/lib/python3[^/]*/site-packages' "/proc/$p/maps" | sort | uniq -c | sort -rn | awk 'NR==1{print $2}'); [ -n "$sp" ] || return 1
 HERMES_HOME=$H timeout 20 "$py" -B - "$H" "$sp" <<'P' 2>/dev/null
import sys
from pathlib import Path
sys.path[:0]=[sys.argv[1]+'/hermes-agent',sys.argv[2]]
from gateway.control_socket import query_gateway_control
print(int(query_gateway_control(Path(sys.argv[1]),'active-work')['active_agents']))
P
}
active(){ local n; n=$(asked) || n=$(dash); echo "${n:-$(gw active)}"; }   # (a dashboard that is away must not hold up a move, least of all the way back)
# every engine process of this user, by what it is: gateway, dashboard (the shell around them loads no engine code)
procs(){ local p c; for p in /proc/[0-9]*; do [ -O "$p" ] || continue; c=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null) || continue
 case "$c" in *"$1"*) case "$c" in "bash -c"*|"tmux "*|*engine-move.sh*) ;; *) grep -q "$H/" "$p/maps" 2>/dev/null && echo "${p#/proc/}" ;; esac ;; esac; done; }

# What a version needs besides its code: its tools, its Python packages, pm's own runtime, the parts in PARTS (WhatsApp's packages, the
# dashboard's and the terminal's built pages: a dashboard without them builds them at its first start, minutes and downloads), and the
# three records that say which of them are in use. ~/engine-packs/<version> holds a full set (outside the backup; linked, so it takes no extra
# disk), so nothing is downloaded while the agents are away, in either direction. On 27 Dec one of GitHub's four download addresses
# did not answer from Elkiya's server and the package step hung on it, and without a network the way back could not be made at all:
# the records only name the version in use. The set of a new version is made on a test copy (`pack`) and brought to the box first.
# Nothing is deleted here: what gets replaced is moved to ~/engine-packs/replaced/<time>.
PACKS=$HOME/engine-packs; I=installs/$(printf %s "$(readlink -f "$E")" | sha256sum | cut -c1-16)
PARTS="hermes-agent/scripts/whatsapp-bridge/node_modules hermes-agent/hermes_cli/web_dist hermes-agent/ui-tui/dist"
RECORDS="tools/facts.json $I/facts.json $I/pm-runtime/selected.json"
used(){ python3 -I - "$H" "$I" <<'P'
import json,os,sys
h,i=sys.argv[1:]; r=lambda f:json.load(open(os.path.join(h,f)))
print('\n'.join('tools/'+v['entry'] for v in r('tools/facts.json')['packages'].values() if 'entry' in v))
print(os.path.relpath(os.path.dirname(r(i+'/facts.json')['packages']['venv']['environment']),h))
print(i+'/pm-runtime/'+r(i+'/pm-runtime/selected.json')['generation'])
P
}
aside(){ [ -e "$1" ] || return 0; local d=$PACKS/replaced/$(date -u +%Y%m%dT%H%M%S.%N); mkdir -p "$d" && mv "$1" "$d/"; }
keep(){ local d=$PACKS/$1 n=$PACKS/$1.new f l; l=$(used) && [ -n "$l" ] || { say "✗ could not read what $1 uses"; return 1; }
 aside "$n" && mkdir -p "$n/$I/pm-runtime" "$n/tools" || return 1
 for f in $l; do mkdir -p "$(dirname "$n/$f")" && cp -al "$H/$f" "$n/$f" || { say "✗ could not keep $f"; return 1; }; done
 for f in $PARTS; do [ -d "$H/$f" ] || continue; mkdir -p "$(dirname "$n/$f")" && cp -a "$H/$f" "$n/$f" || return 1; done
 for f in $RECORDS; do cp -p "$H/$f" "$n/$f" || return 1; done
 touch "$n/whole" && aside "$d" && mv "$n" "$d" && say "what $1 needs is kept in $d"; }
unpack(){ local d=$PACKS/$1 f; [ -f "$d/whole" ] || { say "no set kept for $1: its packages are fetched now"; return 0; }
 for f in $(cd "$d" && ls -d tools/*/ "$I"/environments/*/ "$I"/pm-runtime/generations/*/); do f=${f%/}; [ -e "$H/$f" ] && continue
  mkdir -p "$(dirname "$H/$f")" && cp -al "$d/$f" "$H/$f" || return 1; done
 for f in $PARTS; do [ -d "$d/$f" ] || continue; aside "$H/$f" && mkdir -p "$(dirname "$H/$f")" && cp -a "$d/$f" "$H/$f" || return 1; done
 # tools: this version's rows over what is there (another program's tool stays known)
 python3 -I - "$H/tools/facts.json" "$d/tools/facts.json" <<'P' || return 1
import json,os,sys
a,b=(json.load(open(f)) for f in sys.argv[1:]); a['packages'].update(b['packages']); t=sys.argv[1]+'.tmp'
with open(os.open(t,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600),'w') as f: json.dump(a,f,indent=1)
os.replace(t,sys.argv[1])
P
 for f in "$I/facts.json" "$I/pm-runtime/selected.json"; do mkdir -p "$(dirname "$H/$f")" && cp -p "$d/$f" "$H/$f.tmp" && mv "$H/$f.tmp" "$H/$f" || return 1; done; }

fits(){ say "do all aqeelOS changes fit $1?"; ENGINE_SIM_TARGET=$1 nice bash "$REPO/scripts/engine-sim.sh" "$REPO"; }

check(){ git -C "$E" rev-parse --verify -q "$1^{commit}" >/dev/null || git -C "$E" fetch --tags --quiet origin
 git -C "$E" rev-parse --verify -q "$1^{commit}" >/dev/null || die "$1 is not a version of the engine"
 say "now $(git -C "$E" describe --tags --always), gateway $(gw state) $(gw version), channels: $(gw channels | tr '\n' ' ')"
 [ -f "$PACKS/$1/whole" ] || die "$1 is not prepared: there is no $PACKS/$1 (OPERATIONS.md, \"Moving the engine to one version\")"
 fits "$1" || die "not moved"
 # a hand edit on the live engine that no patch carries would be lost by the move
 nice bash "$REPO/scripts/engine-sim.sh" "$REPO" || die "the live engine has changes no patch carries; put them in engine/patches first"
 [ "$(df --output=avail -k "$H" | tail -1)" -gt 8000000 ] || die "less than 8 GB free"
 say "agents at work: $(active)"; }

# while the engine is away nothing else may start one: automatic restarts wait (restart-hold.json), no schedule starts (the engine
# honours that file for 15 minutes, so it is touched), and a placeholder keeps ~/services.sh from starting a half-made engine
OLDHOLD=; KEEP=
hold(){ mkdir -p "$DATA"; if [ -f "$HOLD" ]; then OLDHOLD=$(mktemp); cp -p "$HOLD" "$OLDHOLD"; fi
 printf '{"until":%s,"why":"the engine moves to another version"}' $(( ($(date +%s)+5400)*1000 )) > "$HOLD.tmp" && mv "$HOLD.tmp" "$HOLD"
 ( while :; do printf '{"why":"the engine moves to another version"}' > "$CRON"; sleep 120; done ) & KEEP=$!; trap unhold EXIT; }
unhold(){ [ -n "$KEEP" ] && kill "$KEEP" 2>/dev/null; KEEP=; rm -f "$CRON"
 if [ -n "$OLDHOLD" ]; then mv "$OLDHOLD" "$HOLD"; else rm -f "$HOLD"; fi; OLDHOLD=; trap - EXIT; }

calm(){ local n=0 i; say "waiting until no agent is at work"
 for i in $(seq 1 180); do if [ "$(active)" = 0 ]; then n=$((n+1)); [ $n -ge 2 ] && return 0; else n=0; fi; sleep 10; done; return 1; }

stop(){ local p i left; p=$(gw pid); say "stopping the engine (pid ${p:-none})"
 hermes -p default gateway stop --yes >/dev/null 2>&1
 for i in $(seq 1 300); do alive "$p" || break; sleep 1; done
 alive "$p" && { say "✗ the engine did not stop in 5 minutes"; return 1; }
 tmux kill-session -t '=gateway' 2>/dev/null; tmux new-session -d -s gateway 'echo the engine is being moved; sleep 5400' 2>/dev/null
 sweep gateway bridge; say "stopped"; }

# what may be left over: a temporary engine a command started (gateway), a dashboard outside its window, and the WhatsApp bridge, which
# outlives the engine and keeps port 3000 with the old code
sweep(){ local i k left; for i in 1 2 3; do left=; for k in "$@"; do case $k in
   gateway) left="$left $(procs ' gateway run')" ;; dashboard) left="$left $(procs ' dashboard ')" ;;
   bridge) left="$left $(pgrep -u "$(id -u)" -f "$E/scripts/whatsapp-bridge/bridge.js")" ;; esac; done
  left=$(echo $left); [ -z "$left" ] && return 0; say "closing what is left of $*: $left"
  if [ $i = 3 ]; then kill -9 $left 2>/dev/null; else kill $left 2>/dev/null; fi; sleep 8; done; }

# files our changes made for the version we leave (tests, helper modules) stay after a checkout, and the next version may not have
# them: v0.23.3 does six of our changes itself. Every deploy's engine check would then fail on them. The patch steps make again
# what this version needs.
leftovers(){ node --input-type=module -e '
import {readdirSync,readFileSync,existsSync,rmSync} from "node:fs";import path from "node:path";import {execFileSync} from "node:child_process";
const [repo,engine]=process.argv.slice(1);const {newFiles}=await import("file://"+repo+"/scripts/engine-patch-layers.mjs");const D=path.join(repo,"engine","patches"),s=new Set();
const walk=d=>{for(const f of existsSync(d)?readdirSync(d,{withFileTypes:true}):[]){const p=path.join(d,f.name);if(f.isDirectory())walk(p);else if(f.name.endsWith(".patch"))for(const x of newFiles(readFileSync(p,"utf8")))s.add(x)}};walk(D);
let n=0;for(const f of s){const p=path.join(engine,f);if(!existsSync(p))continue;try{execFileSync("git",["-C",engine,"ls-files","--error-unmatch","--",f],{stdio:"ignore"})}catch{rmSync(p);n++}}
console.log(n)' "$REPO" "$E" | { read -r n; say "${n:-0} file(s) of our changes for the other version cleared"; }; }

put(){ local v=$1 out rc; say "checking out $2"
 git -C "$E" checkout -q -- . && git -C "$E" checkout -q --detach "$v" || { say "✗ could not check out $2"; return 1; }
 leftovers; unpack "$2" || { say "✗ could not put back what $2 needs"; return 1; }
 say "checking its packages"; out=$(timeout 900 hermes pm install 2>&1 </dev/null); rc=$?; [ $rc = 0 ] || { say "✗ pm install failed:"; printf '%s\n' "$out" | tail -5; return 1; }
 say "putting aqeelOS's changes on"; out=$(node "$REPO/scripts/apply-skill-patches.mjs" 2>&1); rc=$?
 if printf '%s\n' "$out" | grep '^MISFIT '; then say "✗ some changes did not go on"; return 1; fi
 { [ $rc = 0 ] || [ $rc = 3 ]; } || { say "✗ the patch steps failed:"; printf '%s\n' "$out" | tail -5; return 1; }
 say "$(printf '%s\n' "$out" | grep -oE '[0-9]+ change\(s\)' | tail -1) in place"; }

# up = the version we asked for runs, every channel that was connected is again, the schedules tick, and the dashboard answers (aqeelOS
# asks it for everything; the practice of 27 Dec ended "fine" with a dashboard that could not build its pages)
start(){ local want=${1#v} t0=$(date +%s) stamp miss='the engine itself' p; stamp=$(date '+%Y-%m-%d %H:%M:%S')
 # the dashboard stays until here: aqeelOS starts a missing one again within minutes, and that one would load a half-made engine
 tmux kill-session -t '=dashboard' 2>/dev/null; sweep dashboard gateway; tmux kill-session -t '=gateway' 2>/dev/null; say "starting the engine"; bash -c "$START" >/dev/null 2>&1
 while [ $(( $(date +%s)-t0 )) -lt "$WAIT" ]; do sleep 5; p=$(gw pid)
  [ "$(gw state)" = running ] && alive "$p" && [ "$(gw version)" = "$want" ] || continue
  miss=; [ "${MOVE_CHANNELS:-1}" = 0 ] || miss=$(comm -23 "$R/channels" <(gw channels))
  [ -z "$miss" ] || continue
  awk -v s="$stamp" 'substr($0,1,19)>=s' "$H/logs/gateway.log" | grep -q 'Cron scheduler will tick' || { miss='the schedules'; continue; }
  [ -n "$(dash)" ] || { miss='the dashboard'; continue; }
  say "✓ up after $(( $(date +%s)-t0 )) s: $(gw version), channels: $(gw channels | tr '\n' ' ')"; return 0
 done
 say "✗ not whole after $WAIT s: state $(gw state), version $(gw version), missing: $(echo $miss)"; return 1; }

go(){ local to=$1 from; from=$(git -C "$E" rev-parse HEAD); [ "$(git -C "$E" rev-parse "$to^{commit}")" != "$from" ] || die "the engine is on $to already"
 R=$REC/$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$R" && chmod 700 "$REC" "$R" || die "could not write $R"
 echo "$from" > "$R/from"; git -C "$E" describe --tags --abbrev=0 "$from" > "$R/from-tag"; echo "$to" > "$R/to"; gw channels > "$R/channels"
 keep "$(cat "$R/from-tag")" || die "nothing was changed"
 hold; calm || die "agents were at work for 30 minutes; nothing was changed"
 # every agent's settings and schedules as they are now (the newer engine may rewrite them)
 (cd "$H" && umask 077 && tar -czf "$R/settings.tgz" $(ls -d config.yaml .env cron/jobs.json profiles/*/config.yaml profiles/*/.env profiles/*/cron/jobs.json 2>/dev/null))
 stop || { bash -c "$START" >/dev/null 2>&1; die "nothing was changed"; }
 if put "$to" "$to" && start "$to"; then echo ok > "$R/result"; unhold; say "✓ the engine is on $to"; return 0; fi
 say "going back to $(cat "$R/from-tag")"; echo back > "$R/result"; stop; put "$from" "$(cat "$R/from-tag")" && start "$(cat "$R/from-tag")" || die "GOING BACK FAILED: run ~/services.sh and look at $H/logs/gateway.log"
 unhold; say "the engine is back on $(cat "$R/from-tag")"; return 1; }

back(){ local last; last=$(ls -d "$REC"/*/ 2>/dev/null | tail -1); [ -n "$last" ] && [ -f "$last/from" ] || die "no earlier move is recorded"
 local v; v=$(cat "$last/from-tag"); [ "$(git -C "$E" rev-parse HEAD)" != "$(cat "$last/from")" ] || die "the engine is on $v already"
 go "$v"; }

case "$1" in
 check) [ -n "$2" ] || die "which version?"; check "$2"; say "✓ ready to move to $2" ;;
 go) [ -n "$2" ] || die "which version?"; check "$2"; go "$2" ;;
 back) back ;;
 pack) keep "$(git -C "$E" describe --tags --abbrev=0)" ;;
 *) sed -n '2,15p' "$0"; exit 2 ;;
esac
