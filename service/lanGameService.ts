import { NETWORK } from "../constants/Networking";
import { PacketRouter } from "@/service/PacketRouter";
import { updateDebugMetric, logLanDebug } from "./observability/DebugService";
import { HeartbeatService } from "./network/HeartbeatService";
import { GameSessionTransport } from "./network/GameSessionTransport";
import { isLobbyPresenceToastAllowed } from "./network/LobbyToastVisibility";
import store from "@/redux/store";
import { 
  setPlayerConnectionStatus, 
  setLocalReconnecting, 
  tickReconnectTimeout,
  clearSession,
  setConnectionStatus,
  setSessionError,
  setSettlementStatus
} from "@/redux/reducers/sessionSlice";
import { ChorPoliceEngine } from "./ChorPoliceEngine";
import { QuizEngine } from "./QuizEngine";
import { toast } from "@/components/feedback/toast";
import NetInfo from "@react-native-community/netinfo";
import { registerIncomingPacketHandler, notifyGenericListeners } from "@/service/packetDispatcher";
import { 
  startReconnectWindow, 
  resolveReconnectSuccess, 
  resolveReconnectFailed, 
  clearReconnectState,
  ReconnectReason
} from "@/redux/reducers/reconnectSlice";
import { refundCoins, forfeitCoins } from "@/features/wallet/walletSlice";
import { router } from "expo-router";
import { stopIpDetectionLoop } from "./HostIpDetector";
import { evaluateReconnectRequest } from "./network/reconnectValidation";
import { redactPlayersForRecipient } from "./network/playerRedaction";
import {
  pruneSettlementLedger,
  shouldApplyDismissalSettlement,
  type SettlementLedger,
} from "./settlementLedger";
import { getOrCreateInstallDeviceId } from "@/storage/userStorage";

const reconnectTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
const reconnectIntervals: Map<string, ReturnType<typeof setInterval>> = new Map();
let unsubscribeNetInfo: (() => void) | null = null;

// 🔥 IDEMPOTENT SETTLEMENT LEDGER: Ensures coins are only settled once per match
// (pruning + current-match guard live in ./settlementLedger — BUG-25).
const matchSettlementLedger: SettlementLedger = {};
const pruneLedger = (justSettledMatchId?: string | null) =>
  pruneSettlementLedger(matchSettlementLedger, [
    justSettledMatchId,
    store.getState().session.economy.matchId,
  ]);

/**
 * Force clear all pending reconnection timers and intervals.
 * Critical for preventing stale timeouts after match end or host leave.
 */
export const cleanupAllReconnectionTimers = () => {
  console.log(`🧹 [LAN] Cleaning up ${reconnectTimers.size} reconnection timers.`);
  reconnectTimers.forEach(clearTimeout);
  reconnectTimers.clear();
  reconnectIntervals.forEach(clearInterval);
  reconnectIntervals.clear();
};


type PacketListener = (packet: any, sourceIp?: string) => void;

const listeners: Set<PacketListener> = new Set();

const debugLogger = (role: string, packet: any, metadata: string = "N/A") => {
  if (!__DEV__) {
    return;
  }

  const timestamp = new Date().toISOString();
  const summary = JSON.stringify(packet).substring(0, 100);
  console.log(
    `[DEBUG][${timestamp}][${role}][${packet.type}][${summary}] - Meta: ${metadata}`,
  );
};

const notifyListeners = (packet: any, sourceIp?: string) => {
  listeners.forEach((listener) => {
    try {
      listener(packet, sourceIp);
    } catch (e) {
      if (__DEV__) console.log("[LAN] Listener error:", e);
    }
  });
};

// SEC-04: lets game engines map a packet's source connection to the player
// the HOST registered for it (never a client-supplied id or role).
PacketRouter.setSenderIdentityResolver((sourceIp) =>
  GameSessionTransport.getSnapshot().isHost
    ? GameSessionTransport.getPlayerIdByIp(sourceIp)
    : undefined,
);

PacketRouter.setBroadcastHandler((packet) => {
  handleIncomingPacket(packet);

  if (GameSessionTransport.getSnapshot().isHost && !GameSessionTransport.isClosing) {
    GameSessionTransport.sendToClients(packet);
  }
});

export const subscribeToPackets = (listener: PacketListener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const clearAllListeners = () => {
  console.log(`🧹 [LAN] Clearing ${listeners.size} stale packet listeners.`);
  listeners.clear();
};

const configureSession = ({
  isHost,
  localPlayerId,
  hostIp = null,
}: {
  isHost: boolean;
  localPlayerId: string;
  hostIp?: string | null;
}) => {
  GameSessionTransport.start({
    isHost,
    localPlayerId,
    hostIp,
    onPacket: (packet, sourceIp) => handleIncomingPacket(packet, sourceIp),
  });
};

export const setSessionHostIp = (hostIp: string | null, hostPort?: number) => {
  GameSessionTransport.setHostIp(hostIp, hostPort);
};

export const getSessionContext = () => GameSessionTransport.getSnapshot();

export const registerRemotePeer = (playerId: string, sourceIp?: string) => {
  if (!sourceIp || !GameSessionTransport.getSnapshot().isHost) {
    return;
  }

  GameSessionTransport.registerPeer(playerId, sourceIp);
  HeartbeatService.addClient(sourceIp);
};

export const unregisterRemotePeer = (playerId: string) => {
  const peerIp = GameSessionTransport.getIpByPlayerId(playerId);
  if (peerIp) {
    HeartbeatService.removeClient(peerIp);
  }
  GameSessionTransport.unregisterPeer(playerId);
};

export const sendPacketToHost = (packet: any) => {
  if (GameSessionTransport.isClosing) return;
  GameSessionTransport.sendToHost(packet);
};

export const sendPacketToPeer = (ip: string, packet: any) => {
  if (GameSessionTransport.isClosing) return;
  GameSessionTransport.sendToPeer(ip, packet);
};

export const broadcastPacket = (
  packet: any,
  options: { processLocally?: boolean } = {},
) => {
  const { processLocally = true } = options;

  if (processLocally) {
    handleIncomingPacket(packet);
  }

  if (GameSessionTransport.getSnapshot().isHost && !GameSessionTransport.isClosing) {
    GameSessionTransport.sendToClients(packet);
  }
};

/**
 * Client-side: Attempt to reconnect to the host.
 */
export const reconnectToHost = async (hostIp: string, playerId: string) => {
  if (GameSessionTransport.isClosing) return;
  
  console.log(`📡 [LAN] Attempting reconnection to ${hostIp} for ${playerId}...`);
  
  try {
    // 1. Re-initialize transport as client
    await GameSessionTransport.start({
      isHost: false,
      localPlayerId: playerId,
      hostIp,
      onPacket: (packet, sourceIp) => handleIncomingPacket(packet, sourceIp),
    });

    // 2. Send RECONNECT_REQUEST with hardened identity
    const state = store.getState().session;
    GameSessionTransport.sendToHost({
      type: NETWORK.RECONNECT_REQUEST,
      playerId,
      sessionToken: state.sessionToken,
      roomCode: state.roomCode,
      // SEC-03: identifier only (matches what the join packet sent).
      deviceId: state.deviceId || getOrCreateInstallDeviceId(),
      sessionId: GameSessionTransport.getCurrentSessionId(),
    });

    // 3. Restart heartbeat
    startHeartbeat(false);
  } catch (e) {
    console.warn("📡 [LAN] Reconnection attempt failed:", e);
  }
};



/**
 * CRITICAL: Stop heartbeat FIRST, then stop transport.
 * This ordering prevents heartbeat from attempting to write to destroyed sockets.
 */
export const stopSession = async () => {
  console.log("[TCP_DEBUG] STOP_SESSION_START");
  cleanupAllReconnectionTimers();
  HeartbeatService.stop();
  if (unsubscribeNetInfo) {
    unsubscribeNetInfo();
    unsubscribeNetInfo = null;
  }
  store.dispatch(setConnectionStatus("IDLE"));
  await GameSessionTransport.stop();
  console.log("[TCP_DEBUG] STOP_SESSION_DONE");
};

/**
 * 🔥 POST-MATCH TRANSPORT-ONLY CLEANUP
 * 
 * Shuts down all LAN networking (heartbeat, TCP, listeners, reconnect timers)
 * WITHOUT clearing Redux result/score data.
 * 
 * Idempotent: safe to call multiple times from different triggers
 * (final result dispatch, screen unmount, back press, etc.)
 * 
 * @param opts.reason - Why cleanup is happening (for debug logs)
 * @param opts.preserveResult - Must be true; exists as a safety contract
 */
let isMatchCleaningUp = false;

/**
 * Stops all background network resources (heartbeat, timers, listeners, TCP transport).
 * Safe to call anytime (idempotent). Does not mark a match as completed or set guards.
 */
export const cleanupStaleNetworkResources = async (opts: { reason: string }) => {
  console.log(`[LAN][CLEANUP] Cleaning stale network resources (reason=${opts.reason})`);
  try {
    stopIpDetectionLoop();
    HeartbeatService.stop();
    cleanupAllReconnectionTimers();
    if (unsubscribeNetInfo) {
      unsubscribeNetInfo();
      unsubscribeNetInfo = null;
    }
    clearAllListeners();
    store.dispatch(clearReconnectState());
    store.dispatch(setConnectionStatus("IDLE"));
    await GameSessionTransport.stop();
    console.log("[LAN][CLEANUP] Stale network resources cleaned");
  } catch (e) {
    console.warn("[LAN][CLEANUP] Stale cleanup error (non-fatal):", e);
  }
};

export const cleanupAfterMatchCompleted = async (opts: {
  reason: string;
  preserveResult?: boolean;
} = { reason: "completed" }) => {
  // ── IDEMPOTENCY GUARD ──
  if (isMatchCleaningUp) {
    console.log(`[CP][LAN] Cleanup already in progress, skipping duplicate (reason=${opts.reason})`);
    return;
  }
  isMatchCleaningUp = true;

  console.log(`[CP][LAN] Final result reached, starting match cleanup (reason=${opts.reason})`);

  try {
    await cleanupStaleNetworkResources({ reason: opts.reason });
    console.log("[CP][LAN] Match cleanup complete");
  } finally {
    // Reset the guard after a brief delay to allow any trailing calls to be caught
    setTimeout(() => { isMatchCleaningUp = false; }, 2000);
  }
};

export const markMatchSettledLocally = (matchId: string) => {
  if (!matchId) return;
  matchSettlementLedger[matchId] = {
    settled: true,
    settlementType: "completed",
    refundedPlayerIds: [],
    penalizedPlayerIds: [],
  };
  pruneLedger(matchId);
};

// Re-export from leaf module to avoid breaking existing consumers
import { normalizePeerIp } from "./network/normalizePeerIp";
export { normalizePeerIp };

export const handleIncomingPacket = (packet: any, rawSourceIp?: string) => {
  if (__DEV__) {
    console.log(`🌐 [LAN] handleIncomingPacket: type=${packet?.type} source=${rawSourceIp || "LOCAL"}`);
  }
  if (GameSessionTransport.isClosing) {
    if (__DEV__) {
      console.log(`🌐 [LAN] Packet dropped: Transport is closing. type=${packet?.type}`);
    }
    return;
  }

  const sourceIp = normalizePeerIp(rawSourceIp);
  if (!packet || typeof packet !== "object" || !packet.type) {
    if (__DEV__) {
      console.warn("⚠️ [Network] Received malformed or empty packet. Ignoring.", packet);
    }
    return;
  }


  debugLogger("RECEIVER", packet, sourceIp || "LOCAL");
  updateDebugMetric("lastPacketType", packet.type);

  if (sourceIp) {
    // FIX-3: Reset heartbeat on EVERY valid app-protocol packet
    if (__DEV__ && (packet.type === NETWORK.PING || packet.type === NETWORK.PONG)) {
      // Only log PING/PONG at debug level to avoid log spam
    } else if (__DEV__) {
      console.log(`[Heartbeat] Reset tracker for peerIp=${sourceIp} (packet: ${packet.type})`);
    }
    HeartbeatService.resetTracker(sourceIp);
  }

  if (packet.type === "LOCAL_SOCKET_CLOSED") {
    console.log("[LAN][MATCH] Local socket closed. Triggering soft reconnect flow.");
    const s = store.getState().session;
    const isHost = s.isHost;
    const phase = s.gamePhase;
    
    // Only trigger if during an active match
    if (phase !== "idle" && phase !== "final_result" && phase !== "finished") {
      const localId = s.localPlayerId || (isHost ? "host" : "client");

      // BUG-FIX (P1): every reconnect attempt that times out closes the socket
      // again. Each close used to restart the overlay deadline AND overwrite the
      // dismissal timer without clearing it, so an orphaned earlier timer could
      // dismiss the match while the UI still showed seconds remaining.
      const reconnect = store.getState().reconnect;
      if (reconnectTimers.has(localId) && reconnect.isActive && reconnect.disconnectedPlayerId === localId) {
        if (__DEV__) console.log("[LAN][MATCH] Reconnect window already running; ignoring repeat socket close.");
        return;
      }
      if (reconnectTimers.has(localId)) {
        clearTimeout(reconnectTimers.get(localId));
        reconnectTimers.delete(localId);
      }

      const deadlineAt = Date.now() + 15000;
      const matchId = s.economy.matchId || ChorPoliceEngine.state.matchId;

      const reconnectPacket = {
        type: NETWORK.PLAYER_RECONNECTING,
        disconnectedPlayerId: localId,
        disconnectedPlayerName: s.localPlayerName || (isHost ? "Host" : "Client"),
        disconnectedPlayerAvatar: s.localAvatarId || 1,
        deadlineAt,
        reason: (isHost ? "host_lost" : "client_lost") as ReconnectReason,
        matchId
      };

      handleIncomingPacket(reconnectPacket);
      broadcastPacket(reconnectPacket, { processLocally: false });

      // Set timeout to dismiss match
      const timer = setTimeout(() => {
        if (!store.getState().reconnect.isActive) return;
        console.log(`📡 [LAN] Recovery window expired for ${localId}. Dismissing match.`);
        console.log("[LAN][MATCH] Reconnect window expired, disconnect confirmed");
        
        const failPacket = {
          type: NETWORK.RECONNECT_FAILED_MATCH_DISMISSED,
          matchId,
          faultyPlayerId: localId,
          faultyPlayerName: s.localPlayerName || (isHost ? "Host" : "Client"),
          reason: "reconnect_timeout",
          coinPolicy: {
            refundInnocentPlayers: true,
            forfeitFaultyPlayerStake: true
          }
        };

        handleIncomingPacket(failPacket);
        broadcastPacket(failPacket, { processLocally: false });
        reconnectTimers.delete(localId);
      }, 15000);

      reconnectTimers.set(localId, timer);
    }
    return;
  }

  if (packet.type === NETWORK.PING) {
    notifyListeners(packet, sourceIp);
    if (sourceIp && !GameSessionTransport.isClosing) {
      GameSessionTransport.sendToPeer(sourceIp, {
        type: NETWORK.PONG,
        timestamp: packet.timestamp,
      });
    }
    return;
  }

  if (packet.type === NETWORK.PONG) {
    notifyListeners(packet, sourceIp);
    const now = Date.now();
    updateDebugMetric("latency", now - (packet.timestamp || now));
    return;
  }

  if (
    packet.type === NETWORK.PLAYER_LEAVE &&
    packet.playerId &&
    GameSessionTransport.getSnapshot().isHost
  ) {
    // 🔥 Clear any active reconnection window for this player
    if (reconnectTimers.has(packet.playerId)) {
      clearTimeout(reconnectTimers.get(packet.playerId));
      reconnectTimers.delete(packet.playerId);
    }
    if (reconnectIntervals.has(packet.playerId)) {
      clearInterval(reconnectIntervals.get(packet.playerId));
      reconnectIntervals.delete(packet.playerId);
    }
    
    unregisterRemotePeer(packet.playerId);
  }

  // ── RECONNECT HANDLING ──

  if (packet.type === NETWORK.RECONNECT_REQUEST) {
    const isHost = GameSessionTransport.getSnapshot().isHost;
    if (isHost && sourceIp) {
      const { playerId } = packet;
      const state = store.getState().session;

      console.log(`📡 [LAN] Validation check for ${playerId} from ${sourceIp}`);

      // 1. Validation Logic (identity-based — see reconnectValidation.ts)
      const player = state.players.find(p => p.id === playerId);
      const decision = evaluateReconnectRequest({
        packet,
        hostRoomCode: state.roomCode,
        hostMatchId: state.economy.matchId,
        player,
      });

      if (!decision.ok) {
        console.warn(`📡 [LAN] Rejecting reconnect for ${playerId}: reason=${decision.reason}, status=${player?.connectionStatus}`);

        GameSessionTransport.sendToPeer(sourceIp, {
          type: NETWORK.RECONNECT_FAIL,
          reason: decision.reason,
        });
        return;
      }

      // Duplicate request while the player is already healthy on this exact IP
      // (the client overlay retries every 3s): re-ack to the requester only, do
      // not re-broadcast resume packets or toast again.
      const alreadyHealthy =
        player?.connectionStatus !== "RECONNECTING" &&
        player?.connectionStatus !== "DISCONNECTED" &&
        GameSessionTransport.getIpByPlayerId(playerId) === sourceIp &&
        !reconnectTimers.has(playerId);

      console.log(`✅ [LAN] Reconnect validated for ${playerId}`);
      
      // Clear any pending bot replacement timers
      if (reconnectTimers.has(playerId)) {
        clearTimeout(reconnectTimers.get(playerId));
        reconnectTimers.delete(playerId);
      }
      if (reconnectIntervals.has(playerId)) {
        clearInterval(reconnectIntervals.get(playerId));
        reconnectIntervals.delete(playerId);
      }

      // Register the new IP for this playerId
      GameSessionTransport.registerPeer(playerId, sourceIp);
      HeartbeatService.addClient(sourceIp);

      // Store the session token locally in Redux for this player
      store.dispatch(setPlayerConnectionStatus({ playerId, status: "CONNECTED" }));

      const matchId = state.economy.matchId || ChorPoliceEngine.state.matchId;
      const resumePacket = {
        type: NETWORK.PLAYER_RECONNECTED,
        matchId,
        playerId
      };

      // Send FULL state sync.
      // BUG-FIX: include gameType/matchId and the CP investigation state, and only
      // attach quizState for quiz matches — a stale QuizEngine.state from a
      // previous quiz used to re-initialise the CP match economy on the client.
      const isQuizMatch = state.gameType === "QUIZ";
      const syncPacket = {
        type: NETWORK.SYNC_STATE,
        gameType: state.gameType,
        matchId,
        roomCode: state.roomCode,
        // SEC-02: only the reconnecting player's own token.
        players: redactPlayersForRecipient(state.players, playerId),
        currentRound: state.currentRound,
        totalRounds: state.totalRounds,
        roles: state.roles,
        policeIndex: state.policeIndex,
        kingIndex: state.kingIndex,
        thiefIndex: state.thiefIndex,
        advisorIndex: state.advisorIndex,
        isRoundActive: state.isRoundActive,
        stake: state.stake,
        scores: ChorPoliceEngine.state.scores,
        investigationTargets: isQuizMatch ? undefined : ChorPoliceEngine.state.investigationTargets,
        selectedTargetId: isQuizMatch ? undefined : ChorPoliceEngine.state.selectedTargetId,
        gamePhase: state.gamePhase,
        quizState: isQuizMatch ? QuizEngine.state : undefined,
      };

      if (alreadyHealthy) {
        // Host never saw the drop: ack only the requester so its local overlay clears.
        GameSessionTransport.sendToPeer(sourceIp, resumePacket);
        GameSessionTransport.sendToPeer(sourceIp, { type: NETWORK.RECONNECT_SUCCESS, playerId });
        GameSessionTransport.sendToPeer(sourceIp, syncPacket);
        return;
      }

      // 🔥 CHESS.COM STYLE: Notify everyone to clear the overlay
      handleIncomingPacket(resumePacket); // Clear host overlay
      broadcastPacket(resumePacket, { processLocally: false }); // Clear client overlays

      // Broadcast legacy status for older components
      broadcastPacket({
        type: "RECONNECT_STATUS",
        playerId,
        status: "CONNECTED"
      });

      broadcastPacket({
        type: NETWORK.RECONNECT_SUCCESS,
        playerId,
      });

      GameSessionTransport.sendToPeer(sourceIp, syncPacket);
      if (isLobbyPresenceToastAllowed(state)) {
        toast.info("Player reconnected", `${player?.name} joined back.`);
      }
    }
    return;
  }

  if (packet.type === NETWORK.RECONNECT_SUCCESS) {
    const localId = store.getState().session.localPlayerId;
    if (packet.playerId === localId) {
      console.log("✅ [LAN] Successfully reconnected to host!");
      store.dispatch(setLocalReconnecting({ isReconnecting: false }));
      toast.success("Reconnected", "Connection restored.");
    }
    return;
  }

  if (packet.type === NETWORK.RECONNECT_FAIL) {
    const localId = store.getState().session.localPlayerId;
    console.warn(`📡 [LAN] Reconnection FAILED: ${packet.reason}`);
    store.dispatch(setLocalReconnecting({ isReconnecting: false }));
    toast.error("Reconnection Rejected", packet.reason || "Validation failed.");
    return;
  }

  if (packet.type === NETWORK.SYNC_STATE) {
    const state = store.getState().session;
    const isHost = GameSessionTransport.getSnapshot().isHost;
    
    // Only clients should accept SYNC_STATE
    if (isHost) return;

    // Verify source IP matches known hostIp
    if (sourceIp !== state.hostIp) {
      console.warn(`📡 [LAN] Ignoring SYNC_STATE from non-host IP: ${sourceIp}`);
      return;
    }

    // Verify room code
    if (packet.roomCode && state.roomCode && packet.roomCode !== state.roomCode) {
      console.warn(`📡 [LAN] Ignoring SYNC_STATE for wrong room: ${packet.roomCode}`);
      return;
    }
    
    console.log("🔄 [LAN] Authoritative state sync accepted from host.");
  }

  if (packet.type === "RECONNECT_STATUS") {
    store.dispatch(setPlayerConnectionStatus({ playerId: packet.playerId, status: packet.status }));
    return;
  }

  if (packet.type === NETWORK.UPDATE_REQUIRED) {
    console.warn(`[LAN] Update required received: ${packet.latestVersion}`);
    store.dispatch(setConnectionStatus("ERROR"));
    store.dispatch(setSessionError(
      "Update required: Please update to v" + (packet.latestVersion || "latest") + " to join multiplayer."
    ));
    void cleanupStaleNetworkResources({ reason: "update_required" });
    setTimeout(() => {
      store.dispatch(clearSession());
      router.replace("/mode-select");
    }, 1500);
    return;
  }

  // ── CHESS.COM STYLE RECONNECT PACKETS ──

  if (packet.type === NETWORK.PLAYER_RECONNECTING) {
    const { disconnectedPlayerId, disconnectedPlayerName, disconnectedPlayerAvatar, deadlineAt, reason, matchId } = packet;
    console.log(`[RECONNECT] start player=${disconnectedPlayerName} reason=${reason} deadlineAt=${deadlineAt}`);
    
    store.dispatch(startReconnectWindow({
      disconnectedPlayerId,
      disconnectedPlayerName,
      disconnectedPlayerAvatar,
      deadlineAt,
      reason,
      matchId
    }));
    return;
  }

  if (packet.type === NETWORK.PLAYER_RECONNECTED) {
    console.log(`[RECONNECT] success resume matchId=${packet.matchId} for player=${packet.playerId}`);
    console.log("[LAN][MATCH] Reconnect succeeded, no penalty");
    // BUG-21: only clear the overlay for the player who actually came back —
    // a different player's window (or a host_lost overlay for someone else)
    // must stay up. "host" overlays clear when the host acks THIS device.
    const rc = store.getState().reconnect;
    const localId = store.getState().session.localPlayerId;
    const clearsOverlay =
      !rc.disconnectedPlayerId ||
      rc.disconnectedPlayerId === packet.playerId ||
      (rc.disconnectedPlayerId === "host" && packet.playerId === localId);
    if (clearsOverlay) {
      store.dispatch(resolveReconnectSuccess());
    }
    return;
  }

  if (packet.type === NETWORK.RECONNECT_FAILED_MATCH_DISMISSED) {
    const { matchId, faultyPlayerId, faultyPlayerName, coinPolicy } = packet;
    console.log(`[RECONNECT] failed timeout faultyPlayer=${faultyPlayerName}`);
    
    const economy = store.getState().session.economy;
    if (economy.matchId === matchId && economy.settlementStatus === "SETTLED") {
      console.log("[CP][MONEY] Abnormal dismissal ignored: match already settled");
      console.log("[LAN][MATCH] Final result already settled, ignoring disconnect");
      logLanDebug("[CP][LAN] Final result wins over reconnect failure");
      cleanupAllReconnectionTimers?.();
      return;
    }

    store.dispatch(resolveReconnectFailed());
    
    // Handle settlement locally for this client
    // BUG-25 / financial correctness: settle at most once, and only for the
    // match this device is actually in (a late packet for an older match must
    // never refund or forfeit coins in the current one).
    if (shouldApplyDismissalSettlement(matchSettlementLedger, matchId, economy.matchId)) {
      const localId = store.getState().session.localPlayerId;
      if (localId === faultyPlayerId) {
        const state = store.getState().session;
        const stakeDebited = state.economy.stakeDebited;
        const stakeAmount = state.economy.stakeAmount || state.stake;
        if (coinPolicy.forfeitFaultyPlayerStake && !stakeDebited) {
          console.log(`[RECONNECT] settlement forfeit player=${localId} amount=${stakeAmount}`);
          console.log("[LAN][MONEY] Faulty player forfeits stake");
          store.dispatch(forfeitCoins(stakeAmount));
        } else {
          console.log(`[RECONNECT] settlement skip_forfeit (already debited) player=${localId}`);
        }
      } else if (coinPolicy.refundInnocentPlayers) {
        const state = store.getState().session;
        const stakeDebited = state.economy.stakeDebited;
        const stakeAmount = state.economy.stakeAmount || state.stake;
        if (stakeDebited) {
          console.log(`[RECONNECT] settlement refund player=${localId} amount=${stakeAmount}`);
          console.log("[LAN][MONEY] Innocent player refund guarded");
          store.dispatch(setSettlementStatus("REFUNDED"));
          store.dispatch(refundCoins(stakeAmount));
          // 🔥 Add the requested "Safe Money" toast
          toast.success("Your Money is Safe", `Stake of ${stakeAmount} coins has been refunded to your wallet.`);
        } else {
          console.log(`[RECONNECT] settlement skip_refund (not debited) player=${localId}`);
        }
      }
      
      matchSettlementLedger[matchId] = {
        settled: true,
        settlementType: "dismissed_reconnect_failed",
        faultyPlayerId,
        refundedPlayerIds: localId !== faultyPlayerId ? [localId!] : [],
        penalizedPlayerIds: localId === faultyPlayerId ? [localId!] : []
      };
      pruneLedger(matchId);
    }

    toast.error("Match Dismissed", `${faultyPlayerName} failed to reconnect.`);
    
    setTimeout(() => {
      console.log("[RECONNECT] cleanup complete");
      store.dispatch(clearReconnectState());
      store.dispatch(clearSession());
      router.replace("/mode-select");
    }, 3000);
    return;
  }

  notifyListeners(packet, sourceIp);
  if (__DEV__) {
    console.log(`🌐 [LAN] HANDOFF TO ROUTER: ${packet.type}`);
  }
  PacketRouter.route(packet, sourceIp);
  
  // 🛡️ Dispatch to decoupled listeners (e.g. Bots)
  notifyGenericListeners(packet, sourceIp);
};

// 🖇️ Register this handler to the dispatcher bridge
registerIncomingPacketHandler(handleIncomingPacket);

let apIsolationCallback: (() => void) | null = null;

export const setApIsolationHandler = (handler: (() => void) | null) => {
  apIsolationCallback = handler;
};

export const startHeartbeat = (isHost: boolean) => {
  const context = GameSessionTransport.getSnapshot();
  console.log(`[TCP_DEBUG] HEARTBEAT_INIT isHost=${isHost}`);
  
  HeartbeatService.start({
    onPing: (packet) => {
      const phase = store.getState().session.gamePhase;
      // Guard: don't send pings if transport is closing or match is concluded
      if (GameSessionTransport.isClosing || phase === "final_result" || phase === "finished") {
        if (__DEV__) console.log(`[TCP] heartbeat skipped: phase=${phase}`);
        return;
      }

      if (isHost) {
        GameSessionTransport.sendToClients(packet);
      } else if (context.hostIp) {
        // Double check liveness before host ping
        if (GameSessionTransport.isConnectedTo(context.hostIp)) {
          GameSessionTransport.sendToHost(packet);
        } else {
          if (__DEV__) console.log(`[TCP] heartbeat skipped: host socket not connected`);
        }
      }
    },
    onStale: (ip) => {
      // Guard: don't process stale events if transport is closing
      if (GameSessionTransport.isClosing) return;

      if (isHost) {
        const playerId = GameSessionTransport.getPlayerIdByIp(ip);
        if (!playerId) {
          HeartbeatService.removeClient(ip);
          return;
        }

        const phase = store.getState().session.gamePhase;
        if (phase === "idle" || phase === "finished" || phase === "final_result") {
          // Normal disconnect logic: cleanup socket but don't disrupt results UI
          unregisterRemotePeer(playerId);

          // Only broadcast/process leave if we are NOT in the final result screen.
          // Results are immutable in Redux once match concludes.
          if (phase === "idle") {
            const leavePacket = {
              type: NETWORK.PLAYER_LEAVE,
              playerId,
              reason: "heartbeat_timeout",
            };
            GameSessionTransport.sendToClients(leavePacket);
            handleIncomingPacket(leavePacket, ip);
          } else {
            if (__DEV__) console.log(`[TCP] Peer ${playerId} left during ${phase}. Ignoring UI update.`);
          }
        } else {
          // Mid-game: Trigger 15s reconnection window
          console.log("[LAN][MATCH] Connection unstable, starting reconnect window");
          
          const s = store.getState().session;
          const player = s.players.find(p => p.id === playerId);
          const deadlineAt = Date.now() + 15000;
          const matchId = s.economy.matchId || ChorPoliceEngine.state.matchId;

          const reconnectPacket = {
            type: NETWORK.PLAYER_RECONNECTING,
            disconnectedPlayerId: playerId,
            disconnectedPlayerName: player?.name || "Player",
            disconnectedPlayerAvatar: player?.avatarId || 1,
            deadlineAt,
            reason: "heartbeat_timeout" as ReconnectReason,
            matchId
          };

          // Mark the seat as reconnecting so UI + reconnect bookkeeping agree.
          store.dispatch(setPlayerConnectionStatus({ playerId, status: "RECONNECTING" }));

          // Update host state and broadcast to everyone else
          handleIncomingPacket(reconnectPacket); // Process locally to show overlay on host
          broadcastPacket(reconnectPacket, { processLocally: false });

          if (reconnectTimers.has(playerId)) {
            clearTimeout(reconnectTimers.get(playerId));
            reconnectTimers.delete(playerId);
          }

          // Set timeout to dismiss match
          const timer = setTimeout(() => {
            const state = store.getState().session;
            if (state.economy.settlementStatus === "SETTLED") {
              console.log("[CP][LAN] Late timeout ignored after settlement");
              reconnectTimers.delete(playerId);
              return;
            }

            console.log("[LAN][MATCH] Reconnect window expired, disconnect confirmed");
            
            const failPacket = {
              type: NETWORK.RECONNECT_FAILED_MATCH_DISMISSED,
              matchId,
              faultyPlayerId: playerId,
              faultyPlayerName: player?.name || "Player",
              reason: "reconnect_timeout",
              coinPolicy: {
                refundInnocentPlayers: true,
                forfeitFaultyPlayerStake: true
              }
            };

            handleIncomingPacket(failPacket);
            broadcastPacket(failPacket, { processLocally: false });

            reconnectTimers.delete(playerId);
          }, 15000);

          reconnectTimers.set(playerId, timer);
        }
      } else {
        // Client side: Host is stale
        console.log(`📡 [LAN] Host at ${ip} is stale. Starting 60s reconnection overlay.`);
        
        const s = store.getState().session;
        const deadlineAt = Date.now() + 60000;
        const matchId = s.economy.matchId || ChorPoliceEngine.state.matchId;

        const reconnectPacket = {
          type: NETWORK.PLAYER_RECONNECTING,
          disconnectedPlayerId: "host",
          disconnectedPlayerName: "Host",
          disconnectedPlayerAvatar: 1,
          deadlineAt,
          reason: "host_lost" as ReconnectReason,
          matchId
        };

        handleIncomingPacket(reconnectPacket);

        if (reconnectTimers.has("host")) {
          clearTimeout(reconnectTimers.get("host"));
          reconnectTimers.delete("host");
        }

        const timer = setTimeout(() => {
          const state = store.getState().session;
          if (state.economy.settlementStatus === "SETTLED") {
            console.log("[CP][LAN] Late timeout ignored after settlement");
            reconnectTimers.delete("host");
            return;
          }

          console.log(`📡 [LAN] Host recovery window expired. Dismissing match locally.`);
          
          const failPacket = {
            type: NETWORK.RECONNECT_FAILED_MATCH_DISMISSED,
            matchId,
            faultyPlayerId: "host",
            faultyPlayerName: "Host",
            reason: "reconnect_timeout",
            coinPolicy: {
              refundInnocentPlayers: true,
              forfeitFaultyPlayerStake: false // Host already disconnected, client just refunds self
            }
          };

          handleIncomingPacket(failPacket);
          reconnectTimers.delete("host");
        }, 60000);

        reconnectTimers.set("host", timer);
      }
    },
    onApIsolation: () => {
      if (__DEV__) {
        console.warn("[LAN] AP Isolation detected — TCP failed on same Wi-Fi");
      }
      apIsolationCallback?.();
    },
    // FIX: Inject socket-liveness check to avoid circular import
    isConnectedTo: (ip) => GameSessionTransport.isConnectedTo(ip),
  });

  // If we are a client, immediately add the host IP to the monitor list
  if (!isHost && context.hostIp) {
    HeartbeatService.addClient(context.hostIp);
  }

  // Monitor network connectivity via NetInfo (Soft log only during match)
  if (unsubscribeNetInfo) {
    unsubscribeNetInfo();
    unsubscribeNetInfo = null;
  }
  const unsubscribeNet = NetInfo.addEventListener((state) => {
    const phase = store.getState().session.gamePhase;
    if (phase !== "idle" && phase !== "final_result" && phase !== "finished") {
      console.log("[LAN][NETINFO] Network changed, ignored for active LAN match");
    }
  });

  unsubscribeNetInfo = unsubscribeNet;
};

const stopHeartbeat = () => {
  HeartbeatService.stop();
};
