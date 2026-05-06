create table if not exists public.inventory_import_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null default 'n8n-email',
  imported_count integer not null default 0,
  error_count integer not null default 0,
  email_metadata jsonb,
  raw_context jsonb
);

alter table public.inventory_import_logs enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'inventory_import_logs'
      and policyname = 'Allow authenticated read'
  ) then
    create policy "Allow authenticated read"
      on public.inventory_import_logs
      for select
      to authenticated
      using (true);
  end if;
end
$$;

