"use client";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const onClick = async () => {
    await supabaseBrowser().auth.signOut();
    // 로그아웃 시 캐시 전면 삭제(개인정보 잔류 방지)
    try {
      navigator.serviceWorker?.controller?.postMessage("clear-caches");
      if (typeof caches !== "undefined") { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
    } catch { /* noop */ }
    router.replace("/login");
  };
  return (
    <button onClick={onClick} className={`text-[13px] text-[#A69C95] hover:text-[#6B615B] transition ${className}`}>
      로그아웃
    </button>
  );
}
