#!/bin/bash
# Runs on the server, as root, once a minute (boilergames-release.timer): installs the newest
# release if it isn't the one running, once no Room is open.
#
# The server fetches; nothing logs in to it. CI publishes each tested build as a GitHub Release whose
# RELEASE file holds its commit id. GitHub's "latest release" address always points at the newest, so
# one small download says whether there is anything to do.
#
# Installing a release restarts the site, and Rooms live only in the site's memory: a restart ends
# every game being played. So a new release waits. Each minute this asks the site how many Rooms are
# open (an address only this machine can reach: server/src/open-rooms.ts) and installs only when the
# answer is none. The wait has an end, 10:00 UTC (5 or 6 in the morning at Purdue): a Screen left
# open in a tab overnight keeps its Room open for ever, and must not hold updates back for ever.
#
# A release that failed to install is remembered and not tried again every minute. To retry it, to
# go back to an older one, or to install one at once whatever is open, run
# boilergames-install-release with its id: that script never waits.
set -euo pipefail

# Where everything is. The BOILERGAMES_ settings exist for the test (server/src/release-wait.test.ts),
# which stands a fake GitHub, a fake site, a fake installer and a fake clock in their place. On the
# server none is set: systemd starts this with none of them.
REPO=${BOILERGAMES_REPO:-https://github.com/alpingold/launchpad-project}
ROOT=${BOILERGAMES_ROOT:-/opt/boilergames}
SITE=${BOILERGAMES_SITE:-http://127.0.0.1:3000}
INSTALL=${BOILERGAMES_INSTALL:-/usr/local/bin/boilergames-install-release}
# The time now, in seconds since 1970.
now=${BOILERGAMES_NOW:-$(date +%s)}

# The time of day, in UTC, at which a waiting release is installed whatever is open. Early morning
# at Purdue (5:00 in winter, 6:00 in summer), when a Room still open is almost surely a forgotten tab.
INSTALL_ANYWAY_AT=10:00
# Holds the time the wait began, while a release is waiting for Rooms to close. No file: none is.
WAITING=$ROOT/waiting-since

latest=$(curl -fsSL --max-time 20 "$REPO/releases/latest/download/RELEASE" 2>/dev/null | tr -d '[:space:]') || exit 0
[[ $latest =~ ^[0-9a-f]{40}$ ]] || exit 0

running=$(cat "$ROOT/current/RELEASE" 2>/dev/null || true)
if [ "$latest" = "$running" ]; then
  # Nothing is waiting (any more: the owner may have installed it by hand).
  rm -f "$WAITING"
  exit 0
fi
[ -e "$ROOT/failed/$latest" ] && exit 0

# How many Rooms the site says are open. Only a clear answer above 0 holds a release back. A site
# that doesn't answer at all is down, so it has no Rooms to protect, and a new release may be what
# brings it back. A running release from before this question existed answers 404; it is replaced
# at once, as releases were then.
open=0
answer=$(curl -fs --max-time 5 "$SITE/internal/open-rooms" 2>/dev/null || true)
if [[ $answer =~ ^\{\"open\":([0-9]{1,6})\}$ ]]; then open=$((10#${BASH_REMATCH[1]})); fi

if [ "$open" -gt 0 ]; then
  since=$(cat "$WAITING" 2>/dev/null || true)
  if ! [[ $since =~ ^[0-9]+$ ]]; then
    # The wait begins now. Said once, not every minute, so the log shows why nothing was installed.
    since=$now
    echo "$since" > "$WAITING"
    echo "new release $latest waits: $open Rooms open. It is installed when none is, or at $INSTALL_ANYWAY_AT UTC"
  fi
  # The wait ends at the first 10:00 UTC after it began: that day's if it began before 10:00, the
  # next day's otherwise. A newer release that arrives meanwhile takes over the same wait, so
  # something new is never held back for more than a day.
  ends=$(date -u -d "$(date -u -d "@$since" +%F) $INSTALL_ANYWAY_AT" +%s)
  [ "$ends" -gt "$since" ] || ends=$((ends + 86400))
  [ "$now" -ge "$ends" ] || exit 0
  echo "it is past $INSTALL_ANYWAY_AT UTC: installing with $open Rooms still open"
fi
rm -f "$WAITING"

echo "new release $latest (running: ${running:-none})"
if ! "$INSTALL" "$latest"; then
  mkdir -p "$ROOT/failed"
  date -u +%FT%TZ > "$ROOT/failed/$latest"
  exit 1
fi
