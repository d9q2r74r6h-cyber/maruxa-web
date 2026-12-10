import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { crearEnlaceRetiro, urlEnlaceRetiro } from '@/lib/enlace-retiro';
import { esPedidoRetiro2447 } from '@/lib/canal-retiro';

function respuesta(datos: Record<string, unknown>, status = 200) {
  return NextResponse.json(datos, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const tokenSesion = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!url || !key || !tokenSesion) return respuesta({ error: 'Sesión requerida.' }, 401);
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: autenticacion } = await admin.auth.getUser(tokenSesion);
  if (!autenticacion.user) return respuesta({ error: 'Sesión inválida.' }, 401);
  const { data: perfil } = await admin.from('perfiles_usuario').select('empresa_id,activo,rol')
    .eq('id', autenticacion.user.id).maybeSingle();
  if (!perfil?.activo) return respuesta({ error: 'Acceso denegado.' }, 403);
  if (!['administrador', 'superadmin'].includes(perfil.rol)) {
    const { data: permiso } = await admin.from('usuario_permisos').select('puede_editar')
      .eq('usuario_id', autenticacion.user.id).eq('modulo_codigo', 'pedidos').maybeSingle();
    if (!permiso?.puede_editar) return respuesta({ error: 'No tienes permiso para editar pedidos.' }, 403);
  }
  const cuerpo = await request.json().catch(() => null);
  const pedidoId = Number(cuerpo?.pedidoId);
  if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0) return respuesta({ error: 'Pedido inválido.' }, 400);

  const { data: original, error: errorConsulta } = await admin.from('pedidos')
    .select('whatsapp_payload,whatsapp_message_id').eq('id', pedidoId)
    .eq('empresa_id', perfil.empresa_id).eq('origen', 'whatsapp_carrito').maybeSingle();
  if (errorConsulta) return respuesta({ error: 'No se pudo consultar el canal del pedido.' }, 503);
  if (!original || !esPedidoRetiro2447(original, process.env.WHATSAPP_PHONE_NUMBER_ID, process.env.WHATSAPP_DISPLAY_PHONE_NUMBER)) {
    return respuesta({ error: 'El enlace de retiro está disponible solo para pedidos del WhatsApp 2447.' }, 409);
  }

  const enlace = crearEnlaceRetiro();
  const { data: pedido, error } = await admin.from('pedidos')
    .update({ enlace_retiro_hash: enlace.hash, enlace_retiro_expira: enlace.expira, datos_retiro_pendientes: true })
    .eq('id', pedidoId).eq('empresa_id', perfil.empresa_id)
    .eq('origen', 'whatsapp_carrito')
    .not('estado', 'in', '(entregado,cancelado,anulado)')
    .select('id').maybeSingle();
  if (error) return respuesta({ error: 'No se pudo generar el enlace.' }, 503);
  if (!pedido) return respuesta({ error: 'El pedido no admite un enlace nuevo.' }, 409);
  return respuesta({ enlace: urlEnlaceRetiro(enlace.token) });
}
