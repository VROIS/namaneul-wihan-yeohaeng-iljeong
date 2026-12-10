import type { TripFormData } from "@/types/trip";

type City = { id: number; nameEn: string };

// ⚠️ 수정금지(승인필요) 2026-10-27 사장님 결정 = 가장 최근 선택이 최우선 = 도시를 고르면 앞서 고른 숙소(좌표·이름·주소·장소 번호·구글 조각)를 지우고 도시 중심으로 (정본 §2026-10-27)
export const cityDestination =
  (city: City) =>
  (prev: TripFormData): TripFormData => ({
    ...prev,
    destination: city.nameEn,
    destinationPlace: undefined,
    accommodationCoords: undefined,
    accommodationName: undefined,
    accommodationAddress: undefined,
    accommodationPlaceId: undefined,
  });
