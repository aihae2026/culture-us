"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import LogoutButton from "./LogoutButton";

const Wave = ({ stroke }: { stroke: string }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 15c3-1 5-1 8 0s5 1 8 0" />
    <path d="M4 9c3-1 5-1 8 0s5 1 8 0" />
  </svg>
);

export default function TopNav({ active }: { active: "dashboard" | "lectures" | "reports" | "learning" | "account" }) {
  const [name, setName] = useState("");
  useEffect(() => {
    let alive = true;
    const supabase = supabaseBrowser();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!alive || !user) return;
      const { data } = await supabase.from("profiles").select("name").eq("id", user.id).single();
      if (alive) setName(data?.name || "강사");
    })();
    return () => { alive = false; };
  }, []);

  const link = (key: string, href: string, label: string) => (
    <Link href={href} className={active === key ? "text-[#3D342F] font-bold" : "text-[#A69C95]"}>
      {label}
    </Link>
  );
  return (
    // 폰(~639px)에서는 2줄: 위에 로고+계정, 아래에 메뉴를 가로 스크롤로.
    // 한 줄 flex로 두면 로고+메뉴4개+이름+로그아웃이 390px를 넘겨 서로 찌그러진다.
    <div className="bg-white border-b border-[#F1E7DD]">
      <div className="flex items-center justify-between gap-3 px-5 sm:px-10 py-3 sm:py-4">
        <div className="flex items-center gap-5 sm:gap-9 min-w-0">
          <Link href="/dashboard" className="flex items-center gap-2.5 shrink-0">
            <span className="w-9 h-9 sm:w-[38px] sm:h-[38px] rounded-xl bg-[#FF7A5C] flex items-center justify-center">
              <Wave stroke="#FFFFFF" />
            </span>
            <span className="font-jua text-[19px] sm:text-[22px] text-[#FF7A5C] tracking-wide">CULTURE:US</span>
          </Link>
          {/* 넓은 화면: 메뉴를 로고 옆에 */}
          <div className="hidden sm:flex items-center gap-6 text-[15px] font-medium">
            {link("dashboard", "/dashboard", "대시보드")}
            {link("lectures", "/lectures/new", "강의 등록")}
            {link("reports", "/reports", "내 강의 리포트")}
            {link("learning", "/learning", "AI학습")}
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link href="/account" className="flex items-center gap-2 sm:gap-2.5 group min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#FFECE6] flex items-center justify-center text-sm font-bold text-[#F2603F] shrink-0">{name ? name[0] : "·"}</span>
            {/* 폰에서는 이름을 숨겨 자리를 확보(아바타만으로 계정 화면 진입 가능) */}
            <span className="hidden md:inline text-sm font-medium group-hover:text-[#F2603F] transition truncate">{name || "…"} 강사님</span>
          </Link>
          <LogoutButton className="sm:ml-1" />
        </div>
      </div>
      {/* 폰: 메뉴를 아래 줄에서 가로 스크롤(항목이 늘어나도 안 깨짐) */}
      <div className="sm:hidden flex items-center gap-5 px-5 pb-2.5 overflow-x-auto text-[14px] font-medium whitespace-nowrap">
        {link("dashboard", "/dashboard", "대시보드")}
        {link("lectures", "/lectures/new", "강의 등록")}
        {link("reports", "/reports", "내 강의 리포트")}
        {link("learning", "/learning", "AI학습")}
      </div>
    </div>
  );
}
