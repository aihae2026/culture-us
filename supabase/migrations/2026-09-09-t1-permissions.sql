-- ============================================================
-- T1: 권한과 공개 범위 (델타 마이그레이션)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
-- 멱등적으로 작성(여러 번 실행해도 안전).
-- ============================================================

-- 1) 가입 role 고정: 항상 instructor (raw_user_meta_data.role 무시 → 권한 상승 차단)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''), 'instructor');
  return new;
end; $$;

-- 2) 본인 role 변경 차단 + 프로필은 허용 컬럼(name/country/native_language)만 수정
--    (role 승격은 service_role(SQL Editor/서버)로만 가능)
revoke update on public.profiles from authenticated, anon;
grant update (name, country, native_language) on public.profiles to authenticated;

-- 3) 강의는 강사가 메타데이터 컬럼만 수정 가능. 상태·길이·삭제여부는 워커/관리자(service_role)만.
-- plan_text는 이 파일보다 뒤 날짜(2026-09-13-lecture-plan-text.sql)에서 추가된 컬럼이다.
-- 파일명 순서대로 적용하면 아직 없는 컬럼에 권한을 주려다 여기서 멈춘다.
-- 두 파일 모두 'if not exists'라 어느 쪽이 먼저 돌아도 안전하다.
alter table public.lectures add column if not exists plan_text text;

revoke update on public.lectures from authenticated, anon;
-- audio_path는 넣지 않는다 — 클라이언트가 고칠 수 있으면 남의 파일 경로를 적어 넣고
-- 자기 강의를 지워 남의 녹음까지 파기시킬 수 있다. 경로는 소유권을 검증하는
-- register_upload(SECURITY DEFINER)로만 기록한다. (2026-11-11-audio-path-ownership.sql)
grant update (title, lecture_date, age_group, topic_id, plan_text) on public.lectures to authenticated;

-- 4) 전사 '원본' 보호 + 관리자 '교정본' 분리 (원본 덮어쓰기 금지)
--    segments(원본)=워커(service_role)만 기록, corrected_segments=관리자만 수정.
alter table public.transcripts add column if not exists corrected_segments jsonb;
revoke update on public.transcripts from authenticated, anon;
grant update (corrected_segments) on public.transcripts to authenticated;
drop policy if exists "tr_admin_update" on public.transcripts;
create policy "tr_admin_update" on public.transcripts for update
  using (public.is_admin()) with check (public.is_admin());

-- 5) 내부 전사·지표는 '확정' 이후에만 강사에게 노출(내부/공개 분리). 관리자는 항상.
drop policy if exists "tr_sel" on public.transcripts;
drop policy if exists "transcripts_select_own_or_admin" on public.transcripts;
create policy "tr_sel" on public.transcripts for select using (
  public.is_admin() or exists (
    select 1 from public.lectures l join public.evaluations e on e.lecture_id = l.id
    where l.id = transcripts.lecture_id and l.instructor_id = auth.uid() and e.status = 'confirmed'));

drop policy if exists "an_sel" on public.analysis;
drop policy if exists "analysis_select_own_or_admin" on public.analysis;
create policy "an_sel" on public.analysis for select using (
  public.is_admin() or exists (
    select 1 from public.lectures l join public.evaluations e on e.lecture_id = l.id
    where l.id = analysis.lecture_id and l.instructor_id = auth.uid() and e.status = 'confirmed'));

-- 6) 공개 오디오: 강사는 '확정'된 본인 강의 오디오만 접근. 관리자는 항상. (경로 {uid}/{lecture_id}.ext)
drop policy if exists "audio_sel" on storage.objects;
drop policy if exists "audio_select_own_or_admin" on storage.objects;
create policy "audio_sel" on storage.objects for select using (
  bucket_id = 'lecture-audio' and (
    public.is_admin() or exists (
      select 1 from public.lectures l join public.evaluations e on e.lecture_id = l.id
      where l.instructor_id = auth.uid() and e.status = 'confirmed'
        and (storage.foldername(name))[1] = auth.uid()::text
        and l.id::text = split_part(storage.filename(name), '.', 1))));

-- 완료: 가입 role 고정 / role·컬럼 수정 제한 / 전사 원본 보호·교정본 분리 / 내부-공개 분리 / 오디오 범위 제한
