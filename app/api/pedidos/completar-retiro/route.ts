import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { hashEnlaceRetiro } from '@/lib/enlace-retiro';
import { requiereAnticipacionProducto } from '@/lib/anticipacion-producto';
import { validarDatosRetiroCliente } from '@/lib/retiro-pedidos';
import { esPedidoRetiro2447 } from '@/lib/canal-retiro';

function respuesta(datos: Record<string, unknown>, status = 200) {
  return NextResponse.json(datos, { status, headers: { 'Cache-Control': 'no-store' } });
}

function escaparHtml(valor: unknown) {
  return String(valor ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return respuesta({ error: 'No fue posible consultar el pedido.' }, 503);

  const cuerpo = await request.json().catch(() => null);
  const token = typeof cuerpo?.token === 'string' ? cuerpo.token : '';
  const hash = hashEnlaceRetiro(token);
  if (!hash || !['consultar', 'guardar'].includes(cuerpo?.accion)) {
    return respuesta({ error: 'El enlace no es válido.' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ahora = new Date();
  const { data: pedido, error } = await admin.from('pedidos')
    .select('id,empresa_id,cliente,telefono,productos,total,fecha_retiro,hora_retiro,estado,datos_retiro_pendientes,whatsapp_payload,whatsapp_message_id')
    .eq('enlace_retiro_hash', hash)
    .eq('origen', 'whatsapp_carrito')
    .gt('enlace_retiro_expira', ahora.toISOString())
    .maybeSingle();
  if (error) return respuesta({ error: 'No fue posible consultar el pedido. Intenta nuevamente.' }, 503);
  if (!pedido) return respuesta({ error: 'Este enlace no es válido o ha vencido. Contáctanos por WhatsApp para continuar.' }, 404);
  if (!esPedidoRetiro2447(pedido, process.env.WHATSAPP_PHONE_NUMBER_ID, process.env.WHATSAPP_DISPLAY_PHONE_NUMBER)) {
    return respuesta({ error: 'Este enlace no está disponible. Contáctanos por WhatsApp para continuar.' }, 404);
  }
  if (!pedido.datos_retiro_pendientes) return respuesta({ estado: 'completado', pedido: pedido.id });
  if (['entregado', 'cancelado', 'anulado'].includes(String(pedido.estado || ''))) {
    return respuesta({ error: 'Este pedido ya no admite cambios. Contáctanos por WhatsApp.' }, 409);
  }

  const productos = Array.isArray(pedido.productos) ? pedido.productos : [];
  const ids = [...new Set(productos.map((item: any) => Number(item.producto_id)).filter((id: number) => Number.isSafeInteger(id) && id > 0))];
  const consultaProductos = ids.length
    ? await admin.from('productos').select('id,nombre,categoria,familias_productos(nombre)').eq('empresa_id', pedido.empresa_id).in('id', ids)
    : { data: [], error: null };
  if (consultaProductos.error) return respuesta({ error: 'No fue posible consultar los productos. Intenta nuevamente.' }, 503);
  const productosPorId = new Map((consultaProductos.data || []).map((producto: any) => [Number(producto.id), producto]));
  const requiereAnticipacion = productos.some((item: any) => {
    const producto: any = productosPorId.get(Number(item.producto_id));
    if (!producto) return true;
    const familia = Array.isArray(producto.familias_productos) ? producto.familias_productos[0] : producto.familias_productos;
    return requiereAnticipacionProducto({ nombre: producto.nombre || item.nombre, categoria: producto.categoria, familia });
  });

  if (cuerpo.accion === 'consultar') {
    return respuesta({ estado: 'pendiente', pedido: pedido.id, requiereAnticipacion });
  }

  let datosRetiro: ReturnType<typeof validarDatosRetiroCliente>;
  try {
    datosRetiro = validarDatosRetiroCliente(cuerpo.cliente, cuerpo.fecha_retiro, cuerpo.hora_retiro, requiereAnticipacion, ahora);
  } catch (fallo) {
    return respuesta({ error: fallo instanceof Error ? fallo.message : 'Revisa la fecha y la hora.' }, 400);
  }

  const { data: actualizado, error: errorGuardar } = await admin.from('pedidos')
    .update({ ...datosRetiro, datos_retiro_pendientes: false })
    .eq('id', pedido.id)
    .eq('enlace_retiro_hash', hash)
    .eq('origen', 'whatsapp_carrito')
    .gt('enlace_retiro_expira', new Date().toISOString())
    .eq('datos_retiro_pendientes', true)
    .not('estado', 'in', '(entregado,cancelado,anulado)')
    .select('id,cliente,telefono,productos,total,fecha_retiro,hora_retiro')
    .maybeSingle();
  if (errorGuardar) return respuesta({ error: 'No se pudieron guardar los datos. Intenta nuevamente.' }, 503);
  if (!actualizado) return respuesta({ error: 'El pedido ya fue completado o no admite cambios. Contáctanos por WhatsApp.' }, 409);

  let avisoEnviado = false;
  if (process.env.RESEND_API_KEY) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const detalle = (Array.isArray(actualizado.productos) ? actualizado.productos : [])
        .map((item: any) => `<li>${escaparHtml(item.cantidad)} × ${escaparHtml(item.nombre)}</li>`).join('');
      const envio = await resend.emails.send({
        from: 'Panadería Maruxa <pedidos@panaderiamaruxa.cl>',
        to: ['panaderiamaruxa@hotmail.com'],
        subject: `Datos de retiro completados · Pedido WhatsApp #${actualizado.id}`,
        html: `<h1>Datos de retiro completados</h1><p><strong>Pedido:</strong> #${escaparHtml(actualizado.id)}</p><p><strong>Cliente:</strong> ${escaparHtml(actualizado.cliente)}</p><p><strong>Teléfono:</strong> ${escaparHtml(actualizado.telefono)}</p><p><strong>Retiro:</strong> ${escaparHtml(actualizado.fecha_retiro)} a las ${escaparHtml(actualizado.hora_retiro)}</p><h2>Productos</h2><ul>${detalle}</ul><p><strong>Total:</strong> $${Number(actualizado.total || 0).toLocaleString('es-CL')}</p><p><a href="https://www.panaderiamaruxa.cl/admin/pedidos">Revisar pedido</a></p>`,
      });
      avisoEnviado = !envio.error;
    } catch {
      avisoEnviado = false;
    }
  }

  return respuesta({ estado: 'completado', pedido: actualizado.id, avisoEnviado });
}
