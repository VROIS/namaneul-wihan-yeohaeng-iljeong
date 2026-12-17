// ⚠️ 수정금지(승인필요) 2026-09-13 사장님 결정 = 이 파일은 worker/lib 정본(필시티·후처리 큐 소비자가 같은 1벌을 부른다). 브라우저는 밖에서 받는다(Node = playwright, Worker = Browser Run) (정본 §)
import { LANGS } from "../shared/language-instruction";
import {
  BROWSER_UA,
  GMAPS_WINDOWS,
  launchBrowser,
  openWindow,
  showWindow,
  withTimeout,
  ROW_TIMEOUT_MS,
  coordsFromUrl,
  listCandidates,
  readPlacePage,
  type Candidate,
} from "./gmaps-pid-identity/page-reader";
import {
  categoryTagsOf,
  categoriesOfLabel,
  finalCategory,
  resolveCategory,
} from "../shared/place-category-map";
import { decidePrice } from "../shared/price-eur";
import { bestRankCode, writeBestRankUnion } from "../shared/best-rank";
import { upsertTranslationWith } from "../place-upsert";
import {
  distanceKmFromCoords,
  distanceMetersFromCoords,
  CITY_RANGE_KM,
} from "../shared/geo-distance";
import {
  coversName,
  exactName,
  placeStop,
  sameName,
} from "./gmaps-pid-identity/gates";
import { PHOTO_MAX_WIDTH_PX } from "../shared/ts-client";
import { recognizePlace, sameAddress } from "../shared/recognize-place";
import { uploadToR2 } from "../shared/r2-client";
import { placeImageKey } from "../../../../shared/r2-paths";
import {
  googleCandidates,
  isAmbiguousName,
  readInNewWindow,
} from "./gmaps-google-find";

interface CopyEntry {
  lang: string;
  summary?: string;
  editorial?: string;
}
export interface NewEntry {
  name: string;
  nameLocal: string | null;
  nameKo: string | null;
  langs: number;
  cat: string;
  price: number | null;
  distanceKm?: number | null;
  avgRank: number | null;
  copies: CopyEntry[];
  lat: number | null;
  lng: number | null;
  address: string | null;
  aliases?: string[];
  isBest?: boolean;
  noXY?: boolean;
  __rowId?: number; // 창고에 이미 있는 행(후처리 재읽기) = 못 읽은 칸은 옛값을 둔다
  psrHint?: {
    psrId: number;
    psrName: string;
    psrCat: string;
    psrTags?: string[] | null;
    by: string;
  };
}
export type Read = {
  n: NewEntry;
  d: any;
  why: string | null;
  imageUrl?: string;
  cat?: string;
  photospotTag?: boolean; // 포토스팟이 구글 사실 분류로 바뀌며 태그로 남는 경우
  tier?: "T1" | "T2" | null; // 받은 근거(T1 이름 같음 · T2 이름 달라도 CID·후기·1km·칩 호환)
  rowId?: number; // 창고에 쓴 행 번호(writeRead 가 채운다)
};
export type Stat = {
  absorbedHint: number;
  absorbedOther: number;
  insertedNew: number;
  pageOpens: number;
  noMatch: number;
  closed: number;
  skipped: number;
  limited: number; // 구글 제한 보기로 못 읽은 수
  blocked: boolean; // 연속 제한 보기 = 채널 막힘 = 남은 것 안 엶
};
export const newStat = (): Stat => ({
  absorbedHint: 0,
  absorbedOther: 0,
  insertedNew: 0,
  pageOpens: 0,
  noMatch: 0,
  closed: 0,
  skipped: 0,
  limited: 0,
  blocked: false,
});
// ⚠️ 수정금지(승인필요) 2026-09-30 사장님 결정 = 제한 보기 = 채널 막힘(빈 등록 아님) = 그 행은 "다음 판에", 연속 3행이면 남은 행을 열지 않는다 (정본 §)
export const LIMITED_WHY = "제한보기";
export const LIMITED_STOP = 3;

/** ⚠️ 수정금지(승인필요) 2026-08-27 사장님 확정 = best_rank = 카피에 든 언어들의 7자리 언어코드(bestRankCode 1벌). */
export function codeOf(
  name: string,
  langs: number,
  copies: CopyEntry[],
): number | null {
  const known = new Set(
    copies
      .map((c) => c.lang)
      .filter((l) => (LANGS as readonly string[]).includes(l)),
  );
  if (known.size !== langs)
    console.warn(
      `  ⚠️ 언어수 불일치: ${name} B1 langs=${langs} ≠ 카피 언어 ${known.size}개(${[...known].join(",")})`,
    );
  return bestRankCode(copies.map((c) => c.lang));
}

export const koCopyOf = (copies: CopyEntry[]) =>
  copies.find((x) => x.lang === "ko");
const otherCopiesOf = (copies: CopyEntry[]) =>
  copies.filter(
    (x) => x.lang !== "ko" && (LANGS as readonly string[]).includes(x.lang),
  );

// ⚠️ 수정금지(승인필요) 2026-08-28 사장님 승인 = BEGIN/skip_dup_check/COMMIT 트랜잭션 래퍼 1벌(병합·신규 두 호출부)
export async function inTxn<T>(c: any, fn: () => Promise<T>): Promise<T> {
  await c.query("BEGIN");
  try {
    await c.query(`SELECT set_config('app.skip_dup_check', 'on', true)`);
    const result = await fn();
    // ⚠️ 수정금지(승인필요) 2026-09-08 사장님 확정 = 통과증(skip_dup_check)은 쓰고 나서 반드시 손으로 반납(RESET) = 풀 백엔드에 켜진 채 남아 검문 전체가 꺼졌던 사고.
    await c.query("RESET app.skip_dup_check");
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  }
}

export async function upsertTranslations(
  c: any,
  placeId: number,
  copies: CopyEntry[],
) {
  for (const t of otherCopiesOf(copies))
    await upsertTranslationWith(
      (text, params) => c.query(text, params),
      placeId,
      t.lang,
      t.summary,
      t.editorial,
    );
}

// ⚠️ 수정금지(승인필요) 2026-08-27 사장님 지적 = 출처표식은 병합·신규 양쪽 다 phase_tags 에 반드시 남긴다
export const provenanceTag = (today: string) => `discover-perlang-${today}`;

// ⚠️ 수정금지(승인필요) 2026-09-08 사장님 확정 = 검색 = 이름 한 번(+부류 단어 식당 restaurant · 쇼핑 shopping mall + 도시), 못 찾으면 주소 한 번. 둘을 붙이지 않는다(제미니 주소는 번지를 지어낸다).
const CAT_WORD: Record<string, string> = {
  restaurant: "restaurant",
  shopping: "shopping mall",
};
// ⚠️ 수정금지(승인필요) 2026-10-06 사장님 결정 = 사람이 찾는 방식 = 영어 이름으로 먼저 찾고, 동네·주소 페이지(후기 0)로 떨어지면 장소 종류 말을 붙여 다시 찾는다 (정본 §)
const KIND_WORD: Record<string, string> = {
  restaurant: "restaurant",
  shopping: "market",
  heritage: "historical landmark",
  attraction: "tourist attraction",
  adventure: "tourist attraction",
  healing: "park",
  photospot: "tourist attraction",
};
export const kindWordOf = (cat: string) => KIND_WORD[cat] ?? "";
const isLocalityPage = (d: any) =>
  !!d?.h1 && !(d.reviewCount > 0) && !d.category;
const distM = (n: NewEntry, x: Candidate) =>
  n.lat != null && n.lng != null && x.lat != null && x.lng != null
    ? distanceMetersFromCoords(n.lat, n.lng, x.lat, x.lng)
    : Number.POSITIVE_INFINITY;
// ⚠️ 수정금지(승인필요) 2026-09-29 사장님 결정 = 페이지 관문(이름 별칭이 있을 때 = ④ 시드·사전 정제 검색) = 대표 이름(영어·현지)과 똑같은 후보 → 별칭과 일부만 겹치는 후보 순(일부만 겹치면 다른 별칭 이름으로 두 번까지 더 찾음 · 짧은 별칭과 똑같은 것은 인정 안 함) · 그중 2km 안에선 리뷰 많은 등록 먼저 · 고른 페이지 이름이 별칭과 맞고 합의 좌표에서 500km 안(베스트는 100km 제한 없음 = 넓은 나라 외곽 · 500km 밖 = 딴 대륙 같은 이름 가게, 산티아고 El Rápido 10,926km 실측) · 리뷰수로는 거르지 않는다 · 이름 → 별칭 → 주소 검색은 따로(붙이지 않음 = 9-08 결정), 주소가 한 곳을 가리키면 그 위치에서 이름으로 한 번 더(사람이 주소로 찾는 방식) · 그래도 아니면 넣지 않는다 = 환각 의심 (정본 §)
const exactMain = (n: NewEntry, label: string, stop: Set<string>) =>
  !n.aliases?.length || exactName([n.name, n.nameLocal], [label], stop);
const pageName = (n: NewEntry, label: string, stop: Set<string>) =>
  sameName(n.aliases ?? [], [label], stop) ||
  coversName(n.aliases ?? [], [label], stop);
const nameRank = (n: NewEntry, x: Candidate, stop: Set<string>) =>
  exactMain(n, x.label, stop) ? 0 : pageName(n, x.label, stop) ? 1 : 2;
const popRank = (n: NewEntry, x: Candidate) =>
  n.aliases?.length && (n.noXY || distM(n, x) <= 2000)
    ? -(x.reviewCount ?? 0)
    : 0;
// ⚠️ 수정금지(승인필요) 2026-10-25 사장님 결정 = 받기 = 랜드마크 거리 = 도시 범위(CITY_RANGE_KM) · T1 이름이 같으면 받음 · T2 이름이 달라도(번역·줄임·음역) 구글이 CID 있는 등록을 주고 후기가 있고 제미니 좌표 1km 안이고 분류칩이 호환이면 그곳이다(사람이 지도 마크로 알아보는 방식, 거부 27건 재생 = 맞는 곳 14 받음) · 베스트(제미니 별칭 있는 시드)는 분류가 달라도 거부하지 않고 구글 분류를 따른다 (정본 §2026-10-25)
const T2_MAX_KM = 1;
const T1_MAX_KM = CITY_RANGE_KM; // 랜드마크 = 도시 범위(제미니 좌표가 있을 때)
const HARD_MAX_KM = 25; // 식당·쇼핑 = 가게는 좌표 가까이(푸켓 실측 = 같은 이름 식당이 106km 밖 다른 도에 있었다)
const isHard = (cat: string) => cat === "restaurant" || cat === "shopping";
const doorSame = (n: NewEntry, d: any, km: number | null): boolean => {
  const row = {
    id: -1,
    name_en: d.h1,
    name_local: null,
    name_ko: null,
    address: d.address ?? null,
    seed_category: n.cat,
    lat: d.urlLat ?? null,
    lng: d.urlLng ?? null,
  };
  const names = [...new Set([n.name, n.nameLocal, ...(n.aliases ?? [])])];
  return names.some((a) => {
    if (!a) return false;
    const g = {
      name: a,
      nameLocal: n.nameLocal,
      nameKo: n.nameKo,
      address: n.address,
      isRestaurant: n.cat === "restaurant",
    };
    return (
      !!recognizePlace({ ...g, lat: null, lng: null }, [row]) ||
      (km != null &&
        km <= T2_MAX_KM &&
        !!recognizePlace({ ...g, lat: n.lat, lng: n.lng }, [row]))
    );
  });
};
function gateVerdict(
  n: NewEntry,
  d: any,
  stop: Set<string>,
): { why: string | null; tier: "T1" | "T2" | null } {
  const km =
    !n.noXY &&
    n.lat != null &&
    n.lng != null &&
    d.urlLat != null &&
    d.urlLng != null
      ? distanceKmFromCoords(n.lat, n.lng, d.urlLat, d.urlLng)
      : null;
  const far = km != null && km > (isHard(n.cat) ? HARD_MAX_KM : T1_MAX_KM);
  if (far)
    return { why: `환각의심:거리${Math.round(km!)}km(${d.h1})`, tier: null };
  // ⚠️ 수정금지(승인필요) 2026-12-16 사장님 결정 = 식당·쇼핑은 이름이 같아도 그 자리라는 증거가 있어야 같은 가게 = 제미니 좌표 1km 안이거나 주소가 같다(번지·길 이름) · 그 밖은 같은 이름 다른 지점 = 넣지 않는다(일꾼 명단) (정본 §2026-12-16)
  const here =
    (km != null && km <= T2_MAX_KM) || sameAddress(n.address, d.address, stop);
  // ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = 별칭 없는 행(발굴·후처리)도 거리·자리 관문(위 두 줄)을 지난다 · 이름 관문은 별칭이 있을 때만 (정본 §2026-12-17)
  if (!n.aliases?.length)
    return {
      why: isHard(n.cat) && !here ? `자리증거없음(${d.h1})` : null,
      tier: null,
    };
  const t1 = isHard(n.cat)
    ? here &&
      (exactMain(n, d.h1, stop) ||
        exactName(n.aliases, [d.h1], stop) ||
        coversName(n.aliases, [d.h1], stop) ||
        doorSame(n, d, km))
    : pageName(n, d.h1, stop);
  if (t1) return { why: null, tier: "T1" };
  const chipCats = categoriesOfLabel(d.category);
  const chipCompat =
    !d.category ||
    chipCats.includes(n.cat) ||
    !resolveCategory(d.category, n.cat, n.name).mismatch;
  if (
    !isHard(n.cat) &&
    d.mapsUri &&
    (d.reviewCount ?? 0) > 0 &&
    km != null &&
    km <= T2_MAX_KM &&
    chipCompat
  )
    return { why: null, tier: "T2" };
  return { why: `환각의심:이름다름(${d.h1})`, tier: null };
}
const catRank = (n: NewEntry, x: Candidate) => {
  const seg = x.snippet.match(
    /\d\.\d(?:\(\d[\d.,]*\))?\s*(?:·\s*)?(?:[$€£¥₩][^\s·]*\s+)?([^·]+?)\s*·/,
  )?.[1];
  return resolveCategory(seg, n.cat, n.name).mismatch ? 1 : 0;
};
function pickFrom(n: NewEntry, cands: Candidate[]) {
  const withCid = cands.filter((x) => x.cid);
  if (!withCid.length) return null;
  const stop = placeStop(null, [n.address]);
  return withCid.sort(
    (a, b) =>
      nameRank(n, a, stop) - nameRank(n, b, stop) ||
      catRank(n, a) - catRank(n, b) ||
      popRank(n, a) - popRank(n, b) ||
      distM(n, a) - distM(n, b) ||
      (b.reviewCount ?? -1) - (a.reviewCount ?? -1),
  )[0];
}

type PageTools = {
  readPlacePage: any;
  listCandidates: any;
  photoMaxWidthPx: number;
  uploadToR2: any;
  cityId: number;
  cityNameEn?: string | null;
  cityOf?: (lat: number, lng: number) => number | null;
  preclean?: boolean;
  rawRows: any[];
  parallel?: number; // 창 수(기본 5). 제한 보기가 잦으면 1로 천천히
  browser?: any; // readAll 이 채운다(새 창 읽기용)
  browserUa?: string;
};

// ⚠️ 수정금지(승인필요) 2026-09-29 사장님 결정 = 7요소(이름·주소·좌표·리뷰수·영업상태·cid·사진)를 다 갖춘 곳만 창고에 넣는다(못 갖추면 raw 에 이유만). 베스트(제미니 별칭 있는 시드)는 모두 면제 = 이름·좌표·cid 만 있으면 넣고, 구글에 없는 것은 없는 대로(주소는 제미니 것) (pool-radius 2026-09-01 원칙 확장). 사진은 장소가 붙을 도시 폴더에 올린다 (정본 §)
export async function readOne(
  page: any,
  n: NewEntry,
  t: PageTools,
): Promise<Read> {
  const catWord = CAT_WORD[n.cat] ?? "";
  const best = !!n.aliases?.length && !t.preclean;
  const q1 = [n.name, catWord, t.cityNameEn].filter(Boolean).join(" ");
  const kind = kindWordOf(n.cat);
  const q2 =
    kind && kind !== catWord
      ? [n.name, kind, t.cityNameEn].filter(Boolean).join(" ")
      : null;
  let d: any = null;
  let why: string | null = null;
  let q = q1;
  let picked: Candidate | null = null;
  let tier: "T1" | "T2" | null = null;
  const near =
    n.lat != null && n.lng != null ? { lat: n.lat, lng: n.lng } : null;
  const stop = placeStop(t.cityNameEn, [n.address]);
  const more = [...new Set(n.aliases ?? [])]
    .filter((a) => a !== n.name && a !== n.nameLocal)
    .slice(0, 2);
  type Step = { q: string; near: typeof near; addr?: true; google?: true };
  // ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = 이름이 애매한 말(거리·동네·섬)이면 구글 검색(장소명+주소)의 패널로 CID 를 먼저 얻는다 (정본 §2026-12-17)
  const steps: Step[] = isAmbiguousName(n)
    ? [{ q: q1, near, google: true }]
    : [
        { q: q1, near },
        ...(q2 ? [{ q: q2, near }] : []),
        ...(n.nameLocal && n.nameLocal !== n.name
          ? [{ q: n.nameLocal, near }]
          : []),
        ...more.map((a): Step => ({ q: a, near })),
        ...(n.address ? [{ q: n.address, near, addr: true } as Step] : []),
      ];
  const tried = new Set<string>();
  let last: {
    d: any;
    why: string;
    picked: Candidate | null;
    q: string;
  } | null = null;
  try {
    for (const s of steps) {
      if (tried.has(s.q + "@" + JSON.stringify(s.near))) continue;
      tried.add(s.q + "@" + JSON.stringify(s.near));
      q = s.q;
      const r1: { candidates: Candidate[]; limited?: boolean; why?: string } =
        s.google
          ? await googleCandidates(page, n, t.cityNameEn)
          : await t.listCandidates(page, s.q, "en", s.near);
      if (r1.limited) {
        why = LIMITED_WHY;
        break;
      }
      const at = s.addr && page.url().includes("/maps/place/");
      const xy = at ? coordsFromUrl(page.url()) : null;
      if (xy) steps.push({ q: q1, near: { lat: xy[0], lng: xy[1] } });
      picked = pickFrom(n, r1.candidates);
      if (!picked) {
        why = r1.candidates.length
          ? `목록:후보${r1.candidates.length}/일치없음`
          : (r1.why ?? "없음");
        continue;
      }
      // ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = CID 페이지는 검색에 쓴 창이 아니라 새 창에서 읽고 닫는다(앞 장소 사진이 섞이지 않게) (정본 §2026-12-17)
      d = await readInNewWindow(t, `cid:${picked.cid}`);
      if (d.limited) {
        why = LIMITED_WHY;
        break;
      }
      if (d.consentBlocked) {
        why = "동의창";
        break;
      }
      if (!d.h1) why = "빈페이지";
      else if (isLocalityPage(d) && n.aliases?.length)
        why = `동네페이지(${d.h1})`;
      // ⚠️ 수정금지(승인필요) 2026-10-23 사장님 결정 = 사전 정제에서도 좌표 없는 이름뿐 행은 분류 관문을 지난다 = 같은 이름 다른 가게(백화점 Printemps → 동네 바-타박)를 붙이지 않는다 (정본 §2026-10-23)
      else if (
        (!t.preclean || n.noXY) &&
        (!best || isHard(n.cat)) &&
        resolveCategory(d.category, n.cat, n.name).mismatch
      )
        why = `분류불일치:${d.category}`;
      else ({ why, tier } = gateVerdict(n, d, stop));
      if (!why) break;
      last ??= { d, why, picked, q };
      d = null;
      picked = null;
    }
  } catch (e: any) {
    why = `오류:${String(e?.message || e).slice(0, 40)}`;
  }
  if (why && !d && last && why !== LIMITED_WHY && why !== "동의창")
    ({ d, why, picked, q } = last);
  // ⚠️ 수정금지(승인필요) 2026-10-12 사장님 결정 = 우리 분류 확정 = finalCategory 1벌(구글 최우선 · 장소 아님 = 안 넣음/삭제 · 베스트는 리뷰 수와 상관없이 면제 · 포토스팟은 태그로 · 이름에 식당이 든 와이너리는 식당 유지) (정본 §)
  const fc = finalCategory(
    n.cat,
    d?.category,
    {
      reviewCount: d?.reviewCount,
      best: n.isBest || best,
    },
    n.name,
  );
  const cat = fc.cat;
  if (!why && fc.notPlace) why = `장소아님:${d.category}`;
  if (!why) {
    const missing: string[] = [];
    if (!d.h1) missing.push("이름");
    if (!d.address && !best) missing.push("주소");
    if (d.urlLat == null || d.urlLng == null) missing.push("좌표");
    // ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = 창고에 이미 있는 행은 후기 수만 못 읽었어도 막지 않는다(나머지를 쓰고 후기 수는 옛값 유지) (정본 §2026-12-17)
    if (d.reviewCount == null && !best && n.__rowId == null)
      missing.push("리뷰수");
    if (!d.status && !best) missing.push("영업상태");
    if (!d.photoUrl && !best) missing.push("사진");
    if (!d.mapsUri) missing.push("cid");
    if (missing.length) why = `요소부족:${missing.join(",")}`;
  }
  const photoCity = why
    ? null
    : t.cityOf
      ? t.cityOf(d.urlLat, d.urlLng)
      : t.cityId;
  if (!why && photoCity == null) why = "붙을 도시 없음(500km)";
  let imageUrl: string | undefined;
  if (!why && d.photoUrl) {
    try {
      const pres = await fetch(d.photoUrl, {
        signal: AbortSignal.timeout(30000),
      });
      if (pres.ok) {
        const cid = String(d.mapsUri || "").match(/cid=(\d+)/)?.[1];
        const up = await t.uploadToR2(
          placeImageKey(
            photoCity!,
            cat,
            `${cid || encodeURIComponent(n.name)}.jpg`,
          ),
          Buffer.from(await pres.arrayBuffer()),
          "image/jpeg",
        );
        imageUrl = up.publicUrl;
      }
    } catch {}
    if (!imageUrl) why = "오류:사진받기";
  }
  t.rawRows.push({
    request: {
      name: n.name,
      nameLocal: n.nameLocal,
      nameKo: n.nameKo,
      address: n.address,
      lat: n.lat,
      lng: n.lng,
      cat: n.cat,
      price: n.price,
      langs: n.langs,
      searchQuery: q,
      tier,
      picked: picked
        ? {
            label: picked.label,
            cid: picked.cid,
            distM: Math.round(distM(n, picked)),
            reviewCount: picked.reviewCount,
          }
        : null,
    },
    page: d
      ? {
          nameEn: d.h1,
          address: d.address,
          category: d.category,
          ourCategory: cat,
          categoriesOfLabel: categoriesOfLabel(d.category),
          latitude: d.urlLat,
          longitude: d.urlLng,
          googleReviewCount: d.reviewCount,
          businessStatus: d.status,
          googleMapsUri: d.mapsUri,
          photoUrl: d.photoUrl,
          imageUrl: imageUrl ?? null,
          price: d.price ?? null,
        }
      : null,
    verdict: { 확인: !why, 이유: why },
  });
  return { n, d, why, imageUrl, cat, photospotTag: fc.photospotTag, tier };
}

// ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 구글맵 열기 = 창 5개 병렬(실측 곳당 6.2초→4.5초, 10개는 8.8초로 느려짐) · 창고 쓰기는 뒤에서 한 줄로(트랜잭션 1연결) · 한 행이 90초 안에 안 끝나면 그 행만 건너뛰고(다음 판에) 창을 새로 연다 (정본 §2026-10-24)
export async function readAll(
  browser: any,
  browserUa: string,
  items: NewEntry[],
  t: PageTools,
  stat: Stat,
): Promise<Read[]> {
  const PARALLEL = Math.max(1, t.parallel ?? GMAPS_WINDOWS);
  const queue = [...items];
  const reads: Read[] = [];
  const tries = new Map<NewEntry, number>();
  let limitedRun = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      let { page, close: closeWin } = await openWindow(
        browser,
        browserUa,
        "en-US",
      );
      let keepOpen = false;
      for (;;) {
        const n = queue.shift();
        if (!n) break;
        stat.pageOpens++;
        const got = await withTimeout(
          readOne(page, n, { ...t, browser, browserUa }),
        );
        // ⚠️ 수정금지(승인필요) 2026-10-25 사장님 결정 = 시간 초과는 건너뛰지 않는다 = 창을 새로 열고 그 곳을 이 판 안에서 다시 연다(남은 곳 뒤에 붙여 3번까지) · 그래도 못 열면 "오류:시간 초과"로 돌려주고 부르는 쪽이 못 찾은 베스트(find-best)로 넘긴다 = 잃어버리지 않는다 (정본 §2026-10-25)
        if (got === "timeout") {
          const k = (tries.get(n) ?? 0) + 1;
          tries.set(n, k);
          console.log(
            `  ⏱ ${n.name} = ${ROW_TIMEOUT_MS / 1000}초 안에 못 읽음 = 창 새로 · ${k < 3 ? `이 판 안에서 다시(${k + 1}번째)` : "3번 다 못 읽음 = 못 찾은 베스트로 넘김"}`,
          );
          if (k < 3) queue.push(n);
          else reads.push({ n, d: null, why: "오류:시간 초과" });
          await closeWin().catch(() => {});
          ({ page, close: closeWin } = await openWindow(
            browser,
            browserUa,
            "en-US",
          ));
          continue;
        }
        const r = got;
        reads.push(r);
        if (r.why === LIMITED_WHY) {
          stat.limited++;
          if (++limitedRun >= LIMITED_STOP && !stat.blocked) {
            stat.blocked = true;
            keepOpen = true; // ⚠️ 수정금지(승인필요) 2026-10-06 사장님 결정 = 사람 인증이 뜬 창은 닫지 않고 화면 안으로 끌어와 사장님이 바로 푼다 (정본 §)
            await showWindow(page);
            for (const left of queue.splice(0))
              reads.push({ n: left, d: null, why: LIMITED_WHY });
          }
        } else limitedRun = 0;
      }
      if (!keepOpen) await closeWin();
    }),
  );
  return reads;
}

// ⚠️ 수정금지(승인필요) 2026-09-09 사장님 확정 = 읽어온 것을 창고에 쓰는 길 1벌 = ④(새로 넣기)와 재확인(그 행에 쓰기)이 같은 함수를 쓰고 targetRowId 만 다르다.
export async function writeRead(
  c: any,
  upsertPlace: any,
  r: Read,
  opts: {
    cityId: number;
    provenanceTag: string;
    targetRowId?: number | null;
  },
  stat: Stat,
): Promise<void> {
  const { n, d, why, imageUrl, cat } = r;
  if (why) {
    stat.noMatch++;
    console.log(`  ✗ ${why}: ${n.name}`);
    return;
  }
  // ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 깔때기 = 제미니 응답이 바탕(가격·한국어·현지어 이름·요약·묘사·도심 거리를 그대로 입힌다) · 구글맵 페이지는 열어야만 증명되는 것(영업명·주소·좌표·리뷰수·영업 상태·사진·CID·분류)만 덮는다 · 가격 = 가격 결정 1벌(decidePrice = 제미니 값, 없으면 있는 값 그대로 = 페이지 가격은 쓰지 않는다) (정본 §2026-10-24)
  const price = decidePrice({ base: true, geminiPrice: n.price ?? null });
  if (d.status !== "OPERATIONAL") {
    stat.closed++;
    console.log(`  [${d.status}] ${n.name} = 넣되 손님상 관문이 거른다`);
  }
  const ko = koCopyOf(n.copies);
  const res = await upsertPlace({
    // ⚠️ 수정금지(승인필요) 2026-09-13 사장님 결정 = 그 행에 새 CID 를 쓸 때는 검문(트리거)을 통과시킨다 = 같은 CID 행이 있으면 그 원행으로 흡수하고 진 행은 삭제 = 쌍둥이 원천 차단 ③ (정본 §)
    ...(opts.targetRowId != null
      ? {
          targetRowId: opts.targetRowId,
          followTriggerDup: true,
          dupCheckOnWrite: true,
        }
      : {}),
    cityId: opts.cityId,
    seedCategory: cat ?? n.cat,
    overwriteSeedCategory: !!opts.targetRowId, // 페이지로 확정한 분류 = 옛 분류를 덮는다(§14 2026-09-30)
    googlePrimaryType: d.category ?? null,
    nameEn: d.h1,
    nameKo: n.nameKo,
    nameLocal: n.nameLocal,
    address: d.address ?? (n.aliases?.length ? n.address : null),
    latitude: d.urlLat,
    longitude: d.urlLng,
    googlePlaceId: null,
    googleMapsUri: d.mapsUri,
    googleReviewCount: d.reviewCount,
    imageUrl,
    // ⚠️ 수정금지(승인필요) 2026-09-01 사장님 확정 = 페이지가 준 영업상태도 PSR 로(옛 = 폐업판정에만 쓰고 버림) (정본 §⑥)
    businessStatus: d.status,
    // ⚠️ 수정금지(승인필요) 2026-09-08 사장님 확정 = 페이지를 실제로 열어 확인했으면 그 기록을 남긴다(찍힌 것 = 확인됨 / 안 찍힌 것 = 다음 대상).
    verifySource: "gmaps-search-page",
    priceEur: price,
    distanceKmFromCenter: n.distanceKm ?? null,
    selectionReasonKo: ko?.summary || null,
    shortformKo: ko?.editorial || null,
    categoryTags: [
      ...new Set([
        ...categoryTagsOf(cat ?? n.cat, d.category),
        n.cat,
        ...(r.photospotTag ? ["photospot"] : []),
      ]),
    ],
    phaseTags: [opts.provenanceTag, ...(r.tier === "T2" ? ["accept-t2"] : [])],
  });
  if (res.action !== "inserted" && res.action !== "updated") {
    stat.skipped++;
    console.log(
      `  ⚠️ upsert 결과 이상(${res.action}${res.reason ? `: ${res.reason}` : ""}): ${n.name}`,
    );
    return;
  }
  const rowId = res.rowId!;
  r.rowId = rowId;
  const outcome =
    res.action === "inserted"
      ? "신규행"
      : n.psrHint && rowId === n.psrHint.psrId
        ? "힌트행 흡수"
        : "다른 행 흡수";
  if (outcome === "신규행") stat.insertedNew++;
  else if (outcome === "힌트행 흡수") stat.absorbedHint++;
  else stat.absorbedOther++;
  const code = codeOf(n.name, n.langs, n.copies);
  // ⚠️ 수정금지(승인필요) 2026-08-28 사장님 승인 = 병합 경로와 동일한 inTxn() + writeBestRankUnion() 공용 사용
  const br = await inTxn(c, async () => {
    const x = await writeBestRankUnion(c, rowId, code);
    await upsertTranslations(c, rowId, n.copies);
    return x;
  });
  console.log(
    `  ✅ #${rowId} ${d.h1} (${res.action}${res.reason ? `/${res.reason}` : ""}, ${outcome}, langs=${n.langs}, best_rank ${br.cur} ∪ ${code} → ${br.result})`,
  );
}

// ⚠️ 수정금지(승인필요) 2026-09-09 사장님 확정 = 구글맵 도구(브라우저·페이지 읽기·사진 올리기) 여는 길 1벌.
export const pageTools = () => ({
  readPlacePage,
  listCandidates,
  photoMaxWidthPx: PHOTO_MAX_WIDTH_PX as number,
  uploadToR2,
});
export async function openGmapsTools(_root?: string) {
  const { chromium } = await import("playwright");
  const browser = await launchBrowser(chromium);
  return { browser, browserUa: BROWSER_UA as string, ...pageTools() };
}
