import { ConfigPlugin, withFinalizedMod } from "@expo/config-plugins";
import crypto from "crypto";
import fs from "fs";
import path from "path";

/**
 * APP-SIZE: lossless WebP launcher + splash bitmaps.
 *
 * Expo's prebuild writes the splash logo as RGBA PNGs (~1.1 MB across
 * densities) and the launcher icons as lossy WebP (~0.5 MB). This plugin swaps
 * them for LOSSLESS WebP re-encodes that are pixel-identical to what Expo
 * generates (verified when they were produced), stored in assets/android/res.
 * Resource names stay the same (@drawable/splashscreen_logo, @mipmap/ic_launcher*).
 *
 * `sharp` is not a dependency of this project, so the WebPs are pre-generated
 * by scripts/generate-android-webp.py. A SHA-256 guard on the source icon and
 * the splash imageWidth makes the swap a no-op if either changes, so a new icon
 * can never be silently replaced by a stale one. Each precomputed file is also
 * hash-checked before it is copied.
 *
 * Runs as a *finalized* mod: always after Expo's icon and splash generators.
 * Set CHORPOLICE_SKIP_WEBP_SWAP=1 to keep Expo's originals (used when
 * regenerating the WebPs).
 */

const PRECOMPUTED_DIR = "assets/android-bitmaps/res";
const MANIFEST = "assets/android-bitmaps/manifest.json";
const TAG = "[withLosslessWebpBitmaps]";

type Manifest = {
  source: string;
  sourceSha256: string;
  splashImageWidth: number;
  files: Record<string, string>; // res-relative path → sha256 of the WebP
};

const sha256 = (file: string) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

const getSplashImageWidth = (plugins: unknown[] | undefined): number | undefined => {
  for (const entry of plugins ?? []) {
    if (Array.isArray(entry) && entry[0] === "expo-splash-screen") {
      return (entry[1] as { imageWidth?: number } | undefined)?.imageWidth;
    }
  }
  return undefined;
};

const withLosslessWebpBitmaps: ConfigPlugin = (config) =>
  withFinalizedMod(config, [
    "android",
    async (cfg) => {
      const projectRoot = cfg.modRequest.projectRoot;
      const resDir = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res");
      const manifestPath = path.join(projectRoot, MANIFEST);
      if (process.env.CHORPOLICE_SKIP_WEBP_SWAP === "1" || !fs.existsSync(manifestPath)) {
        return cfg;
      }

      const manifest: Manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const sourceOk =
        sha256(path.join(projectRoot, manifest.source)) === manifest.sourceSha256;
      const widthOk =
        getSplashImageWidth(cfg.plugins as unknown[]) === manifest.splashImageWidth;
      if (!sourceOk || !widthOk) {
        console.warn(
          `${TAG} icon/splash source changed; keeping Expo-generated images. ` +
            "Re-run scripts/generate-android-webp.py to refresh the lossless WebPs.",
        );
        return cfg;
      }

      let before = 0;
      let after = 0;
      for (const [rel, expected] of Object.entries(manifest.files)) {
        const src = path.join(projectRoot, PRECOMPUTED_DIR, rel);
        if (sha256(src) !== expected) {
          throw new Error(`${TAG} corrupt precomputed asset: ${rel}`);
        }
        const dest = path.join(resDir, rel);
        const png = dest.replace(/\.webp$/, ".png");
        const original = fs.existsSync(png) ? png : fs.existsSync(dest) ? dest : null;
        if (original) before += fs.statSync(original).size;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
        after += fs.statSync(dest).size;
        // A .png and a .webp with the same name would be a duplicate resource.
        if (png !== dest && fs.existsSync(png)) fs.rmSync(png);
      }
      console.log(
        `${TAG} launcher/splash -> lossless WebP: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`,
      );
      return cfg;
    },
  ]);

module.exports = withLosslessWebpBitmaps;
