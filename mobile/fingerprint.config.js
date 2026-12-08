/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  // Native folders and compiled libraries are regenerated on EAS. Hash their
  // source inputs so local OTA publishing matches a clean cloud build.
  ignorePaths: [
    "ios",
    "ios/**/*",
    "android",
    "android/**/*",
    "modules/agentdeck-link/ios/*.xcframework",
    "modules/agentdeck-link/ios/*.xcframework/**/*",
    "modules/agentdeck-link/android/src/main/jniLibs",
    "modules/agentdeck-link/android/src/main/jniLibs/**/*",
  ],
  extraSources: [
    { type: "file", filePath: "../Cargo.toml", reasons: ["agentdeckRust"] },
    { type: "file", filePath: "../Cargo.lock", reasons: ["agentdeckRust"] },
    {
      type: "dir",
      filePath: "../crates/mobile-link",
      reasons: ["agentdeckRust"],
    },
    {
      type: "file",
      filePath: "scripts/build-native-link.mjs",
      reasons: ["agentdeckRust"],
    },
    {
      type: "file",
      filePath: "scripts/eas-build-pre-install.mjs",
      reasons: ["agentdeckRust"],
    },
  ],
};
