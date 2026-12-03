-- 재개형(TUS) 업로드 RLS 보강 — s3_multipart_uploads(_parts)에 정책이 없어 업로드 403.
-- 원인: 정책은 storage.objects에만 있었고, 재개형 업로드가 쓰는 멀티파트 표엔 정책 0개 → RLS로 전부 거부.
-- 해결: lecture-audio 버킷의 '본인 폴더({uid}/...)' 멀티파트 작업을 인증 사용자에게 허용(objects 정책과 동일 규칙).
-- 적용: Supabase SQL Editor에 전문 실행(멱등적). setup.sql 통째 재실행 금지.

drop policy if exists "mpu_audio_own" on storage.s3_multipart_uploads;
create policy "mpu_audio_own" on storage.s3_multipart_uploads
  for all to authenticated
  using (bucket_id = 'lecture-audio' and (storage.foldername(key))[1] = auth.uid()::text)
  with check (bucket_id = 'lecture-audio' and (storage.foldername(key))[1] = auth.uid()::text);

drop policy if exists "mpup_audio_own" on storage.s3_multipart_uploads_parts;
create policy "mpup_audio_own" on storage.s3_multipart_uploads_parts
  for all to authenticated
  using (bucket_id = 'lecture-audio' and (storage.foldername(key))[1] = auth.uid()::text)
  with check (bucket_id = 'lecture-audio' and (storage.foldername(key))[1] = auth.uid()::text);

-- 완료: 재개형 업로드 멀티파트 표에 본인 폴더 허용 정책 추가.
