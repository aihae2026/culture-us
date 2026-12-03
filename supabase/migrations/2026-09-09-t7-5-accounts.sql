-- ============================================================
-- T7-5: 계정·강사 관리 — 이용 정지(기존 토큰 차단) · 복구 링크용 email (델타 · 멱등적)
-- 기존 정책은 건드리지 않고 RESTRICTIVE 정책으로 정지 사용자를 DB 레벨에서 추가 차단.
-- ============================================================

alter table public.profiles add column if not exists suspended boolean not null default false;
alter table public.profiles add column if not exists email text;

-- 기존 사용자 email 백필(복구 링크 발송용). 이후는 아래 트리거로 동기화.
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;

create or replace function public.sync_profile_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end; $$;
drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after insert or update of email on auth.users
  for each row execute function public.sync_profile_email();

-- 정지 여부 헬퍼(현재 사용자)
create or replace function public.is_suspended()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.suspended);
$$;

-- 정지 사용자 DB 차단(기존 토큰이 유효해도 접근 불가). RESTRICTIVE = 기존 정책과 AND.
--  관리자는 예외. 아래 테이블에 적용.
do $$
declare t text;
begin
  foreach t in array array['lectures','transcripts','analysis','evaluations','glossaries','feedback_threads','feedback_messages','jobs'] loop
    execute format('drop policy if exists "block_suspended" on public.%I', t);
    execute format(
      'create policy "block_suspended" on public.%I as restrictive to authenticated using (public.is_admin() or not public.is_suspended()) with check (public.is_admin() or not public.is_suspended())', t);
  end loop;
end $$;

-- 완료: suspended/email 추가, 정지 사용자 DB 차단(RESTRICTIVE), 복구 링크용 email 동기화.
