-- Asignación explícita de cada factura a un centro; no modifica la compra.
create table if not exists public.analisis_centro_compras (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  compra_id text not null,
  centro text not null check (centro in ('panaderia', 'cecinas', 'pasteleria', 'administracion', 'ventas', 'reparto', 'compartido')),
  actualizado_por uuid references auth.users(id),
  actualizado_en timestamptz not null default now(),
  primary key (empresa_id, compra_id)
);

alter table public.analisis_centro_compras enable row level security;
drop policy if exists analisis_centro_compras_admin on public.analisis_centro_compras;
create policy analisis_centro_compras_admin on public.analisis_centro_compras
  for all to authenticated
  using (empresa_id = public.usuario_empresa_id() and public.usuario_es_admin())
  with check (empresa_id = public.usuario_empresa_id() and public.usuario_es_admin());

-- Cada línea de gasto se asigna independientemente de las facturas.
create table if not exists public.analisis_centro_gastos_caja (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  caja_id text not null,
  gasto_id text not null,
  centro text not null check (centro in ('panaderia', 'cecinas', 'pasteleria', 'administracion', 'ventas', 'reparto', 'compartido')),
  actualizado_por uuid references auth.users(id),
  actualizado_en timestamptz not null default now(),
  primary key (empresa_id, caja_id, gasto_id)
);

alter table public.analisis_centro_gastos_caja enable row level security;
drop policy if exists analisis_centro_gastos_caja_admin on public.analisis_centro_gastos_caja;
create policy analisis_centro_gastos_caja_admin on public.analisis_centro_gastos_caja
  for all to authenticated
  using (empresa_id = public.usuario_empresa_id() and public.usuario_es_admin())
  with check (empresa_id = public.usuario_empresa_id() and public.usuario_es_admin());
