#!/usr/bin/env sh
# End-to-end smoke test against a local gnodev node.
# Plays a staked 9x9 game between two keys and prints gas used per tx.
# Usage (inside the toolchain container):  sh scripts/e2e-local.sh
set -eu
REMOTE=${REMOTE:-127.0.0.1:26657}
CHAIN=${CHAIN:-dev}
PKG=${PKG:-gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora}
HOME_DIR=${HOME_DIR:-/tmp/kifora-keys}
PW=${PW:-kifora-local-only}
FEE=${FEE:-1000000ugnot}      # flat fee; on Onyx use e.g. 60000ugnot (1ugnot per 1000 gas)
GAS=${GAS:-50000000}
A=${ALICE_KEY:-alice}          # set ALICE_KEY to an existing funded key to skip the gnodev test account
STAKE=${STAKE:-1000000}
# gnodev's well-known, pre-funded development account (public test mnemonic).
TEST1_MNEMONIC="source bonus chronic canvas draft south burst lottery vacant surface solve popular case indicate oppose farm nothing bullet exhibit title speed wink action roast"

mkdir -p "$HOME_DIR"
key() { gnokey list -home "$HOME_DIR" 2>/dev/null | grep -q " $1 " ; }
if [ "$A" = alice ] && ! key alice; then printf '%s\n%s\n%s\n' "$TEST1_MNEMONIC" "$PW" "$PW" | gnokey add alice -recover -home "$HOME_DIR" -insecure-password-stdin >/dev/null; fi
if ! key bob; then printf '%s\n%s\n' "$PW" "$PW" | gnokey add bob -home "$HOME_DIR" -insecure-password-stdin >/dev/null; fi
ADDR() { gnokey list -home "$HOME_DIR" | grep " $1 " | sed -E 's/.*addr: (g1[a-z0-9]+).*/\1/'; }
ALICE=$(ADDR "$A"); BOB=$(ADDR bob)
echo "alice=$ALICE bob=$BOB"

tx() { # who, gnokey args...
  who=$1; shift
  out=$(echo "$PW" | gnokey maketx "$@" -gas-fee "$FEE" -gas-wanted "$GAS" -broadcast -chainid "$CHAIN" -remote "$REMOTE" -home "$HOME_DIR" -insecure-password-stdin "$who" 2>&1) || { echo "$out"; return 1; }
  echo "$out" | grep -E "GAS USED|^\(" | tr '\n' ' '; echo
}
call() { who=$1; fn=$2; shift 2; set -- "$@"; args=""; for a in "$@"; do args="$args -args $a"; done; printf '%-6s %-12s %-24s ' "$who" "$fn" "$*"; tx "$who" call -pkgpath "$PKG" -func "$fn" $args; }

printf 'fund bob  '; tx "$A" send -to "$BOB" -send ${BOB_FUND:-50000000}ugnot

# Alice opens a 9x9, 1 GNOT stake, plays black.
printf 'alice  Challenge    9 7.5 black "" 60       '
echo "$PW" | gnokey maketx call -pkgpath "$PKG" -func Challenge -args 9 -args 7.5 -args black -args "" -args 60 -send ${STAKE}ugnot \
  -gas-fee "$FEE" -gas-wanted "$GAS" -broadcast -chainid "$CHAIN" -remote "$REMOTE" -home "$HOME_DIR" -insecure-password-stdin "$A" 2>&1 | grep -E "GAS USED|^\(" | tr '\n' ' '; echo
ID=$(gnokey query vm/qeval -data "$PKG.MatchCount()" -remote "$REMOTE" | sed -nE 's/.*\(([0-9]+) int\).*/\1/p')
echo "match id: $ID"
printf 'bob    Accept       %-24s ' "$ID"
echo "$PW" | gnokey maketx call -pkgpath "$PKG" -func Accept -args "$ID" -send ${STAKE}ugnot \
  -gas-fee "$FEE" -gas-wanted "$GAS" -broadcast -chainid "$CHAIN" -remote "$REMOTE" -home "$HOME_DIR" -insecure-password-stdin bob 2>&1 | grep -E "GAS USED|^\(" | tr '\n' ' '; echo

# A short game: black wall on D, white wall on F, then both pass.
for r in 9 8 7 6 5 4 3 2 1; do call "$A" Play "$ID" "D$r"; call bob Play "$ID" "F$r"; done
# Illegal move must be rejected by the realm:
printf 'alice  Play (occupied D5)               '; call "$A" Play "$ID" D5 2>&1 | grep -o "point is occupied" || true
call "$A" Pass "$ID"; call bob Pass "$ID"
call "$A" AcceptScore "$ID"; call bob AcceptScore "$ID"
gnokey query vm/qrender -data "$PKG:api/game/$ID" -remote "$REMOTE" | grep -oE '"status":"[a-z]+"|"result":"[^"]*"|"payout":[0-9]+'
