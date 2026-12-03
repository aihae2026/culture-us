-- ============================================================
-- CULTURE:US — 2026-09-14 적용분 ② (강의 삭제 시 음성 파일도 파기)
-- Supabase 대시보드 → SQL Editor 에 이 파일 전문을 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(멱등적). setup.sql은 절대 재실행하지 마세요.
-- ⚠️ 먼저 APPLY-2026-09-13.sql 과 APPLY-2026-09-14.sql 을 적용했어야 합니다.
-- ============================================================

-- ============================================================
-- 강의 삭제 시 음성 파일도 실제로 파기 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나:
--  - delete_lecture는 lectures 행을 지우고 연쇄로 전사·지표·평가·작업까지 지웠지만,
--    스토리지의 '오디오 파일'은 그대로 남았다. 즉 '삭제'해도 가장 민감한 데이터(아동 음성이
--    포함될 수 있는 녹음)가 살아 있었다. 처리방침에 '파기한다'고 쓰면 거짓이 되는 상태.
--
-- 왜 큐(대기표) 방식인가:
--  - DB 삭제와 파일 삭제는 한 트랜잭션에 묶을 수 없다(파일은 DB 밖에 있다).
--  - 행을 먼저 지우고 파일 삭제가 실패하면 '누가 지워야 하는지'조차 사라진다(지금 버그의 본질).
--  - 그래서 삭제할 파일 경로를 같은 트랜잭션에서 대기표에 남긴다. 파일 삭제가 실패해도
--    기록이 남아 다음에 다시 시도된다. 조용히 누락되는 경로가 없다.
-- ============================================================

-- 1) 파기 대기표 -------------------------------------------------
create table if not exists public.storage_deletions (
  id           uuid primary key default gen_random_uuid(),
  bucket       text not null,
  path         text not null,
  reason       text,                       -- 왜 지우는가(예: delete_lecture)
  requested_at timestamptz not null default now(),
  attempts     int not null default 0,
  last_error   text,
  purged_at    timestamptz                 -- null이면 아직 파일이 남아 있다는 뜻
);

create index if not exists storage_deletions_pending_idx
  on public.storage_deletions(requested_at) where purged_at is null;

-- 접근 권한: 일반 사용자는 읽지도 쓰지도 못한다.
-- RLS를 켜고 '정책을 하나도 두지 않음' → 정책을 우회하는 service_role(워커·서버)만 접근 가능.
alter table public.storage_deletions enable row level security;
revoke all on table public.storage_deletions from public, anon, authenticated;

-- 2) delete_lecture — 음성 파일 경로를 같은 트랜잭션에서 대기표에 남긴다 --
create or replace function public.delete_lecture(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_confirmed boolean; v_audio text;
begin
  select instructor_id, audio_path into v_owner, v_audio
  from public.lectures where id = p_lecture_id;
  if v_owner is null then return jsonb_build_object('ok', true, 'note', 'not_found'); end if;
  if not public.is_admin() and v_owner <> auth.uid() then raise exception 'FORBIDDEN'; end if;

  select exists (select 1 from public.evaluations e where e.lecture_id = p_lecture_id and e.status = 'confirmed')
    into v_confirmed;
  if v_confirmed and not public.is_admin() then raise exception 'CONFIRMED_LOCKED'; end if;

  -- 권한 검사를 모두 통과한 뒤에 대기표에 넣는다(거부된 삭제로 파일이 지워지면 안 되므로).
  if v_audio is not null and length(btrim(v_audio)) > 0 then
    insert into public.storage_deletions (bucket, path, reason)
    values ('lecture-audio', v_audio, 'delete_lecture');
  end if;

  delete from public.lectures where id = p_lecture_id;   -- cascade: transcripts/analysis/evaluations/jobs/feedback
  return jsonb_build_object('ok', true, 'audio_queued', (v_audio is not null and length(btrim(v_audio)) > 0));
end; $$;

revoke all on function public.delete_lecture(uuid) from public, anon;
grant execute on function public.delete_lecture(uuid) to authenticated;

-- 완료: 강의를 지우면 음성 파일도 파기 대기표에 올라가고, 워커·서버가 실제로 지운다.
--       실패해도 대기표에 남아 다시 시도된다.
