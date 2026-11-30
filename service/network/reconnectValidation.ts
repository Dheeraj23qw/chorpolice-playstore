/**
 * Pure validation for a client's RECONNECT_REQUEST (host side).
 *
 * Kept free of Redux/React-Native imports so it can be unit-tested.
 *
 * Identity (room + match + player + session token + device) is what makes a
 * reconnect legitimate. Previously the host additionally required that it had
 * ALREADY noticed the drop (open reconnect window AND player status
 * RECONNECTING/DISCONNECTED). Those conditions were effectively never true:
 *  - the host never set RECONNECTING on stale peers, and
 *  - quick Wi-Fi blips (< heartbeat stale threshold) re-connect before the host
 *    notices anything,
 * so every reconnect was rejected and the client's local 15s timer dismissed
 * the match and forfeited its stake even though the TCP link had recovered.
 */

export type ReconnectCandidate = {
  sessionToken?: string;
  deviceId?: string;
  connectionStatus?: string;
};

export type ReconnectRequestInput = {
  packet: {
    playerId?: string;
    sessionToken?: string | null;
    roomCode?: string | null;
    deviceId?: string | null;
    matchId?: string | null;
  };
  hostRoomCode: string | null | undefined;
  hostMatchId: string | null | undefined;
  player: ReconnectCandidate | undefined;
};

export type ReconnectDecision =
  | { ok: true }
  | { ok: false; reason: "wrong_room" | "timeout" | "invalid_identity" };

export const evaluateReconnectRequest = ({
  packet,
  hostRoomCode,
  hostMatchId,
  player,
}: ReconnectRequestInput): ReconnectDecision => {
  if (packet.roomCode !== hostRoomCode) {
    return { ok: false, reason: "wrong_room" };
  }

  // Match already dismissed/replaced, or player no longer seated (e.g. replaced
  // by a bot after the window expired) → too late to come back.
  const isMatchValid = !packet.matchId || packet.matchId === hostMatchId;
  if (!player || !isMatchValid || player.connectionStatus === "BOT_REPLACED") {
    return { ok: false, reason: "timeout" };
  }

  // A seated human always has a host-issued token; never accept an empty one.
  const tokenMatches =
    !!player.sessionToken && player.sessionToken === packet.sessionToken;
  const deviceMatches = !player.deviceId || player.deviceId === packet.deviceId;

  if (!tokenMatches || !deviceMatches) {
    return { ok: false, reason: "invalid_identity" };
  }

  return { ok: true };
};
