-- ============================================================
-- CULTURE:US — 2026-09-14 적용분 ③ (보유기간 경과 녹음 자동 파기)
-- Supabase 대시보드 → SQL Editor 에 이 파일 전문을 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(멱등적). setup.sql은 절대 재실행하지 마세요.
-- ⚠️ 먼저 APPLY-2026-09-14-B.sql(파기 대기표)을 적용했어야 합니다.
-- ============================================================

-- ============================================================
-- 보유기간 경과 녹음 자동 파기 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 필요한가:
--  - 개인정보 처리방침에 "강의 녹음 원본은 업로드일로부터 1년" 이라고 적었다.
--    적어 놓고 지킬 수단이 없으면 그건 거짓 고지다. 이 파일이 그 수단이다.
--  - 지우는 건 '녹음 원본'뿐이다. 전사문·지표·리포트는 그대로 둔다
--    (강사의 성장 기록이고, 보유기간을 따로 정했다).
--
-- 어떻게 동작하나:
--  - 업로드된 지 p_days(기본 365)일이 지난 강의를 찾아 음성 파일을 파기 대기표에 넣고,
--    lectures.audio_path를 비운다(파일이 없는데 경로만 남아 있으면 '깨진 링크'가 된다).
--  - 실제 파일 삭제는 기존 대기표 처리기가 한다(실패하면 남아서 재시도됨).
--  - audio_deleted 플래그로 '원본이 없는 이유'를 화면이 설명할 수 있게 한다
--    (처음부터 없었던 것과 기간이 지나 파기한 것은 다르다).
-- ============================================================

-- 1) 언제 파기했는지 남길 자리. audio_deleted(boolean)는 setup.sql에 이미 있으나 쓰이지 않고 있었다.
alter table public.lectures add column if not exists audio_purged_at timestamptz;

-- 파기 대상을 빨리 찾기 위한 인덱스(아직 파기 안 된 것만).
create index if not exists lectures_audio_retention_idx
  on public.lectures (created_at) where audio_path is not null;

-- 2) 보유기간이 지난 녹음을 파기 대기표로 옮긴다.
--    p_days: 보유기간(일). 처리방침과 같은 값이어야 한다(현재 1년 = 365).
--    p_limit: 한 번에 처리할 최대 건수(한 번에 너무 많이 건드리지 않도록).
create or replace function public.purge_expired_audio(p_days int default 365, p_limit int default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_days is null or p_days < 1 then raise exception 'BAD_DAYS'; end if;

  with due as (
    select l.id, l.audio_path
    from public.lectures l
    where l.audio_path is not null
      and l.created_at < now() - make_interval(days => p_days)
    order by l.created_at
    limit greatest(coalesce(p_limit, 200), 1)
  ), queued as (
    insert into public.storage_deletions (bucket, path, reason)
    select 'lecture-audio', d.audio_path, 'retention_' || p_days || 'd' from due d
    returning 1
  )
  update public.lectures l set
    audio_path = null,          -- 파일이 사라질 것이므로 경로도 비운다(깨진 링크 방지)
    audio_deleted = true,       -- 화면이 '기간 경과로 파기됨'을 설명할 수 있게
    audio_purged_at = now()
  where l.id in (select d.id from due d);

  get diagnostics v_n = row_count;
  return jsonb_build_object('purged', v_n, 'days', p_days);
end; $$;

-- 워커(service_role)만 호출. 일반 사용자가 남의 녹음을 지우게 할 이유가 없다.
revoke all on function public.purge_expired_audio(int, int) from public, anon, authenticated;
grant execute on function public.purge_expired_audio(int, int) to service_role;

-- 완료: 1년 지난 녹음이 자동으로 파기 대기표에 올라가고, 기존 처리기가 실제로 지운다.
