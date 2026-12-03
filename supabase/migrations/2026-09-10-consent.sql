-- ============================================================
-- 로그인/동의 + 프로필 컬럼 권한 정리 (델타 · 멱등적)
-- T1에서 profiles update는 (name,country,native_language)만 허용 →
-- 새 컬럼(동의)은 본인 update용 grant, 관리자 항목(정지·활동시작일)은 RPC로.
-- ============================================================
alter table public.profiles add column if not exists consent_at timestamptz;
alter table public.profiles add column if not exists consent_version int not null default 0;
alter table public.profiles add column if not exists consent_optional jsonb not null default '{}'::jsonb;

-- 동의는 본인이 저장(RLS profiles_update_self_or_admin) → 컬럼 update 권한 부여
grant update (consent_at, consent_version, consent_optional) on public.profiles to authenticated;

-- 관리자 전용: 이용 정지/해제 (컬럼 grant 없이 RPC로 — 강사 자가 해제 방지)
create or replace function public.set_suspended(p_uid uuid, p_suspended boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.profiles set suspended = p_suspended where id = p_uid;
end; $$;
revoke all on function public.set_suspended(uuid, boolean) from public, anon;
grant execute on function public.set_suspended(uuid, boolean) to authenticated;

-- 관리자 전용: 활동 시작일 설정(대시보드 D+ 기준)
create or replace function public.set_activity_start(p_uid uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.profiles set activity_start_date = p_date where id = p_uid;
end; $$;
revoke all on function public.set_activity_start(uuid, date) from public, anon;
grant execute on function public.set_activity_start(uuid, date) to authenticated;

-- 완료: 동의 컬럼 + 관리자 RPC(정지·활동시작일). 기존 컬럼 직접 update 버그 해소.
