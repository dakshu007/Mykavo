/**
 * SMOKE BUILDS ONLY: lets the app talk plain HTTP to the mock API.
 *
 * The Android smoke run (.github/workflows/android-smoke.yml) points the app
 * at a mock backend on the emulator's host, http://10.0.2.2:4010. Release
 * builds refuse cleartext HTTP (targetSdk >= 28), so the smoke build sets
 * android:usesCleartextTraffic="true" on <application>.
 *
 * app.config.js adds this plugin ONLY when MYKAVO_SMOKE_CLEARTEXT=1, which
 * nothing but the smoke workflow sets. The production build (android-apk.yml)
 * never sees it, so the shipped app keeps refusing cleartext.
 */

const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withSmokeCleartext(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) throw new Error("with-smoke-cleartext: AndroidManifest has no <application>.");
    app.$ = { ...app.$, "android:usesCleartextTraffic": "true" };
    return cfg;
  });
};
