"use client";
import { useEffect } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

// 서비스워커 등록 + 세션 갱신 보조. 개인정보 캐시는 sw.js가 하지 않음.
export default function PwaRegister() {
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => { /* 등록 실패는 조용히 무시 */ });

    // 앱을 다시 열거나 포커스될 때 Supabase 세션 갱신(만료 토큰 방지)
    const supabase = supabaseBrowser();
    const refresh = () => { if (document.visibilityState === "visible") supabase.auth.getSession(); };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  return null;
}
