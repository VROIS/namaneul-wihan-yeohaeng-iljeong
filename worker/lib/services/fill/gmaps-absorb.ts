// ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 흡수(알아보는 문이 "있음"으로 본 곳을 그 행에 합치기) 1벌 = §0 700줄 가드로 gmaps-shared 에서 분리 (정본 §2026-10-24)
import { decidePrice } from "../shared/price-eur";
import { writeBestRankUnion } from "../shared/best-rank";
import {
  codeOf,
  inTxn,
  koCopyOf,
  upsertTranslations,
  type NewEntry,
  type Stat,
} from "./gmaps-shared";

// ⚠️ 수정금지(승인필요) 2026-12-16 사장님 결정 = 안 열고 흡수 = 이름이 같다는 증거가 있을 때만(영어·현지·한국어 이름이 똑같음 · 식당·쇼핑은 거기에 1km 안) = 비슷하다·포함한다·단어가 겹친다는 추정이면 신규로 돌려 구글맵을 열고 CID 로 가린다 (정본 §2026-12-16)
export const absorbProven = (tiers: string[], cat: string): boolean =>
  tiers.some((t) => {
    const m = /^문:(?:영어명\/현지명 같음|한국어명 같음)(?:\((\d+)m\))?$/.exec(
      t,
    );
    return (
      !!m &&
      ((cat !== "restaurant" && cat !== "shopping") ||
        (m[1] != null && Number(m[1]) <= 1000))
    );
  });

// ⚠️ 수정금지(승인필요) 2026-10-24 사장님 결정 = 알아보는 문이 "있음"으로 본 곳 = 구글맵은 안 열고 그 행에 흡수 = 제미니 1차 응답을 바탕으로 입힌다(한국어·현지어 이름·한국어 요약·묘사·가격·도심 거리·분류 태그·출처) + 베스트 언어 합치기 + 번역. 구글 페이지가 증명한 몫(영어 이름·주소·좌표·리뷰수·영업 상태·사진·CID)은 안 건드린다. 식당·비식당이 엇갈리면 흡수 안 함 (정본 §2026-10-24)
export const crossKind = (n: NewEntry): boolean =>
  !n.psrHint?.psrTags?.includes(n.cat) &&
  (n.cat === "restaurant") !== (n.psrHint?.psrCat === "restaurant");
export async function absorbInto(
  c: any,
  upsertPlace: any,
  n: NewEntry,
  opts: { cityId: number; provenanceTag: string },
  stat: Stat,
): Promise<void> {
  const hint = n.psrHint!;
  if (crossKind(n)) {
    stat.skipped++;
    console.log(
      `  ⏭ 식당·비식당 엇갈림 = 흡수 안 함: ${n.name}(${n.cat}) ↛ #${hint.psrId} ${hint.psrName}(${hint.psrCat})`,
    );
    return;
  }
  const ko = koCopyOf(n.copies);
  const res = await upsertPlace({
    targetRowId: hint.psrId,
    followTriggerDup: true,
    cityId: opts.cityId,
    seedCategory: n.cat,
    nameEn: hint.psrName,
    nameKo: n.nameKo,
    nameLocal: n.nameLocal,
    priceEur: decidePrice({ base: true, geminiPrice: n.price }),
    distanceKmFromCenter: n.distanceKm ?? null,
    selectionReasonKo: ko?.summary || null,
    shortformKo: ko?.editorial || null,
    phaseTags: [opts.provenanceTag],
  });
  if (res.action !== "updated") {
    stat.skipped++;
    console.log(
      `  ⚠️ 흡수 이상(${res.action}${res.reason ? `: ${res.reason}` : ""}): ${n.name} → #${hint.psrId}`,
    );
    return;
  }
  const code = codeOf(n.name, n.langs, n.copies);
  const br = await inTxn(c, async () => {
    const x = await writeBestRankUnion(c, hint.psrId, code);
    await upsertTranslations(c, hint.psrId, n.copies);
    return x;
  });
  stat.absorbedHint++;
  console.log(
    `  🧲 #${hint.psrId} ${hint.psrName} ← ${n.name} (흡수, langs=${n.langs}, best_rank ${br.cur} ∪ ${code} → ${br.result})`,
  );
}
