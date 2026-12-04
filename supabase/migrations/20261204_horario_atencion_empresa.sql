alter table public.empresas
  add column if not exists horario_atencion text;

notify pgrst, 'reload schema';
