import fs from "fs";
import path from "path";
import { publicPlayerView, redactPlayersForRecipient } from "./playerRedaction";

const players = [
  { id: "HOST", name: "Host", avatarId: 1, isBot: false, coins: 0 },
  { id: "A", name: "A", avatarId: 2, isBot: false, coins: 0, sessionToken: "tok-A", deviceId: "dev-A" },
  { id: "B", name: "B", avatarId: 3, isBot: false, coins: 0, sessionToken: "tok-B", deviceId: "dev-B" },
  { id: "bot_3", name: "Bot", avatarId: 4, isBot: true, coins: 0 },
];

describe("SEC-02 redactPlayersForRecipient", () => {
  it("gives a recipient only its own token and no device ids", () => {
    const forA = redactPlayersForRecipient(players, "A");
    expect(forA.find((p) => p.id === "A")).toMatchObject({ sessionToken: "tok-A" });
    expect(forA.find((p) => p.id === "B")).not.toHaveProperty("sessionToken");
    expect(forA.some((p) => "deviceId" in p)).toBe(false);
  });

  it("strips every token for broadcasts / unknown recipients", () => {
    for (const recipient of [null, undefined, "UNKNOWN"]) {
      const out = redactPlayersForRecipient(players, recipient);
      expect(JSON.stringify(out)).not.toMatch(/tok-|dev-/);
    }
  });

  it("does not mutate the host's authoritative list", () => {
    redactPlayersForRecipient(players, null);
    expect(players[1].sessionToken).toBe("tok-A");
  });

  it("publicPlayerView exposes no credentials", () => {
    expect(JSON.stringify(publicPlayerView(players[1]))).not.toMatch(/tok-|dev-/);
  });
});

/**
 * Static audit: every network packet that carries a player list must pass it
 * through redactPlayersForRecipient (lobby list, join re-send, lobby stage,
 * GAME_START, SYNC_STATE). Fails if a new send path forgets to redact.
 */
describe("SEC-02 audit: no raw player lists on the wire", () => {
  const ROOT = path.resolve(__dirname, "../..");
  const FILES = [
    "service/lanLobbyCoordinator.ts",
    "service/network/LobbyPacketHandler.ts",
    "service/lanGameService.ts",
    "hooks/useLobbyLogic.ts",
  ];
  const PACKET_TYPES = /type:\s*(NETWORK\.(PLAYER_LIST_UPDATE|SYNC_STATE)|MODES\.(CHOR_POLICE|THINK_AND_COUNT)\.GAME_START)/;

  it.each(FILES)("%s redacts every outgoing players field", (file) => {
    const lines = fs.readFileSync(path.join(ROOT, file), "utf8").split(/\r?\n/);
    const offenders: string[] = [];
    lines.forEach((line, i) => {
      if (!PACKET_TYPES.test(line)) return;
      // inspect the packet literal that follows the `type:` line
      for (let j = i + 1; j < Math.min(lines.length, i + 25); j++) {
        if (/^\s*\}\s*[,)]/.test(lines[j]) && !/players/.test(lines[j])) break;
        if (/^\s*players\s*[:,]/.test(lines[j]) && !/redactPlayersForRecipient\(/.test(lines[j])) {
          offenders.push(`${file}:${j + 1}: ${lines[j].trim()}`);
        }
      }
    });
    expect(offenders).toEqual([]);
  });
});
