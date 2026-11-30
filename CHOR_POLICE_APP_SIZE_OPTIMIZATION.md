# Chor Police — App Size Optimization

**Date:** 2026-11-30 · **Commit:** `7992877` (v7.5.0) + working-tree changes · **Package:** `com.dheeraj.chorpolice`

Every number below was **measured** from release builds made in this audit. Nothing is estimated.

## 1. How it was measured

| | Baseline | Optimized |
|---|---|---|
| Source | `main` + bug fixes + required R8 build fix (BUG-26) | Baseline + the size changes in §3 |
| Gradle | `--no-daemon --max-workers=3 -PreactNativeArchitectures=arm64-v8a bundleRelease assembleRelease` | **identical** (preceded by `:app:clean`) |
| ABI | arm64-v8a only | arm64-v8a only |
| `gradle.properties` | — | identical except `android.enableShrinkResourcesInReleaseBuilds=true` |
| ProGuard base file | `proguard-android.txt` | `proguard-android-optimize.txt` |
| AAB sha256 (first 16 hex) | `5c04f04c73502f56` | `813b89633493f3cb` |
| APK sha256 (first 16 hex) | `c46d94cb6f10c84e` | `6befbaa8366b4ded` |

**Play download sizes** come from `bundletool 1.18.3 get-size total` on the AAB, using device specs for arm64 at 320, 420 and 560 dpi. That is the size Google Play actually delivers to a phone.

> **Four different "sizes."** The **APK** is a single installable file containing everything for arm64 (native libraries stored uncompressed). The **AAB** is what you upload to Play; it also contains `BUNDLE-METADATA` (the R8 mapping and debug symbols), which is never sent to phones. The **download size** is what one device receives after Play splits the AAB by ABI and density and compresses it. **Installed size** is larger again, because Android extracts and optimises code on the device.
>
> I couldn't reproduce the "22 MB" figure from this commit. The closest measured figure is the arm64 **download size**, 28.4–28.7 MiB for the baseline. A store listing or Play Console figure for an older release or a different device would differ.

## 2. Results

| Metric | Baseline | Optimized | Change |
|---|---:|---:|---:|
| **Play download, arm64 420 dpi (typical phone)** | **28.53 MiB** | **24.59 MiB** | **−3.94 MiB (−13.8%)** |
| Play download, arm64 320 dpi (budget phone) | 28.36 MiB | 24.47 MiB | −3.89 MiB (−13.7%) |
| Play download, arm64 560 dpi (flagship) | 28.72 MiB | 24.72 MiB | −4.00 MiB (−13.9%) |
| **APK (arm64)** | **54.02 MiB** (56.64 MB) | **48.56 MiB** (50.92 MB) | **−5.46 MiB (−10.1%)** |
| AAB (includes `BUNDLE-METADATA`) | 44.90 MiB | 43.45 MiB | −1.45 MiB (−3.2%) |

### APK composition (compressed bytes in the APK)

| Part | Baseline | Optimized | Change |
|---|---:|---:|---:|
| Native libs (arm64) | 26.89 MiB | 26.89 MiB | 0 |
| Dex (Java/Kotlin code) | 8.85 MiB | 6.51 MiB | **−26.4%** |
| `res/` (images, fonts, audio) | 6.78 MiB | 5.24 MiB | **−22.7%** |
| JS bundle (Hermes bytecode) | 6.72 MiB | 5.44 MiB | **−19.1%** |
| `resources.arsc` | 2.13 MiB | 1.85 MiB | −13.1% |
| Other | 2.20 MiB | 2.20 MiB | 0 |

**Why the AAB only drops 3.2%:** R8 optimization produces a larger mapping file. `BUNDLE-METADATA/…/obfuscation` grew from 7.84 to 10.51 MiB. Play keeps that file for crash de-obfuscation and **never ships it to phones**, which is why the per-device download falls by 13.8% while the AAB file barely moves.

## 3. What changed and what each change saved

| # | Change | Evidence |
|---|---|---|
| 1 | **Per-icon lucide imports** ([components/icons/lucide.ts](components/icons/lucide.ts) + a resolver in [metro.config.js](metro.config.js)). Importing the `lucide-react-native` package index pulled in all ~1,700 icons (Metro doesn't tree-shake); 49 are used. | Source-map attribution put lucide at ~800 KB of the bundle. The bundle fell from 7.05 MB to 5.70 MB (−19%). |
| 2 | **Per-set icon-font imports** (87 files: `@expo/vector-icons/Ionicons` instead of the `@expo/vector-icons` index). The index `require`d **all 19 icon fonts** (~4.2 MB raw). | Fonts in the APK went from 26 to **12**. The 14 unused icon fonts are gone; Ionicons, MaterialCommunityIcons and FontAwesome5 (the ones used) remain. Verified by content hash. |
| 3 | **Lossless WebP launcher and splash** ([plugins/withLosslessWebpBitmaps.ts](plugins/withLosslessWebpBitmaps.ts)). These are pre-generated, **pixel-identical** to Expo's output, with SHA-256 guards on the source icon and on each file. | 20 images: 1,624 KB → 1,011 KB, each verified pixel-identical. |
| 4 | **R8 code optimization** ([plugins/withR8Optimization.ts](plugins/withR8Optimization.ts)): `proguard-android-optimize.txt`. | Dex −26.4%. **No R8 warnings or missing classes.** |
| 5 | **Resource shrinking** with keep rules for every resource React Native loads by name (`assets_*`, `node_modules_*`, `@raw/*`, `@font/*`, launcher and splash). | `aapt2 dump` of both APKs: all **63** runtime-loaded RN asset resources are present. The only resources that disappeared are the 14 unused icon fonts. |
| — | Build fix (BUG-26): `-dontwarn com.google.firebase.ktx.**` | Required for **any** local release build of `main`. |

## 4. Investigated, not changed

| Candidate | Size | Decision |
|---|---:|---|
| ML Kit bundled barcode model (`libbarhopper_v3.so` + `.tflite` files) | **4.72 MiB** native + 0.86 MiB assets per arm64 install | **Kept, per owner decision.** [plugins/withUnbundledMlKitBarcode.ts](plugins/withUnbundledMlKitBarcode.ts) is ready but **not enabled**. Enabling it would move the model into Google Play services. It's the single largest remaining saving, but it needs on-device QR verification first and drops QR scanning on devices without Play services. |
| React Native, Hermes, Reanimated, Expo core native libs | ~22 MiB | Required by the framework. |
| x86/x86_64 ABIs | — | Play serves each device only its own ABI, so these don't affect phone downloads. |
| GIFs (`weep.gif`, `laugh.gif`) | 630 KB | Already optimal: a lossless re-encode came out larger (532 KB and 380 KB vs 364 KB and 266 KB). |
| Audio (MP3, 48–64 kbps) | 550 KB | Already low bitrate; re-encoding would audibly degrade it. |
| Character WebPs | ~1 MB | Already lossy WebP; re-encoding would add generation loss for little gain. |
| `react-native-svg` CSS helpers (`css-tree`, `css-select`) | ~200 KB JS | Imported by the library's main entry; avoiding them would mean patching the library. |
| `expo-dev-client`, `expo-linking`, `react-dom` | — | Required by the dev workflow, or by `expo-router` as a peer dependency. |

## 5. Path to the 10–12 MB goal

The arm64 download is now **24.6 MiB**, and **26.9 MiB of the APK is native code**, most of which a React Native + Expo + Reanimated app can't do without. Realistic further steps:
1. **Unbundle ML Kit** (−4.7 MiB native): this is the largest remaining lever, and it needs your approval plus an on-device QR test.
2. **Audit the native modules again** (for example `expo-video` and its Media3 dependency, used only for intro and round videos, versus a lighter player).

Even with both, **10–12 MB isn't reachable** without dropping React Native framework pieces the game depends on. A realistic floor is about 18–20 MiB download.

## 6. Reproduce

```
npx expo prebuild -p android
cd android
./gradlew :app:clean
./gradlew -PreactNativeArchitectures=arm64-v8a bundleRelease assembleRelease
java -jar bundletool.jar build-apks --bundle=app/build/outputs/bundle/release/app-release.aab --output=app.apks
java -jar bundletool.jar get-size total --apks=app.apks --dimensions=ABI,SCREEN_DENSITY
```

Do a `:app:clean` (or `prebuild --clean`) before measuring. React Native's asset copy step doesn't delete stale outputs, and an incremental build kept all 26 old fonts (measured: 49.54 MiB instead of 48.56 MiB). EAS builds always start clean.
