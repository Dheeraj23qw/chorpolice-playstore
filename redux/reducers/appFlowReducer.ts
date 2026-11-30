import { createSlice, PayloadAction } from "@reduxjs/toolkit";

type AppPhase =
  | "SPLASH"
  | "ONBOARDING"
  | "LOADING"
  | "VIDEO"
  | "HOME";

interface AppFlowState {
  phase: AppPhase;
}

// STARTUP: the app opens straight to Home. The old SPLASH → (ONBOARDING) →
// 2.5 s delay → VIDEO → HOME chain added ~5–10 s before the first usable
// screen. The other phases remain only for the dev-only onboarding toggle.
const initialState: AppFlowState = {
  phase: "HOME",
};

const appFlowSlice = createSlice({
  name: "appFlow",
  initialState,
  reducers: {
    setAppPhase: (state, action: PayloadAction<AppPhase>) => {
      state.phase = action.payload;
    },
  },
});

export const { setAppPhase } = appFlowSlice.actions;
export default appFlowSlice.reducer;
