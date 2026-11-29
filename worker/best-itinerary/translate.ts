import { and, eq, inArray } from "drizzle-orm";
import * as schema from "../../shared/schema";
import { LANGS } from "../lib/services/shared/language-instruction";
import type { Db } from "../db-types";

const { placeTranslations, placeSeedRaw } = schema;

export async function readCachedPlaceTranslations(
  db: Db,
  ids: number[],
  language: string,
): Promise<
  Map<number, { summary: string | null; editorialSummary: string | null }>
> {
  const result = new Map<
    number,
    { summary: string | null; editorialSummary: string | null }
  >();
  if (ids.length === 0) return result;
  const cached = await db
    .select()
    .from(placeTranslations)
    .where(
      and(
        inArray(placeTranslations.placeId, ids),
        eq(placeTranslations.language, language),
      ),
    );
  for (const c of cached)
    result.set(c.placeId, {
      summary: c.summary,
      editorialSummary: c.editorialSummary,
    });
  return result;
}

// ⚠️ 수정금지(승인필요) 2026-11-29 사장님 결정 = 여정 응답 = 장소 번호로 창고 고정 요소(묘사·요약·가격·PID·cid·리뷰 수) 빈칸만 채움 · 저장된 값은 그대로 · 그 언어가 없으면 영어 (정본 2026-11-26 v2)
export async function applyItineraryTranslations<T extends Record<string, any>>(
  db: Db,
  itinerary: T,
  language: string,
): Promise<T> {
  if (!itinerary) return itinerary;
  const days: any[] = Array.isArray(itinerary.days) ? itinerary.days : [];
  const psrIdOf = (slot: any): number | null => {
    const m = /^db-(\d+)$/.exec(String(slot?.id ?? ""));
    return m ? Number(m[1]) : null;
  };
  const ids = new Set<number>();
  for (const d of days)
    for (const s of Array.isArray(d?.places) ? d.places : []) {
      const id = psrIdOf(s);
      if (id != null) ids.add(id);
    }
  if (ids.size === 0) return itinerary;

  const rows = await db
    .select({
      id: placeSeedRaw.id,
      summaryKo: placeSeedRaw.summaryKo,
      editorialSummary: placeSeedRaw.editorialSummary,
      priceEur: placeSeedRaw.priceEur,
      googlePlaceId: placeSeedRaw.googlePlaceId,
      googleMapsUri: placeSeedRaw.googleMapsUri,
      googleReviewCount: placeSeedRaw.googleReviewCount,
    })
    .from(placeSeedRaw)
    .where(inArray(placeSeedRaw.id, [...ids]));
  const psr = new Map(rows.map((r) => [r.id, r]));
  const translated =
    language !== "ko" && (LANGS as readonly string[]).includes(language);
  const primary = translated
    ? await readCachedPlaceTranslations(db, [...ids], language)
    : new Map<
        number,
        { summary: string | null; editorialSummary: string | null }
      >();
  const enIds =
    language === "en"
      ? []
      : [...ids].filter((id) => {
          const t = primary.get(id);
          return !t || !t.editorialSummary || !t.summary;
        });
  const fallbackEn =
    enIds.length > 0
      ? await readCachedPlaceTranslations(db, enIds, "en")
      : new Map<
          number,
          { summary: string | null; editorialSummary: string | null }
        >();

  return {
    ...itinerary,
    days: days.map((d) => {
      if (!Array.isArray(d?.places)) return d;
      return {
        ...d,
        places: d.places.map((s: any) => {
          const id = psrIdOf(s);
          if (id == null) return s;
          const w = psr.get(id);
          const t = primary.get(id);
          const e = fallbackEn.get(id);
          const koEditorial = s.editorialSummary || w?.editorialSummary;
          const koSummary = s.summaryKo || w?.summaryKo;
          const editorialSummary = translated
            ? t?.editorialSummary || e?.editorialSummary
            : koEditorial || e?.editorialSummary;
          const summary = translated
            ? t?.summary || e?.summary
            : koSummary || e?.summary;
          const price =
            !s.isMealSlot && s.estimatedPriceEur === undefined && w
              ? w.priceEur
              : undefined;
          return {
            ...s,
            ...(editorialSummary || translated
              ? { editorialSummary: editorialSummary || null }
              : {}),
            ...(summary || translated ? { summaryKo: summary || null } : {}),
            ...(price != null ? { estimatedPriceEur: Number(price) } : {}),
            ...(!s.googlePlaceId && w?.googlePlaceId
              ? { googlePlaceId: w.googlePlaceId }
              : {}),
            ...(!s.googleMapsUri && w?.googleMapsUri
              ? { googleMapsUri: w.googleMapsUri }
              : {}),
            ...(!s.userRatingCount && w?.googleReviewCount
              ? { userRatingCount: w.googleReviewCount }
              : {}),
          };
        }),
      };
    }),
  };
}
