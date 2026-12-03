import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: prof } = await supabase.from("profiles").select("role,suspended").eq("id", user.id).single();
  if (prof?.suspended) redirect("/suspended");
  if (prof?.role !== "admin") redirect("/dashboard");
  return <>{children}</>;
}
