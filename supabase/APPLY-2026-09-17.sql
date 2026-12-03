-- ============================================================
-- CULTURE:US — 2026-09-17 적용분
-- Supabase 대시보드 → SQL Editor 에 이 파일 전문을 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(멱등적). setup.sql은 절대 재실행하지 마세요.
-- ============================================================

-- 관리자가 강사 이름을 고칠 수 있게 (RPC · 멱등적)
--
-- 왜 RPC인가:
--   profiles는 RLS상 관리자가 update할 수 있지만, authenticated 역할에 걸린 **컬럼 권한**이
--   consent_* 세 개뿐이라 name은 실제로는 못 고친다(활동 시작일도 같은 이유로 RPC다).
--   name에 직접 grant를 주면 **강사가 자기 이름을 마음대로 바꿀 수 있게** 되므로 그러지 않는다.
--   리포트·통계가 이름으로 표시되기 때문에, 이름은 관리자만 정하는 편이 맞다.
create or replace function public.set_instructor_name(p_uid uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v text;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  v := btrim(coalesce(p_name, ''));
  if v = '' then
    -- 빈 이름을 허용하면 목록·통계에서 '누구인지 모르는 줄'이 생긴다.
    raise exception 'NAME_REQUIRED';
  end if;
  if length(v) > 50 then
    raise exception 'NAME_TOO_LONG';
  end if;

  update public.profiles set name = v where id = p_uid;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
end $$;

revoke all on function public.set_instructor_name(uuid, text) from public;
grant execute on function public.set_instructor_name(uuid, text) to authenticated;
