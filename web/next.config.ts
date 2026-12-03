import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 실제 배포는 Vercel이며, Vercel은 자체 방식으로 번들하므로 output을 지정하지 않는다.
  //
  // 2026-09-16: 컨테이너 이미지를 만들려고 output: "standalone" 을 켰다가 되돌렸다.
  // 그 이미지(Cloud Run 웹 서비스)는 프런트가 이미 Vercel에 있다는 것을 확인하고 삭제했으므로
  // 이 설정은 쓰이지 않는데, 배포 설정을 바꾸는 항목이라 남겨 둘 이유가 없다.
  // 다시 컨테이너로 배포할 일이 생기면 web/Dockerfile.web 과 함께 이 줄을 되살린다.
};

export default nextConfig;
