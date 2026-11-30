/**
 * SEC-02: player objects sent over the network must never expose another
 * player's host-issued `sessionToken` (it authorises RECONNECT_REQUEST) or the
 * host's view of any `deviceId`.
 *
 * Pure (no React Native / Redux imports) so it can be unit-tested.
 */

type NetPlayer = { id: string; sessionToken?: string; deviceId?: string };

/**
 * Returns a copy of `players` safe to send to `recipientPlayerId`:
 * - every `deviceId` is removed;
 * - every `sessionToken` is removed EXCEPT the recipient's own seat.
 * Pass `null` when the recipient is unknown/broadcast: all tokens are removed.
 */
export const redactPlayersForRecipient = <T extends NetPlayer>(
  players: readonly T[],
  recipientPlayerId: string | null | undefined,
): T[] =>
  players.map((player) => {
    const { sessionToken, deviceId: _deviceId, ...rest } = player;
    if (recipientPlayerId && player.id === recipientPlayerId && sessionToken) {
      return { ...rest, sessionToken } as unknown as T;
    }
    return rest as unknown as T;
  });

/** Minimal public view of a player (no credentials, no identifiers). */
export const publicPlayerView = (player: {
  id: string;
  name?: string;
  avatarId?: number;
  isBot?: boolean;
}) => ({
  id: player.id,
  name: player.name,
  avatarId: player.avatarId,
  isBot: player.isBot,
});
