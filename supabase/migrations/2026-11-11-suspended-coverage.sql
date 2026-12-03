-- ============================================================
-- 정지 계정 차단 범위 확대 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 검토 1-3):
--  - 정지(suspended) 차단은 RESTRICTIVE RLS 정책 block_suspended로 걸려 있는데,
--    2026-09-09-t7-5-accounts.sql이 만들 때의 8개 테이블에만 붙어 있었다.
--  - 그 다음 날 만든 lecture_plans·pronunciations(2026-09-10-learning.sql)와
--    두 저장소 버킷은 목록에서 빠졌다. 토큰이 아직 살아 있는 정지 계정이
--    강의계획서 파일과 발음 녹음을 그대로 읽고 쓸 수 있었다.
--  - 더 근본적으로, SECURITY DEFINER 함수는 RLS를 통째로 우회한다. 즉 정지 계정도
--    retry_lecture를 불러 자기 실패 작업을 다시 돌릴 수 있었다.
--
-- 어떻게 막는가:
--  ① 함수: 강사가 직접 부를 수 있는 SECURITY DEFINER 함수 안에서 정지 여부를 본다.
--     전수 확인 결과 그런 함수는 셋뿐이다 — retry_lecture(여기),
--     register_upload·delete_lecture(2026-11-11-audio-path-ownership.sql에서 함께 처리).
--     나머지는 모두 is_admin() 관문이 있거나 service_role 전용이다.
--  ② 테이블: 빠져 있던 두 테이블에 block_suspended를 붙인다.
--  ③ 저장소: 세 버킷의 정책에 정지 조건을 더한다. lecture-audio도 함께 — 메타 테이블은
--     막혀 있어도 경로를 아는 정지 계정이 파일에 직접 닿을 수 있었기 때문이다.
--
-- 관리자 예외와 기존 소유권 조건은 그대로 유지한다.
-- ============================================================

-- 1) retry_lecture — 정지 계정은 재시도할 수 없다 ------------------------
create or replace function public.retry_lecture(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_n int;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  -- 이 함수는 SECURITY DEFINER라 block_suspended(RLS)를 우회한다. 여기서 직접 본다.
  if not public.is_admin() and public.is_suspended() then raise exception 'FORBIDDEN'; end if;

  select instructor_id into v_owner from public.lectures where id = p_lecture_id;
  if v_owner is null then raise exception 'LECTURE_NOT_FOUND'; end if;
  -- 권한: 소유자 또는 관리자
  if v_owner <> v_uid and not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 실패한 작업만 다시 대기로(재시도 카운트 초기화, 토큰 무효화)
  update public.jobs set
    status = 'queued', attempts = 0, execution_token = null, worker_id = null,
    run_after = now(), last_error = coalesce(last_error,'') || ' [retry]', updated_at = now()
  where lecture_id = p_lecture_id and status = 'failed';
  get diagnostics v_n = row_count;

  -- 강의가 실패 상태였다면 처리중으로 되돌림
  update public.lectures set status = 'processing'
  where id = p_lecture_id and status = 'failed';

  return jsonb_build_object('retried', v_n);
end; $$;

revoke all on function public.retry_lecture(uuid) from public, anon;
grant execute on function public.retry_lecture(uuid) to authenticated;

-- 2) 빠져 있던 테이블에 정지 차단 ----------------------------------------
--    RESTRICTIVE = 기존 정책과 AND. 소유권 조건은 그대로 살아 있다.
do $$
declare t text;
begin
  foreach t in array array['lecture_plans','pronunciations'] loop
    execute format('drop policy if exists "block_suspended" on public.%I', t);
    execute format(
      'create policy "block_suspended" on public.%I as restrictive to authenticated '
      || 'using (public.is_admin() or not public.is_suspended()) '
      || 'with check (public.is_admin() or not public.is_suspended())', t);
  end loop;
end $$;

-- 3) 저장소 정책에도 정지 조건 -------------------------------------------
--    ⚠️ 여기서 배운 것: 정책을 '새 이름으로 다시 만들면' 안 된다.
--       PERMISSIVE 정책은 OR로 합쳐지므로, 옛 정책이 남은 채 새 정책이 생기면
--       둘 중 느슨한 쪽이 이긴다. 그래서 **원래 이름과 원래 조건을 그대로 두고
--       정지 조건만 AND로 더한다.**
--       (임시 PostgreSQL에 올려 보고 두 번 잡았다 — 처음엔 관리자 전용 정책을 덮어썼고,
--        그다음엔 더 엄격한 audio_sel 옆에 느슨한 정책을 만들어 권한을 넓혔다.)
--
--    각 버킷의 '마지막 상태'는 이렇다:
--      lecture-audio   select  audio_sel                 관리자 | 본인 + 확정된 강의만 (t1-permissions)
--                      insert  audio_insert_own          본인 폴더            (setup.sql)
--                      delete  audio_delete_own_or_admin 관리자 | 본인 폴더    (setup.sql)
--      pronunciations  select/insert/delete              관리자|본인 · 본인 · 관리자|본인 (learning)
--      lecture-plans   select  관리자|본인 · insert/delete 관리자 전용 (2026-09-14-admin-lecture-plans)

-- 3-0) 옛 이름의 정책을 먼저 치운다(있을 때만 지워지므로 안전).
--
--      ⚠️ audio_ins / audio_del 은 저장소의 어떤 SQL 파일에도 없다 — 초기에
--      Supabase 대시보드에서 손으로 만들어져 운영 DB에만 남아 있던 것이다.
--      조건이 '본인 폴더'뿐이라 정지 조건이 없고, PERMISSIVE 정책은 OR로
--      합쳐지므로 아래에서 audio_insert_own·audio_delete_own_or_admin 에
--      정지 조건을 더해도 이 둘이 그대로 통과시켜 버린다.
--      즉 **정지된 강사가 녹음을 올리고 지울 수 있는 상태**였다.
--      조건이 겹칠 뿐 더 넓게 열어 주는 게 없으므로, 지워도 잃는 기능은 없다.
--      (자가검증의 '저장소 정책이 버킷당 3개' 검사가 운영 DB에서 이걸 잡아냈다.)
drop policy if exists "audio_ins" on storage.objects;
drop policy if exists "audio_del" on storage.objects;

--      아래 셋은 앞선 수정 시도에서 잘못된 이름으로 만들었을 수 있는 것들이다.
drop policy if exists "lecture-audio_select" on storage.objects;
drop policy if exists "lecture-audio_insert" on storage.objects;
drop policy if exists "lecture-audio_delete" on storage.objects;

-- 3-1) lecture-audio — 원래 이름·원래 조건 + 정지 조건
--      select는 '확정된 본인 강의만'이라는 더 엄격한 규칙이다. 그대로 유지한다.
drop policy if exists "audio_sel" on storage.objects;
drop policy if exists "audio_select_own_or_admin" on storage.objects;
create policy "audio_sel" on storage.objects for select using (
  bucket_id = 'lecture-audio' and (
    public.is_admin() or (
      not public.is_suspended() and exists (
        select 1 from public.lectures l join public.evaluations e on e.lecture_id = l.id
        where l.instructor_id = auth.uid() and e.status = 'confirmed'
          and (storage.foldername(name))[1] = auth.uid()::text
          and l.id::text = split_part(storage.filename(name), '.', 1)))));

drop policy if exists "audio_insert_own" on storage.objects;
create policy "audio_insert_own" on storage.objects for insert with check (
  bucket_id = 'lecture-audio'
  and (storage.foldername(name))[1] = auth.uid()::text
  and not public.is_suspended());

drop policy if exists "audio_delete_own_or_admin" on storage.objects;
create policy "audio_delete_own_or_admin" on storage.objects for delete using (
  bucket_id = 'lecture-audio'
  and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text)
  and (public.is_admin() or not public.is_suspended()));

-- 3-2) pronunciations — 본인 폴더 규칙 + 정지 조건 (이름은 learning.sql과 같다)
drop policy if exists "pronunciations_select" on storage.objects;
create policy "pronunciations_select" on storage.objects for select using (
  bucket_id = 'pronunciations'
  and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text)
  and (public.is_admin() or not public.is_suspended()));

drop policy if exists "pronunciations_insert" on storage.objects;
create policy "pronunciations_insert" on storage.objects for insert with check (
  bucket_id = 'pronunciations'
  and (storage.foldername(name))[1] = auth.uid()::text
  and not public.is_suspended());

drop policy if exists "pronunciations_delete" on storage.objects;
create policy "pronunciations_delete" on storage.objects for delete using (
  bucket_id = 'pronunciations'
  and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text)
  and (public.is_admin() or not public.is_suspended()));

-- 3-3) lecture-plans — 등록·삭제는 관리자 전용(그 둘에는 정지 조건이 뜻이 없다).
drop policy if exists "lecture-plans_select" on storage.objects;
create policy "lecture-plans_select" on storage.objects for select using (
  bucket_id = 'lecture-plans'
  and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text)
  and (public.is_admin() or not public.is_suspended()));

drop policy if exists "lecture-plans_insert" on storage.objects;
create policy "lecture-plans_insert" on storage.objects for insert with check (
  bucket_id = 'lecture-plans' and public.is_admin());

drop policy if exists "lecture-plans_delete" on storage.objects;
create policy "lecture-plans_delete" on storage.objects for delete using (
  bucket_id = 'lecture-plans' and public.is_admin());

-- 3-4) 재개형(TUS) 업로드 멀티파트 표 — 본인 폴더 규칙 + 정지 조건
--      (2026-09-13-storage-resumable-rls.sql이 만든 정책과 같은 이름)
do $$
begin
  if to_regclass('storage.s3_multipart_uploads') is null then
    raise notice 's3_multipart_uploads 가 없어 재개형 업로드 정책은 건너뜁니다';
    return;
  end if;
  execute 'drop policy if exists "mpu_audio_own" on storage.s3_multipart_uploads';
  execute 'create policy "mpu_audio_own" on storage.s3_multipart_uploads for all to authenticated'
       || ' using (bucket_id = ''lecture-audio'' and (storage.foldername(key))[1] = auth.uid()::text'
       || '        and not public.is_suspended())'
       || ' with check (bucket_id = ''lecture-audio'' and (storage.foldername(key))[1] = auth.uid()::text'
       || '        and not public.is_suspended())';
  execute 'drop policy if exists "mpup_audio_own" on storage.s3_multipart_uploads_parts';
  execute 'create policy "mpup_audio_own" on storage.s3_multipart_uploads_parts for all to authenticated'
       || ' using (bucket_id = ''lecture-audio'' and (storage.foldername(key))[1] = auth.uid()::text'
       || '        and not public.is_suspended())'
       || ' with check (bucket_id = ''lecture-audio'' and (storage.foldername(key))[1] = auth.uid()::text'
       || '        and not public.is_suspended())';
end $$;

-- 4) 점검: 정지 차단이 붙어야 할 테이블에 모두 붙었는지 ------------------
--    결과가 0행이어야 정상.
--  select t.tbl from unnest(array[
--    'lectures','transcripts','analysis','evaluations','glossaries',
--    'feedback_threads','feedback_messages','jobs','lecture_plans','pronunciations'
--  ]) as t(tbl)
--  where not exists (
--    select 1 from pg_policies p
--    where p.schemaname = 'public' and p.tablename = t.tbl and p.policyname = 'block_suspended');

-- 완료: 정지 계정은 재시도도, 강의계획서·발음 파일 접근도 할 수 없다.
