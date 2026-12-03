-- ============================================================
-- 확정된 강의의 녹음을 잠근다 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 2차 검토 1-1, 1-2):
--
--  [1-1] 확정 강의의 녹음을 바꿔치기할 수 있었다.
--    audio_path_belongs 는 '{계정ID}/{강의ID}.확장자' 만 본다 — 확장자는 보지 않는다.
--    그래서 소유자가 같은 강의 ID에 다른 확장자(.mp3 → .m4a)로 파일을 올리고
--    register_upload 를 부르면 audio_path 가 새 파일을 가리킨다.
--    그런데 evaluations.status 는 'confirmed' 그대로다. 공개된 리포트가
--    **사람이 검수하지 않은 녹음**을 재생하게 된다.
--
--    더 나빴다: complete_job 은 다음 단계를 'on conflict do nothing' 으로 넣는다.
--    첫 처리에서 만들어진 작업 행이 남아 있으므로 재등록해도 **파이프라인이 아예
--    다시 돌지 않는다.** 즉 전사·지표·평가는 옛 녹음의 것 그대로이고 오디오만
--    바뀐다. 재처리조차 되지 않으니 어긋남이 영구히 남는다.
--
--  [1-2] 확정 녹음을 Storage API 로 직접 지울 수 있었다.
--    delete_lecture 는 확정 강의 삭제를 CONFIRMED_LOCKED 로 막지만, 저장소 정책
--    audio_delete_own_or_admin 은 '본인 폴더 + 정지 아님' 만 본다. 소유자가 함수를
--    거치지 않고 DELETE 하면 확정 리포트의 근거 녹음이 사라지고, storage_deletions
--    파기 기록도 남지 않는다. 보유기간 파기·재시도 기록과 실제 파일 상태가 어긋난다.
--
-- 어떻게 막는가:
--  ① register_upload — 확정 강의는 강사가 다시 등록할 수 없다(CONFIRMED_LOCKED).
--     관리자가 교체할 때는 '공개 해제 + 재처리 + 옛 파일 파기'를 한 절차로 묶는다.
--  ② register_upload — 재등록 시 작업 행을 지우고 validate 부터 다시 만든다.
--     (on conflict do nothing 때문에 재처리가 안 되던 문제)
--  ③ 저장소 DELETE 정책 — 확정 강의가 참조하는 객체는 강사가 직접 못 지운다.
--     등록되지 않은 업로드(고아 파일) 정리는 그대로 허용한다.
-- ============================================================

-- 1) 이 강의가 확정(공개)되었는가 --------------------------------------------
create or replace function public.is_confirmed_lecture(p_lecture_id uuid)
returns boolean
language sql stable set search_path = public as $$
  select exists (
    select 1 from public.evaluations e
    where e.lecture_id = p_lecture_id and e.status = 'confirmed');
$$;

comment on function public.is_confirmed_lecture(uuid) is
  '확정(공개)된 강의인지. 녹음 교체·삭제를 막는 기준으로 쓴다.';

-- 2) register_upload — 확정 강의는 잠그고, 재등록은 처음부터 다시 돌린다 -------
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
  v_old   text;
  v_confirmed boolean;
  v_replaced  boolean := false;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  -- 정지 계정 차단: 이 함수는 SECURITY DEFINER라 block_suspended(RLS)를 우회한다. (1차 검토 1-3)
  if not public.is_admin() and public.is_suspended() then raise exception 'FORBIDDEN'; end if;

  select instructor_id, audio_path into v_owner, v_old
  from public.lectures where id = p_lecture_id;
  if v_owner is null then raise exception 'LECTURE_NOT_FOUND'; end if;
  if v_owner <> v_uid and not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 경로 규칙: 계정 폴더 + 강의 ID가 모두 맞아야 한다. (1차 검토 1-1)
  -- 관리자가 대신 올리는 경우에도 '그 강의 소유자의 폴더'에 넣는다 — 파기 때 같은 기준으로 확인하므로
  -- 여기서 어긋나면 나중에 그 파일을 지울 수 없게 된다.
  if not public.audio_path_belongs(p_object_path, v_owner, p_lecture_id) then
    raise exception 'PATH_NOT_OWNED';
  end if;

  -- 확정된 강의의 녹음은 공개 리포트의 근거다. 강사는 바꿀 수 없다. (2차 검토 1-1)
  v_confirmed := public.is_confirmed_lecture(p_lecture_id);
  if v_confirmed and not public.is_admin() then
    raise exception 'CONFIRMED_LOCKED:확정된 강의의 녹음은 교체할 수 없습니다';
  end if;

  select (metadata->>'size')::bigint into v_size
  from storage.objects
  where bucket_id = 'lecture-audio' and name = p_object_path;
  if v_size is null then raise exception 'OBJECT_NOT_FOUND'; end if;
  if v_size <= 0 then raise exception 'OBJECT_EMPTY'; end if;
  if v_size > p_max_bytes then raise exception 'OBJECT_TOO_LARGE:%', v_size; end if;

  v_replaced := v_old is not null and length(btrim(v_old)) > 0 and v_old <> p_object_path;

  update public.lectures
  set audio_path = p_object_path, status = 'processing'
  where id = p_lecture_id;

  -- 관리자가 확정 강의의 녹음을 교체하는 경우: 공개를 함께 내린다.
  -- 교체한 순간 공개본(final)의 근거가 사라지므로, 공개가 유지되면
  -- '검수하지 않은 녹음을 가리키는 공개 리포트'가 된다. 재검수 후 다시 공개해야 한다.
  if v_confirmed then
    update public.evaluations set
      status  = 'in_review',
      stale   = true,
      version = version + 1
    where lecture_id = p_lecture_id;
  end if;

  -- 옛 파일은 파기 대기표에 넣는다(경로가 바뀐 경우에만 — 같은 경로면 덮어쓴 것이다).
  -- 소유 판정을 한 번 더 거쳐, 이 강의의 것이 아닌 경로는 절대 넣지 않는다. (1차 검토 1-1)
  if v_replaced and public.audio_path_belongs(v_old, v_owner, p_lecture_id) then
    insert into public.storage_deletions (bucket, path, reason, owner_id, lecture_id)
    values ('lecture-audio', v_old, 'register_upload_replace', v_owner, p_lecture_id);
  end if;

  -- 작업 재구성: 남은 행을 지우고 validate 부터 새로 만든다.
  --   complete_job 이 다음 단계를 'on conflict do nothing' 으로 넣기 때문에,
  --   옛 작업 행이 남아 있으면 체인이 조용히 멈춰 재처리가 아예 안 된다.
  --   stage 별로 claim 하므로 '전부 queued 로 되돌리기'도 안 된다 — 전사가 끝나기 전에
  --   analyze 가 옛 전사로 돌아 버린다. 그래서 지우고 처음부터다.
  delete from public.jobs where lecture_id = p_lecture_id;
  insert into public.jobs (lecture_id, stage, status)
  values (p_lecture_id, 'validate', 'queued');

  select id into v_job from public.jobs where lecture_id = p_lecture_id and stage = 'validate';
  return jsonb_build_object(
    'lecture_id', p_lecture_id, 'size', v_size, 'job_id', v_job, 'stage', 'validate',
    'replaced', v_replaced,
    'unpublished', v_confirmed   -- 관리자 교체로 공개가 내려갔는지
  );
end; $$;

revoke all on function public.register_upload(uuid, text, bigint) from public, anon;
grant execute on function public.register_upload(uuid, text, bigint) to authenticated;

-- 3) 저장소 DELETE — 확정 강의의 녹음은 직접 못 지운다 (2차 검토 1-2) ----------
--    PERMISSIVE 정책은 OR 로 합쳐진다. 이름과 원래 조건을 그대로 두고 조건만 AND 로 더한다.
--    (1차에서 '새 이름으로 다시 만들기'가 옛 정책과 OR 되어 느슨해진 적이 있다.)
--
--    고아 파일(아직 register_upload 를 거치지 않은 업로드)은 그대로 지울 수 있다 —
--    아래 조건은 '확정된 강의가 가리키는 바로 그 경로'일 때만 막는다.
drop policy if exists "audio_delete_own_or_admin" on storage.objects;
create policy "audio_delete_own_or_admin" on storage.objects for delete using (
  bucket_id = 'lecture-audio'
  and (
    public.is_admin()
    or (
      (storage.foldername(name))[1] = auth.uid()::text
      and not public.is_suspended()
      -- 확정된 본인 강의의 녹음이면 막는다. 파기는 delete_lecture·purge_expired_audio 를 통해서만.
      and not exists (
        select 1
        from public.lectures l
        join public.evaluations e on e.lecture_id = l.id
        where l.instructor_id = auth.uid()
          and e.status = 'confirmed'
          and l.id::text = split_part(storage.filename(objects.name), '.', 1)
          and l.audio_path = objects.name)
    )
  ));

-- 4) 점검 -------------------------------------------------------------------
--  select public.is_confirmed_lecture('<강의ID>');
--  확정 강의에서 강사 계정으로 register_upload → CONFIRMED_LOCKED 가 나야 정상.

-- 완료: 확정 강의의 녹음은 교체도 직접 삭제도 안 된다. 관리자 교체는 공개를 내리고 재처리한다.
