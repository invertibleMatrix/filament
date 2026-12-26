const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The desktop's own rules, words, icons and marks are read where they are.
config.watchFolders.push(path.resolve(__dirname, "../src/ui"));
config.resolver.nodeModulesPaths.push(path.resolve(__dirname, "node_modules"));

module.exports = config;
