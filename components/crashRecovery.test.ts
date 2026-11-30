/**
 * Crash recovery (GlobalErrorBoundary) — teardown + crash-loop detection.
 * UI modules are stubbed; the TCP mockTransport is the REAL GameSessionTransport
 * running on the in-memory socket fake, so "TCP server shut down" is observed,
 * not assumed.
 */
jest.mock("react-native-css-interop/jsx-runtime", () => require("react/jsx-runtime"));
jest.mock("react-native-css-interop/jsx-dev-runtime", () => require("react/jsx-dev-runtime"));
jest.mock("nativewind/jsx-runtime", () => require("react/jsx-runtime"));
jest.mock("nativewind/jsx-dev-runtime", () => require("react/jsx-dev-runtime"));
jest.mock("react-native", () => ({ Pressable: "Pressable", ScrollView: "ScrollView", View: "View" }));
jest.mock("@expo/vector-icons/MaterialCommunityIcons", () => "Icon");
jest.mock("expo-router", () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock("react-native-reanimated", () => ({
  __esModule: true, default: { View: "AnimatedView" },
  FadeIn: {}, FadeInDown: {}, useAnimatedStyle: () => ({}), useSharedValue: (v: number) => ({ value: v }), withSpring: (v: number) => v,
}));
jest.mock("@/components/Text", () => ({ Text: "Text" }));

const mockCalls: string[] = [];
let mockTransport: any;
let fake: any;

jest.mock("@/audio/audioEngine", () => ({ AudioEngine: { forceStopAll: () => mockCalls.push("audio") } }));
jest.mock("@/service/ChorPoliceEngine", () => ({ ChorPoliceEngine: { reset: () => mockCalls.push("cp-engine") } }));
jest.mock("@/service/ChorPoliceBotBehavior", () => ({ ChorPoliceBotBehavior: { reset: () => mockCalls.push("cp-bots") } }));
jest.mock("@/service/QuizEngine", () => ({ QuizEngine: { reset: () => mockCalls.push("quiz-engine") } }));
jest.mock("@/service/lanLobbyCoordinator", () => ({
  leaveLanLobby: async () => { mockCalls.push("leave-lobby (PLAYER_LEAVE to peers)"); },
}));
jest.mock("@/service/lanGameService", () => ({
  // Same contract as the real one: stops heartbeat/timers, then the mockTransport.
  cleanupStaleNetworkResources: async () => { mockCalls.push("network-cleanup"); await mockTransport.stop(); },
}));
const mockDispatched: string[] = [];
jest.mock("@/redux/store", () => ({ __esModule: true, default: { dispatch: (a: any) => mockDispatched.push(a.type) } }));
jest.mock("@/redux/reducers/reconnectSlice", () => ({ clearReconnectState: () => ({ type: "reconnect/clearReconnectState" }) }));
jest.mock("@/redux/reducers/sessionSlice", () => ({ clearSession: () => ({ type: "session/clearSession" }) }));

import { isCrashLooping, recordCrash, teardownAfterCrash } from "./GlobalErrorBoundary";

beforeEach(() => {
  mockCalls.length = 0;
  mockDispatched.length = 0;
  jest.isolateModules(() => {
    fake = require("react-native-tcp-socket").__fake;
    fake.reset();
    mockTransport = require("@/service/network/GameSessionTransport").GameSessionTransport;
  });
});

describe("teardownAfterCrash (crash mid-multiplayer-match)", () => {
  it("notifies peers, shuts the TCP server, resets engines + session, stops audio — wallet untouched", async () => {
    await mockTransport.start({ isHost: true, localPlayerId: "host", onPacket: () => {} });
    const server = fake.servers[0];
    const peer = server.__connect("192.168.1.50");
    expect(server.listening).toBe(true);

    await teardownAfterCrash();

    expect(mockCalls).toEqual([
      "audio", "cp-engine", "cp-bots", "quiz-engine",
      "leave-lobby (PLAYER_LEAVE to peers)", "network-cleanup",
    ]);
    expect(server.listening).toBe(false);   // TCP server shut down
    expect(peer.destroyed).toBe(true);      // peer socket closed
    expect(mockTransport.getSnapshot().isHost).toBe(false);
    expect(mockDispatched).toEqual(["reconnect/clearReconnectState", "session/clearSession"]);
    expect(mockDispatched.some((t) => t.startsWith("wallet/"))).toBe(false); // coins never touched
  });

  it("keeps going when a step throws (recovery screen must never crash)", async () => {
    const audio = require("@/audio/audioEngine").AudioEngine;
    const original = audio.forceStopAll;
    audio.forceStopAll = () => { throw new Error("audio broken"); };
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await expect(teardownAfterCrash()).resolves.toBeUndefined();
    expect(mockCalls).toContain("network-cleanup");
    expect(mockDispatched).toContain("session/clearSession");
    audio.forceStopAll = original;
    warn.mockRestore();
  });
});

describe("crash-loop protection", () => {
  it("triggers only after 3 crashes within 60 s", () => {
    const now = Date.now();
    recordCrash(now - 120_000); // old crash, outside the window
    recordCrash(now - 2_000);
    expect(isCrashLooping()).toBe(false);
    recordCrash(now - 1_000);
    expect(isCrashLooping()).toBe(false);
    recordCrash(now);
    expect(isCrashLooping()).toBe(true);
  });
});
