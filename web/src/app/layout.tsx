import type { Metadata, Viewport } from "next";
import "./globals.css";
import PwaRegister from "@/components/PwaRegister";
import SiteFooter from "@/components/SiteFooter";

export const metadata: Metadata = {
  title: "CULTURE:US · 강의 피드백",
  description: "결혼이민여성 강사의 문화 강의 역량 분석·피드백 솔루션",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "CULTURE:US" },
};

export const viewport: Viewport = {
  themeColor: "#FF7A5C",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        {/* 화면이 짧아도 띠가 창 바닥에 붙도록 세로 한 줄로 세운다.
            각 화면의 바깥 상자는 grow 대신 grow 를 쓴다 — grow 이면
            '화면 높이 + 띠 높이'가 되어 모든 화면에 스크롤이 조금씩 생긴다. */}
        <div className="min-h-dvh flex flex-col">
          {children}
          <SiteFooter />
        </div>
        <PwaRegister />
      </body>
    </html>
  );
}
