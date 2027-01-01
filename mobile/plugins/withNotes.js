// The phone told of a chat while the app is out of sight, on iOS: what the system asks of an app that is, and the note
// service, a small program of its own that opens each note before it is shown (modules/filament-transport/notes). It is
// made into the Xcode project here, as `expo prebuild` makes that anew.
const { copyFileSync, mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { IOSConfig, withEntitlementsPlist, withInfoPlist, withXcodeProject } = require("expo/config-plugins");

const NAME = "FilamentNotes";
const FROM = "modules/filament-transport";
const SOURCES = ["NoteService.swift", "Note.swift"];
/** Where the app and its service both keep the keys, and nothing else of the app's. */
const shared = (config) => `$(AppIdentifierPrefix)${config.ios.bundleIdentifier}.notes`;
const plist = (rows) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${rows}
</dict>
</plist>
`;
const info = (config) => plist(`  <key>CFBundleDisplayName</key><string>${config.name}</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key><string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key><string>${config.version}</string>
  <key>CFBundleVersion</key><string>${config.ios.buildNumber ?? "1"}</string>
  <key>FilamentNotes</key><string>${shared(config)}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.usernotifications.service</string>
    <key>NSExtensionPrincipalClass</key><string>$(PRODUCT_MODULE_NAME).NoteService</string>
  </dict>`);
const rights = (config) => plist(`  <key>keychain-access-groups</key>
  <array><string>${shared(config)}</string></array>`);

function withService(config) {
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const root = mod.modRequest.projectRoot;
    const into = join(mod.modRequest.platformProjectRoot, NAME);
    mkdirSync(into, { recursive: true });
    copyFileSync(join(root, FROM, "notes/NoteService.swift"), join(into, "NoteService.swift"));
    copyFileSync(join(root, FROM, "ios/core/Note.swift"), join(into, "Note.swift"));
    writeFileSync(join(into, "Info.plist"), info(mod));
    writeFileSync(join(into, `${NAME}.entitlements`), rights(mod));
    if (project.pbxTargetByName(NAME)) return mod;

    const objects = project.hash.project.objects;
    const app = project.getFirstTarget();
    const own = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, app.firstTarget.buildConfigurationList)[0][1].buildSettings;
    const group = project.addPbxGroup([...SOURCES, "Info.plist", `${NAME}.entitlements`], NAME, NAME);
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
    // The library adds a target's dependency only where the project has these two lists.
    objects.PBXTargetDependency ??= {};
    objects.PBXContainerItemProxy ??= {};
    const { uuid, pbxNativeTarget } = project.addTarget(NAME, "app_extension", NAME, `${mod.ios.bundleIdentifier}.notes`);
    project.addBuildPhase(SOURCES, "PBXSourcesBuildPhase", "Sources", uuid);
    project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", uuid);
    project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", uuid);
    for (const [, { buildSettings }] of IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, pbxNativeTarget.buildConfigurationList))
      Object.assign(buildSettings, {
        INFOPLIST_FILE: `${NAME}/Info.plist`, CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`, CODE_SIGN_STYLE: "Automatic",
        IPHONEOS_DEPLOYMENT_TARGET: own.IPHONEOS_DEPLOYMENT_TARGET, TARGETED_DEVICE_FAMILY: '"1,2"', SWIFT_VERSION: "5.0",
        APPLICATION_EXTENSION_API_ONLY: "YES", GENERATE_INFOPLIST_FILE: "NO", SKIP_INSTALL: "YES",
      });
    // It is copied into the app before the scripts that come after all else: behind them Xcode finds the two waiting on each other.
    const phases = objects.PBXNativeTarget[app.uuid].buildPhases;
    const at = phases.findIndex(({ comment }) => comment === "Copy Files");
    const last = phases.findIndex(({ value }) => objects.PBXShellScriptBuildPhase?.[value] && phases.indexOf(phases.find((p) => p.value === value)) > phases.findIndex(({ comment }) => comment === "Resources"));
    if (at >= 0 && last >= 0 && last < at) phases.splice(last, 0, ...phases.splice(at, 1));
    return mod;
  });
}

module.exports = function withNotes(config) {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.FilamentNotes = shared(mod);
    mod.modResults.UIBackgroundModes = [...new Set([...(mod.modResults.UIBackgroundModes ?? []), "remote-notification"])];
    return mod;
  });
  config = withEntitlementsPlist(config, (mod) => {
    mod.modResults["aps-environment"] = "development";
    // The app's own comes first: what it keeps with no name said goes there, out of the service's reach.
    mod.modResults["keychain-access-groups"] = [`$(AppIdentifierPrefix)${mod.ios.bundleIdentifier}`, shared(mod)];
    return mod;
  });
  return withService(config);
};
