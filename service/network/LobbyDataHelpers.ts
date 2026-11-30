import Constants from "expo-constants";
import { NETWORK } from "@/constants/Networking";
import type { SessionPlayer } from "@/redux/reducers/sessionSlice";
import { getOrCreateInstallDeviceId } from "@/storage/userStorage";
import { redactPlayersForRecipient } from "./playerRedaction";

export { redactPlayersForRecipient };

export const buildJoinPacket = (state: any, walletCoins: number) => {
  if (!state.localPlayerId) return null;
  const appVersion = Constants.expoConfig?.version || "7.7.0";
  return {
    type: NETWORK.PLAYER_JOIN,
    roomCode: state.roomCode,
    appVersion,
    player: {
      id: state.localPlayerId,
      name: (state.localPlayerName || "User").trim(),
      avatarId: state.localAvatarId || 1,
      isBot: false,
      coins: walletCoins,
      // SEC-03: session.deviceId was never set (always null), so the host never
      // recorded a device. Send the persistent per-install identifier instead.
      deviceId: state.deviceId || getOrCreateInstallDeviceId(),
    },
  };
};

export const sanitizeJoiningPlayer = (
  player: Partial<SessionPlayer> | undefined,
  fallbackId: string,
  humanIndex: number = 1
): SessionPlayer => ({
  id: player?.id || fallbackId,
  name: player?.name?.trim() || `PLAYER_${humanIndex}`,
  avatarId: typeof player?.avatarId === "number" && player.avatarId > 0 ? player.avatarId : 1,
  isBot: Boolean(player?.isBot),
  coins: typeof player?.coins === "number" ? player.coins : 0,
});

export const checkLobbyDataChanged = (existing: SessionPlayer, incoming: SessionPlayer): boolean => {
  return (
    existing.name !== incoming.name ||
    existing.avatarId !== incoming.avatarId ||
    existing.coins !== incoming.coins
  );
};
