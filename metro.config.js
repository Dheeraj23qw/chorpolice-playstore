// metro.config.js

const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

// ✅ Enable CSS support properly
config.resolver.sourceExts.push("css");

// APP-SIZE: per-icon lucide imports (see components/icons/lucide.ts).
// Metro does not tree-shake, and lucide-react-native's "exports" map only
// exposes the full barrel, so resolve `lucide-react-native/icons/<name>` to the
// single icon module ourselves. Saves ~800 KB of Hermes bytecode.
const LUCIDE_PREFIX = "lucide-react-native/icons/";
const LUCIDE_ICONS_DIR = path.resolve(
  __dirname,
  "node_modules/lucide-react-native/dist/esm/icons",
);
const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith(LUCIDE_PREFIX)) {
    return {
      type: "sourceFile",
      filePath: path.join(
        LUCIDE_ICONS_DIR,
        `${moduleName.slice(LUCIDE_PREFIX.length)}.js`,
      ),
    };
  }
  return (upstreamResolveRequest ?? context.resolveRequest)(
    context,
    moduleName,
    platform,
  );
};

module.exports = withNativeWind(config, {
  input: "./styles/global.css",
});
