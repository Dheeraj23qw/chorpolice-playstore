import React, { useCallback, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import { MotiView } from "moti";
import { useFocusEffect, useRouter } from "expo-router";
import { useDispatch } from "react-redux";

import { Text } from "@/components/Text";
import { AudioEngine } from "@/audio/audioEngine";
import { startQuickPlay } from "@/redux/reducers/offlineSessionSlice";
import { loadAvatarId, loadUsername, saveUsername } from "@/storage/userStorage";
import {
  QUICK_PLAY_NAME_MAX,
  QUICK_PLAY_ROUNDS,
  buildQuickPlayPlayers,
  createQuickPlayMatchId,
  markQuickPlayStart,
  quickPlayLaunchGuard,
  sanitizeQuickPlayName,
  validateQuickPlayName,
} from "@/features/quickPlay/quickPlay";
import { rf } from "@/utils/responsive";

/**
 * Home → Quick Play → name → Start → gameplay.
 * Fully offline: 1 human + 3 on-device bots, no lobby, room, Wi-Fi or sockets.
 */
const QuickPlayCard: React.FC = () => {
  const router = useRouter();
  const dispatch = useDispatch();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Back on Home: a new Quick Play may start.
  useFocusEffect(
    useCallback(() => {
      quickPlayLaunchGuard.release();
    }, []),
  );

  const openSheet = useCallback(() => {
    AudioEngine.play("select", "ui");
    setName(sanitizeQuickPlayName(loadUsername()));
    setError(null);
    setSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const handleStart = useCallback(() => {
    const check = validateQuickPlayName(name);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (!quickPlayLaunchGuard.tryAcquire()) return; // repeated tap

    try {
      markQuickPlayStart();
      AudioEngine.play("select", "ui");
      saveUsername(check.name);
      dispatch(
        startQuickPlay({
          players: buildQuickPlayPlayers(check.name, loadAvatarId()),
          matchId: createQuickPlayMatchId(),
          totalRounds: QUICK_PLAY_ROUNDS,
        }),
      );
      setSheetOpen(false);
      router.push("/offline-game");
    } catch (e) {
      quickPlayLaunchGuard.release();
      setError("Could not start the game. Please try again.");
      console.warn("[QuickPlay] start failed", e);
    }
  }, [dispatch, name, router]);

  return (
    <>
      <Pressable
        onPress={openSheet}
        accessibilityRole="button"
        accessibilityLabel="Quick Play: instant offline game against 3 bots"
        className="overflow-hidden rounded-[28px] border border-amber-300/40"
      >
        <LinearGradient
          colors={["#F59E0B", "#EA580C", "#9A3412"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />
        <View className="absolute left-6 right-6 top-0 h-[1px] bg-white/50" />
        <View className="flex-row items-center px-5 py-4">
          <View className="h-12 w-12 items-center justify-center rounded-2xl border border-white/30 bg-black/15">
            <Ionicons name="flash" size={26} color="white" />
          </View>
          <View className="ml-4 flex-1">
            <Text className="font-main-bold text-xl tracking-tight text-white">
              QUICK PLAY
            </Text>
            <Text className="mt-0.5 text-[10px] uppercase tracking-widest text-white/80">
              Instant · Offline · vs 3 Bots
            </Text>
          </View>
          <View className="h-10 w-10 items-center justify-center rounded-full bg-white">
            <Ionicons name="play" size={18} color="#C2410C" />
          </View>
        </View>
      </Pressable>

      <Modal
        visible={sheetOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeSheet}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1 items-center justify-center bg-black/80 px-6"
        >
          <Pressable
            className="absolute inset-0"
            onPress={closeSheet}
            accessibilityLabel="Close"
          />
          <MotiView
            from={{ scale: 0.94, opacity: 0, translateY: 12 }}
            animate={{ scale: 1, opacity: 1, translateY: 0 }}
            transition={{ type: "timing", duration: 180 }}
            className="w-full overflow-hidden rounded-[32px] border border-white/10 bg-[#0B0A12]"
          >
            <LinearGradient
              colors={["rgba(245,158,11,0.22)", "rgba(9,11,20,1)"]}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            />
            <View className="p-7">
              <Text
                style={{ fontSize: rf(2.2) }}
                className="text-center font-main-bold text-white"
              >
                Quick Play
              </Text>
              <Text
                style={{ fontSize: rf(1.1) }}
                className="mt-1 text-center text-white/50"
              >
                You vs 3 bots · {QUICK_PLAY_ROUNDS} rounds · no internet needed
              </Text>

              <Text className="mb-2 mt-6 font-main-bold text-[11px] uppercase tracking-[3px] text-amber-300/80">
                Your name
              </Text>
              <TextInput
                value={name}
                onChangeText={(v) => {
                  setName(sanitizeQuickPlayName(v));
                  if (error) setError(null);
                }}
                maxLength={QUICK_PLAY_NAME_MAX}
                placeholder="Enter your name"
                placeholderTextColor="rgba(255,255,255,0.3)"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={handleStart}
                selectionColor="#F59E0B"
                accessibilityLabel="Your name"
                className="h-14 rounded-2xl border border-white/15 bg-white/5 px-4 font-main-bold text-white"
                style={{ fontSize: rf(1.5) }}
              />
              <Text
                className={`mt-2 text-[12px] ${error ? "text-red-400" : "text-white/35"}`}
              >
                {error ?? `Saved on this phone · ${name.trim().length}/${QUICK_PLAY_NAME_MAX}`}
              </Text>

              <TouchableOpacity
                activeOpacity={0.86}
                onPress={handleStart}
                accessibilityRole="button"
                accessibilityLabel="Start game"
                className="mt-6 h-16 overflow-hidden rounded-2xl"
              >
                <LinearGradient
                  colors={["#FBBF24", "#F59E0B", "#EA580C"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
                />
                <View className="flex-1 flex-row items-center justify-center">
                  <Text
                    style={{ fontSize: rf(1.4) }}
                    className="font-main-bold uppercase tracking-[1.5px] text-white"
                  >
                    Start Game
                  </Text>
                  <Ionicons name="flash" size={18} color="white" style={{ marginLeft: 8 }} />
                </View>
              </TouchableOpacity>
            </View>
          </MotiView>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
};

export default React.memo(QuickPlayCard);
