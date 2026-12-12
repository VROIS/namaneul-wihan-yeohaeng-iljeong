// ⚠️ 수정금지(승인필요) 2026-12-12 사장님 결정 = 웹 주소 `?bts` = BTS 랜딩 · `?bts=pick` = 인증 없이 7명 고르기 화면으로 바로 = 한 번 쓰면 비운다 (정본 2026-12-12)
import { Platform } from "react-native";

export type BtsLinkTarget = "landing" | "pick" | null;

function readOnce(): BtsLinkTarget {
  if (Platform.OS !== "web") return null;
  if (typeof window === "undefined" || !window.location) return null;
  const q = new URLSearchParams(window.location.search);
  if (!q.has("bts")) return null;
  return q.get("bts") === "pick" ? "pick" : "landing";
}

let pending = readOnce();

export function takeBtsFromUrl(): BtsLinkTarget {
  const v = pending;
  pending = null;
  return v;
}
