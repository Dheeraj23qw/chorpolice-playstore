import {
  sessionSlice,
  configureSessionState,
  initMatchEconomy,
  markStakeDebited,
  setSettlementStatus,
  setLobbyPlayers,
  setLocalSessionIdentity,
} from "./sessionSlice";

const reduce = (actions: any[]) =>
  actions.reduce(
    (s, a) => sessionSlice.reducer(s, a),
    sessionSlice.reducer(undefined, { type: "@@init" }),
  );

describe("sessionSlice economy", () => {
  it("re-initialising the SAME match keeps stakeDebited and settlement (no double debit/payout)", () => {
    const s = reduce([
      initMatchEconomy({ matchId: "CP_1", stakeAmount: 500 }),
      markStakeDebited(),
      setSettlementStatus("SETTLED"),
      initMatchEconomy({ matchId: "CP_1", stakeAmount: 500 }), // e.g. SYNC_STATE after reconnect
    ]);
    expect(s.economy.stakeDebited).toBe(true);
    expect(s.economy.settlementStatus).toBe("SETTLED");
  });

  it("a NEW match still resets the ledger", () => {
    const s = reduce([
      initMatchEconomy({ matchId: "CP_1", stakeAmount: 500 }),
      markStakeDebited(),
      initMatchEconomy({ matchId: "CP_2", stakeAmount: 100 }),
    ]);
    expect(s.economy).toMatchObject({
      matchId: "CP_2",
      stakeAmount: 100,
      stakeDebited: false,
      settlementStatus: "PENDING",
    });
  });
});

describe("sessionSlice identity", () => {
  it("client stores its host-issued sessionToken from the player list", () => {
    const s = reduce([
      configureSessionState({ isHost: false, localPlayerId: "ABC123", gameType: "CHOR_POLICE" }),
      setLobbyPlayers([
        { id: "HOST1", name: "Host", avatarId: 2, isBot: false, coins: 0 },
        { id: "ABC123", name: "Me", avatarId: 3, isBot: false, coins: 0, sessionToken: "tok-1" },
      ]),
    ]);
    expect(s.sessionToken).toBe("tok-1");
  });

  it("setting the display name never replaces the unique localPlayerId", () => {
    const s = reduce([
      configureSessionState({ isHost: false, localPlayerId: "ABC123", gameType: "CHOR_POLICE" }),
      setLocalSessionIdentity({ name: "Rahul", avatarId: 4 }),
    ]);
    expect(s.localPlayerId).toBe("ABC123");
    expect(s.localPlayerName).toBe("Rahul");
  });
});
