#!/usr/bin/env bash
# Lock-In restore (docs/RELEASE.md, "Restore a backup" and "Move to a new server").
#
#   sudo restore.sh <lockin-backup-....tar.gz> [--incident] [--data <folder>] [--user <name>] [--no-service]
#
# Checks the archive first (security audit LI-SEC-06): one lockin-backup-*/ folder, only plain
# files and folders (no links, devices or special mode bits), no name twice, no database
# side files, at most 200,000 entries and 20 GB unpacked, and a database that passes its
# integrity check. Only then it stops Lock-In, moves the current data folder's contents aside
# to <data>.before-restore-<time> (nothing is deleted), puts the backup in place with private
# modes, gives every file to the lockin user and starts Lock-In again. The data folder's own
# backups/ folder stays where it is.
#
# Sign-ins (security audit LI-SEC-05, Cas 2026-12-02): every console session in the backup is
# removed, so everyone signs in again. Quizzes, nights, teams, settings, display pairings and
# team keys stay. --incident is for after a leak (a password, a laptop, a TV): it also removes
# the host password (set a new one with the setup code), unpairs every display, and drops every
# team's phone key (tonight's teams rejoin with a move code; returning teams join by name).
#
# --no-service skips stopping and starting systemd units and the change of owner, for
# trying a restore into a spare folder as yourself.
set -euo pipefail
umask 077

data=/var/lib/lockin
user=lockin
service=1
incident=0
archive=""

die() { echo "restore: $*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --data) data="${2:?--data needs a folder}"; shift 2 ;;
    --user) user="${2:?--user needs a name}"; shift 2 ;;
    --no-service) service=0; shift ;;
    --incident) incident=1; shift ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    -*) die "unknown option $1" ;;
    *) [ -z "$archive" ] || die "give one backup file"; archive="$1"; shift ;;
  esac
done

[ -n "$archive" ] || die "which backup? Give the path of a lockin-backup-....tar.gz file"
[ -f "$archive" ] || die "no file at $archive"
command -v sqlite3 >/dev/null || die "sqlite3 is not installed (on Debian or Ubuntu: apt-get install sqlite3)"
data="${data%/}"
if [ "$service" = 1 ]; then
  [ "$(id -u)" = 0 ] || die "run this as root (sudo), or pass --no-service"
  id "$user" >/dev/null 2>&1 || die "there is no user $user; run setup.sh first"
fi

# The archive must hold one top-level folder lockin-backup-*/ and nothing outside it.
listing=$(tar -tzf "$archive") || die "$archive is not a readable .tar.gz file"
top="${listing%%$'\n'*}"
top="${top%%/*}"
case "$top" in lockin-backup-*) ;; *) die "$archive does not look like a Lock-In backup" ;; esac
if [ "$(grep -Evc "^$top(/|$)" <<<"$listing" || true)" != 0 ]; then die "$archive has files outside $top/; not restoring it"; fi
if grep -Eq '(^|/)\.\.(/|$)' <<<"$listing"; then die "$archive has '..' in a path; not restoring it"; fi
if grep -Eq '^/' <<<"$listing"; then die "$archive has an absolute path; not restoring it"; fi
# LI-SEC-06: entry types and modes from tar's own long listing (GNU tar: "drwx------ 0/0 0 ...").
# Only "-" (a plain file) and "d" (a folder); no setuid, setgid or sticky bits.
long=$(tar -tvzf "$archive") || die "$archive is not a readable .tar.gz file"
if awk '{ t = substr($1, 1, 1); if (t != "-" && t != "d") bad = 1 } END { exit !bad }' <<<"$long"; then
  die "$archive holds links or special files; a Lock-In backup has only plain files and folders. Not restoring it"
fi
if awk '{ if ($1 ~ /[sStT]/) bad = 1 } END { exit !bad }' <<<"$long"; then die "$archive has files with setuid, setgid or sticky bits; not restoring it"; fi
# shellcheck disable=SC2001  # per line, which ${var//} can't do
if [ -n "$(sed 's:/*$::' <<<"$listing" | sort | uniq -d)" ]; then die "$archive has the same name twice; not restoring it"; fi
if grep -Eq "^$top/lockin\.db-(wal|shm|journal)$" <<<"$listing"; then die "$archive has database side files; a Lock-In backup never does. Not restoring it"; fi
entries=$(wc -l <<<"$listing")
[ "$entries" -le 200000 ] || die "$archive has $entries entries, more than a Lock-In backup can have; not restoring it"
bytes=$(awk '{ n += $3 } END { printf "%.0f", n }' <<<"$long")
[ "$bytes" -le 21474836480 ] || die "$archive would unpack to more than 20 GB; not restoring it"

work=$(mktemp -d "${TMPDIR:-/tmp}/lockin-restore-XXXXXX")
trap 'rm -rf "$work"' EXIT
tar -C "$work" -xzf "$archive" --no-same-owner --no-same-permissions
# The unpacked tree must match the listing's promise: plain files and folders only.
if [ -n "$(find "$work" ! -type f ! -type d -print -quit)" ]; then die "$archive unpacked to something other than files and folders; not restoring it"; fi
# Private modes for everything (the data folder is the lockin user's alone).
find "$work/$top" -type d -exec chmod 700 {} +
find "$work/$top" -type f -exec chmod 600 {} +
[ -f "$work/$top/lockin.db" ] || die "$archive has no lockin.db"
check=$(sqlite3 "$work/$top/lockin.db" "PRAGMA integrity_check;")
[ "$check" = "ok" ] || die "the backup's database failed its integrity check: $check"

# LI-SEC-05: sign-ins from the backup don't come back; --incident also drops the password,
# display pairings and team phone keys. Done on the copy, before anything is stopped or moved.
# A table an older backup doesn't have yet is skipped (Lock-In makes it on start).
has_table() { [ "$(sqlite3 "$work/$top/lockin.db" "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = '$1';")" = 1 ]; }
if has_table host_sessions; then
  sqlite3 "$work/$top/lockin.db" "DELETE FROM host_sessions;" || die "could not remove the backup's console sign-ins"
fi
if [ "$incident" = 1 ]; then
  if has_table teams; then
    sqlite3 "$work/$top/lockin.db" "UPDATE teams SET token_hash = NULL WHERE token_hash IS NOT NULL;" || die "could not drop the backup's team keys"
  fi
  if has_table venue_teams; then
    sqlite3 "$work/$top/lockin.db" "UPDATE venue_teams SET key_hash = NULL;" || die "could not drop the backup's returning-team keys"
  fi
  rm -f "$work/$top/auth.json" "$work/$top/setup-code" "$work/$top/displays.json"
fi

if [ "$service" = 1 ]; then
  systemctl stop lockin-backup.timer lockin.service 2>/dev/null || true
fi

mkdir -p "$data"
aside="$data.before-restore-$(date -u +%Y%m%d-%H%M%S)"
mkdir -m 700 "$aside"
moved=0
for entry in "$data"/* "$data"/.[!.]*; do
  [ -e "$entry" ] || continue
  [ "$(basename "$entry")" = backups ] && continue
  mv "$entry" "$aside/"
  moved=1
done
[ "$moved" = 1 ] || rmdir "$aside"

for entry in "$work/$top"/* "$work/$top"/.[!.]*; do
  [ -e "$entry" ] || continue
  mv "$entry" "$data/"
done
mkdir -p "$data/backups"
chmod 700 "$data" "$data/backups"

if [ "$service" = 1 ]; then
  chown -R "$user:$user" "$data"
  [ -d "$aside" ] && chown -R root:root "$aside"
  systemctl start lockin.service
  systemctl start lockin-backup.timer 2>/dev/null || true
fi

echo "restore: restored $archive into $data"
echo "restore: every console sign-in from the backup was removed: sign in again"
if [ "$incident" = 1 ]; then
  echo "restore: --incident: the host password was removed, every display unpaired and every team's phone key dropped"
  # UI-75: with --no-service the data is the caller's own folder: no sudo -u, no /opt path.
  if [ "$service" = 1 ]; then
    echo "restore: set a new password in the console with the setup code: sudo -u $user /opt/lockin/lockin setup-code --data $data"
  else
    echo "restore: set a new password in the console with the setup code: lockin setup-code --data $data (run it as the user that runs Lock-In)"
  fi
  echo "restore: pair each display again; tonight's teams rejoin with a move code from the console, returning teams join by name"
fi
[ -d "$aside" ] && echo "restore: what was there before is in $aside (delete it once you are happy)"
exit 0
