// Build settings for the generated android/ project.
const { withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

const PROPERTIES = {
  // Release builds (R8 plus dex merging with ML Kit) run out of memory at the default 2 GB.
  'org.gradle.jvmargs': '-Xmx3072m -XX:MaxMetaspaceSize=1024m',
  // Unlimited parallel C++ compilation can freeze a 16 GB laptop.
  'org.gradle.workers.max': '4',
};

// NDK 28 aligns native code to 16 KB pages, which Google Play requires. It's also the
// version already installed here; React Native's default (27.1) would be a second download.
const NDK_VERSION = '28.2.13676358';
const ROOT_PLUGIN = 'apply plugin: "expo-root-project"';

module.exports = function withBuildSettings(config) {
  config = withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter((item) => !(item.type === 'property' && item.key in PROPERTIES));
    for (const [key, value] of Object.entries(PROPERTIES)) cfg.modResults.push({ type: 'property', key, value });
    return cfg;
  });
  return withProjectBuildGradle(config, (cfg) => {
    const gradle = cfg.modResults.contents;
    if (gradle.includes('ext.ndkVersion')) return cfg;
    if (!gradle.includes(ROOT_PLUGIN)) {
      throw new Error('withBuildSettings: android/build.gradle no longer matches the expected template.');
    }
    cfg.modResults.contents = gradle.replace(ROOT_PLUGIN, `ext.ndkVersion = "${NDK_VERSION}"\n\n${ROOT_PLUGIN}`);
    return cfg;
  });
};
