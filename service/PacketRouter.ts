import { IGameEngine } from "@/service/interfaces/IGameEngine";

let broadcastCallback: ((packet: any) => void) | null = null;
let senderIdentityResolver: ((sourceIp: string) => string | undefined) | null = null;
const engines: Set<IGameEngine> = new Set();

/**
 * --- PACKET ROUTER (Registry Implementation) ---
 * WHY: Adheres to Open/Closed Principle (OCP).
 * Engines register themselves here, making the system extensible
 * without modifying the core routing logic.
 */
export const PacketRouter = {
  /**
   * Registers a game engine to the routing system.
   * PROD-7 FIX: guard against duplicate registration (can occur on hot-reload)
   */
  registerEngine: (engine: IGameEngine) => {
    if (engines.has(engine)) return;
    if (__DEV__) {
      console.log(`🧩 [Router] Registering Engine: ${(engine as any).engineName || "Anonymous"}`);
    }
    engines.add(engine);
  },

  /**
   * Removes an engine from the registry.
   */
  unregisterEngine: (engine: IGameEngine) => {
    engines.delete(engine);
  },

  /**
   * Sets the handler for packets going BACK to the network.
   */
  setBroadcastHandler: (cb: (packet: any) => void) => {
    broadcastCallback = cb;
  },

  /**
   * SEC-04: registers how to map a packet's source connection to the player id
   * the HOST registered for that connection (authenticated identity). Engines
   * must use this — never a player id or role carried inside the packet.
   */
  setSenderIdentityResolver: (fn: ((sourceIp: string) => string | undefined) | null) => {
    senderIdentityResolver = fn;
  },

  /** Player id the host has bound to `sourceIp`, or undefined if unknown. */
  resolveSender: (sourceIp?: string): string | undefined =>
    sourceIp && senderIdentityResolver ? senderIdentityResolver(sourceIp) : undefined,

  /**
   * Broadcasts a locally generated packet to the network.
   */
  broadcast: (packet: any) => {
    if (broadcastCallback) {
      broadcastCallback(packet);
    } else {
      console.warn("⚠️ [PacketRouter] No broadcast handler attached!");
    }
  },

  /**
   * Routes an incoming packet to the correct registered engine.
   */
  route: (packet: any, sourceIp?: string) => {
    if (!packet || !packet.type) return;

    let handled = false;
    engines.forEach((engine) => {
      if (engine.canHandle(packet.type)) {
        engine.processMultiplayer(packet, sourceIp);
        handled = true;
      }
    });

    if (__DEV__ && !handled && !packet.type.startsWith("NETWORK_")) {
      // networking packets (PING/PONG) are handled by lanGameService, no need to warn
      // console.log(`[Router] No engine registered for packet type: ${packet.type}`);
    }
  }
};
