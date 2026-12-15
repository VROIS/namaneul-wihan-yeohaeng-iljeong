// ⚠️ 수정금지(승인필요) 2026-12-15 사장님 결정 = 밖으로 나가는 앱 링크 = 열릴 때마다 어떤 화면인지 서버에 1줄 (정본 C-1 링크 열림 기록)
import { Platform } from "react-native";
import { getApiUrl } from "./query-client";

const LINK_KEYS = ["itineraryId", "bts", "city", "video"];

(() => {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  const q = new URLSearchParams(window.location.search);
  const screen = LINK_KEYS.filter((k) => q.has(k))
    .map((k) => `${k}=${q.get(k)}`)
    .join("&");
  if (!screen) return;
  fetch(`${getApiUrl()}/api/link-open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ screen }),
    keepalive: true,
  }).catch(() => {});
})();
