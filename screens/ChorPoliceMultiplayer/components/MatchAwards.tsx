import React, { memo } from "react";
import { View } from "react-native";
import { MotiView } from "moti";

import { Text } from "@/components/Text";
import type { MatchAward } from "@/service/matchAwards";

/** End-of-match titles ("Sharpest Detective", "Master Thief", …). */
export const MatchAwards = memo(({ awards }: { awards: MatchAward[] }) => {
  if (awards.length === 0) return null;
  return (
    <View className="mt-4 rounded-3xl border border-white/10 bg-white/[0.04] p-4">
      <Text className="mb-3 text-center text-[11px] font-main-bold uppercase tracking-[3px] text-amber-300">
        Match Awards
      </Text>
      {awards.map((award, i) => (
        <MotiView
          key={award.id}
          from={{ opacity: 0, translateX: -24 }}
          animate={{ opacity: 1, translateX: 0 }}
          transition={{ type: "spring", damping: 14, delay: 400 + i * 250 }}
          className="mb-2 flex-row items-center rounded-2xl bg-white/[0.05] px-3 py-2.5"
        >
          <Text style={{ fontSize: 26 }}>{award.emoji}</Text>
          <View className="ml-3 flex-1">
            <Text className="text-[13px] font-main-bold text-white">{award.title}</Text>
            <Text className="text-[11px] text-white/60">{award.detail}</Text>
          </View>
          <Text numberOfLines={1} className="max-w-[40%] text-[13px] font-main-bold text-amber-200">
            {award.playerName}
          </Text>
        </MotiView>
      ))}
    </View>
  );
});

MatchAwards.displayName = "MatchAwards";
