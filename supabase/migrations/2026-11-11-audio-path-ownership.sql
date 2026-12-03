-- ============================================================
-- 녹음 파일 경로의 소유 관계 강제 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 검토 1-1):
--  - lectures에 대한 열 단위 UPDATE 권한에 audio_path가 들어 있었다. 즉 강사가
--    자기 강의의 audio_path에 '아무 문자열'이나 쓸 수 있었다.
--  - delete_lecture는 강의의 소유자만 확인하고, audio_path에 적힌 경로를 그대로
--    파기 대기표에 넣었다. 다른 강사의 파일 경로를 알아내 자기 강의에 써 넣고
--    그 강의를 지우면, 서버가 남의 녹음까지 지운다.
--  - 보유기간 자동 파기(purge_expired_audio)도 같은 값을 그대로 믿고 있었다.
--
-- 어떻게 막는가 (세 겹):
--  ① 권한: 클라이언트의 audio_path 직접 수정 권한을 회수한다. 경로는 소유권을
--     검증하는 register_upload(SECURITY DEFINER)로만 기록된다.
--  ② 등록: register_upload가 계정뿐 아니라 '강의 ID까지' 경로와 맞는지 본다.
--  ③ 파기: 대기표에 넣기 전에 경로가 그 강의·그 계정의 것인지 다시 확인한다.
--     권한이 회수된 뒤에도 과거에 오염된 값이 남아 있을 수 있기 때문이다.
--
-- 경로 규칙: {계정ID}/{강의ID}.{확장자}  (web/src/lib/upload.ts objectPath)
-- ============================================================

-- 0) 경로 소유 관계 판정 -------------------------------------------------
--    계정 폴더와 파일명의 강의 ID가 둘 다 맞아야 참.
create or replace function public.audio_path_belongs(
  p_path text, p_owner uuid, p_lecture uuid
) returns boolean
language sql stable set search_path = public as $$
  select p_path is not null
     and length(btrim(p_path)) > 0
     and p_owner is not null
     and p_lecture is not null
     and (storage.foldername(p_path))[1] = p_owner::text
     and split_part(storage.filename(p_path), '.', 1) = p_lecture::text;
$$;

comment on function public.audio_path_belongs(text, uuid, uuid) is
  '녹음 경로가 그 계정·그 강의의 것인지 판정. 파기 전 소유 확인에 쓴다.';

-- 1) audio_path 직접 수정 권한 회수 --------------------------------------
--    revoke update는 열 단위 권한을 한꺼번에 지우므로, 허용할 열만 다시 준다.
--    (title·lecture_date·age_group·topic_id·plan_text는 강사가 화면에서 고치는 값)
revoke update on public.lectures from authenticated;
grant update (title, lecture_date, age_group, topic_id, plan_text)
  on public.lectures to authenticated;

-- 2) 대기표에 소유자를 함께 남긴다(감사·추적용) ---------------------------
alter table public.storage_deletions add column if not exists owner_id uuid;
alter table public.storage_deletions add column if not exists lecture_id uuid;

-- 3) register_upload — 강의 ID까지 경로와 일치해야 기록 -------------------
create or replace function public.register_upload(
  p_lecture_id uuid,
  p_object_path text,
  p_max_bytes bigint default 524288000  -- 500MB 상한
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_owner uuid;
  v_size  bigint;
  v_job   uuid;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  -- 정지 계정 차단: 이 함수는 SECURITY DEFINER라 block_suspended(RLS)를 우회한다. (검토 1-3)
  if not public.is_admin() and public.is_suspended() then raise exception 'FORBIDDEN'; end if;

  select instructor_id into v_owner from public.lectures where id = p_lecture_id;
  if v_owner is null then raise exception 'LECTURE_NOT_FOUND'; end if;
  if v_owner <> v_uid and not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 경로 규칙: 계정 폴더 + 강의 ID가 모두 맞아야 한다.
  -- 관리자가 대신 올리는 경우에도 '그 강의 소유자의 폴더'에 넣는다 — 파기 때 같은 기준으로 확인하므로
  -- 여기서 어긋나면 나중에 그 파일을 지울 수 없게 된다.
  if not public.audio_path_belongs(p_object_path, v_owner, p_lecture_id) then
    raise exception 'PATH_NOT_OWNED';
  end if;

  select (metadata->>'size')::bigint into v_size
  from storage.objects
  where bucket_id = 'lecture-audio' and name = p_object_path;
  if v_size is null then raise exception 'OBJECT_NOT_FOUND'; end if;
  if v_size <= 0 then raise exception 'OBJECT_EMPTY'; end if;
  if v_size > p_max_bytes then raise exception 'OBJECT_TOO_LARGE:%', v_size; end if;

  update public.lectures
  set audio_path = p_object_path, status = 'processing'
  where id = p_lecture_id;

  insert into public.jobs (lecture_id, stage, status)
  values (p_lecture_id, 'validate', 'queued')
  on conflict (lecture_id, stage) do nothing;

  select id into v_job from public.jobs where lecture_id = p_lecture_id and stage = 'validate';
  return jsonb_build_object('lecture_id', p_lecture_id, 'size', v_size, 'job_id', v_job, 'stage', 'validate');
end; $$;

revoke all on function public.register_upload(uuid, text, bigint) from public, anon;
grant execute on function public.register_upload(uuid, text, bigint) to authenticated;

-- 4) delete_lecture — 남의 경로는 절대 대기표에 넣지 않는다 ---------------
create or replace function public.delete_lecture(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid; v_confirmed boolean; v_audio text;
  v_has_audio boolean; v_belongs boolean;
begin
  -- 정지 계정 차단: 이 함수는 SECURITY DEFINER라 block_suspended(RLS)를 우회한다. (검토 1-3)
  if not public.is_admin() and public.is_suspended() then raise exception 'FORBIDDEN'; end if;

  select instructor_id, audio_path into v_owner, v_audio
  from public.lectures where id = p_lecture_id;
  if v_owner is null then return jsonb_build_object('ok', true, 'note', 'not_found'); end if;
  if not public.is_admin() and v_owner <> auth.uid() then raise exception 'FORBIDDEN'; end if;

  select exists (select 1 from public.evaluations e where e.lecture_id = p_lecture_id and e.status = 'confirmed')
    into v_confirmed;
  if v_confirmed and not public.is_admin() then raise exception 'CONFIRMED_LOCKED'; end if;

  v_has_audio := v_audio is not null and length(btrim(v_audio)) > 0;
  v_belongs   := public.audio_path_belongs(v_audio, v_owner, p_lecture_id);

  -- 계정 폴더가 다른 경로는 '남의 파일'이다. 지우지 않고 삭제 자체를 막는다.
  -- 정상 업로드로는 생길 수 없는 값이므로, 보이면 그 자체가 조사할 사건이다.
  if v_has_audio and (storage.foldername(v_audio))[1] is distinct from v_owner::text then
    raise exception 'AUDIO_PATH_NOT_OWNED';
  end if;

  -- 계정은 맞는데 강의 ID가 어긋나면: 내 파일이긴 하나 이 강의의 것이라 단정할 수 없다.
  -- 파일은 건드리지 않고 강의만 지운다(남의 것을 지우는 것보다 고아 파일이 낫다).
  if v_belongs then
    insert into public.storage_deletions (bucket, path, reason, owner_id, lecture_id)
    values ('lecture-audio', v_audio, 'delete_lecture', v_owner, p_lecture_id);
  end if;

  delete from public.lectures where id = p_lecture_id;   -- cascade: transcripts/analysis/evaluations/jobs/feedback
  return jsonb_build_object(
    'ok', true,
    'audio_queued', v_belongs,
    'audio_skipped', (v_has_audio and not v_belongs)     -- 경로가 이 강의의 것이 아니어서 건너뜀
  );
end; $$;

revoke all on function public.delete_lecture(uuid) from public, anon;
grant execute on function public.delete_lecture(uuid) to authenticated;

-- 5) 보유기간 자동 파기도 같은 기준으로 ----------------------------------
create or replace function public.purge_expired_audio(p_days int default 365, p_limit int default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int; v_skipped int;
begin
  if p_days is null or p_days < 1 then raise exception 'BAD_DAYS'; end if;

  with due as (
    select l.id, l.instructor_id, l.audio_path,
           public.audio_path_belongs(l.audio_path, l.instructor_id, l.id) as belongs
    from public.lectures l
    where l.audio_path is not null
      and l.created_at < now() - make_interval(days => p_days)
    order by l.created_at
    limit greatest(coalesce(p_limit, 200), 1)
  ), queued as (
    -- 소유 관계가 확인된 경로만 파기 대기표에 올린다.
    insert into public.storage_deletions (bucket, path, reason, owner_id, lecture_id)
    select 'lecture-audio', d.audio_path, 'retention_' || p_days || 'd', d.instructor_id, d.id
    from due d where d.belongs
    returning 1
  )
  update public.lectures l set
    -- 대기표에 올린 것만 경로를 비운다. 올리지 못한 값은 남겨 두어야 조사할 수 있다.
    audio_path      = case when d.belongs then null else l.audio_path end,
    audio_deleted   = case when d.belongs then true else l.audio_deleted end,
    audio_purged_at = case when d.belongs then now() else l.audio_purged_at end
  from due d
  where l.id = d.id and d.belongs;

  get diagnostics v_n = row_count;
  select count(*) into v_skipped
  from public.lectures l
  where l.audio_path is not null
    and l.created_at < now() - make_interval(days => p_days)
    and not public.audio_path_belongs(l.audio_path, l.instructor_id, l.id);

  return jsonb_build_object('purged', v_n, 'days', p_days, 'skipped_not_owned', v_skipped);
end; $$;

revoke all on function public.purge_expired_audio(int, int) from public, anon, authenticated;

-- 6) 점검: 소유 관계가 어긋난 경로가 이미 있는지 ------------------------
--    결과가 0행이어야 정상. 0행이 아니면 그 강의를 조사한 뒤 손으로 바로잡는다.
--  select l.id, l.instructor_id, l.audio_path
--  from public.lectures l
--  where l.audio_path is not null
--    and not public.audio_path_belongs(l.audio_path, l.instructor_id, l.id);

-- 완료: audio_path는 이제 register_upload로만 기록되고, 파기 전에 계정·강의 소유를 다시 확인한다.
