-- ============================================================
-- T6 자가검사 — 관리자 수정→공개 흐름. 적용 후:  select * from public.t6_selftest();
-- 관리자 컨텍스트를 흉내내 RPC(save_review/publish_report)를 실제 호출. 임시 데이터 자가 정리.
-- 검증: 동시 수정 충돌 · 0행 변경 · 오래된 분석 공개 차단 · 중복 공개 · 원자 공개 · 공개본/검수본 분리
-- ============================================================
create or replace function public.t6_selftest()
returns table (scenario text, passed boolean, detail text)
language plpgsql security definer set search_path = public as $$
declare v_admin uuid; v_lec uuid; v_rub uuid; v_res jsonb;
begin
  select id into v_admin from public.profiles where role = 'admin' limit 1;
  if v_admin is null then scenario:='setup'; passed:=false; detail:='admin 프로필 없음'; return next; return; end if;
  -- auth.uid()가 관리자로 인식되도록 JWT 클레임 설정(트랜잭션 로컬)
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text)::text, true);
  select id into v_rub from public.rubrics order by version desc limit 1;

  insert into public.lectures(instructor_id,title,age_group,topic_id,status)
    values(v_admin,'T6-SELFTEST','elementary',(select id from public.topics order by id limit 1),'processing')
    returning id into v_lec;
  insert into public.transcripts(lecture_id,segments,full_text) values(v_lec,'[]'::jsonb,'');
  insert into public.evaluations(lecture_id,rubric_id,ai_draft,status,version,stale)
    values(v_lec,v_rub,'{}'::jsonb,'ai_draft',0,false);

  -- 1) 정상 검수 저장 → version 1, stale false
  v_res := public.save_review(v_lec, 0, '{"items":[]}'::jsonb, null, 'evaluation');
  scenario:='정상 검수 저장(version↑, stale false)';
  passed:=((v_res->>'version')::int=1 and (v_res->>'stale')::boolean=false); detail:=v_res::text; return next;

  -- 2) 동시 수정 충돌(기대 버전 불일치)
  begin
    perform public.save_review(v_lec, 0, '{}'::jsonb, null, 'evaluation');
    scenario:='동시 수정 충돌 감지'; passed:=false; detail:='예외 안 남';
  exception when others then
    scenario:='동시 수정 충돌 감지'; passed:=(SQLERRM like 'CONFLICT%'); detail:=SQLERRM;
  end; return next;

  -- 3) 전사 수정 → stale true + revision + full_text 재계산
  v_res := public.save_review(v_lec, 1, '{"items":[]}'::jsonb, '[{"text":"가"},{"text":"나"}]'::jsonb, 'transcript');
  scenario:='전사 수정 → 영향 결과만 stale';
  passed:=((v_res->>'stale')::boolean=true and (v_res->>'version')::int=2); detail:=v_res::text; return next;

  scenario:='full_text·revision 갱신';
  passed:=(select full_text='가 나' and revision=1 from public.transcripts where lecture_id=v_lec);
  detail:=(select 'full_text='||full_text||', rev='||revision from public.transcripts where lecture_id=v_lec); return next;

  -- 4) stale 상태 공개 차단
  begin
    perform public.publish_report(v_lec, 2, '{"items":[]}'::jsonb);
    scenario:='오래된 분석 공개 차단'; passed:=false; detail:='차단 안 됨';
  exception when others then
    scenario:='오래된 분석 공개 차단'; passed:=(SQLERRM like 'STALE%'); detail:=SQLERRM;
  end; return next;

  -- 5) 검수 저장 → stale false → 원자적 공개
  v_res := public.save_review(v_lec, 2, '{"items":[]}'::jsonb, null, 'evaluation');   -- version 3
  v_res := public.publish_report(v_lec, 3, '{"items":[],"overall":{"summary":"ok"}}'::jsonb); -- version 4
  scenario:='검수 후 원자적 공개';
  passed:=((v_res->>'status')='confirmed' and (v_res->>'version')::int=4); detail:=v_res::text; return next;

  -- 공개본/검수본 분리(final 기록, review_draft 정리)
  scenario:='공개본 기록 + 작업본 정리(분리)';
  passed:=(select final is not null and review_draft is null and status='confirmed'
           from public.evaluations where lecture_id=v_lec); detail:='ok'; return next;

  -- 6) 중복 공개 차단(옛 버전 재공개)
  begin
    perform public.publish_report(v_lec, 3, '{}'::jsonb);
    scenario:='중복 공개 차단'; passed:=false; detail:='중복 통과됨';
  exception when others then
    scenario:='중복 공개 차단'; passed:=(SQLERRM like 'CONFLICT%'); detail:=SQLERRM;
  end; return next;

  -- 7) 0행/없는 강의 저장
  begin
    perform public.save_review(gen_random_uuid(), 0, '{}'::jsonb, null, 'evaluation');
    scenario:='0행 변경(없는 강의) 감지'; passed:=false; detail:='예외 안 남';
  exception when others then
    scenario:='0행 변경(없는 강의) 감지'; passed:=(SQLERRM like 'EVAL_NOT_FOUND%'); detail:=SQLERRM;
  end; return next;

  delete from public.lectures where id=v_lec;
  return;
exception when others then
  if v_lec is not null then delete from public.lectures where id=v_lec; end if;
  scenario:='ERROR'; passed:=false; detail:=SQLERRM; return next; return;
end; $$;

revoke all on function public.t6_selftest() from public, anon, authenticated;
grant execute on function public.t6_selftest() to service_role;
