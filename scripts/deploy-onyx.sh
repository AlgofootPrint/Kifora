#!/usr/bin/env sh
# Deploys the goban package and the kifora and kiforahall realms to the Onyx testnet.
# Run inside the toolchain container with your keybase mounted, e.g.:
#   docker run --rm -it -v "$PWD/gno:/work" -v "$HOME/.gnokeys:/keys" kifora-gno:1.8.1 \
#     sh /work/../scripts/deploy-onyx.sh   (or copy the script in)
# Env: KEY (key name), HOME_DIR (keybase dir). The package paths in gnomod.toml
# must use the g1 address of KEY.
set -eu
KEY=${KEY:-kifora-deployer}
HOME_DIR=${HOME_DIR:-/keys}
REMOTE=${REMOTE:-https://rpc.onyx.testnets.gno.land:443}
CHAIN=${CHAIN:-onyx-1}
ROOT=${ROOT:-/work}

addpkg() { dir=$1; path=$(sed -nE 's/^module = "(.*)"/\1/p' "$ROOT/$dir/gnomod.toml")
  echo "==> addpkg $path"
  gnokey maketx addpkg -pkgdir "$ROOT/$dir" -pkgpath "$path" \
    -gas-fee 200000ugnot -gas-wanted 150000000 -max-deposit 30000000ugnot \
    -broadcast -chainid "$CHAIN" -remote "$REMOTE" -home "$HOME_DIR" ${PW_STDIN:+-insecure-password-stdin} "$KEY"
  gnokey query vm/qpkgmeta_json -data "$path" -remote "$REMOTE" | tail -1
}
addpkg p/goban
addpkg r/kifora
addpkg r/kiforahall
