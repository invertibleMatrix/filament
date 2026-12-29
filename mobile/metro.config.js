const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The desktop's own rules, words, icons and marks are read where they are, and the few plain helpers it shares.
config.watchFolders.push(path.resolve(__dirname, "../src/ui"), path.resolve(__dirname, "../src/core"), path.resolve(__dirname, "../src/services/machines"));
config.resolver.nodeModulesPaths.push(path.resolve(__dirname, "node_modules"));
// They name one another in circles, by functions called later: nothing to warn of at each start.
config.resolver.requireCycleIgnorePatterns = [/(^|[\\/])(node_modules|src[\\/]ui)([\\/]|$)/];

module.exports = config;
