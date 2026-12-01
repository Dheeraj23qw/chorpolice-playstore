/**
 * Regression tests for transport race conditions fixed in the 2026-11 audit.
 */
import { extractFrames, framePacket } from "./TcpFraming";

// Re-bound per test so the fake and the transport share one module registry.
let fake: any;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const decodeWrites = (socket: any) =>
  socket.writes.flatMap((b: Buffer) => extractFrames(b)[0].map((e) => e.packet));

const loadTransport = () => {
  let mod: any;
  jest.isolateModules(() => {
    fake = require("react-native-tcp-socket").__fake;
    fake.reset();
    mod = require("./GameSessionTransport");
  });
  return mod.GameSessionTransport as typeof import("./GameSessionTransport").GameSessionTransport;
};


describe("GameSessionTransport", () => {
  it("stop() still works after an earlier stop() that had no server (poisoned-promise bug)", async () => {
    const T = loadTransport();
    await T.stop(); // no server → previously left a stale resolved promise behind
    await T.start({ isHost: true, localPlayerId: "h", onPacket: () => {} });
    const server = fake.servers[0];
    const peer = server.__connect("192.168.1.40");
    expect(server.listening).toBe(true);

    await T.stop();
    expect(server.listening).toBe(false);
    expect(peer.destroyed).toBe(true);

    // Re-hosting must bind a fresh server rather than reuse the old one.
    await T.start({ isHost: true, localPlayerId: "h", onPacket: () => {} });
    expect(fake.servers).toHaveLength(2);
    await T.stop();
  });

  it("does not wipe a NEW session when the previous stop's fallback timer fires (re-host race)", async () => {
    const T = loadTransport();
    await T.start({ isHost: true, localPlayerId: "h", onPacket: () => {} });

    const received: any[] = [];
    // start() internally stops the first server, then binds a new one.
    await T.start({ isHost: true, localPlayerId: "h", onPacket: (p) => received.push(p) });

    await wait(1400); // well past the old 800ms fallback (margin for loaded CI)

    expect(T.getSnapshot().isHost).toBe(true);
    const server = fake.servers[fake.servers.length - 1];
    const sock = server.__connect("192.168.1.20");
    sock.emit("data", framePacket({ type: "PLAYER_JOIN", n: 1 }));
    expect(received.map((p) => p.type)).toEqual(["PLAYER_JOIN"]);
    await T.stop();
  });

  it("keeps the new socket when a reconnecting client's old socket closes late", async () => {
    const T = loadTransport();
    await T.start({ isHost: true, localPlayerId: "h", onPacket: () => {} });
    const server = fake.servers[0];

    const oldSock = server.__connect("192.168.1.30");
    const newSock = server.__connect("192.168.1.30"); // same device reconnects
    oldSock.__lateClose();

    T.sendToClients({ type: "CP_ROUND_RESULT" });
    expect(decodeWrites(newSock).map((p: any) => p.type)).toEqual(["CP_ROUND_RESULT"]);
    expect(oldSock.destroyed).toBe(true);
    await T.stop();
  });

  it("delivers a host-bound packet exactly once when the socket must (re)connect", async () => {
    const T = loadTransport();
    await T.start({ isHost: false, localPlayerId: "c", hostIp: "192.168.1.1", onPacket: () => {} });
    T.sendToHost({ type: "CP_POLICE_GUESS", targetId: "target_thief" });
    await wait(2600); // all retries (300/800/1500ms) done, with margin

    const all = fake.clients.flatMap((s: any) => decodeWrites(s));
    expect(all.filter((p: any) => p.type === "CP_POLICE_GUESS")).toHaveLength(1);
    await T.stop();
  });

  it("does not drop a packet sent while the socket is still connecting", async () => {
    const T = loadTransport();
    fake.autoConnect = false;
    await T.start({ isHost: false, localPlayerId: "c", hostIp: "192.168.1.1", onPacket: () => {} });
    T.setHostIp("192.168.1.1"); // creates a socket in "opening" state
    const sock = fake.clients[0];
    T.sendToHost({ type: "PLAYER_JOIN" });
    sock._readyState = "open"; // connection completes a moment later
    await wait(2600); // all retries (300/800/1500ms) done, with margin
    expect(decodeWrites(sock).map((p: any) => p.type)).toEqual(["PLAYER_JOIN"]);
    await T.stop();
  });
});

