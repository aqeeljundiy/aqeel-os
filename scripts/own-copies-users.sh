#!/bin/bash
# Real Linux users (24 Dec 2026): an agent's user opens the copy of a picture sent to that agent, and nobody else's.
# The users and their folders are made by the real root script (scripts/agent-users.sh); the copy is put there the way the
# engine does it (tar, unpacked as the agent's user), with the mode engine/patches/2026-12-24-own-copies.patch gives it ($1).
# Needs root on a throwaway Linux machine (GitHub's test runner, a container): it makes users and removes them again. It
# refuses on a machine that has agents. scripts/own-copies-patch.test.mjs runs it.
set -u
MODE=${1:?mode of the copy, from the patch}; [[ "$MODE" =~ ^[0-7]{3,4}$ ]] || exit 2
[ "$EUID" = 0 ] || { echo "needs root"; exit 2; }
getent passwd | grep -q '^ag-' && { echo "this machine has agents: not here"; exit 2; }
command -v setfacl >/dev/null || { apt-get update -qq && apt-get install -y -qq acl; } >/dev/null 2>&1; command -v setfacl >/dev/null || { echo "no setfacl"; exit 2; }
HERE=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d /tmp/aq-users.XXXXXX) || exit 2; chmod 755 "$T"
O=aqtest-owner
trap 'for u in ag-one ag-two $O; do userdel "$u" 2>/dev/null; groupdel "$u" 2>/dev/null; done; rm -rf "$T"' EXIT
groupadd $O && useradd -M -d "$T/box" -s /bin/bash -g $O $O || exit 2
install -d -o $O -g $O -m 750 "$T/box" "$T/box/workspaces"
export AQEELOS_USER=$O AQEELOS_HOME=$T/box AQ_AGENT_USERS_LIB=1 AQ_HANDOVER=$T/hand
. "$HERE/agent-users.sh" || exit 2
fails=0; n=0
yes(){ local w=$1; shift; n=$((n+1)); "$@" >/dev/null 2>&1 </dev/null || { fails=$((fails+1)); echo "FAIL: $w"; }; }
no(){ local w=$1; shift; n=$((n+1)); "$@" >/dev/null 2>&1 </dev/null && { fails=$((fails+1)); echo "FAIL: $w"; }; return 0; }

printf 'one\ntwo\n' | own_put "$REQ"
lock_home; for a in one two; do [ "$(make_user "$a")" = "ag-$a" ] || { echo "the root script made no user for $a"; exit 2; }; done; lock_home

# one picture as the engine keeps it, and its copy; prints the copy's path
KEPT=cache/documents/native-inputs
picture(){
  local a=$1 bytes=$2 sha src ws="$HOMEC/workspaces/$1"
  sha=$(printf '%s' "$bytes" | sha256sum | cut -d' ' -f1); src=$HOMEC/.hermes/profiles/$a/$KEPT/$sha
  as_user $O sh -c 'umask 077; mkdir -p "$1" && printf "%s" "$2" > "$1/img.png"' sh "$src" "$bytes" || return 1
  as_user $O sh -c 'd=$(mktemp -d) && mkdir -p "$d/$2" && cp "$1/img.png" "$d/$2/" && chmod "$3" "$d/$2/img.png" && tar -chf - -C "$d" .; rm -rf "$d"' sh "$src" "$KEPT/$sha" "$MODE" \
    | as_user "ag-$a" sh -c 'mkdir -p "$1/.hermes/$2" && tar xf - --no-overwrite-dir -C "$1/.hermes"' sh "$ws" "$KEPT/$sha" || return 1
  echo "$ws/.hermes/$KEPT/$sha/img.png"
}
one=$(picture one "sent to one") && two=$(picture two "sent to two") || { echo "could not put the pictures in place"; exit 2; }
kept(){ echo "$HOMEC/.hermes/profiles/$1/$KEPT/$(basename "$(dirname "$2")")/img.png"; }

# the two ways a check could be blind: a path that is not there, and a user that can open nothing
yes "the copies and the originals are there" test -s "$one" -a -s "$two" -a -s "$(kept one "$one")" -a -s "$(kept two "$two")"
echo open > "$T/open"; for u in ag-one ag-two nobody; do yes "$u can open an open file" as_user $u cat "$T/open"; done

for p in "one two $one $two" "two one $two $one"; do read -r a b mine theirs <<< "$p"
  yes "agent $a opens its own picture" as_user "ag-$a" cat "$mine"
  yes "agent $a gets the bytes that were sent" as_user "ag-$a" sh -c '[ "$(cat "$1")" = "$2" ]' sh "$mine" "sent to $a"
  no  "agent $a opens the picture of agent $b" as_user "ag-$a" cat "$theirs"
  no  "agent $a lists the pictures of agent $b" as_user "ag-$a" ls "$HOMEC/workspaces/$b/.hermes/$KEPT"
  for x in one two; do no "agent $a opens an original of $x" as_user "ag-$a" cat "$(kept $x "$([ $x = one ] && echo "$one" || echo "$two")")"; done
  no  "agent $a looks into the engine's folder" as_user "ag-$a" ls "$HOMEC/.hermes"
  no  "agent $a writes into its copy" as_user "ag-$a" sh -c 'echo x >> "$1"' sh "$mine"
  no  "another user of the machine opens the picture of agent $a" as_user nobody cat "$mine"
  yes "agent $a makes a new picture from it" as_user "ag-$a" sh -c 'cp "$1" "$2/crop.png"' sh "$mine" "$HOMEC/workspaces/$a"
  yes "the engine can send what agent $a made" as_user $O cat "$HOMEC/workspaces/$a/crop.png"
  no  "the new picture of agent $a is open to others" as_user nobody cat "$HOMEC/workspaces/$a/crop.png"
done
# a picture that comes in later needs no step of the root script, and a next pass of it changes nothing
late=$(picture one "sent later"); yes "a later picture opens at once" as_user ag-one cat "$late"; no "a later picture opens for the other agent" as_user ag-two cat "$late"
lock_home; make_user one >/dev/null; yes "still open to its agent after the next pass" as_user ag-one cat "$late"; no "still closed to the other agent" as_user ag-two cat "$late"
echo "$n checks, $fails failed"; [ "$fails" = 0 ]
