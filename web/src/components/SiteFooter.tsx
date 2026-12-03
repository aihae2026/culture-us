import Link from "next/link";
import { PRIVACY_OFFICER } from "@/lib/privacy";

// 모든 화면 아래에 붙는 띠.
//
// 왜 전 화면인가:
//   개인정보 처리방침은 '찾기 쉬운 곳'에 공개해야 한다(개인정보 보호법 제30조).
//   지금까지는 로그인·동의 화면과 설정 안쪽에만 있어서, 로그인한 뒤에는
//   찾아 들어가야 보였다. 강사가 권리를 쓰려면 어느 화면에서든 한 번에 닿아야 한다.
//
// 기관명·문의처는 src/lib/privacy.ts 한 곳에서 온다 — 처리방침과 다른 말이 적히면 안 된다.

export default function SiteFooter() {
  // 정적으로 만들어지는 화면(로그인 등)에서는 '빌드된 시점'의 연도가 박힌다.
  // 해가 바뀌면 다음 배포 때 함께 갱신된다.
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-[#EAECF2] bg-white">
      <div className="max-w-[1100px] mx-auto px-5 sm:px-10 py-5
                      flex flex-col sm:flex-row sm:items-center gap-x-5 gap-y-2
                      text-[12px] text-[#98A0B0]">
        <span className="font-extrabold text-[#6B7280] tracking-tight">CULTURE:US</span>

        <nav className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Link href="/privacy" className="underline underline-offset-2 hover:text-[#4F6DDE]">
            개인정보 처리방침
          </Link>
          <a href={`mailto:${PRIVACY_OFFICER.email}`} className="hover:text-[#4F6DDE]">
            문의 {PRIVACY_OFFICER.email}
          </a>
        </nav>

        <span className="sm:ml-auto sm:text-right">
          © {year} {PRIVACY_OFFICER.org}. All rights reserved.
        </span>
      </div>
    </footer>
  );
}
