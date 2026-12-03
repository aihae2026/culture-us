import Link from "next/link";

// 정지된 계정 안내(인증 그룹 밖 라우트라 리다이렉트 루프 없음).
export default function SuspendedPage() {
  return (
    <div className="grow bg-[#FFF9F3] flex items-center justify-center px-6">
      <div className="max-w-[440px] text-center">
        <div className="text-5xl mb-4">🔒</div>
        <h1 className="text-xl font-extrabold mb-2">계정이 일시 정지되었어요</h1>
        <p className="text-[15px] text-[#8A817C] mb-6">현재 이 계정은 이용이 정지된 상태예요. 문의가 필요하면 관리자에게 연락해 주세요.</p>
        <Link href="/login" className="inline-block px-5 py-3 bg-[#FF7A5C] text-white rounded-xl text-sm font-bold">로그인 화면으로</Link>
      </div>
    </div>
  );
}
