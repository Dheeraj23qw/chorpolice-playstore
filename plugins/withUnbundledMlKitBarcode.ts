import {
  AndroidConfig,
  ConfigPlugin,
  withAndroidManifest,
  withAppBuildGradle,
} from "@expo/config-plugins";

/**
 * ⚠️ NOT ENABLED — opt-in only. Deliberately NOT listed in app.config.ts
 * (owner decision 2026-11-30: keep the bundled model so QR scanning works on
 * devices without Google Play services). Enabling it requires on-device QR
 * verification first. See CHOR_POLICE_APP_SIZE_OPTIMIZATION.md.
 *
 * APP-SIZE: swap ML Kit's *bundled* barcode model for the *unbundled* one that
 * ships inside Google Play services.
 *
 * expo-camera depends on `com.google.mlkit:barcode-scanning` (bundled), which
 * adds `libbarhopper_v3.so` (~5 MB per ABI) plus ~0.86 MB of .tflite models to
 * the app. `com.google.android.gms:play-services-mlkit-barcode-scanning`
 * exposes the SAME `com.google.mlkit.vision.barcode.*` API, so expo-camera's
 * CameraView `onBarcodeScanned` keeps working without code changes; the model
 * is provided by Google Play services instead of the APK.
 *
 * The `com.google.mlkit.vision.DEPENDENCIES=barcode` manifest entry asks Play
 * services to download the model at install time, so the first QR scan does
 * not wait on a download.
 *
 * Trade-off: devices WITHOUT Google Play services cannot scan QR codes (room
 * codes typed by hand still work). Remove this plugin from app.config.ts to
 * restore the bundled model.
 */
const UNBUNDLED_ARTIFACT =
  "com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1";
const MARKER = "// [chorpolice] unbundled-mlkit-barcode";

const withUnbundledMlKitBarcode: ConfigPlugin = (config) => {
  config = withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARKER)) {
      cfg.modResults.contents += `
${MARKER}
configurations.all {
    resolutionStrategy.dependencySubstitution {
        substitute module("com.google.mlkit:barcode-scanning") using module("${UNBUNDLED_ARTIFACT}")
    }
}
`;
    }
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      app,
      "com.google.mlkit.vision.DEPENDENCIES",
      "barcode",
    );
    return cfg;
  });

  return config;
};

module.exports = withUnbundledMlKitBarcode;
