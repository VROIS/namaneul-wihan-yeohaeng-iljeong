// ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 구글맵 페이지 읽기 1벌(§0 700줄 폴더 분리 · 브라우저 켜기·시간 제한 = browser-launch) · 인증 창을 윈도우 맨 앞으로 올리는 child_process 사용 (정본 §2026-10-24)
import { spawn } from "child_process";
import type { Page } from "playwright";
import { CUR_WORDS } from "../../shared/price-eur";

// ⚠️ 수정금지(승인필요) 2026-08-28 사장님 지시 = 리뷰수 언어별 패턴. 실측 서울 hl=ko = 라벨이 "리뷰 46,716개"(숫자 뒤 단어 없음) 라 단어 없는 숫자 대체 로직이 별점 4.6 → 46 으로 오독(169행) = 그 대체 로직 폐기 = 2026-08-28. 숫자 = 정수(천 단위 구분 허용)만 = "4.6" 은 리뷰수 후보에서 제외.
const RC_NUM = "(\\d{1,3}(?:[.,\\s\\u00a0]\\d{3})+|\\d+)";
const RC_AFTER_NUM_RE = new RegExp(
  `${RC_NUM}\\s*(?:reviews?|reseñas?|Rezensionen|avis|recensioni|avaliações|beoordelingen|ressenyes|리뷰|件のクチコミ|クチコミ|条评价|则评价|評論|ulasan|รีวิว|đánh giá|maoni)`,
  "iu",
);
const RC_BEFORE_NUM_RE = new RegExp(`리뷰\\s*${RC_NUM}\\s*개`, "u");
function parseRcNum(s: string): number | null {
  const n = Number(s.replace(/[^\d]/g, ""));
  return Number.isFinite(n) ? n : null;
}
const CONSENT_TITLE_RE =
  /Antes de ir|계속 이용하기 전에|Before you continue|Avant d'accéder|Bevor Sie|Prima di continuare|続行するには|继续|Sebelum/i;
const CONSENT_ACCEPT_SEL = [
  'button:has-text("Aceptar todo")',
  'button:has-text("Accepta-ho tot")',
  'button:has-text("모두 수락")',
  'button:has-text("Accept all")',
  'button:has-text("Tout accepter")',
  'button:has-text("Alle akzeptieren")',
  'button:has-text("Accetta tutto")',
  'button:has-text("すべて同意")',
  'button:has-text("全部接受")',
  'button:has-text("Chấp nhận tất cả")',
  'button:has-text("Terima semua")',
  'button:has-text("ยอมรับทั้งหมด")',
  'button:has-text("Kubali zote")',
  'form[action*="consent"] button',
].join(", ");
// ⚠️ 수정금지(승인필요) 2026-08-28 사장님 확정 = 브라우저 UA = 일반 크롬. 실측(보고타 3 PID): Playwright 기본 headless UA 면 구글맵이 별점만 있는 축약 헤더를 내려 리뷰수 span 이 영영 안 뜸 / 일반 UA 면 리뷰수("50,729 reviews") 가 뜸. 동의 직후 첫 페이지만 축약 렌더 = readPlacePage 가 1회 reload 로 복구.
export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
export { launchBrowser, withTimeout, ROW_TIMEOUT_MS } from "./browser-launch";
// ⚠️ 수정금지(승인필요) 2026-10-07 사장님 결정 = 구글맵을 여는 시각에 사람 같은 편차(0.3~3초, 이 PC 전용 크롬 GMAPS_CDP 일 때만)를 준다 · 모든 단계가 이 함수(export) 하나를 쓴다 (정본 §)
export const humanPause = (page: Page) =>
  process.env.GMAPS_CDP
    ? page.waitForTimeout(300 + Math.floor(Math.random() * 2700))
    : Promise.resolve();
// ⚠️ 수정금지(승인필요) 2026-10-06 사장님 결정 = 전용 크롬(GMAPS_CDP)에서는 창을 화면 밖(-2400px)·백그라운드로 만든다 = 사장님 화면을 가로채지 않는다(실측 2026-10-06: 화면 밖 창도 visibilityState=visible, 읽기 시간 같음) · 사람 인증이 뜨면 showWindow 로 그 창을 화면 안으로 끌어온다 (정본 §)
export const GMAPS_WINDOWS = 5;
const OFFSCREEN = { left: -2400, top: 100, width: 1280, height: 900 };
const ONSCREEN = { left: 120, top: 80, width: 1280, height: 900 };
const WINDOW_OF = new WeakMap<object, { cdp: any; windowId: number }>();
// ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 창을 화면 안으로 끌어오기 1벌 = 최소화·화면 밖 어느 쪽이든 보통 크기로 되돌린 뒤 화면 안 좌표로 옮기고 **윈도우 맨 앞으로 올린다**(92번 사고 = 좌표만 옮겨 다른 창 뒤에 깔려 사장님이 인증 창을 못 봄 · 뒤에서 연 창은 윈도우가 앞으로 올려 주지 않는다) · 사람 인증 대기도 화면 밖 창(openWindow)으로 확인하고 막혔을 때만 이것으로 끌어온다 = 평소에는 사장님 화면을 가리지 않는다 (정본 §2026-10-24)
export async function showWindow(page: Page): Promise<void> {
  const w = WINDOW_OF.get(page);
  if (!w) return;
  for (const bounds of [{ windowState: "normal" }, ONSCREEN])
    await w.cdp
      .send("Browser.setWindowBounds", { windowId: w.windowId, bounds })
      .catch(() => {});
  await page.bringToFront().catch(() => {});
  await activateWindow(page);
}
// 윈도우 맨 앞으로 = 창 제목이 페이지 제목으로 시작하는 크롬 창(실측 = 전용 크롬 제목 끝은 "- Chrome", 보통은 "- Google Chrome")을 찾아 입력 스레드를 붙이고 SetForegroundWindow(뒤에서 연 창은 이것 없이는 앞으로 안 올라온다)
const WIN32_FOREGROUND = [
  'Add-Type -Name W -Namespace U -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p); [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId(); [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);\'',
  "$p = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like ($env:TRIPIS_WIN_TITLE + '*') } | Select-Object -First 1",
  "if ($p) { $h = $p.MainWindowHandle; $t = [U.W]::GetWindowThreadProcessId($h, [IntPtr]::Zero); $me = [U.W]::GetCurrentThreadId(); [U.W]::AttachThreadInput($me, $t, $true) | Out-Null; [U.W]::ShowWindow($h, 9) | Out-Null; [U.W]::SetForegroundWindow($h) | Out-Null; [U.W]::AttachThreadInput($me, $t, $false) | Out-Null }",
].join("; ");
async function activateWindow(page: Page): Promise<void> {
  if (process.platform !== "win32") return;
  const title = await page.title().catch(() => "");
  if (!title) return;
  await new Promise<void>((resolve) => {
    const child = spawn(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", WIN32_FOREGROUND],
      {
        stdio: "ignore",
        windowsHide: true,
        env: { ...process.env, TRIPIS_WIN_TITLE: title },
      },
    );
    child.on("exit", () => resolve());
    child.on("error", () => resolve());
  });
}
export async function openWindow(
  browser: any,
  base: string = BROWSER_UA,
  locale?: string,
): Promise<{ page: Page; close: () => Promise<unknown> }> {
  if (process.env.GMAPS_CDP) {
    const ctx = browser.contexts()[0];
    const cdp = await browser.newBrowserCDPSession();
    const mark = `data:text/html,<title>tripis-${Date.now()}-${Math.random().toString(36).slice(2, 8)}</title>`;
    const { targetId } = await cdp.send("Target.createTarget", {
      url: mark,
      newWindow: true,
      background: true,
    });
    // ⚠️ 수정금지(승인필요) 2026-10-07 사장님 결정 = 새 창의 페이지는 표식 주소로 찾는다(50ms 폴링) · 'page' 이벤트 방식은 실측(2026-10-07, 3창 동시)에서 이벤트 시점 주소가 표식이 아니라 10초 시간 초과 뒤에야 잡혀 폴링(1초 안)보다 느려 쓰지 않는다 (정본 §)
    let page: Page | undefined;
    for (let i = 0; i < 200 && !page; i++) {
      page = ctx.pages().find((p: Page) => p.url() === mark);
      if (!page) await new Promise((r) => setTimeout(r, 50));
    }
    if (!page) throw new Error("전용 크롬 새 창 페이지를 못 잡음");
    const { windowId } = await cdp.send("Browser.getWindowForTarget", {
      targetId,
    });
    await cdp.send("Browser.setWindowBounds", {
      windowId,
      bounds: { windowState: "normal" },
    });
    await cdp.send("Browser.setWindowBounds", { windowId, bounds: OFFSCREEN });
    WINDOW_OF.set(page, { cdp, windowId });
    const p = page;
    return {
      page: p,
      close: async () => {
        await p.close().catch(() => {});
        await cdp.detach().catch(() => {});
      },
    };
  }
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent: uaFor(browser, base),
    ...(locale ? { locale } : {}),
  });
  return {
    page: await ctx.newPage(),
    close: () => ctx.close().catch(() => {}),
  };
}
// ⚠️ 수정금지(승인필요) 2026-09-30 사장님 결정 = UA 의 크롬 버전 = 실제 브라우저 버전에 맞춘다(고정 128 이면 구글이 자동 프로그램으로 보고 제한 보기를 준다, 실측) (정본 §)
export const uaFor = (
  browser: { version(): string },
  base: string = BROWSER_UA,
): string =>
  base.replace(/Chrome\/\d+\./, `Chrome/${browser.version().split(".")[0]}.`);
// ⚠️ 수정금지(승인필요) 2026-08-28 사장님 확정 = 영업상태 = 페이지 본문(현지어) 문구로 판정. 영어 + 주요 현지어 동의어. 둘 다 없으면 OPERATIONAL.
export type BusinessStatus =
  | "OPERATIONAL"
  | "CLOSED_PERMANENTLY"
  | "CLOSED_TEMPORARILY";
// ⚠️ 수정금지(승인필요) 2026-09-09 사장님 확정 = 주소창 ftid(0x…:0x…) → cid 변환 1벌 · 목록 페이지 제목 판정 1벌(§16 = 세 곳·두 곳에 흩어져 있던 것 합침).
const LIST_HEADING_RE = /^(Results|검색결과|Ergebnisse|Résultats)$/i;
const cidOf = (m: RegExpMatchArray | null) =>
  m ? BigInt(m[1].split(":")[1]).toString() : null;
const cidFromUrl = (url: string) =>
  cidOf(url.match(/[?&#!]\d*m\d+!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i));

// ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 장소 좌표 = 주소창의 장소 핀(!3d위도!4d경도) 먼저 · 핀이 없으면 장소 페이지(/maps/place/)일 때만 @위도,경도(지도 화면 중심) · 그다음 플러스코드(!20s…, 한국 구글맵) · 검색 목록 화면의 @ 는 장소 좌표가 아니다(92번 사고 = 화면 중심을 장소 좌표로 써서 외국 장소 19행이 도시 중심 좌표로 들어옴)
const OLC = "23456789CFGHJMPQRVWX";
const PLUS_IN_URL_RE = new RegExp(
  `!20s([${OLC}]{8})(?:%2B|\\+)([${OLC}]{2,7})`,
);
function plusCodeLatLng(code: string): [number, number] {
  let lat = -90,
    lng = -180,
    res = 20;
  for (let i = 0; i < 10; i += 2) {
    lat += OLC.indexOf(code[i]) * res;
    lng += OLC.indexOf(code[i + 1]) * res;
    if (i < 8) res /= 20;
  }
  let hLat = res,
    hLng = res;
  for (const ch of code.slice(10)) {
    hLat /= 5;
    hLng /= 4;
    const d = OLC.indexOf(ch);
    lat += Math.floor(d / 4) * hLat;
    lng += (d % 4) * hLng;
  }
  return [lat + hLat / 2, lng + hLng / 2];
}
const PIN_IN_URL_RE = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/;
export function coordsFromUrl(url: string): [number, number] | null {
  const pin = url.match(PIN_IN_URL_RE);
  if (pin) return [Number(pin[1]), Number(pin[2])];
  const m = url.includes("/maps/place/")
    ? url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
    : null;
  if (m) return [Number(m[1]), Number(m[2])];
  const p = url.match(PLUS_IN_URL_RE);
  return p ? plusCodeLatLng(p[1] + p[2]) : null;
}

export const CLOSED_PERM_RE =
  /Permanently closed|Cerrado permanentemente|Cerrado definitivamente|Définitivement fermé|Fermé définitivement|Dauerhaft geschlossen|Chiuso definitivamente|Fechado permanentemente|Fechado definitivamente|Permanent gesloten|Tancat permanentment|폐업|閉業|永久停业|永久停業|Đã đóng cửa vĩnh viễn|Tutup permanen|ปิดถาวร|Imefungwa kabisa/i;
export const CLOSED_TEMP_RE =
  /Temporarily closed|Cerrado temporalmente|Temporairement fermé|Fermé temporairement|Vorübergehend geschlossen|Chiuso temporaneamente|Fechado temporariamente|Tijdelijk gesloten|Tancat temporalment|임시 휴업|臨時休業|暂时关闭|暫時關閉|Tạm thời đóng cửa|Tutup sementara|ปิดชั่วคราว|Imefungwa kwa muda/i;

// ⚠️ 수정금지(승인필요) 2026-10-23 사장님 결정 = 영업 상태 글자 1벌 = 폐업·휴업·영업 중 글자를 이 파일에만 두고 ⑦ 값 검문도 이것을 쓴다 (정본 §2026-10-23)
export const OPEN_RE =
  /\bOpen\b|\bOpens\b|영업 중|Ouvert|Abierto|Geöffnet|Aperto|Aberto|Geopend|営業中|营业中|營業中|Đang mở cửa|Buka|เปิดอยู่|OPERATIONAL/i;

type PageData = {
  h1: string | null;
  address: string | null;
  category: string | null;
  urlLat: number | null;
  urlLng: number | null;
  reviewCount: number | null;
  status: BusinessStatus;
  consentBlocked: boolean;
  photoUrl: string | null; // 대표 사진(구글맵 공개 페이지, 유료 API 0)
  // ⚠️ 수정금지(승인필요) 2026-09-08 사장님 확정 = 주소창 ftid 뒷자리 → cid = TS 가 주던 google_maps_uri 와 같은 값(실측 3/3 일치). 유료 TS 없이 불변2 재료 확보.
  mapsUri: string | null;
  // ⚠️ 수정금지(승인필요) 2026-09-30 사장님 결정 = 페이지를 열 때 9요소 = 7요소 + 가격(머리줄 "4.4 (229) · KES 5,000+ · Italian") + 분류. 제한 보기("limited view") 는 빈 등록이 아니라 채널 막힘 (정본 §)
  price: CardPrice | null;
  limited: boolean;
  // ⚠️ 수정금지(승인필요) 2026-09-30 사장님 결정 = 구글맵 페이지 원본 글자 전부 + 입장권 공식 사이트 가격 + 1인당 평균 가격(스크롤 뒤) = 도시 폴더에 원본으로 남긴다 (정본 §)
  rawText: string | null;
  admission: CardPrice | null;
  perPerson: CardPrice | null;
};
// ⚠️ 수정금지(승인필요) 2026-09-30 사장님 결정 = 채널 막힘 = 제한 보기 + "로봇이 아닌지 확인" 인증 페이지(unusual traffic) = 둘 다 빈 등록이 아니므로 지우지 않고 멈춘다 (정본 §)
export const LIMITED_VIEW_RE =
  /limited view of Google Maps|unusual traffic from your computer network/i;
// ⚠️ 수정금지(승인필요) 2026-10-23 사장님 결정 = 가격 글자의 돈 표시 1벌 = ISO 3글자 · 알려진 기호 · 그 밖의 현지 기호(RM · ฿ · Rp · S/ 등) = 현지 기호는 도시 나라의 화폐로 환산한다(price-eur currencyOf) (정본 §2026-10-23)
const CUR = String.raw`[A-Z]{3}|R\$|[$€£¥₩₹]|[A-Z][A-Za-z]|S\/|[^\x00-\x7F\s·–~\d]{1,2}`;
// ⚠️ 수정금지(승인필요) 2026-12-16 사장님 결정 = 숫자 뒤 K 는 1,000 으로 읽는다(Rp 75–100K = 75,000~100,000) · 가격 글자의 K 모양 1벌 (정본 §2026-12-16)
const KILO = String.raw`(?:K(?![A-Za-z]))?`;
export function headerPrice(
  mainText: string,
  category: string | null,
): CardPrice | null {
  const t = mainText.replace(/\s+/g, " ").slice(0, 400);
  const cut = category ? t.indexOf(category) : -1;
  const head = cut > 0 ? t.slice(0, cut) : t.slice(0, 160);
  const m = head.match(
    new RegExp(
      String.raw`·\s*((?:${CUR})\s?\d[\d,]*${KILO}(?:\s?[–~-]\s?\d[\d,]*${KILO})?\+?)`,
    ),
  );
  return m ? priceText(m[1]) : null;
}

// ⚠️ 수정금지(승인필요) 2026-10-23 사장님 결정 = 글 속 돈 글자 읽기 1벌 = 돈 표시가 숫자 앞(€11 · RM 65 · MYR 598)이든 뒤(84€ · 12,50 € · 10 euros · 50 ringgit)이든 다 읽는다 · 앞 표시는 CUR(단어 중간 글자 제외), 뒤 표시는 유럽식 숫자 · 값 검문이 쓴다 (정본 §2026-10-23)
const WORDS = Object.keys(CUR_WORDS)
  .map((w) => `[${w[0]}${w[0].toUpperCase()}]${w.slice(1)}(?![A-Za-z])`)
  .join("|");
const CUR_AFTER = String.raw`[€£¥₩₹฿]|${WORDS}|\b[A-Z]{3}\b`;
const NUM = String.raw`\d+(?:[.,]\d+)*`;
export const numberOf = (s: string): number => {
  const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  if (last < 0) return Number(s);
  const dec = (s.includes(".") && s.includes(",")) || s.length - last - 1 !== 3;
  return dec
    ? Number(`${s.slice(0, last).replace(/[.,]/g, "")}.${s.slice(last + 1)}`)
    : Number(s.replace(/[.,]/g, ""));
};
const TEXT_CUR = /^(?:[A-Z]{2,3}|Rp|Rs|R\$|S\/|\p{Sc}{1,2})$/u;
const MONEY_BEFORE = new RegExp(
  String.raw`(?<![A-Za-z])(${CUR})\s?(${NUM})`,
  "g",
);
const MONEY_AFTER = new RegExp(String.raw`(${NUM})\s?(${CUR_AFTER})`, "g");
export function moneyInText(s: string): CardPrice[] {
  const out: CardPrice[] = [];
  for (const m of s.matchAll(MONEY_BEFORE))
    if (TEXT_CUR.test(m[1]))
      out.push({ cur: m[1], lo: numberOf(m[2]), hi: null });
  for (const m of s.matchAll(MONEY_AFTER))
    out.push({ cur: m[2], lo: numberOf(m[1]), hi: null });
  return out;
}

const PRICE_ANY = new RegExp(
  String.raw`(?:${CUR})\s?\d[\d,]*(?:\.\d+)?${KILO}(?:\s?[–~-]\s?\d[\d,]*(?:\.\d+)?${KILO})?\+?`,
);
const OFFICIAL_RE = new RegExp(
  /(?:Official site|공식 사이트)\s*\n?\s*/.source +
    "(" +
    PRICE_ANY.source +
    ")",
  "i",
);
const OFFICIAL_FREE_RE =
  /(?:Official site|공식 사이트)\s*\n?\s*(?:Free|무료)(?![A-Za-z])/i;
const PER_PERSON_LINE_RE = /[^\n]*(?:per person|1인당)[^\n]*/i;
function admissionPrice(text: string): CardPrice | null {
  if (OFFICIAL_FREE_RE.test(text)) return { cur: "€", lo: 0, hi: 0 };
  const m = text.match(OFFICIAL_RE);
  if (!m || m.index == null) return null;
  const official = exactPrice(priceText(m[1]));
  // ⚠️ 수정금지(승인필요) 2026-10-07 사장님 결정 = 공식 가격 바로 다음 줄이 "N more options"면 그 값은 여러 표 중 최저가(주차·어린이) = 입장 칸 전체(공식+판매처, More 줄 전까지) 가격 중 최고를 쓴다(높으면 안전) = 스트라스부르 유로파파크 €10→76·룰란티카 €10→34 실측 (정본 §)
  const end = m.index + m[0].length;
  if (!/^[\s\uE000-\uF8FF]*\d+ more options/i.test(text.slice(end, end + 40)))
    return official;
  const block = text.slice(m.index, m.index + 700).split(/\n\s*More\s*\n/i)[0];
  let best = official;
  for (const s of block.match(new RegExp(PRICE_ANY.source, "g")) ?? []) {
    const p = exactPrice(priceText(s));
    if (
      p &&
      best &&
      p.cur === best.cur &&
      (p.hi ?? p.lo) > (best.hi ?? best.lo)
    )
      best = p;
  }
  return best;
}
const exactPrice = (p: CardPrice | null): CardPrice | null =>
  p && p.hi == null ? { ...p, hi: p.lo } : p;
function perPersonPrice(text: string): CardPrice | null {
  const line = text.match(PER_PERSON_LINE_RE)?.[0];
  return exactPrice(line ? priceText(line) : null);
}
// ⚠️ 수정금지(승인필요) 2026-10-23 사장님 결정 = 페이지 글 → 가격 3칸(머리줄·입장권·1인당) 1벌 = 페이지 읽기와 판정 대조(저장된 페이지 글을 지금 규칙으로 다시 읽기)가 같이 쓴다 (정본 §2026-10-23)
export function pagePrices(
  text: string,
  category: string | null,
): {
  price: CardPrice | null;
  admission: CardPrice | null;
  perPerson: CardPrice | null;
} {
  return {
    price: headerPrice(text, category),
    admission: admissionPrice(text),
    perPerson: perPersonPrice(text),
  };
}
/** 별점 줄(별점 · 후기 수 · 분류) 묶음에서 분류 글자 = 별점·후기 수 다음에 오는, 꾸밈 없는 글자 조각 중 가격 모양이 아닌 첫 조각. 브라우저 안에서 돈다. */
function ratingRowLabel(): string {
  const h1 = document.querySelector("h1");
  const main = h1?.closest('div[role="main"]');
  if (!h1 || !main) return "";
  const rate = Array.from(main.querySelectorAll("span")).find(
    (e) =>
      !e.children.length &&
      !e.className &&
      /^\d[.,]\d$/.test(e.innerText.trim()),
  );
  if (!rate) return "";
  let box: Element = rate.parentElement!;
  while (box.parentElement && !box.parentElement.contains(h1))
    box = box.parentElement;
  const texts = Array.from(box.querySelectorAll("span"))
    .filter((e) => !e.children.length && !e.className && !!e.innerText.trim())
    .map((e) => e.innerText.trim());
  return (
    texts
      .slice(2)
      .find(
        (t) =>
          !/^\D{0,4}\s?\d[\d.,\s]*K?(?:\s?[–~-]\s?\d[\d.,\s]*K?)?\+?$/.test(t),
      ) ?? ""
  );
}
async function scrollPanel(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await page
      .evaluate(() => {
        const main = document.querySelector('div[role="main"]');
        if (!main) return;
        const el =
          Array.from(main.querySelectorAll("*")).find(
            (e) =>
              e.scrollHeight > e.clientHeight + 50 &&
              getComputedStyle(e).overflowY !== "visible",
          ) || main;
        el.scrollBy(0, 1200);
      })
      .catch(() => {});
    await page.waitForTimeout(500);
  }
}

export async function dismissConsent(page: Page): Promise<boolean> {
  const title = await page.title().catch(() => "");
  if (!/consent\.google/.test(page.url()) && !CONSENT_TITLE_RE.test(title))
    return true;
  const btn = page.locator(CONSENT_ACCEPT_SEL).first();
  if ((await btn.count()) === 0) return false;
  await btn.click({ timeout: 5000 }).catch(() => {});
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  return !/consent\.google/.test(page.url());
}

// ⚠️ 수정금지(승인필요) 2026-10-07 사장님 결정 = 리뷰수는 단어 패턴이 맞은 라벨에서만 읽어 그 값 그대로 쓴다(의심 표시 없음) · 리뷰 상자가 없으면 0 · 별점은 읽지 않는다 (정본 §)
async function readRatingBlock(page: Page): Promise<{
  hasBox: boolean;
  reviewCount: number | null;
}> {
  const raw = await page
    .evaluate(() => {
      const box = document.querySelector("div.F7nice");
      if (!box) return null;
      return {
        labels: Array.from(box.querySelectorAll("[aria-label]")).map(
          (e) => e.getAttribute("aria-label") || "",
        ),
        text: (box as HTMLElement).innerText || "",
      };
    })
    .catch(() => null);
  if (!raw) return { hasBox: false, reviewCount: null };
  let reviewCount: number | null = null;
  for (const l of raw.labels) {
    const rc = l.match(RC_AFTER_NUM_RE) || l.match(RC_BEFORE_NUM_RE);
    if (rc && reviewCount == null) {
      const n = parseRcNum(rc[1]);
      if (n != null) reviewCount = n;
    }
  }
  if (reviewCount == null) {
    const m = raw.text.match(/\((\d{1,3}(?:[.,\s\u00a0]\d{3})+|\d+)\)/u);
    if (m) reviewCount = parseRcNum(m[1]);
  }
  return { hasBox: true, reviewCount };
}

// ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = A 의 부수 코딩 = 사진은 큰 대표 사진(가로 300 이상)이 뜰 때까지 기다려 그것을 쓴다(창이 많아 느릴 때 작은 그림·다른 장소 그림이 먼저 잡히는 것 방지) (정본 §2026-12-17)
async function readPhotoUrl(page: Page, w: number): Promise<string | null> {
  await page
    .waitForFunction(
      () =>
        Array.from(document.querySelectorAll("img")).some((i) => {
          const u = (i as HTMLImageElement).src;
          return (
            u.includes("googleusercontent") &&
            !u.includes("/a-/") &&
            Number(u.match(/=w(\d+)-h\d+/)?.[1] ?? 0) >= 300
          );
        }),
      undefined,
      { timeout: 6000 },
    )
    .catch(() => {});
  const src = await page
    .evaluate(() => {
      const ok = Array.from(document.querySelectorAll("img"))
        .map((i) => (i as HTMLImageElement).src)
        .filter(
          (u) => u && u.includes("googleusercontent") && !u.includes("/a-/"),
        )
        .filter((u) => /=w\d+-h\d+/.test(u));
      return (
        ok.find((u) => Number(u.match(/=w(\d+)-h\d+/)?.[1] ?? 0) >= 300) ??
        ok[0] ??
        null
      );
    })
    .catch(() => null);
  if (!src) return null;
  return src.replace(/=w\d+-h\d+/, `=w${w}-h${Math.round(w * 0.75)}`);
}

// ⚠️ 수정금지(승인필요) 2026-09-07 사장님 결정 = 여는 방법 2갈래 = PID(우리 열쇠) 또는 이름+주소(사람이 구글맵 쓰는 방식). 뒤 처리는 완전히 같다.
export async function readPlacePage(
  page: Page,
  pid: string,
  hl: string,
  wantCoords: boolean,
  photoWidth?: number,
): Promise<PageData> {
  const out: PageData = {
    h1: null,
    address: null,
    category: null,
    urlLat: null,
    urlLng: null,
    reviewCount: null,
    status: "OPERATIONAL",
    consentBlocked: false,
    photoUrl: null,
    mapsUri: null,
    price: null,
    limited: false,
    rawText: null,
    admission: null,
    perPerson: null,
  };
  // ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = 구글맵 페이지는 항상 새로 연다(cid·PID 모두 · 열기 전 사람 같은 편차) = 앞 장소 화면 위에서 읽어 사진이 섞이는 길을 없앤다 (정본 §2026-12-17)
  await humanPause(page);
  await page.goto(
    pid.startsWith("cid:")
      ? `https://maps.google.com/?cid=${encodeURIComponent(pid.slice(4))}&hl=${hl}`
      : `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(pid)}&hl=${hl}`,
    { waitUntil: "domcontentloaded", timeout: 30000 },
  );
  if (!(await dismissConsent(page))) {
    out.consentBlocked = true;
    return out;
  }
  await page.waitForSelector("h1", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (photoWidth) out.photoUrl = await readPhotoUrl(page, photoWidth);
  const h1 = (
    await page
      .locator("h1")
      .first()
      .innerText()
      .catch(() => "")
  )
    .replace(/\s+/g, " ")
    .trim();
  out.h1 = h1 && !CONSENT_TITLE_RE.test(h1) ? h1 : null;
  const aria = await page
    .locator('button[data-item-id="address"]')
    .first()
    .getAttribute("aria-label", { timeout: 3000 })
    .catch(() => null);
  if (aria) {
    const a = aria
      .replace(/^[^:]{1,24}:\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
    out.address = a || null;
  }
  // ⚠️ 수정금지(승인필요) 2026-12-16 사장님 결정 = 분류 글자는 페이지에 적힌 대로 읽는다 = 분류 단추가 없는 페이지(거리·입장권 있는 명소·호텔)는 별점 줄의 분류 글자를 읽는다(읽을 수 있는 것을 분류 없음으로 두지 않는다) (정본 §2026-12-16)
  out.category =
    (
      await page
        .locator('button[jsaction*="category"]')
        .first()
        .innerText({ timeout: 2000 })
        .catch(() => "")
    ).trim() ||
    (await page.evaluate(ratingRowLabel).catch(() => "")) ||
    null;
  if (wantCoords) {
    // 장소 핀(!3d!4d)이 주소창에 실릴 때까지 기다린다 = 화면 중심(@)이 먼저 보여도 그것으로 끝내지 않는다
    await page
      .waitForURL((u) => PIN_IN_URL_RE.test(u.toString()), { timeout: 8000 })
      .catch(() => {});
    const xy = coordsFromUrl(page.url());
    if (xy) [out.urlLat, out.urlLng] = xy;
  }
  let rb = await readRatingBlock(page);
  if (rb.hasBox && rb.reviewCount == null) {
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    await page.waitForSelector("h1", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    rb = await readRatingBlock(page);
  }
  out.reviewCount = rb.hasBox ? rb.reviewCount : 0;
  await scrollPanel(page);
  const mainText =
    (await page
      .locator('div[role="main"]')
      .first()
      .innerText({ timeout: 2000 })
      .catch(() => "")) ||
    (await page
      .locator("body")
      .innerText({ timeout: 2000 })
      .catch(() => ""));
  // ⚠️ 수정금지(승인필요) 2026-10-23 사장님 결정 = 영업 상태 = 구글맵 요약 머리(첫 탭 앞)가 있으면 그 머리만 본다 · 요약 머리가 없을 때만 밑의 리뷰·본문을 본다 (정본 §2026-10-23)
  const firstTab = (
    await page
      .locator('div[role="main"] [role="tablist"] [role="tab"]')
      .first()
      .innerText({ timeout: 2000 })
      .catch(() => "")
  ).trim();
  const tabAt = firstTab ? mainText.indexOf(firstTab) : -1;
  const head = tabAt > 0 ? mainText.slice(0, tabAt) : mainText;
  if (CLOSED_PERM_RE.test(head)) out.status = "CLOSED_PERMANENTLY";
  else if (CLOSED_TEMP_RE.test(head)) out.status = "CLOSED_TEMPORARILY";
  out.limited = LIMITED_VIEW_RE.test(mainText);
  Object.assign(out, pagePrices(mainText, out.category));
  out.rawText = mainText || null;
  const cid = cidFromUrl(page.url());
  if (cid) out.mapsUri = `https://maps.google.com/?cid=${cid}`;
  return out;
}

// ⚠️ 수정금지(승인필요) 2026-09-08 사장님 확정 = 검색하면 구글이 추천 목록을 준다. 첫 번째를 집지 않고 후보 전부(이름·cid·리뷰수·주소 조각)를 돌려준다 = 호출자가 리뷰수·주소로 고른다.
export type Candidate = {
  label: string;
  cid: string | null;
  reviewCount: number | null;
  snippet: string;
  lat: number | null;
  lng: number | null;
  price: CardPrice | null; // 목록 카드의 1인당 가격대(있을 때만)
};
// ⚠️ 수정금지(승인필요) 2026-09-29 사장님 결정 = 목록 카드의 1인당 가격대("KES 5,000+" · "PEN 20–40" · "$15,000–35,000") = 가격 확인 도구가 쓴다(돈 표기는 그 나라 것 그대로)
export type CardPrice = { cur: string; lo: number; hi: number | null };
export function priceText(s: string): CardPrice | null {
  const m = s.match(
    new RegExp(
      String.raw`(${CUR})\s?(\d[\d,]*(?:\.\d+)?)(${KILO})(?:\s?[–~-]\s?(\d[\d,]*(?:\.\d+)?)(${KILO}))?`,
    ),
  );
  if (!m) return null;
  const kilo = m[3] || m[5] ? 1000 : 1;
  const num = (x: string) => Number(x.replace(/,/g, "")) * kilo;
  return { cur: m[1], lo: num(m[2]), hi: m[4] ? num(m[4]) : null };
}
export function cardPrice(snippet: string): CardPrice | null {
  const seg = snippet.match(/\d[.,]\d\s*(?:\([\d.,]+\))?\s*·\s*([^·]+)/)?.[1];
  return seg ? priceText(seg) : null;
}
// ⚠️ 수정금지(승인필요) 2026-09-29 사장님 결정 = 좌표를 알면 그 근처에서 찾는다(/@위도,경도,줌) = 같은 이름 다른 도시 가게를 집지 않는다 (정본 §)
export async function listCandidates(
  page: Page,
  query: string,
  hl: string,
  near?: { lat: number; lng: number } | null,
): Promise<{ candidates: Candidate[]; limited?: boolean }> {
  const at = near ? `/@${near.lat},${near.lng},15z` : "";
  await humanPause(page);
  await page.goto(
    `https://www.google.com/maps/search/${encodeURIComponent(query)}${at}?hl=${hl}`,
    { waitUntil: "domcontentloaded", timeout: 30000 },
  );
  if (!(await dismissConsent(page))) return { candidates: [] };
  await page.waitForSelector("h1", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const limited = LIMITED_VIEW_RE.test(
    await page
      .locator("body")
      .innerText({ timeout: 2000 })
      .catch(() => ""),
  );
  if (limited) return { candidates: [], limited: true };
  const h1 = (
    await page
      .locator("h1")
      .first()
      .innerText()
      .catch(() => "")
  ).trim();
  const isList = LIST_HEADING_RE.test(h1);
  if (!isList && h1) {
    // ⚠️ 수정금지(승인필요) 2026-09-29 사장님 결정 = 단일결과는 2.5초 시점엔 주소창이 아직 검색 URL(실측) = readPlacePage 와 같은 URL 대기 후 ftid·좌표를 읽는다(안 기다리면 cid null = El Chinito 류 "일치없음" 원인). 좌표를 붙여 찾았으면 검색 주소에 이미 좌표가 있으니 ftid 만 기다린다 (정본 §)
    await page
      .waitForURL(near ? /!1s0x/ : /!1s0x|@-?\d+\.\d+,-?\d+\.\d+/, {
        timeout: 8000,
      })
      .catch(() => {});
    const ft = page.url().match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    const at = coordsFromUrl(page.url());
    return {
      candidates: [
        {
          label: h1,
          cid: cidOf(ft),
          reviewCount: null,
          snippet: "",
          lat: at ? at[0] : null,
          lng: at ? at[1] : null,
          price: null,
        },
      ],
    };
  }
  const raw: { label: string; href: string; text: string }[] = await page
    .evaluate(() =>
      Array.from(document.querySelectorAll('a[href*="/maps/place/"]'))
        .filter((a) => !(a as HTMLAnchorElement).href.includes("aclk"))
        .map((a) => {
          const card = a.closest("div[jsaction]") || a.parentElement;
          return {
            label: a.getAttribute("aria-label") || "",
            href: (a as HTMLAnchorElement).href,
            text: ((card as HTMLElement | null)?.innerText || "")
              .replace(/\s+/g, " ")
              .slice(0, 200),
          };
        })
        .filter((x) => x.label),
    )
    .catch(() => []);
  const candidates: Candidate[] = raw.slice(0, 10).map((x) => {
    const ft = x.href.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    const rc = x.text.match(/\d[.,]\d\((\d{1,3}(?:[.,]\d{3})*|\d+)\)/);
    // ⚠️ 수정금지(승인필요) 2026-09-08 사장님 확정 = 후보 링크의 !3d/!4d = 그 후보의 좌표(실측 6/6) = 호출자가 "가까운 것 먼저" 고르는 재료.
    const xy = x.href.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    return {
      label: x.label,
      cid: cidOf(ft),
      reviewCount: rc ? Number(rc[1].replace(/[^\d]/g, "")) : null,
      snippet: x.text,
      lat: xy ? Number(xy[1]) : null,
      lng: xy ? Number(xy[2]) : null,
      price: cardPrice(x.text),
    };
  });
  return { candidates };
}
