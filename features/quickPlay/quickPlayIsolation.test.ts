/**
 * Static audit: everything Quick Play loads at runtime (the Home card, the
 * offline engine hook and the offline game screen, followed transitively through
 * their value imports) must never reach networking, lobby, socket, wallet or
 * multiplayer-settlement code.
 */
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../..");

const ENTRY_POINTS = [
  "components/GameModeScreen/QuickPlayCard.tsx",
  "features/quickPlay/quickPlay.ts",
  "hooks/useOfflineChorPolice.ts",
  "screens/OfflineGame/OfflineGameScreen.tsx",
  "redux/reducers/offlineSessionSlice.ts",
  "app/offline-game/index.tsx",
];

/** Project modules (and packages) that must stay unreachable from Quick Play. */
const FORBIDDEN = [
  "service/lanGameService",
  "service/lanLobbyCoordinator",
  "service/network/",
  "service/PacketRouter",
  "service/packetDispatcher",
  "service/ChorPoliceEngine",
  "service/ChorPoliceBotBehavior",
  "service/HostIpDetector",
  "service/settlementLedger",
  "redux/reducers/sessionSlice",
  "redux/reducers/reconnectSlice",
  "features/wallet/",
  "hooks/useLobbyLogic",
  "hooks/chorPoliceMultiplayer/",
  "redux/store",
];
const FORBIDDEN_PACKAGES = ["react-native-tcp-socket", "@react-native-community/netinfo"];

const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx"];

const resolveLocal = (spec: string, fromFile: string): string | null => {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null;
  const candidates = [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => path.join(base, "index" + e))];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
};

/** Value imports only: `import type` and `export type` are erased at runtime. */
const runtimeSpecifiers = (source: string): string[] => {
  const specs: string[] = [];
  const re = /(?:^|\n)\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s*["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    if (m[4]) {
      if (m[2]) continue; // import type / export type
      const clause = m[3].trim();
      // `import { type A, type B } from` is also type-only.
      const inner = clause.match(/^\{([^}]*)\}$/);
      if (inner && inner[1].split(",").every((p) => !p.trim() || /^type\s/.test(p.trim()))) continue;
      specs.push(m[4]);
    } else if (m[5]) {
      specs.push(m[5]);
    } else if (m[6]) {
      specs.push(m[6]);
    }
  }
  return specs;
};

const walk = () => {
  const seen = new Map<string, string>(); // file -> importer
  const packages = new Map<string, string>();
  const stack = ENTRY_POINTS.map((p) => path.join(ROOT, p));
  stack.forEach((f) => seen.set(f, "(entry)"));
  while (stack.length) {
    const file = stack.pop()!;
    if (!/\.(t|j)sx?$/.test(file)) continue;
    const src = fs.readFileSync(file, "utf8");
    for (const spec of runtimeSpecifiers(src)) {
      const resolved = resolveLocal(spec, file);
      if (resolved) {
        if (!seen.has(resolved)) {
          seen.set(resolved, path.relative(ROOT, file));
          stack.push(resolved);
        }
      } else if (!spec.startsWith(".") && !spec.startsWith("@/")) {
        if (!packages.has(spec)) packages.set(spec, path.relative(ROOT, file));
      }
    }
  }
  return { seen, packages };
};

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");

describe("Quick Play offline isolation (static import audit)", () => {
  const { seen, packages } = walk();

  it("walks a non-trivial graph (sanity)", () => {
    expect(seen.size).toBeGreaterThan(ENTRY_POINTS.length);
    expect([...seen.keys()].map(rel)).toContain("service/chorPoliceRules.ts");
  });

  it("never reaches networking, lobby, socket, wallet or settlement modules", () => {
    const offenders = [...seen.entries()]
      .map(([file, importer]) => ({ file: rel(file), importer }))
      .filter(({ file }) => FORBIDDEN.some((f) => file.startsWith(f)))
      .map(({ file, importer }) => `${file}  ←  ${importer}`);
    expect(offenders).toEqual([]);
  });

  it("never loads TCP or network-status packages", () => {
    const offenders = FORBIDDEN_PACKAGES.filter((p) =>
      [...packages.keys()].some((spec) => spec === p || spec.startsWith(p + "/")),
    );
    expect(offenders).toEqual([]);
  });
});
