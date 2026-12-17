#!/usr/bin/env bash
# Scans a logcat capture for crashes of the MyKavo app and prints the log
# around each one. Exit 1 when anything was found, 0 when clean.
#
#   e2e/scan-logcat.sh <logcat-full.txt> [package]
#
# Counted as a crash:
#   - a Java/Kotlin FATAL EXCEPTION whose "Process:" line is the app
#   - a native "Fatal signal" in the app's process (or its JS/UI threads)
#   - an ANR in the app
#   - React Native JS errors: JavascriptException, Unhandled JS Exception,
#     TypeError, ReferenceError, Invariant Violation (only from the React
#     Native log tags, so a web page's console in Chrome does not count)
set -uo pipefail

LOG="${1:?usage: scan-logcat.sh <logcat file> [package]}"
PKG="${2:-app.mykavo.mobile}"
if [ ! -s "$LOG" ]; then
  echo "::warning::logcat capture $LOG is empty"
  exit 0
fi

found=0
report() {
  # $1 = line number, $2 = title
  local line=$1 title=$2
  local from=$(( line > 40 ? line - 40 : 1 ))
  local to=$(( line + 80 ))
  found=1
  echo "::error::${title} (logcat line ${line})"
  echo "================ ${title} @ line ${line} ================"
  sed -n "${from},${to}p" "$LOG"
  echo "================ end ================"
}

# Java/Kotlin fatal exceptions in the app's process.
while IFS=: read -r n _; do
  if sed -n "$((n + 1)),$((n + 3))p" "$LOG" | grep -q "Process: ${PKG}"; then
    report "$n" "FATAL EXCEPTION in ${PKG}"
  fi
done < <(grep -n "FATAL EXCEPTION" "$LOG" || true)

# Native crashes: the libc line names the process; tombstone headers follow.
while IFS=: read -r n _; do
  report "$n" "Native crash (Fatal signal) in ${PKG}"
done < <(grep -nE "Fatal signal .*(${PKG:0:10}|mqt_|hermes)" "$LOG" || true)
# Any other native crash is printed as a warning (system apps do crash on emulators).
grep -nE "Fatal signal" "$LOG" | grep -vE "(${PKG:0:10}|mqt_|hermes)" | sed 's/^/::warning::other process: /' || true

while IFS=: read -r n _; do
  report "$n" "ANR in ${PKG}"
done < <(grep -nE "ANR in ${PKG}" "$LOG" || true)

# JS errors, from React Native's own tags only.
while IFS=: read -r n _; do
  report "$n" "JavaScript error"
done < <(grep -nE "(ReactNativeJS|ReactNative|AndroidRuntime|unknown:React|ReactHost)[[:space:]]*:.*(JavascriptException|Unhandled JS Exception|TypeError|ReferenceError|Invariant Violation)" "$LOG" | head -20 || true)

if [ "$found" -eq 0 ]; then
  echo "logcat: no crash of ${PKG} found."
fi
exit "$found"
