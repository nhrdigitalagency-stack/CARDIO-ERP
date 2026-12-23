create or replace function public.cardio_verify_firestore_snapshot(p_id uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(string_agg(
    encode(sha256(convert_to(document.document_path, 'UTF8')), 'hex') ||
    encode(sha256(convert_to(document.payload, 'UTF8')), 'hex'),
    '' order by document.document_path collate pg_catalog."C"
  ), ''), 'UTF8')), 'hex')
  from cardio_import.firestore_snapshots as snapshot
  left join cardio_import.firestore_documents as document on document.snapshot_id = snapshot.id
  where snapshot.id = p_id and snapshot.completed_at is not null
  group by snapshot.id;
$$;

revoke execute on function public.cardio_verify_firestore_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.cardio_verify_firestore_snapshot(uuid) to service_role;
