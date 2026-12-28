# iOS development setup

Select the full Xcode installation under **Xcode → Settings → Locations → Command Line Tools**.
From the repository root, check the active toolchain and available simulators.

```bash
uname -m
xcode-select -p
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
xcrun --sdk iphonesimulator --show-sdk-version
xcrun simctl list devices available
node -p 'process.version + " " + process.arch'
ruby -v
command -v pod
pod --version
```

The reference Mac uses Apple silicon (`arm64`), Xcode 27.3 (27C47) and the 27.3 device and simulator SDKs.
An available destination is `-destination 'platform=iOS Simulator,name=iPhone 17,OS=27.2'`.
Choose a device and runtime from your own list. The runtime version can differ from the SDK version.

The repository requires Node.js 22.13 or newer. The reference shell runs Node.js 26.13.0 (`arm64`),
Ruby 3.3.0 and CocoaPods 1.16.2. If `command -v pod` points to an rbenv shim, run `rbenv version` and
`rbenv which pod` to check which Ruby and CocoaPods executable the shell selected.

## Compile for iPhone without signing

This checks a Release build for physical hardware without starting a simulator,
choosing a development team or installing anything. Start in a fresh checkout
with the shared desktop modules in `src/ui`. Keep the native project and
dependencies local to that checkout.

```bash
cd mobile
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true
npm ci --no-audit --no-fund
./node_modules/.bin/expo prebuild --platform ios --no-install
(cd ios && pod install --no-repo-update)
derived=$(mktemp -d)
export NODE_BINARY="$(command -v node)" NODE_ENV=production RCT_NO_LAUNCH_PACKAGER=1
export EXTRA_PACKAGER_ARGS="--max-workers 1"
xcodebuild -workspace ios/FilamentDev.xcworkspace -scheme FilamentDev \
  -configuration Release -destination "generic/platform=iOS" \
  -derivedDataPath "$derived" -jobs 2 -disableAutomaticPackageResolution \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= \
  COMPILER_INDEX_STORE_ENABLE=NO SWIFT_COMPILATION_MODE=singlefile build
app="$derived/Build/Products/Release-iphoneos/FilamentDev.app"
file "$app/FilamentDev"
plutil -p "$app/Info.plist"
test -s "$app/main.jsbundle"
```

Expect an arm64 executable, the iPhoneOS platform, camera and local network
usage descriptions, and a bundled Hermes application. A signed device build
and a physical iPhone are required to test launch, pairing and touch input.

## Build Filament Dev for the simulator

Start at the repository root with a fresh `mobile/` directory. Choose a shut-down simulator from the list
above and substitute its UDID below. Keep this terminal open for the launch steps. The UTF-8 locale
prevents CocoaPods from failing with `Encoding::CompatibilityError` in an ASCII shell.

```bash
cd mobile
sim='YOUR_SIMULATOR_UDID'
derived=$(mktemp -d)
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true
npm ci --no-audit --no-fund
./node_modules/.bin/expo prebuild --platform ios --no-install
(cd ios && pod install)
EXPO_OFFLINE=1 RCT_NO_LAUNCH_PACKAGER=1 xcodebuild \
  -workspace ios/FilamentDev.xcworkspace -scheme FilamentDev -configuration Debug \
  -destination "platform=iOS Simulator,id=$sim" -derivedDataPath "$derived" -jobs 3 CODE_SIGN_IDENTITY=- build
```

`CODE_SIGN_IDENTITY=-` selects **Sign to Run Locally** without a team or developer account. An unsigned
app can launch but fail its first Keychain lookup with `-34018` because it lacks the application identifier
and Keychain access group. Rebuild with local signing and reinstall the app on the simulator.

In a second terminal at the repository root, start Metro on loopback. Leave it running through both launches.
This check uses CI mode, which disables Fast Refresh.

```bash
cd mobile
CI=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 ./node_modules/.bin/expo start \
  --dev-client --localhost --port 8081 --max-workers 2
```

## Test the connection

The connection's core is plain Swift and needs no phone or simulator. With Xcode and the packages of the
repository root, from `mobile/`:

```bash
node test/transport/swift.mjs
```
