-- ============================================================
-- 관리자 화면 정리 — 관리자가 강사 강의계획서 파일 관리 허용 (델타 · 멱등적)
--
-- ⚠️ 적용 순서 주의:
--   lecture_plans 테이블은 같은 날짜의 2026-09-10-learning.sql이 만든다. 파일명 순서로는
--   'admin-plans'가 'learning'보다 앞이라, 새 DB에 순서대로 적용하면 아직 없는 테이블의
--   정책을 고치려다 여기서 멈췄다. 그래서 테이블이 없으면 조용히 건너뛴다.
--   건너뛰어도 최종 결과는 같다 — 이 파일이 정하는 두 정책은 뒤의
--   2026-09-14-admin-lecture-plans.sql이 '관리자 전용'으로 다시 덮어쓴다.
-- ============================================================
do $$
begin
  if to_regclass('public.lecture_plans') is null then
    raise notice 'lecture_plans 가 아직 없어 건너뜁니다 (2026-09-10-learning.sql 적용 후 다시 실행하거나, 2026-09-14-admin-lecture-plans.sql이 최종 규칙을 정합니다)';
    return;
  end if;

  -- lecture_plans: 관리자도 등록 가능(대상 강사 명의로). select/delete는 이미 관리자 허용.
  execute 'drop policy if exists "lecture_plans_insert" on public.lecture_plans';
  execute 'create policy "lecture_plans_insert" on public.lecture_plans for insert with check ('
       || '  instructor_id = auth.uid() or public.is_admin())';

  -- 저장소 lecture-plans: 관리자도 어느 강사 폴더든 등록 가능(select/delete는 이미 관리자 허용).
  execute 'drop policy if exists "lecture-plans_insert" on storage.objects';
  execute 'create policy "lecture-plans_insert" on storage.objects for insert with check ('
       || '  bucket_id = ''lecture-plans'' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text))';
end $$;

-- 완료: 관리자 강의계획서 등록/삭제/다운로드.
