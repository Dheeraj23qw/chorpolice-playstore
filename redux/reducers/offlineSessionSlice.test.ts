import { configureStore } from "@reduxjs/toolkit";

import offlineSessionReducer, {
  selectActiveOfflinePlayers,
  selectActiveOfflineRounds,
  selectOfflineMode,
  selectQuickPlayMatchId,
  setOfflineMode,
  startQuickPlay,
  updateOfflinePlayer,
} from "./offlineSessionSlice";
import { sessionSlice } from "./sessionSlice";
import walletReducer from "@/features/wallet/walletSlice";
import { buildQuickPlayPlayers } from "@/features/quickPlay/quickPlay";

const makeStore = () =>
  configureStore({
    reducer: {
      offlineSession: offlineSessionReducer,
      wallet: walletReducer,
      session: sessionSlice.reducer,
    },
    preloadedState: { wallet: { coins: 750, firstLaunch: false } },
  });

const start = (store: ReturnType<typeof makeStore>, matchId: string, name = "Rahul") =>
  store.dispatch(
    startQuickPlay({ players: buildQuickPlayPlayers(name, 2), matchId, totalRounds: 3 }),
  );

describe("Quick Play initialisation (offlineSession)", () => {
  it("activates quick_play with 1 human + 3 bots and its own round count", () => {
    const store = makeStore();
    start(store, "QP_1");
    const s = store.getState();
    expect(selectOfflineMode(s)).toBe("quick_play");
    expect(selectQuickPlayMatchId(s)).toBe("QP_1");
    const players = selectActiveOfflinePlayers(s);
    expect(players.filter((p) => !p.isBot)).toHaveLength(1);
    expect(players.filter((p) => p.isBot)).toHaveLength(3);
    expect(selectActiveOfflineRounds(s)).toBe(3);
  });

  it("does not overwrite the Pass & Play roster", () => {
    const store = makeStore();
    store.dispatch(updateOfflinePlayer({ index: 0, name: "Asha" }));
    const before = store.getState().offlineSession.players;
    start(store, "QP_1");
    expect(store.getState().offlineSession.players).toBe(before);

    store.dispatch(setOfflineMode("pass_and_play"));
    expect(selectActiveOfflinePlayers(store.getState())[0].name).toBe("Asha");
    expect(selectQuickPlayMatchId(store.getState())).toBeNull();
  });

  it("a duplicate start for the same match is a no-op", () => {
    const store = makeStore();
    start(store, "QP_1", "Rahul");
    const first = store.getState().offlineSession.quickPlay;
    start(store, "QP_1", "Someone Else");
    expect(store.getState().offlineSession.quickPlay).toBe(first);
  });

  it("rejects a roster that is not exactly one human and three bots", () => {
    const store = makeStore();
    const players = buildQuickPlayPlayers("Rahul", 2).map((p) => ({ ...p, isBot: false }));
    store.dispatch(startQuickPlay({ players, matchId: "QP_X", totalRounds: 3 }));
    expect(selectOfflineMode(store.getState())).toBe("pass_and_play");
  });

  it("rematch swaps in a fresh match id and keeps the saved name", () => {
    const store = makeStore();
    start(store, "QP_1");
    const players = selectActiveOfflinePlayers(store.getState());
    store.dispatch(startQuickPlay({ players, matchId: "QP_2", totalRounds: 3 }));
    const s = store.getState();
    expect(selectQuickPlayMatchId(s)).toBe("QP_2");
    expect(selectActiveOfflinePlayers(s)[0].name).toBe("Rahul");
  });
});

describe("Offline isolation: wallet and multiplayer settlement are untouched", () => {
  it("start, rematch and mode switches leave wallet and session state identical", () => {
    const store = makeStore();
    const wallet = store.getState().wallet;
    const session = store.getState().session;

    start(store, "QP_1");
    start(store, "QP_2");
    store.dispatch(setOfflineMode("pass_and_play"));

    expect(store.getState().wallet).toBe(wallet);
    expect(store.getState().wallet.coins).toBe(750);
    expect(store.getState().session).toBe(session);
  });
});
