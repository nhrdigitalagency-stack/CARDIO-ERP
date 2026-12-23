begin;
create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions, pg_catalog;

do $$
begin
  if not exists (
    select from pg_constraint
    where conrelid = 'public.appointments'::regclass and conname = 'appointments_doctor_time_exclusion'
  ) then
    alter table public.appointments add constraint appointments_doctor_time_exclusion
      exclude using gist (
        doctor_id with =,
        date with =,
        int4range(
          split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int,
          split_part(end_time, ':', 1)::int * 60 + split_part(end_time, ':', 2)::int,
          '[)'
        ) with &&
      ) where (status in ('EN_ATTENTE','CONFIRME','PATIENT_ARRIVE','EN_ATTENTE_CONSULTATION','EN_CONSULTATION'));
  end if;
end;
$$;
alter table public.users add column if not exists access_code_hash text;
create unique index if not exists users_access_code_hash_key on public.users (access_code_hash) where access_code_hash is not null;
commit;
