-- La reapertura de una caja cerrada queda restringida también en la base de datos.
create or replace function public.proteger_reapertura_caja()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.estado = 'cerrada' and new.estado = 'borrador'
     and auth.uid() is not null and not public.usuario_es_admin() then
    raise exception 'Solo un administrador puede reabrir una caja cerrada.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists proteger_reapertura_caja on public.caja_cierres;
create trigger proteger_reapertura_caja
before update on public.caja_cierres
for each row execute function public.proteger_reapertura_caja();
