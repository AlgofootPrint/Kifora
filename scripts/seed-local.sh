#!/usr/bin/env sh
# Seeds a local gnodev chain with demo games (run after e2e-local.sh, which creates the keys).
set -eu
REMOTE=${REMOTE:-127.0.0.1:26657}; CHAIN=${CHAIN:-dev}
PKG=${PKG:-gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora}
HOME_DIR=${HOME_DIR:-/tmp/kifora-keys}; PW=${PW:-kifora-local-only}
FEE=${FEE:-1000000ugnot}; GAS=${GAS:-60000000}; A=${ALICE_KEY:-alice}
tx() { who=$1; send=$2; fn=$3; shift 3; a=""; for x in "$@"; do if [ -z "$x" ]; then a="$a -args="; else a="$a -args $x"; fi; done
  [ "$send" = 0 ] && s="" || s="-send ${send}ugnot"
  echo "$PW" | gnokey maketx call -pkgpath "$PKG" -func "$fn" $a $s -gas-fee "$FEE" -gas-wanted "$GAS" -broadcast -chainid "$CHAIN" -remote "$REMOTE" -home "$HOME_DIR" -insecure-password-stdin "$who" >/dev/null 2>&1 || echo "  ! $who $fn $*"; }
count() { gnokey query vm/qeval -data "$PKG.MatchCount()" -remote "$REMOTE" | sed -nE 's/.*\(([0-9]+) int\).*/\1/p'; }
play() { id=$1; shift; i=0; for p in "$@"; do if [ $((i % 2)) = 0 ]; then tx "$B" 0 Play "$id" "$p"; else tx "$W" 0 Play "$id" "$p"; fi; i=$((i+1)); done; }

# Live 9x9 game, 1.5 GNOT stake, with a capture in the middle game.
tx "$A" 1500000 Challenge 9 6.5 black "" 1440; ID=$(count); tx bob 1500000 Accept "$ID"
B=$A; W=bob
play "$ID" E5 C5 D3 F3 F4 G4 E3 F2 G5 H5 G6 H6 C4 B4 D5 C6 D6 C3 B3 C2 F7 G3 E2 F5
echo "live 9x9: $ID"

# Live 19x19 friendly.
tx bob 0 Challenge 19 7.5 white "" 4320; ID2=$(count); tx "$A" 0 Accept "$ID2"
B=$A; W=bob
play "$ID2" Q16 D4 Q3 D16 R5 O17 R14 C14 F17 C6
echo "live 19x19: $ID2"

# Open staked challenges waiting in the lobby.
tx bob 5000000 Challenge 13 6.5 random "" 1440
tx "$A" 0 Challenge 9 7.5 white "" 60
echo "open challenges: $(count)"

# Ko demo: white has just captured at D5; black's immediate recapture at E5 is illegal.
tx "$A" 0 Challenge 9 7.5 black "" 1440; ID3=$(count); tx bob 0 Accept "$ID3"
B=$A; W=bob
play "$ID3" C5 F5 D6 E6 D4 E4 E5 D5
echo "ko demo: $ID3 (black to move; try E5)"
