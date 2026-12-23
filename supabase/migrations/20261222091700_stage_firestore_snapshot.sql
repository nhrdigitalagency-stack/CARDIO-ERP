create schema if not exists cardio_import;
revoke all on schema cardio_import from public, anon, authenticated;

create table if not exists cardio_import.firestore_snapshots (
  id uuid primary key,
  source_path text not null,
  read_at timestamptz not null,
  completed_at timestamptz,
  document_count bigint
);

create table if not exists cardio_import.firestore_documents (
  snapshot_id uuid not null references cardio_import.firestore_snapshots (id),
  document_path text not null,
  payload text not null,
  primary key (snapshot_id, document_path)
);

alter table cardio_import.firestore_snapshots enable row level security;
alter table cardio_import.firestore_documents enable row level security;
revoke all on all tables in schema cardio_import from public, anon, authenticated;

-- Only the trusted import process can call this function. The snapshot tables
-- are private and the function never returns patient records.
create or replace function public.cardio_stage_firestore_snapshot(
  p_id uuid,
  p_source_path text,
  p_read_at timestamptz,
  p_documents jsonb,
  p_expected_count bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  snapshot cardio_import.firestore_snapshots%rowtype;
  actual_count bigint;
begin
  if p_source_path is null or p_source_path !~ '^projects/[^/]+/databases/[^/]+/documents$'
    or p_read_at is null or p_documents is null or jsonb_typeof(p_documents) <> 'array'
    or p_expected_count < 0
    or (p_expected_count is not null and jsonb_array_length(p_documents) <> 0) then
    raise exception 'Invalid Firestore snapshot request';
  end if;

  insert into cardio_import.firestore_snapshots (id, source_path, read_at)
  values (p_id, p_source_path, p_read_at)
  on conflict (id) do nothing;

  select * into strict snapshot
  from cardio_import.firestore_snapshots where id = p_id for update;

  if snapshot.source_path <> p_source_path or snapshot.read_at <> p_read_at then
    raise exception 'This snapshot belongs to a different source or read time';
  end if;

  if snapshot.completed_at is not null then
    if p_expected_count = snapshot.document_count then
      return snapshot.document_count;
    end if;
    raise exception 'This snapshot is already complete';
  end if;

  if p_expected_count is not null then
    select count(*) into actual_count from cardio_import.firestore_documents where snapshot_id = p_id;
    if actual_count <> p_expected_count then
      raise exception 'Firestore snapshot is incomplete';
    end if;
    update cardio_import.firestore_snapshots
    set completed_at = now(), document_count = actual_count where id = p_id;
    return actual_count;
  end if;

  -- Preserve the Firestore wire representation, including typed values and
  -- escape sequences that cannot be stored in Postgres jsonb strings.
  insert into cardio_import.firestore_documents (snapshot_id, document_path, payload)
  select p_id, entry.document_path, entry.payload
  from jsonb_to_recordset(p_documents) as entry(document_path text, payload text)
  on conflict (snapshot_id, document_path) do nothing;

  if exists (
    select 1
    from jsonb_to_recordset(p_documents) as entry(document_path text, payload text)
    join cardio_import.firestore_documents as saved
      on saved.snapshot_id = p_id and saved.document_path = entry.document_path
    where saved.payload <> entry.payload
  ) then
    raise exception 'A Firestore document differs from the copy already received';
  end if;

  return jsonb_array_length(p_documents);
end;
$$;

revoke execute on function public.cardio_stage_firestore_snapshot(uuid, text, timestamptz, jsonb, bigint)
  from public, anon, authenticated;
grant execute on function public.cardio_stage_firestore_snapshot(uuid, text, timestamptz, jsonb, bigint)
  to service_role;
