const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

module.exports = function withFontScale(config) {
  return withAndroidManifest(config, (mod) => {
    // Keep the React tree and unsent draft when the system text size changes.
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    const changes = new Set((activity.$["android:configChanges"] || "").split("|").filter(Boolean));
    changes.add("fontScale");
    activity.$["android:configChanges"] = [...changes].join("|");
    return mod;
  });
};
