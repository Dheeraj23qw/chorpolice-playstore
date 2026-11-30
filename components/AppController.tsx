import React, { useCallback, useEffect, useRef } from "react";
import { InteractionManager } from "react-native";

import { useAppDispatch, useAppSelector } from "@/hooks/useAppRedux";
import { setAppPhase } from "@/redux/reducers/appFlowReducer";
import { claimFirstLaunchBonus } from "@/features/wallet/walletSlice";
import { loadSounds } from "@/redux/reducers/soundReducer";
import HomeScreen from "@/screens/appFlow/HomeScreen";
import OnboardingScreen from "@/screens/appFlow/OnboardingScreen";
import { assetLoader } from "@/service/assetLoader";
import { syncLocalLobbyProfile } from "@/service/lanLobbyCoordinator";
import { AudioEngine } from "@/audio/audioEngine";
import { getOnboardingDone, setOnboardingDone } from "@/storage/appStorage";
import { warmupSpeech } from "@/service/QuizNarrationService";

/**
 * STARTUP: render Home on the very first frame.
 *
 * Previously every launch went SPLASH (2.5 s animated card) → onboarding (first
 * launch) → a forced 2.5 s wait + sound/asset preload → intro VIDEO → HOME, each
 * with an 800 ms fade. Now Home renders immediately and the same essential work
 * (sound players, asset warm-up, TTS warm-up, first-launch bonus) runs in the
 * background once the first frame and its interactions have finished.
 */
let backgroundInitDone = false;

export default function AppController() {
  const dispatch = useAppDispatch();
  const phase = useAppSelector((state) => state.appFlow.phase);
  const coins = useAppSelector((state) => state.wallet.coins);
  const firstLaunch = useAppSelector((state) => state.wallet.firstLaunch);
  const connectionStatus = useAppSelector(
    (state) => state.session.connectionStatus,
  );
  const firstLaunchBonusRef = useRef(false);

  // Background services — after Home is on screen, never blocking it.
  useEffect(() => {
    if (backgroundInitDone) return;
    backgroundInitDone = true;

    // Onboarding is no longer shown at start; record it as done so later
    // launches (and NotificationController's permission timing) behave as
    // they did after onboarding completed.
    if (!getOnboardingDone()) setOnboardingDone(true);

    AudioEngine.enableBackgroundProtection();

    const task = InteractionManager.runAfterInteractions(() => {
      void dispatch(loadSounds())
        .unwrap()
        .catch(() => undefined);
      void assetLoader.preloadBackgroundAssets();
      void warmupSpeech();
    });
    return () => task.cancel();
  }, [dispatch]);

  useEffect(() => {
    if (phase === "HOME" && firstLaunch && !firstLaunchBonusRef.current) {
      firstLaunchBonusRef.current = true;
      dispatch(claimFirstLaunchBonus());
    }
  }, [dispatch, firstLaunch, phase]);

  useEffect(() => {
    if (connectionStatus !== "IDLE") {
      syncLocalLobbyProfile({ coins });
    }
  }, [coins, connectionStatus]);

  // Only reachable through the dev-only DevOnboardingToggle.
  const handleOnboardingComplete = useCallback(() => {
    setOnboardingDone(true);
    dispatch(setAppPhase("HOME"));
  }, [dispatch]);

  if (phase === "ONBOARDING") {
    return <OnboardingScreen onComplete={handleOnboardingComplete} />;
  }
  return <HomeScreen />;
}
