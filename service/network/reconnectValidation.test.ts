import { evaluateReconnectRequest } from "./reconnectValidation";

const base = {
  hostRoomCode: "123",
  hostMatchId: "CP_1",
  player: { sessionToken: "tok", connectionStatus: "CONNECTED" },
};
const pkt = { playerId: "p1", sessionToken: "tok", roomCode: "123", matchId: "CP_1" };

describe("evaluateReconnectRequest", () => {
  it("accepts a quick blip the host never noticed (player still CONNECTED)", () => {
    expect(evaluateReconnectRequest({ ...base, packet: pkt })).toEqual({ ok: true });
  });

  it("accepts a player the host marked RECONNECTING", () => {
    expect(
      evaluateReconnectRequest({
        ...base,
        player: { ...base.player, connectionStatus: "RECONNECTING" },
        packet: pkt,
      }),
    ).toEqual({ ok: true });
  });

  it("rejects the wrong room", () => {
    expect(evaluateReconnectRequest({ ...base, packet: { ...pkt, roomCode: "999" } })).toEqual({
      ok: false,
      reason: "wrong_room",
    });
  });

  it("rejects a forged or missing token (no null/undefined loophole)", () => {
    expect(evaluateReconnectRequest({ ...base, packet: { ...pkt, sessionToken: "x" } }).ok).toBe(false);
    expect(
      evaluateReconnectRequest({
        ...base,
        player: { connectionStatus: "CONNECTED" },
        packet: { ...pkt, sessionToken: undefined },
      }).ok,
    ).toBe(false);
  });

  it("rejects seats already handed to a bot, another match, or no seat", () => {
    expect(
      evaluateReconnectRequest({
        ...base,
        player: { ...base.player, connectionStatus: "BOT_REPLACED" },
        packet: pkt,
      }),
    ).toEqual({ ok: false, reason: "timeout" });
    expect(evaluateReconnectRequest({ ...base, packet: { ...pkt, matchId: "CP_OLD" } })).toEqual({
      ok: false,
      reason: "timeout",
    });
    expect(evaluateReconnectRequest({ ...base, player: undefined, packet: pkt })).toEqual({
      ok: false,
      reason: "timeout",
    });
  });

  it("enforces device binding when the host recorded a deviceId", () => {
    const player = { ...base.player, deviceId: "dev-A" };
    expect(evaluateReconnectRequest({ ...base, player, packet: { ...pkt, deviceId: "dev-B" } }).ok).toBe(false);
    expect(evaluateReconnectRequest({ ...base, player, packet: { ...pkt, deviceId: "dev-A" } }).ok).toBe(true);
  });
});
