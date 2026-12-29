# Android development

The app is built on Windows and tried on a phone. The part for macOS below it does the same with an emulator.

## On Windows

Needs JDK 17 (Temurin) and an Android SDK with `platforms;android-37.0`, `build-tools;36.0.0`,
`build-tools;37.0.0`, `cmake;3.22.1`, `ndk;27.1.12297006` and `platform-tools`. Without that NDK, Gradle stops with
"NDK not configured" before it compiles anything. Install a part, once its licence is accepted by the person whose
computer it is, with `sdkmanager --sdk_root=<the SDK> "ndk;27.1.12297006"`.

In Git Bash, from `mobile/`:

```sh
export JAVA_HOME='C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot'
export ANDROID_HOME='H:\AndroidSDK\SDK'
export GRADLE_USER_HOME="$(cygpath -w "$PWD/.gradle/home")"
export TMP="$(cygpath -w "$LOCALAPPDATA/Temp")" TEMP="$(cygpath -w "$LOCALAPPDATA/Temp")"
export CI=1 EXPO_NO_TELEMETRY=1 NODE_ENV=production CMAKE_BUILD_PARALLEL_LEVEL=4
npx expo prebuild --platform android --no-install
(
  cd android &&
  ./gradlew --no-daemon --max-workers=4 -Pandroid.builder.sdkDownload=false \
    -Pexpo.android.cmakeObjectPathMax=0 -PreactNativeArchitectures=arm64-v8a :app:assembleRelease
)
```

The app is then `android/app/build/outputs/apk/release/app-release.apk`. `sdkDownload=false` keeps Gradle from
installing parts of the SDK by itself. `cmakeObjectPathMax=0` has CMake shorten the names of what it compiles: the
ninja that comes with CMake 3.22.1 takes none over 260 characters, and Expo tells CMake not to mind. `prebuild` is
needed again only when `app.json`, a plugin or a native dependency changed.

**Code colours.** `react-native-enriched-markdown` fetches the grammars it colours code with as it is installed, and in
Git Bash that fails without a word: its `tar` takes `C:` for another computer. Gradle then stops and says the grammars
are missing. Fetch them after each `npm install` or `npm ci`, with `TMP` and `TEMP` as above:

```sh
INIT_CWD="$(cygpath -w "$PWD")" PATH="/c/Windows/System32:$PATH" "$(command -v node)" \
  node_modules/react-native-enriched-markdown/postinstall.mjs
```

## Prerequisites on macOS

Use an Apple Silicon Mac with Node.js, npm and Python 3.8 or later. Keep
the Android tools in `$HOME/Library/Developer/FilamentMobile` (`$FM`) and
leave Unity untouched.

- Unpack Temurin JDK 17.0.21.1 for macOS arm64 so the JDK home is
  `$FM/jdk17/Contents/Home`.
- Unpack Android SDK Command-Line Tools for Mac (17093898) so `bin` and `lib`
  sit directly under `$FM/sdk/cmdline-tools/latest`.

React Native compiles against API 37 and targets API 36. The Expo template
uses the Gradle 9.4.1 wrapper.

## Private shell

Use a full checkout with the repository root dependencies installed.
In **each terminal**, start in `mobile/`, run `sh` and apply this block.
Keep the settings local to these shells.

```sh
FM="$HOME/Library/Developer/FilamentMobile"
export JAVA_HOME="$FM/jdk17/Contents/Home"
export ANDROID_HOME="$FM/sdk"
export ANDROID_SDK_ROOT="$FM/sdk"
export ANDROID_USER_HOME="$FM/user"
export ANDROID_EMULATOR_HOME="$FM/user"
export ANDROID_AVD_HOME="$FM/avd"
export GRADLE_USER_HOME="$FM/gradle"
unset ANDROID_SDK_HOME ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS
export ANDROID_ADB_SERVER_PORT=5047
export ADB_MDNS_AUTO_CONNECT=0
export ANDROID_SERIAL=emulator-5576
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
```

## Prepare the SDK

In terminal 1, check for `arm64`, Java 17 and tool paths under `$FM`.

```sh
mkdir -p "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME" "$GRADLE_USER_HOME"
uname -m
command -v java
command -v javac
command -v android
java -version
javac -version
```

Install both Build Tools versions. React Native uses 37.0.0 and Expo's
`:expo:compileDebugJavaWithJavac` also needs 36.0.0. The loop installs one
stable package per call. Review `android-sdk-license` and accept it only
with authorization.

```sh
for pkg in \
  'platform-tools' \
  'platforms;android-37.0' \
  'build-tools;36.0.0' \
  'build-tools;37.0.0' \
  'cmake;3.22.1' \
  'ndk;27.1.12297006' \
  'emulator' \
  'system-images;android-37.0;default;arm64-v8a'
do
  android --no-metrics --sdk="$ANDROID_HOME" sdk install "$pkg" || break
done
```

Confirm that these tools resolve under `$ANDROID_HOME` before using them.

```sh
command -v adb
command -v emulator
command -v avdmanager
```

Check versions and look for a usable macOS hypervisor.

```sh
adb version
emulator -version
emulator -accel-check
```

Create the Pixel 6 virtual device once. Skip this if `FilamentDev37` exists.

```sh
avdmanager create avd --name FilamentDev37 --device pixel_6 \
  --package 'system-images;android-37.0;default;arm64-v8a'
```

## Build a standalone ARM64 APK without a device

From a fresh checkout, use the private shell above with the SDK tools installed.
This path needs neither an emulator nor a connected phone. The generated
development signing profile is only for internal testing. Keep the existing
signing material on the build machine for in-place updates. Compare the APK
signer with the previous APK before installation. An update with a different
signer fails, and removing the old app would erase its saved pairings.

```sh
npm ci &&
  CI=1 EXPO_NO_TELEMETRY=1 ./node_modules/.bin/expo prebuild --platform android --no-install &&
(
  cd android || exit 1
  export CMAKE_BUILD_PARALLEL_LEVEL=1 NODE_ENV=production
  ./gradlew --no-daemon --no-parallel --max-workers=1 \
    -PreactNativeArchitectures=arm64-v8a :app:assembleRelease
)
```

Use `--offline` with Gradle once the dependencies are present. Check
`android/app/build/outputs/apk/release/app-release.apk` with the installed
build tools. Verify the v2 signature and alignment with
`apksigner verify --verbose` and `zipalign -c -P 16 4`. Inspect the merged
manifest for the development application ID, disabled backup, no
`SYSTEM_ALERT_WINDOW` permission, no debug flag and the `fontScale` bit
in the activity configuration. Check the bundled JS and native libraries
before handing a build to a tester.

## Build the debug APK

In terminal 1, build the app before starting the emulator. Run from `mobile/` and stop on any error. The subshell
runs Gradle in `android/` and leaves you in `mobile/`.

```sh
npm ci &&
  CI=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 ./node_modules/.bin/expo prebuild --platform android --no-install &&
(
  cd android || exit 1
  export CMAKE_BUILD_PARALLEL_LEVEL=1
  NODE_ENV=development ./gradlew :app:assembleDebug \
    --max-workers=1 --no-parallel --no-daemon --console=plain \
    -PreactNativeArchitectures=arm64-v8a -Pandroid.builder.sdkDownload=false
)
```

## Start the private session

In terminal 1, briefly bind all four TCP ports on loopback. The sockets
close as soon as the check finishes. If it fails, stop here and leave
existing services running.

```sh
python3 - <<'PY'
import socket
from contextlib import ExitStack

with ExitStack() as sockets:
    for port in (5047, 5576, 5577, 8081):
        sock = sockets.enter_context(socket.socket(socket.AF_INET, socket.SOCK_STREAM))
        try:
            sock.bind(("127.0.0.1", port))
        except OSError as error:
            raise SystemExit(f"Cannot bind port {port} on loopback ({error})")
PY
```

Open terminals 2 and 3 in `mobile/` with the private shell settings above.
Start these commands in order and leave each running in the foreground.

**Terminal 2** starts a private ADB server. Keep `ADB_MDNS_AUTO_CONNECT=0`
set before starting it so paired phones on Wi-Fi do not connect automatically.
Always target the emulator by serial.

```sh
adb -P 5047 --one-device emulator-5576 server nodaemon
```

**Terminal 3** starts the headless emulator on ports 5576 and 5577.

```sh
emulator -avd FilamentDev37 -port 5576 -no-window -no-audio -no-snapshot \
  -no-boot-anim -no-metrics -gpu software -memory 2048 -cores 2 \
  -camera-back none -camera-front none
```

Return to terminal 1 in `mobile/`. Keep these functions in that shell for
the install and cleanup.

```sh
filament_adb() {
  adb -P 5047 -s emulator-5576 "$@"
}

filament_avd_ready() {
  [ "$(filament_adb shell getprop ro.boot.qemu.avd_name)" = FilamentDev37 ] &&
    [ "$(filament_adb shell getprop ro.product.cpu.abi)" = arm64-v8a ] &&
    [ "$(filament_adb shell getprop sys.boot_completed)" = 1 ]
}
```

An install requires the exact AVD name, ARM64 ABI and completed boot.
If the emulator is still booting, wait and retry.

## Clean up

In terminal 1, stop the emulator you started in terminal 3.

```sh
filament_avd_ready && filament_adb emu kill
```

Then press Ctrl-C in terminal 2 to stop this session's ADB server. Use `exit` to leave each
private shell.
