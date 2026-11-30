import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface OfflinePlayer {
  id: string;
  name: string;
  avatarId: number;
  /** Quick Play only: seat played by an on-device bot. */
  isBot?: boolean;
}

export type OfflineMode = "pass_and_play" | "quick_play";

export interface QuickPlayState {
  players: OfflinePlayer[];
  totalRounds: number;
  /** Changes on every start / rematch; the engine resets when it changes. */
  matchId: string | null;
}

interface OfflineSessionState {
  /** Pass & Play roster (edited on the setup screen). */
  players: OfflinePlayer[];
  totalRounds: number;
  mode: OfflineMode;
  quickPlay: QuickPlayState;
}

const initialState: OfflineSessionState = {
  players: [
    { id: "p1", name: "", avatarId: 1 },
    { id: "p2", name: "", avatarId: 2 },
    { id: "p3", name: "", avatarId: 3 },
    { id: "p4", name: "", avatarId: 4 },
  ],
  totalRounds: 3,
  mode: "pass_and_play",
  quickPlay: { players: [], totalRounds: 3, matchId: null },
};

export const offlineSessionSlice = createSlice({
  name: "offlineSession",
  initialState,
  reducers: {
    setOfflinePlayers: (state, action: PayloadAction<OfflinePlayer[]>) => {
      state.players = action.payload;
    },
    updateOfflinePlayer: (state, action: PayloadAction<{ index: number; name?: string; avatarId?: number }>) => {
      const { index, name, avatarId } = action.payload;
      if (state.players[index]) {
        if (name !== undefined) state.players[index].name = name;
        if (avatarId !== undefined) state.players[index].avatarId = avatarId;
      }
    },
    resetOfflineSession: (state) => {
      state.players = initialState.players;
      state.totalRounds = initialState.totalRounds;
    },
    setTotalRounds: (state, action: PayloadAction<number>) => {
      state.totalRounds = action.payload;
    },
    setOfflineMode: (state, action: PayloadAction<OfflineMode>) => {
      state.mode = action.payload;
    },
    /** Starts (or rematches) a Quick Play match. Never touches the Pass & Play roster. */
    startQuickPlay: (
      state,
      action: PayloadAction<{ players: OfflinePlayer[]; matchId: string; totalRounds: number }>,
    ) => {
      const { players, matchId, totalRounds } = action.payload;
      if (players.length !== 4 || players.filter((p) => !p.isBot).length !== 1) return;
      if (matchId === state.quickPlay.matchId) return; // duplicate start is a no-op
      state.mode = "quick_play";
      state.quickPlay = { players, matchId, totalRounds };
    },
  },
});

export const {
  setOfflinePlayers,
  updateOfflinePlayer,
  resetOfflineSession,
  setTotalRounds,
  setOfflineMode,
  startQuickPlay,
} = offlineSessionSlice.actions;
export default offlineSessionSlice.reducer;

type WithOffline = { offlineSession: OfflineSessionState };

/** Roster and settings for whichever offline mode is active. */
export const selectOfflineMode = (s: WithOffline) => s.offlineSession.mode;
export const selectActiveOfflinePlayers = (s: WithOffline) =>
  s.offlineSession.mode === "quick_play" ? s.offlineSession.quickPlay.players : s.offlineSession.players;
export const selectActiveOfflineRounds = (s: WithOffline) =>
  s.offlineSession.mode === "quick_play" ? s.offlineSession.quickPlay.totalRounds : s.offlineSession.totalRounds;
export const selectQuickPlayMatchId = (s: WithOffline) =>
  s.offlineSession.mode === "quick_play" ? s.offlineSession.quickPlay.matchId : null;
