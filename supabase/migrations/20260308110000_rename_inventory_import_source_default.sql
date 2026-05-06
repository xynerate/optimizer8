alter table public.inventory_import_logs
  alter column source set default 'inventory-email';

update public.inventory_import_logs
set source = 'inventory-email'
where source = 'n8n-email';

