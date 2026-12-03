-- ============================================================
-- 녹음과 강의 소유자를 대조한다 + 자동 복구는 기본으로 꺼 둔다 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 최종 검토 1):
--
--   강의를 만들 때 쓰는 정책 lectures_insert_own 은 instructor_id 만 본다.
--     create policy ... for insert with check (instructor_id = auth.uid());
--   audio_path 는 아무 값이나 넣을 수 있었다. 1차에서 UPDATE 는 막았지만
--   INSERT 는 막지 않은 것이다.
--
--   그래서 다른 강사의 실제 파일 경로를 이미 아는 사람이 **그 경로를 적은 자기 강의**를
--   만들 수 있다. register_upload 를 거치지 않으므로 소유 검사도 받지 않는다.
--   이 강의에는 작업 행이 없으므로, 자동 복구(reconcile_lectures)가 '파일은 있는데
--   작업이 없다'고 판단해 validate 를 걸고, 워커는 service_role 이라 RLS 를 거치지 않고
--   그 파일을 내려받아 **남의 녹음을 이 강의의 전사로** 만든다.
--
--   즉 세 곳이 모두 '경로가 이 강의의 것인가'를 묻지 않았다.
--
-- 어떻게 막는가 — 세 곳 모두에서 대조한다(전문가 지적 그대로):
--   ① 강의 생성 — 강사는 audio_path 를 아예 넣을 수 없다. 녹음 경로를 적는 유일한
--      경로는 register_upload 이고, 거기서 audio_path_belongs 로 대조한다.
--   ② 자동 복구 — 경로가 그 강의 소유자의 것일 때만 작업을 건다.
--   ③ 워커 — 내려받기 직전에 한 번 더 대조한다(web/scripts/worker/stages.ts, 같은 커밋).
--
-- 그리고 자동 복구 자체를 기본으로 꺼 둔다. 켜는 조건은 README 에 적었다.
-- ============================================================

-- 1) 강의 생성 — 강사가 넣을 수 있는 열을 명시한다 -------------------------
--    revoke 는 열 단위 권한까지 한꺼번에 지우므로, 허용할 열을 다시 준다.
--    audio_path · status · audio_deleted · duration_seconds · audio_purged_at 은
--    서버(RPC·워커)만 쓰는 값이라 일부러 뺀다.
revoke insert on public.lectures from authenticated;
grant insert (
  id, instructor_id, title, age_group, topic_id, lecture_date,
  plan_text, attendee_count, institution, self_eval, created_at
) on public.lectures to authenticated;

-- 정책에도 같은 뜻을 적어 둔다. 열 권한이 먼저 막지만, 정책을 읽는 사람에게
-- '녹음 경로는 여기서 정해지지 않는다'가 분명히 보이도록 한다.
drop policy if exists "lectures_insert_own" on public.lectures;
create policy "lectures_insert_own" on public.lectures for insert with check (
  instructor_id = auth.uid()
  and audio_path is null   -- 녹음 경로는 register_upload 만 적는다
);

-- 2) 자동 복구 — 경로가 그 강의 소유자의 것일 때만 ------------------------
create or replace function public.reconcile_lectures(p_dry_run boolean default true)
returns table (lecture_id uuid, issue text, action text)
language plpgsql security definer set search_path = public as $$
-- 반환 열 이름 lecture_id 가 jobs.lecture_id 와 겹친다. 아래 insert 의
-- on conflict (lecture_id, stage) 에서 'column reference is ambiguous' 로 막힌다 —
-- 함수를 만들 때는 통과하고 **실제로 복구를 돌릴 때만** 터지던 오류라, 지금까지
-- 드러나지 않았다(복구를 돌려 본 적이 없었다). 이름이 겹치면 열로 읽도록 못박는다.
#variable_conflict use_column
begin
  -- (a) 작업은 있는데 객체가 없음 → 업로드 유실
  return query
  select l.id, 'job exists but object missing'::text,
         case when p_dry_run then 'diagnose' else 'mark_failed' end
  from public.lectures l
  where l.audio_path is not null
    and not exists (select 1 from storage.objects o
                     where o.bucket_id='lecture-audio' and o.name=l.audio_path)
    and exists (select 1 from public.jobs j where j.lecture_id = l.id);
  if not p_dry_run then
    update public.lectures l set status = 'failed'
    where l.audio_path is not null
      and not exists (select 1 from storage.objects o
                       where o.bucket_id='lecture-audio' and o.name=l.audio_path)
      and exists (select 1 from public.jobs j where j.lecture_id = l.id)
      and l.status <> 'failed';
  end if;

  -- (b) 객체·경로는 있는데 작업이 하나도 없음 → 최초 작업 유실
  --     ⚠️ audio_path_belongs 로 '이 강의 소유자의, 이 강의의' 파일인지 대조한다.
  --     이게 없으면 남의 경로를 적어 만든 강의가 여기서 처리 대기에 올라간다.
  --     (전문가 최종 검토 1)
  return query
  select l.id, 'audio present but no job'::text,
         case when p_dry_run then 'diagnose' else 'enqueue_validate' end
  from public.lectures l
  where l.audio_path is not null and l.status <> 'failed'
    and public.audio_path_belongs(l.audio_path, l.instructor_id, l.id)
    and exists (select 1 from storage.objects o
                 where o.bucket_id='lecture-audio' and o.name=l.audio_path)
    and not exists (select 1 from public.jobs j where j.lecture_id = l.id);
  if not p_dry_run then
    insert into public.jobs (lecture_id, stage, status)
    select l.id, 'validate', 'queued' from public.lectures l
    where l.audio_path is not null and l.status <> 'failed'
      and public.audio_path_belongs(l.audio_path, l.instructor_id, l.id)
      and exists (select 1 from storage.objects o
                   where o.bucket_id='lecture-audio' and o.name=l.audio_path)
      and not exists (select 1 from public.jobs j where j.lecture_id = l.id)
    on conflict (lecture_id, stage) do nothing;
  end if;

  -- (c) 경로가 그 강의의 것이 아닌 강의는 '진단'으로만 알린다.
  --     정상 업로드로는 생길 수 없는 값이므로, 보이면 그 자체가 살펴볼 사건이다.
  --     고치지 않고 알리기만 한다 — 무엇을 지우거나 되돌릴지는 사람이 정해야 한다.
  return query
  select l.id, 'audio_path does not belong to this lecture'::text, 'investigate'::text
  from public.lectures l
  where l.audio_path is not null
    and not public.audio_path_belongs(l.audio_path, l.instructor_id, l.id);
end; $$;

revoke all on function public.reconcile_lectures(boolean) from public, anon, authenticated;
grant execute on function public.reconcile_lectures(boolean) to service_role;

comment on function public.reconcile_lectures(boolean) is
  '파일↔DB 불일치 진단/복구. 복구(false)는 기본으로 돌지 않는다 — README 의 활성화 조건 참고.';

-- 3) 자동 복구 일정 끄기 ----------------------------------------------------
--    2026-09-09-t3-cron.sql 이 pg_cron 으로 10분마다 복구를 걸어 두었다.
--    복구는 '사람이 상황을 보고 켜는 것'이 맞다 — 무엇이 어긋났는지 모르는 채
--    자동으로 작업을 거는 것은 위험하다. 일정을 지운다(있을 때만).
--    pg_cron 이 없는 환경(일반 PostgreSQL 등)에서는 조용히 건너뛴다.
--    cron.job 을 직접 적으면 표가 없을 때 '계획 단계'에서 막히므로 동적 실행으로 감싼다.
do $$
declare v_n int;
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron 이 없어 건너뜁니다(자동 복구 일정도 없습니다).';
    return;
  end if;
  execute 'select count(*) from cron.job where jobname = ''t3-reconcile''' into v_n;
  if v_n > 0 then
    execute 'select cron.unschedule(''t3-reconcile'')';
    raise notice '자동 복구 일정(t3-reconcile)을 껐습니다.';
  else
    raise notice '자동 복구 일정이 이미 없습니다.';
  end if;
end $$;

-- 4) 점검 -------------------------------------------------------------------
--  아래가 false 여야 한다(강사는 녹음 경로를 직접 넣을 수 없다).
--   select has_column_privilege('authenticated','public.lectures','audio_path','INSERT');
--  아래가 true 여야 한다(제목은 넣을 수 있다).
--   select has_column_privilege('authenticated','public.lectures','title','INSERT');
--  supabase/tests/audio_owner_check.sql 이 실제 동작을 시험한다.

-- 완료: 녹음 경로는 register_upload 에서만 정해지고, 복구와 워커가 한 번씩 더 대조한다.
