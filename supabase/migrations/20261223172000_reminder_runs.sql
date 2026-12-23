begin;
create schema if not exists cardio_private;
revoke all on schema cardio_private from public, anon, authenticated;

create table if not exists cardio_private.reminder_runner (
  singleton boolean primary key default true check (singleton),
  lease_id uuid,
  lease_expires_at timestamptz,
  last_completed_at timestamptz
);
revoke all on cardio_private.reminder_runner from public, anon, authenticated;
insert into cardio_private.reminder_runner (singleton) values (true) on conflict do nothing;

create or replace function public.cardio_claim_reminder_run(p_lease uuid)
returns boolean language sql security definer set search_path = '' as $$
  with claimed as (
    update cardio_private.reminder_runner
      set lease_id = p_lease, lease_expires_at = now() + interval '5 minutes'
      where singleton and (lease_expires_at is null or lease_expires_at < now())
      returning singleton
  )
  select exists (select from claimed)
$$;

create or replace function public.cardio_finish_reminder_run(p_lease uuid, p_completed boolean)
returns void language sql security definer set search_path = '' as $$
  update cardio_private.reminder_runner
    set lease_id = null, lease_expires_at = null,
        last_completed_at = case when p_completed then now() else last_completed_at end
    where singleton and lease_id = p_lease;
$$;

create or replace function public.cardio_last_reminder_run()
returns timestamptz language sql security definer set search_path = '' as $$
  select last_completed_at from cardio_private.reminder_runner where singleton;
$$;

revoke all on function public.cardio_claim_reminder_run(uuid), public.cardio_finish_reminder_run(uuid, boolean), public.cardio_last_reminder_run() from public, anon, authenticated;
grant execute on function public.cardio_claim_reminder_run(uuid), public.cardio_finish_reminder_run(uuid, boolean), public.cardio_last_reminder_run() to service_role;
commit;
