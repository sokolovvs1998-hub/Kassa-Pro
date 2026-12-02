#!/usr/bin/env bash
# Runs only on an isolated CI emulator, never on a personal phone.
set -euo pipefail
cd "$(dirname "$0")/../android"
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
package=ru.kassapro.personal.beta
test_package="$package.test"
runner="$test_package/androidx.test.runner.AndroidJUnitRunner"
# Run the existing full instrumentation suite before the upgrade fixture.
gradle --no-daemon connectedDebugAndroidTest
# Gradle can uninstall both packages when the connected suite finishes.
# A package-manager error still has to fail this test on a dirty emulator.
installed="$(adb shell pm list packages | tr -d '\r')"
for fixture in "$test_package" "$package"; do
  if grep -Fxq "package:$fixture" <<< "$installed"; then
    adb uninstall "$fixture"
  fi
done
# Both builds use the same local CI debug certificate and package.
GITHUB_RUN_NUMBER=1 gradle --no-daemon :app:assembleDebug :app:assembleDebugAndroidTest
adb install app/build/outputs/apk/debug/app-debug.apk
adb install app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
run_phase() {
  local phase="$1" log
  log="$(mktemp)"
  adb shell am instrument -w -r -e class "ru.kassapro.personal.ApkUpgradeTest#$phase" -e upgradePhase "$phase" "$runner" | tee "$log"
  grep -Eq 'OK \([[:space:]]*1 test[s]?\)' "$log"
  # With -r, status 0 marks a completed test; ignored tests return -3.
  grep -Eq '^INSTRUMENTATION_STATUS_CODE: 0[[:space:]]*$' "$log"
  if grep -Eq 'FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed|Tests run: 0|INSTRUMENTATION_STATUS_CODE: -' "$log"; then
    return 1
  fi
  rm -f "$log"
}
run_phase seed
adb shell am force-stop "$package"
GITHUB_RUN_NUMBER=2 gradle --no-daemon :app:assembleDebug
# No uninstall, no pm clear, no reinstall of the test package.
adb install -r app/build/outputs/apk/debug/app-debug.apk
run_phase verify
