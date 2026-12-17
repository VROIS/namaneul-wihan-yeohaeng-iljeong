// ⚠️ 수정금지(승인필요) 2026-12-17 사장님 결정 = 구글맵 읽기 보조 1벌 = 애매한 이름(거리·동네·섬)은 구글 검색(장소명+주소)의 장소 패널에서 CID 를 먼저 얻고 · CID 페이지는 검색에 쓴 창이 아니라 새 창에서 읽고 닫는다(앞 장소 사진이 섞이지 않게) (정본 §2026-12-17)
import {
  dismissConsent,
  humanPause,
  openWindow,
  type Candidate,
} from "./gmaps-pid-identity/page-reader";
import { coversName, placeStop, sameName } from "./gmaps-pid-identity/gates";
import { categoriesOfLabel } from "../shared/place-category-map";
import type { NewEntry } from "./gmaps-shared";

// 이름이 애매한 말 = 거리·동네·섬·도시 같은 지역 말
const AREA =
  /\b(street|st|road|rd|avenue|ave|boulevard|blvd|lane|alley|promenade|jalan|jl|rue|strasse|straße|calle|via|viale|avenida|district|quarter|neighbou?rhood|old town|old city|city|town|village|area|region|island|province|county|prefecture|ward|zone|downtown|center|centre)\b/i;
const AREA_KO = /(거리|길$|시$|마을|지구|구시가지|동네|지역|도시|구$|동$|섬$)/;
export const isAmbiguousName = (n: NewEntry): boolean =>
  AREA.test(n.name) || (!!n.nameKo && AREA_KO.test(n.nameKo));

// 패널 부제("4,846 reviews\n\nPark in Barcelona, Spain" · "1–10 $‧Hawker center") → 종류 글자만
const typeOfSubtitle = (s: string | null): string | null =>
  (s ?? "")
    .split(/\n|‧/)
    .map((x) => x.trim())
    .filter(
      (x) =>
        x &&
        !/\d/.test(x) &&
        !/^(closed|open|temporarily closed|permanently closed)$/i.test(x),
    )[0] ?? null;

type Panel = {
  title: string | null;
  subtitle: string | null;
  cid: string | null;
  blocked: boolean;
};

// 패널 관문 = 이름이 같고(양쪽 어느 쪽이 다른 쪽을 다 품어도 됨) 종류가 우리 분류와 안 어긋날 때만
function panelVerdict(
  n: NewEntry,
  g: Panel,
  cityNameEn: string | null | undefined,
): string | null {
  if (!g.title || !g.cid) return "구글 검색에 장소 패널(CID) 없음";
  const stop = placeStop(cityNameEn, [n.address]);
  const ours = [n.name, n.nameLocal];
  const nameOk =
    sameName(ours, [g.title], stop) ||
    coversName(ours, [g.title], stop) ||
    coversName([g.title], ours, stop);
  if (!nameOk) return `패널 이름 다름(${g.title})`;
  const cats = categoriesOfLabel(g.subtitle);
  if (cats.length && !cats.includes(n.cat))
    return `패널 종류 다름(${g.title} / ${g.subtitle})`;
  return null;
}

// 구글 검색 → 오른쪽 장소 패널의 CID 를 후보 1개로 돌려준다(목록 검색 listCandidates 와 같은 모양)
export async function googleCandidates(
  page: any,
  n: NewEntry,
  cityNameEn: string | null | undefined,
): Promise<{ candidates: Candidate[]; limited?: boolean; why?: string }> {
  const q = [n.name, n.address ?? cityNameEn].filter(Boolean).join(" ");
  await humanPause(page);
  await page.goto(
    `https://www.google.com/search?hl=en&q=${encodeURIComponent(q)}`,
    { waitUntil: "domcontentloaded", timeout: 30000 },
  );
  if (!(await dismissConsent(page))) return { candidates: [] };
  await page.waitForTimeout(2500);
  const got: (Panel & { subtitle: string | null }) | null = await page
    .evaluate(() => {
      const html = document.documentElement.innerHTML;
      const t = document.querySelector(
        "[data-attrid='title']",
      ) as HTMLElement | null;
      const s = document.querySelector(
        "[data-attrid='subtitle']",
      ) as HTMLElement | null;
      return {
        title: t?.innerText ?? null,
        subtitle: s?.innerText ?? null,
        cid: html.match(/ludocid=(\d+)/)?.[1] ?? null,
        blocked: /unusual traffic|\/sorry\//.test(
          document.body.innerText + location.href,
        ),
      };
    })
    .catch(() => null);
  if (!got) return { candidates: [] };
  if (got.blocked) return { candidates: [], limited: true };
  const panel = { ...got, subtitle: typeOfSubtitle(got.subtitle) };
  const veto = panelVerdict(n, panel, cityNameEn);
  if (veto) return { candidates: [], why: veto };
  return {
    candidates: [
      {
        label: panel.title!,
        cid: panel.cid,
        reviewCount: null,
        snippet: panel.subtitle ?? "",
        lat: null,
        lng: null,
        price: null,
      },
    ],
  };
}

// CID 페이지를 새 창에서 읽고 닫는다(검색에 쓴 창은 건드리지 않는다)
export async function readInNewWindow(
  t: {
    browser?: any;
    browserUa?: string;
    readPlacePage: any;
    photoMaxWidthPx: number;
  },
  pid: string,
): Promise<any> {
  const w = await openWindow(t.browser, t.browserUa, "en-US");
  try {
    return await t.readPlacePage(w.page, pid, "en", true, t.photoMaxWidthPx);
  } finally {
    await w.close().catch(() => {});
  }
}
