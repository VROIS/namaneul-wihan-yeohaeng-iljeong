// ⚠️ 수정금지(승인필요) 2026-12-10 사장님 결정 = 외부 링크(?video=)로 들어온 영상만 소리 끈 채 자동 재생 · &sub=언어 = 그 자막판 · 바닥 = 그 여정 화면(처음부터) · 끝나거나 닫으면 그 여정 · 앱 안은 대사 언어 원본 그대로 (정본 §자막판 링크)
import React, { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";

import { useMapToggle } from "@/contexts/MapToggleContext";
import TripisModal, { type TripisOpenParams } from "./TripisModal";

function readOnce(): TripisOpenParams | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const m = /^(\d+)-(\d+)$/.exec(url.searchParams.get("video") || "");
  if (!m) return null;
  const sub = url.searchParams.get("sub") || undefined;
  url.searchParams.delete("video");
  url.searchParams.delete("sub");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  return {
    mode: "itinerary",
    itineraryId: Number(m[1]),
    day: Number(m[2]),
    fromLink: true,
    sub,
  };
}

const shared = readOnce();

export default function SharedVideoOpener() {
  const [params, setParams] = useState(shared);
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { authReady } = useMapToggle();
  useEffect(() => {
    if (!authReady || shared?.mode !== "itinerary") return;
    navigation.navigate("Main", {
      screen: "Home",
      params: { itineraryId: shared.itineraryId },
    } as any);
  }, [authReady, navigation]);
  return (
    <TripisModal
      visible={params !== null}
      params={params}
      onClose={() => setParams(null)}
    />
  );
}
