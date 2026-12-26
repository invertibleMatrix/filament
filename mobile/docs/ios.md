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

## Test native transport

Use a full checkout with Node, Ruby, the `xcodeproj` gem and Xcode as above. From `mobile/`, choose a
shut-down simulator. The runner creates a separate test app with its own Keychain and starts a fresh
loopback host from `test/host/transport.mjs`. It needs no Metro server, account or real pairing code.

```bash
sim='YOUR_SIMULATOR_UDID'
out=$(mktemp -d)
xcrun simctl boot "$sim"
xcrun simctl bootstatus "$sim"
ruby test/ios/transport.rb "$sim" "$out/transport"
xcrun simctl shutdown "$sim"
```

The fixture uses P-256 certificates like the desktop LAN listener. Pairing pins the leaf fingerprint
through discovery and claim. Later connections require the same SHA-256 digest of the DER public key
info and a certificate valid for that host. The app stores the device credential in the unlocked,
device-only Keychain. Forget removes the local pairing. Successful sign-out also removes it.
The install marker in Application Support is excluded from backup.

On iPhone 17 with iOS 27.2, all five hosted tests passed. The host counted three claims, two WebSocket
upgrades, zero redirects followed and zero requests after key replacement. The checks included a wrong
initial fingerprint, same-key renewal, a change to view-only access, removal of the install marker,
takeover header validation, split UTF-8 events, ordered run frames, cancellation and sign-out.
The limits are 64 KiB for identity responses, 1 MiB per event and 4 MiB per WebSocket message.

## Expo bridge smoke check

The hosted tests exercise Swift directly. The full app linked the local `FilamentTransport` pod and its
locally signed binary contained `__entitlements` and `__ents_der`. A temporary JavaScript entry point used
`requireNativeModule("FilamentTransport")` on a fresh iPhone SE (3rd generation) simulator running iOS 27.2.
Both the manual check and one XCUITest passed against the loopback host.

The check reviewed a synthetic pairing link, paired, read back the stored handle and verified
`/api/remote/me`. It received `café` split across SSE writes and the ordered WebSocket sequence
`hello`, `words`, `round-start`, `ended`, `end`. It cancelled both streams, signed out and verified that
no device remained. Physical-device LAN access, device locking
and a full uninstall and reinstall remain untested.
