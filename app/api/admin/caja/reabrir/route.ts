import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { ejecutarReapertura, type CajaReabierta, type PerfilReapertura } from '@/lib/reabrir-caja';

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token) return NextResponse.json({ error: 'Tu sesión ha expirado. Vuelve a ingresar.' }, { status: 401 });
  if (!url || !anon) return NextResponse.json({ error: 'No fue posible conectar con la base de datos.' }, { status: 503 });
  let body: { fecha?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 }); }
  const supabase = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const resultado = await ejecutarReapertura(body?.fecha, {
      usuario: async () => {
        const { data, error } = await supabase.auth.getUser(token);
        return error ? null : data.user;
      },
      perfil: async (id) => {
        const { data, error } = await supabase.from('perfiles_usuario').select('empresa_id,funcionario_id,rol,activo').eq('id', id).maybeSingle();
        if (error) throw error;
        return data as PerfilReapertura | null;
      },
      reabrir: async (empresaId, fecha) => {
        const { data, error } = await supabase.from('caja_cierres')
          .update({ estado: 'borrador', cerrado_en: null })
          .eq('empresa_id', empresaId).eq('fecha', fecha).eq('estado', 'cerrada')
          .select('id,fecha,estado,cerrado_en').maybeSingle();
        if (error) throw error;
        return data as CajaReabierta | null;
      },
      auditar: async (usuarioId, perfil, caja) => {
        const { error } = await supabase.from('auditoria_erp').insert({
          empresa_id: perfil.empresa_id, usuario_id: usuarioId, funcionario_id: perfil.funcionario_id,
          modulo: 'caja_diaria', accion: 'reabrir', tabla: 'caja_cierres', registro_id: caja.id,
          descripcion: `Caja reabierta del ${caja.fecha}`,
          datos_anteriores: { estado: 'cerrada' }, datos_nuevos: { estado: 'borrador' },
        });
        return !error;
      },
    });
    return NextResponse.json(resultado, { status: resultado.ok ? 200 : resultado.status });
  } catch {
    return NextResponse.json({ error: 'No se pudo reabrir la caja. Inténtalo de nuevo.' }, { status: 500 });
  }
}
