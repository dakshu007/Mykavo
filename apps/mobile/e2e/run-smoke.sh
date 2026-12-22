#!/usr/bin/env bash
# The Android smoke run, executed inside reactivecircus/android-emulator-runner
# by .github/workflows/android-smoke.yml once the emulator has booted and the
# mock API (e2e/mock-server.mjs) is listening on the host.
#
#   e2e/run-smoke.sh <path/to/app-release.apk> <output dir>
#
# Drives the app with Maestro flows (e2e/flows/*.yaml) plus raw adb input for
# what Maestro cannot express (a held press that sweeps across the tab bar,
# system dark mode, deep links). Checks the app process is alive after every
# step, captures logcat throughout, and exits non-zero when the app died,
# logged a crash, sent a crash report, or a flow failed.
set -uo pipefail

APK="${1:?apk path}"
OUT="${2:?output dir}"
PKG=app.mykavo.mobile
E2E="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT/screens" "$OUT/maestro"
OUT="$(cd "$OUT" && pwd)"
export PATH="$PATH:$HOME/.maestro/bin"

FAIL=0
SUMMARY="$OUT/summary.txt"
: > "$SUMMARY"
note() { echo "$*" | tee -a "$SUMMARY"; }
fail() {
  FAIL=1
  echo "::error::$*"
  echo "FAIL: $*" >> "$SUMMARY"
}

shot() { adb exec-out screencap -p > "$OUT/screens/$1.png" 2>/dev/null || true; }
app_pid() { adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true; }

LAST_PID=""
# After a step: the app must still be running. A new pid without a deliberate
# relaunch means it died and came back.
check_alive() {
  local label=$1 expect_same=${2:-no}
  local pid
  pid="$(app_pid)"
  if [ -z "$pid" ]; then
    fail "App process not running after: ${label}"
    shot "dead-after-${label}"
  elif [ "$expect_same" = "yes" ] && [ -n "$LAST_PID" ] && [ "$pid" != "$LAST_PID" ]; then
    fail "App process restarted during: ${label} (pid ${LAST_PID} -> ${pid})"
  fi
  note "[${label}] pid=${pid:-none}"
  LAST_PID="$pid"
}

MAESTRO_ENV=()
run_flow() {
  local name=$1
  echo "::group::maestro ${name}"
  (
    cd "$OUT/screens" &&
      maestro test "$E2E/flows/${name}.yaml" \
        "${MAESTRO_ENV[@]}" \
        --format junit --output "$OUT/maestro/${name}.xml" \
        --debug-output "$OUT/maestro/${name}"
  )
  local rc=$?
  echo "::endgroup::"
  if [ $rc -ne 0 ]; then
    fail "Maestro flow ${name} failed (exit ${rc}); see maestro/${name} and screens/after-${name}.png"
    # What was on screen, in the job log (artifacts are not always reachable).
    echo "--- on screen after ${name} failed (text | content-desc) ---"
    if adb shell uiautomator dump /sdcard/fail.xml >/dev/null 2>&1; then
      adb shell cat /sdcard/fail.xml | tr '>' '\n' | grep -oE '(text|content-desc)="[^"]+"' | head -80
    fi
    echo "--- end ---"
  else
    note "flow ${name}: passed"
  fi
  shot "after-${name}"
  check_alive "${name}"
}

# ---------------------------------------------------------------- set up
adb wait-for-device
adb shell settings put global window_animation_scale 1 || true
adb shell settings put global transition_animation_scale 1 || true
adb shell settings put global animator_duration_scale 1 || true
# A slow emulator freezes its own launcher now and then, and the system's
# "isn't responding" dialog then covers the app. Dialogs only: crashes and
# ANRs of the app are still found in logcat below.
adb shell settings put global hide_error_dialogs 1 || true
adb logcat -G 16M >/dev/null 2>&1 || true
adb logcat -b all -c || true
adb logcat -b all -v threadtime > "$OUT/logcat-full.txt" 2>&1 &
LOGCAT_PID=$!

note "device: $(adb shell getprop ro.product.model | tr -d '\r'), API $(adb shell getprop ro.build.version.sdk | tr -d '\r')"
if ! adb install -r -g "$APK"; then
  fail "APK install failed"
fi
DENSITY="$(adb shell wm density | tr -d '\r' | awk -F': ' '/density/{v=$2} END{print v}')"
SIZE="$(adb shell wm size | tr -d '\r' | awk -F': ' '/size/{v=$2} END{print v}')"
WIDTH="${SIZE%x*}"
HEIGHT="${SIZE#*x}"
note "screen ${WIDTH}x${HEIGHT} @ ${DENSITY}dpi"

# --------------------------------------------------------------- sign in
run_flow 01-login

# Where the bar's tabs are, from the live layout.
TAB_ASK="" TAB_HOME="" TAB_CHANGES="" TAB_WEBSITES="" BAR_Y="" PILL_LEFT="" PILL_RIGHT=""
for attempt in 1 2 3 4 5 6; do
  if adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 &&
    adb shell cat /sdcard/ui.xml > "$OUT/ui-home.xml" 2>/dev/null &&
    node "$E2E/bar-points.mjs" "$DENSITY" "$WIDTH" < "$OUT/ui-home.xml" > "$OUT/bar-points.env"; then
    # shellcheck disable=SC1091
    . "$OUT/bar-points.env"
    break
  fi
  sleep 3
done
if [ -z "$BAR_Y" ]; then
  # Fallback: geometry with a 48dp navigation bar.
  note "bar-points: falling back to computed geometry"
  scale=$(awk "BEGIN{print ${DENSITY}/160}")
  BAR_Y=$(awk "BEGIN{printf \"%d\", ${HEIGHT} - (48+12+32)*${scale}}")
  avail=$(awk "BEGIN{w=${WIDTH}/${scale}-16*2-64-10; if(w>420)w=420; print w}")
  PILL_LEFT=$(awk "BEGIN{printf \"%d\", (${WIDTH} - (${avail}+10+64)*${scale})/2}")
  PILL_RIGHT=$(awk "BEGIN{printf \"%d\", ${PILL_LEFT} + ${avail}*${scale}}")
  item=$(awk "BEGIN{print (${avail}-12)/4*${scale}}")
  pt() { awk "BEGIN{printf \"%d,%d\", ${PILL_LEFT} + 6*${scale} + ($1+0.5)*${item}, ${BAR_Y}}"; }
  TAB_HOME=$(pt 0) TAB_ASK=$(pt 1) TAB_CHANGES=$(pt 2) TAB_WEBSITES=$(pt 3)
fi
note "bar: y=${BAR_Y} ask=${TAB_ASK} home=${TAB_HOME} changes=${TAB_CHANGES} websites=${TAB_WEBSITES}"
MAESTRO_ENV=(-e "TAB_ASK=${TAB_ASK}" -e "TAB_HOME=${TAB_HOME}" -e "TAB_CHANGES=${TAB_CHANGES}" -e "TAB_WEBSITES=${TAB_WEBSITES}")
x_of() { echo "${1%,*}"; }
AX=$(x_of "$TAB_ASK") HX=$(x_of "$TAB_HOME") CX=$(x_of "$TAB_CHANGES") WX=$(x_of "$TAB_WEBSITES")
LAST_PID="$(app_pid)"

# ------------------------------------------------------ the floating bar
echo "::group::tab bar: taps, holds and sweeps"
for x in "$AX" "$HX" "$CX" "$WX" "$HX"; do
  adb shell input tap "$x" "$BAR_Y"
  sleep 1.5
done
shot "bar-taps"
# Rapid taps across every tab, faster than the page transition.
for x in "$WX" "$AX" "$CX" "$HX" "$WX" "$AX" "$HX"; do
  adb shell input tap "$x" "$BAR_Y"
  sleep 0.15
done
sleep 2
check_alive "bar rapid taps" yes

# Press and hold, then sweep across every tab and lift (activateAfterLongPress 170ms).
sweep() {
  local from=$1 to=$2 y=${3:-$BAR_Y} endy=${4:-$BAR_Y}
  local steps=8 cmd="input motionevent DOWN ${from} ${y}; sleep 0.45"
  for i in $(seq 1 $steps); do
    local x=$(( from + (to - from) * i / steps ))
    local yy=$(( y + (endy - y) * i / steps ))
    cmd="${cmd}; input motionevent MOVE ${x} ${yy}"
  done
  cmd="${cmd}; sleep 0.2; input motionevent UP $(( to )) ${endy}"
  adb shell "$cmd"
}
sweep "$HX" "$WX"; sleep 1.5; shot "sweep-home-to-websites"
sweep "$WX" "$AX"; sleep 1.5; shot "sweep-websites-to-ask"
sweep "$AX" "$CX"; sleep 1.5
sweep "$CX" "$HX"; sleep 1.5
# Sweep off the bar upwards and lift: cancels.
sweep "$HX" "$WX" "$BAR_Y" $(( BAR_Y - 600 )); sleep 1.5
# Off the left and right ends.
sweep "$CX" 5; sleep 1.5
sweep "$AX" $(( WIDTH - 5 )); sleep 1.5
# A slow drag with no hold first (the pan may fail; the tap must not misfire).
adb shell input swipe "$AX" "$BAR_Y" "$WX" "$BAR_Y" 1500; sleep 1.5
# A hold with no movement (long press) on each tab.
for x in "$AX" "$HX"; do adb shell input swipe "$x" "$BAR_Y" "$x" "$BAR_Y" 900; sleep 1.2; done
shot "after-sweeps"
check_alive "bar sweeps" yes
# Page swipes on a tab screen (fling left/right between tabs).
adb shell input tap "$HX" "$BAR_Y"; sleep 1.5
MID=$(( HEIGHT / 2 ))
adb shell input swipe $(( WIDTH * 8 / 10 )) "$MID" $(( WIDTH * 2 / 10 )) "$MID" 120; sleep 1.5
adb shell input swipe $(( WIDTH * 8 / 10 )) "$MID" $(( WIDTH * 2 / 10 )) "$MID" 120; sleep 1.5
adb shell input swipe $(( WIDTH * 2 / 10 )) "$MID" $(( WIDTH * 8 / 10 )) "$MID" 120; sleep 1.5
adb shell input swipe $(( WIDTH * 2 / 10 )) "$MID" $(( WIDTH * 8 / 10 )) "$MID" 120; sleep 1.5
adb shell input swipe $(( WIDTH * 2 / 10 )) "$MID" $(( WIDTH * 8 / 10 )) "$MID" 120; sleep 1.5
# A right swipe on Home, the first tab, opens the menu: Back closes it.
adb shell input keyevent KEYCODE_BACK; sleep 1.5
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 2
# Scroll Home down and up.
adb shell input tap "$HX" "$BAR_Y"; sleep 1.5
adb shell input swipe $(( WIDTH / 2 )) $(( HEIGHT * 7 / 10 )) $(( WIDTH / 2 )) $(( HEIGHT * 3 / 10 )) 300; sleep 1
adb shell input swipe $(( WIDTH / 2 )) $(( HEIGHT * 3 / 10 )) $(( WIDTH / 2 )) $(( HEIGHT * 7 / 10 )) 300; sleep 1
# A swipe that lands on Ask can end on a starter there, which opens the
# keyboard and so hides the bar. Close it and go home, as the flows expect.
if adb shell dumpsys input_method | grep -q "mInputShown=true"; then
  note "page swipes opened the keyboard; closing it"
  adb shell input keyevent KEYCODE_BACK; sleep 1.5
  adb shell input tap "$HX" "$BAR_Y"; sleep 1.5
fi
check_alive "page swipes" yes
echo "::endgroup::"

# ------------------------------------------------------------ the screens
run_flow 02-menu
run_flow 03-browse
run_flow 04-ask

# Hold and sweep while on Ask (the composer and bar share the bottom edge).
adb shell input tap "$AX" "$BAR_Y"; sleep 2
sweep "$AX" "$WX"; sleep 1.5
sweep "$WX" "$AX"; sleep 1.5
check_alive "sweep from ask"

# ------------------------------------------------------- system changes
echo "::group::system dark mode, rotation, font scale, background"
LAST_PID="$(app_pid)"
adb shell cmd uimode night yes; sleep 3; shot "system-dark"
adb shell input tap "$HX" "$BAR_Y"; sleep 2
adb shell input tap "$AX" "$BAR_Y"; sleep 2; shot "system-dark-ask"
adb shell cmd uimode night no; sleep 3
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1; sleep 3; shot "rotated"
adb shell settings put system user_rotation 0; sleep 3
adb shell settings put system font_scale 1.3; sleep 4; shot "font-scale"
adb shell settings put system font_scale 1.0; sleep 4
adb shell input keyevent KEYCODE_HOME; sleep 3
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 4
adb shell input keyevent KEYCODE_APP_SWITCH; sleep 2
adb shell input keyevent KEYCODE_BACK; sleep 2
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 4
shot "after-system"
check_alive "system changes"
echo "::endgroup::"

# ------------------------------------------------------------ deep links
echo "::group::deep links"
adb shell am start -W -a android.intent.action.VIEW -d "mykavo://ask?q=Why%20is%20pricing%20noindex" "$PKG" >/dev/null; sleep 4; shot "link-ask-q"
adb shell am start -W -a android.intent.action.VIEW -d "mykavo://change/chg_404" "$PKG" >/dev/null; sleep 4; shot "link-change"
adb shell am start -W -a android.intent.action.VIEW -d "mykavo://website/web_bloom" "$PKG" >/dev/null; sleep 4
adb shell am start -W -a android.intent.action.VIEW -d "mykavo://scan/scan_web_acme_1" "$PKG" >/dev/null; sleep 4
adb shell am start -W -a android.intent.action.VIEW -d "mykavo://no-such-screen" "$PKG" >/dev/null; sleep 3
for _ in 1 2 3 4 5 6; do adb shell input keyevent KEYCODE_BACK; sleep 0.8; done
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 4
check_alive "deep links"
echo "::endgroup::"

# Background the app before the cold relaunch: force-stopping it while it is
# in front looks exactly like a native crash to the app's foreground marker
# (src/lib/crash-guard.ts), which would then send a crash report.
adb shell input keyevent KEYCODE_HOME; sleep 3
run_flow 05-relaunch

# No internet: a cold start opens the saved screens, not the sign-in page.
adb shell input keyevent KEYCODE_HOME; sleep 3
adb shell cmd connectivity airplane-mode enable; sleep 3
adb shell am force-stop "$PKG"
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
OFFLINE=""
for _ in $(seq 1 12); do
  sleep 5
  adb shell uiautomator dump /sdcard/offline.xml >/dev/null 2>&1 || continue
  UI="$(adb shell cat /sdcard/offline.xml)"
  if grep -q 'content-desc="Open the menu"' <<<"$UI"; then OFFLINE=app; break; fi
  if grep -q 'Welcome back' <<<"$UI"; then OFFLINE=login; break; fi
done
shot "offline-start"
if [ "$OFFLINE" = app ]; then note "offline start: opened the saved app"; else fail "offline start showed: ${OFFLINE:-nothing recognisable}"; fi
adb shell cmd connectivity airplane-mode disable; sleep 8
check_alive "offline start"

# Idle a moment so late timers (polls, flushes) run, then a final check.
sleep 10
shot "final"
check_alive "final idle" yes

# ------------------------------------------------------------- results
kill "$LOGCAT_PID" 2>/dev/null || true
sleep 1
adb logcat -d -v threadtime 'AndroidRuntime:E' 'ReactNativeJS:V' 'ReactNative:V' 'libc:F' 'DEBUG:V' '*:F' > "$OUT/logcat-filtered.txt" 2>&1 || true
adb exec-out run-as "$PKG" true >/dev/null 2>&1 || true
adb shell ls /data/tombstones > "$OUT/tombstones.txt" 2>&1 || true

echo "::group::logcat scan"
if ! bash "$E2E/scan-logcat.sh" "$OUT/logcat-full.txt" "$PKG"; then
  fail "logcat shows a crash of ${PKG} (see the sections above and logcat-full.txt)"
fi
echo "::endgroup::"

# Coverage: which app paths the run actually reached, from the mock's log.
MOCK_LOG="$OUT/mock-server.log"
if [ -s "$MOCK_LOG" ]; then
  note ""
  note "==== coverage (requests the app made) ===="
  for probe in \
    "POST /api/auth/sign-in/email" "GET /api/mobile/overview" "GET /api/mobile/websites/" \
    "GET /api/mobile/changes/" "GET /api/mobile/scans" "GET /api/mobile/admin/pulse" \
    "GET /api/mobile/tracking/" "POST /api/websites/web_new/discover" \
    "POST /api/ask/chat" "POST /api/ask/continue" "replaceLastTurn" "GET /api/ask/connections" \
    "/apply" "/merge" "GET /api/ask/proposals/" "GET /api/ask/conversations/"; do
    n=$(grep -cF -- "$probe" "$MOCK_LOG" || true)
    if [ "${n:-0}" -gt 0 ]; then note "  reached  ${probe} (${n})"; else note "  MISSED   ${probe}"; echo "::warning::smoke run never reached: ${probe}"; fi
  done
fi

note ""
note "==== smoke summary ===="
cat "$SUMMARY"
exit "$FAIL"
