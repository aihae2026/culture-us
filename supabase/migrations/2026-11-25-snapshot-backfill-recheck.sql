-- ============================================================
-- 이미 만들어진 공개 스냅샷을 승인 이력과 다시 대조한다 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 필요한가 (공개 전 전문가 최종 검토 3):
--   2026-11-17-published-snapshot.sql 의 첫 판은 '공개 중이면 지금 값이 곧 승인된 값'
--   이라고 보고 기존 확정 강의의 현재 전사·지표를 그대로 첫 공개본으로 복사했다.
--   그런데 확정 상태에서도 관리자가 전사를 고쳐 두고 아직 재승인하지 않은 경우가 있다.
--   그 값이 복사됐다면 **사람이 승인하지 않은 작업본이 공개된 상태**다.
--
--   그 파일은 이제 고쳤지만, 고치기 전에 한 번이라도 적용한 DB 는 이미 복사가 끝났다.
--   이 파일이 그것을 되짚어 확인한다.
--
-- 무엇을 하는가:
--   공개 중인 강의 가운데 '승인된 값임을 보일 수 없는' 것을 찾아 공개를 내린다.
--   판정 기준은 고친 이관 코드와 같다 — stale 이 서 있거나, 마지막 교정이 승인보다
--   나중이거나, 스냅샷이 아예 없는 경우. 데이터는 하나도 지우지 않는다.
--   관리자가 내용을 확인하고 다시 공개하면 그 시점의 값이 정상적으로 스냅샷이 된다.
--
-- 아무 문제가 없는 DB 에서는 0건이 나오고 아무것도 바뀌지 않는다.
-- ============================================================

do $$
declare v_n int;
begin
  with suspect as (
    select e.lecture_id
    from public.evaluations e
    left join public.transcripts t on t.lecture_id = e.lecture_id
    where e.status = 'confirmed'
      and (
        -- ① 스냅샷이 아예 없다 → 강사에게 빈 리포트가 보인다
        t.published_segments is null
        -- ② 재계산 대기가 서 있다 → 전사가 바뀐 뒤 아직 정리되지 않았다
        or e.stale is true
        -- ③ 승인 시각을 모른다 → 대조할 기준이 없다
        or e.confirmed_at is null
        -- ④ 마지막 교정이 승인보다 나중이다 → 승인 뒤에 손댔다
        or coalesce(
             (select max((x->>'at')::timestamptz)
                from jsonb_array_elements(coalesce(t.correction_log, '[]'::jsonb)) x),
             '-infinity'::timestamptz) > e.confirmed_at
      )
  )
  update public.evaluations e
     set status  = 'in_review',
         stale   = true,
         version = version + 1
   where e.lecture_id in (select lecture_id from suspect);
  get diagnostics v_n = row_count;

  if v_n = 0 then
    raise notice '확인 완료 — 승인 이력과 어긋나는 공개 리포트가 없습니다. 바뀐 것 없음.';
  else
    raise notice '공개 리포트 %건을 재승인 전까지 비공개로 돌렸습니다. 관리자 검토 목록에서 다시 공개해 주세요.', v_n;
  end if;
end $$;

-- 점검: 아래가 0이어야 한다(공개 중인데 스냅샷이 없는 강의).
--  select count(*) from public.evaluations e
--    left join public.transcripts t on t.lecture_id = e.lecture_id
--   where e.status = 'confirmed' and t.published_segments is null;

-- 완료: 공개 중인 리포트는 모두 '승인된 값임을 보일 수 있는' 것만 남는다.
