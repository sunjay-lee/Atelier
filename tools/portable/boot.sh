(
set -eu
umask 077
search=$PATH
PATH=/usr/bin:/bin
unset NODE_OPTIONS NODE_PATH TAR_OPTIONS GZIP
h=%%SHA256%%
url=%%URL%%
d=${XDG_CACHE_HOME:-${HOME:-}/.cache}/atelier/%%VERSION%%
case "$d" in /*) ;; *) d=/dev/null/unavailable;; esac
if ! mkdir -p "$d" 2>/dev/null || ! w=$(mktemp -d "$d/new.XXXXXXXX" 2>/dev/null); then
  d=/tmp/atelier-$(id -u)-%%VERSION%%
  mkdir -p "$d"
  [ ! -L "$d" ] && [ "$(stat -c %u:%a "$d")" = "$(id -u):700" ] || exit 1
  w=$(mktemp -d "$d/new.XXXXXXXX")
fi
[ ! -L "$d" ] && [ "$(stat -c %u:%a "$d")" = "$(id -u):700" ] || exit 1
trap 'rm -rf -- "$w"' EXIT
a=$d/$h.tar.gz
source=cache
if [ ! -e "$a" ]; then
  [ "${ATELIER_OFFLINE:-0}" != 1 ] || { echo 'Atelier offline: runtime cache missing' >&2; exit 1; }
  source=download
  curl -q -fsS --proto =https --max-time 90 --max-filesize 12000000 --retry 2 -o "$w/data" -- "$url"
  [ "$(sha256sum <"$w/data" | cut -d' ' -f1)" = "$h" ] || { echo "Atelier download SHA256 mismatch" >&2; exit 1; }
  mv -f "$w/data" "$a"
fi
[ -f "$a" ] && [ ! -L "$a" ] && [ "$(sha256sum <"$a" | cut -d' ' -f1)" = "$h" ] || { echo "Atelier cache SHA256 mismatch: $a" >&2; exit 1; }
tar -xzf "$a" -C "$w"
selection=$(PATH="$search" /bin/sh "$w/ensure-node.sh" "$d")
"${selection#*:}" "$w/start.cjs" "$h" "$source" "${selection%%:*}"
)
