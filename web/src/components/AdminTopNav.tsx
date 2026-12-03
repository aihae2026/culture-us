"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import LogoutButton from "./LogoutButton";

const Wave = ({ stroke }: { stroke: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 15c3-1 5-1 8 0s5 1 8 0" />
    <path d="M4 9c3-1 5-1 8 0s5 1 8 0" />
  </svg>
);

export default function AdminTopNav({ active }: { active: "home" | "queue" | "teachers" | "feedback" | "announcements" | "instructors" | "rubric" | "account" }) {
  const [name, setName] = useState("");
  useEffect(() => {
    let alive = true;
    const supabase = supabaseBrowser();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!alive || !user) return;
      const { data } = await supabase.from("profiles").select("name").eq("id", user.id).single();
      if (alive) setName(data?.name || "관리자");
    })();
    return () => { alive = false; };
  }, []);

  const link = (key: string, href: string, label: string) => (
    <Link href={href} className={active === key ? "text-[#2B2F38] font-bold" : "text-[#98A0B0]"}>
      {label}
    </Link>
  );
  return (
    // 관리자 메뉴는 7개라 폰에서 더 확실히 넘친다 → 로고줄과 메뉴줄을 분리.
    <div className="bg-white border-b border-[#EAECF2]">
      <div className="flex items-center justify-between gap-3 px-5 sm:px-10 py-3 sm:py-4">
        <div className="flex items-center gap-5 lg:gap-8 min-w-0">
          <Link href="/admin" className="flex items-center gap-2.5 shrink-0">
            <span className="w-9 h-9 rounded-[11px] bg-[#2B2F38] flex items-center justify-center">
              <Wave stroke="#FFFFFF" />
            </span>
            <span className="font-jua text-[18px] sm:text-[20px] text-[#2B2F38] tracking-wide">CULTURE:US</span>
            <span className="px-2 sm:px-2.5 py-[3px] bg-[#EEF1FB] text-[#4F6DDE] rounded-md text-xs font-bold">관리자</span>
          </Link>
          <div className="hidden lg:flex items-center gap-6 text-sm font-medium">
            {link("home", "/admin", "대시보드")}
            {link("queue", "/admin/queue", "처리 현황")}
            {link("teachers", "/admin/teachers", "강사 관리")}
            {link("feedback", "/admin/feedback", "피드백 관리")}
            {link("announcements", "/admin/announcements", "공지사항")}
            {link("instructors", "/admin/instructors", "계정관리")}
            {link("rubric", "/admin/rubric", "평가 기준")}
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* 이름을 눌러 내 계정으로. 관리자는 강사 화면(/account)에서 튕기므로 여기가 유일한 입구다. */}
          <Link href="/admin/account" title="내 계정" className="flex items-center gap-2 sm:gap-3 min-w-0 hover:opacity-80 transition">
            <span className="w-[34px] h-[34px] rounded-full bg-[#EEF1FB] flex items-center justify-center text-[13px] font-bold text-[#4F6DDE]">{name ? name[0] : "·"}</span>
            <span className="hidden md:inline text-sm font-medium text-[#4A4F5A] truncate">{name || "…"}</span>
          </Link>
          <LogoutButton />
        </div>
      </div>
      {/* 좁은 화면: 메뉴를 아래 줄에서 가로 스크롤 */}
      <div className="lg:hidden flex items-center gap-5 px-5 sm:px-10 pb-2.5 overflow-x-auto text-[14px] font-medium whitespace-nowrap">
        {link("home", "/admin", "대시보드")}
        {link("queue", "/admin/queue", "처리 현황")}
        {link("teachers", "/admin/teachers", "강사 관리")}
        {link("feedback", "/admin/feedback", "피드백 관리")}
        {link("announcements", "/admin/announcements", "공지사항")}
        {link("instructors", "/admin/instructors", "계정관리")}
        {link("rubric", "/admin/rubric", "평가 기준")}
        {link("account", "/admin/account", "내 계정")}
      </div>
    </div>
  );
}
