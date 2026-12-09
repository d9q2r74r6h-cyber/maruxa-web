-- Un carrito de WhatsApp no informa fecha ni hora de retiro.
-- Se mantienen los datos existentes para su revisión manual.
alter table public.pedidos
  alter column fecha_retiro drop not null,
  alter column hora_retiro drop not null,
  add column if not exists datos_retiro_pendientes boolean not null default false,
  add column if not exists enlace_retiro_hash text,
  add column if not exists enlace_retiro_expira timestamptz;

create unique index if not exists pedidos_enlace_retiro_hash_idx
  on public.pedidos (enlace_retiro_hash)
  where enlace_retiro_hash is not null;

notify pgrst, 'reload schema';
