// UI 표시용 라벨·색상 매핑(가짜 데이터 아님). 나이대/상태를 한국어로 보여줄 때 사용.
// (이전 프로토타입의 가짜 강의·강사·통계 배열은 실데이터 전환 완료로 제거됨)

export const AGE_LABEL: Record<string, string> = {
  preschool: "미취학 아동",
  elementary: "초등학생",
  middle: "중학생",
  high: "고등학생",
};

export const STATUS = {
  completed: { label: "✓ 완료", cls: "bg-[#E9F9F1] text-[#12915A]" },
  in_review: { label: "관리자 검토중", cls: "bg-[#EAF2FF] text-[#3E6FD1]" },
  processing: { label: "⏳ AI 처리중", cls: "bg-[#FEF3E0] text-[#B5560A]" },
  pending: { label: "대기", cls: "bg-[#F4ECE4] text-[#8A817C]" },
  failed: { label: "실패", cls: "bg-[#FDE7E7] text-[#C0392B]" },
} as const;

export type StatusKey = keyof typeof STATUS;
