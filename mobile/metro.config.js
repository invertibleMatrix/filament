const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
for (const folder of ["rules", "lib", "harness/lib", "harness/vendor/makers"]) {
  config.watchFolders.push(path.resolve(__dirname, "../src/ui", folder));
}
config.resolver.nodeModulesPaths.push(path.resolve(__dirname, "node_modules"));

module.exports = config;
