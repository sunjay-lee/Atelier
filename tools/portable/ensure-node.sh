#!/bin/sh
# Print one absolute path. No system installation or persistent PATH changes.
set -efu
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$#" -eq 1 ] || fail 'Expected one absolute cache directory.'
case "$1" in /*) ;; *) fail 'Expected an absolute cache directory.' ;; esac
search=${PATH-}
PATH=/usr/bin:/bin
unset NODE_OPTIONS NODE_PATH TAR_OPTIONS GZIP CDPATH
cwd=$(pwd -P)
# Never look up node relative to the work folder, even through a PATH symlink.
saved_ifs=$IFS
IFS=:
for dir in $search; do
  IFS=$saved_ifs
  case "$dir" in /*) ;; *) continue ;; esac
  [ -x "$dir/node" ] && [ -f "$dir/node" ] || continue
  node=$(readlink -f -- "$dir/node") || continue
  case "$node" in "$cwd"/*|*/node_modules/*) continue ;; esac
  case "$node" in /usr/*|/opt/*|/nix/store/*|/snap/*|"${HOME:-/nonexistent}"/.nvm/*|"${HOME:-/nonexistent}"/.local/*) ;; *) continue ;; esac
  if "$node" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>18||a===18&&b>=18?0:1)' </dev/null >/dev/null 2>&1; then
    printf '%s\n' "$node"
    exit 0
  fi
done
IFS=$saved_ifs

# Archive hashes from https://nodejs.org/dist/v22.24.0/SHASUMS256.txt.
# The second digest is the single executable extracted from that verified archive.
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    arch=x64
    archive_hash=041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463
    binary_hash=72e21d4997cdf1d1b4046a02d2d8556a5efae6d1d734d077674bc6b1e83a117e ;;
  Linux-aarch64|Linux-arm64)
    arch=arm64
    archive_hash=c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85
    binary_hash=1c6d564647e74cc38562d7d7b163a7bd81261a67a2adbe2b535129f0b560a7a4 ;;
  *) fail 'Install Node.js >=18.18 for this platform.' ;;
esac
base=node-v22.24.0-linux-$arch
cache=${1%/}
[ -d "$cache" ] && [ ! -L "$cache" ] && [ "$(stat -c %u -- "$cache")" = "$(id -u)" ] ||
  fail 'Expected a user-owned cache directory, not a symlink.'
mode=$(stat -c %a -- "$cache")
[ "$((0$mode & 0022))" -eq 0 ] || fail 'Cache must not be writable by other users.'
cache=$(cd -P "$cache" && pwd -P)
target=$cache/$base
digest() {
  value=$(sha256sum < "$1") || return 1
  [ "${value%% *}" = "$2" ]
}
if [ ! -e "$target" ] && [ ! -L "$target" ]; then
  [ "${ATELIER_OFFLINE:-0}" != 1 ] || fail 'Atelier offline: no verified Node available.'
  stage=$(mktemp -d "$cache/.node.XXXXXXXX")
  trap 'rm -f -- "$stage/node" "$stage/archive"; rmdir -- "$stage"' EXIT
  trap 'exit 1' HUP INT TERM
  printf 'Fetching verified portable Node.js 22.24.0 (%s)...\n' "$arch" >&2
  curl -q -fsS --proto '=https' --max-time 180 --max-filesize 90000000 \
    -o "$stage/archive" "https://nodejs.org/dist/v22.24.0/$base.tar.gz"
  digest "$stage/archive" "$archive_hash" || fail 'Node.js archive checksum mismatch.'
  tar -xOzf "$stage/archive" "$base/bin/node" > "$stage/node"
  digest "$stage/node" "$binary_hash" || fail 'Node.js executable checksum mismatch.'
  chmod 700 "$stage/node"
  # Atomic creation without overwriting a concurrent install. Verify the winner.
  ln -T -- "$stage/node" "$target" 2>/dev/null || [ -e "$target" ] || fail 'Cannot publish Node.js.'
fi
[ ! -L "$target" ] && [ -f "$target" ] && [ -x "$target" ] &&
  [ "$(stat -c '%u:%a' -- "$target")" = "$(id -u):700" ] &&
  digest "$target" "$binary_hash" || fail 'Unsafe or modified cached Node.js. Check the private cache.'
[ "$("$target" --version)" = v22.24.0 ] || fail 'Portable Node.js is incompatible with this host.'
printf '%s\n' "$target"
