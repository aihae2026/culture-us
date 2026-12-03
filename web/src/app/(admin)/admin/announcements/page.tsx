import AdminTopNav from "@/components/AdminTopNav";
import AnnouncementsAdmin from "@/components/AnnouncementsAdmin";

export default function AdminAnnouncementsPage() {
  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="announcements" />
      <div className="max-w-[1080px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <h1 className="text-2xl font-extrabold mb-1">공지사항</h1>
        <p className="text-sm text-[#98A0B0] mb-6">강사 대시보드에 보이는 공지사항과 오늘의 한마디를 관리해요.</p>
        <AnnouncementsAdmin />
      </div>
    </div>
  );
}
