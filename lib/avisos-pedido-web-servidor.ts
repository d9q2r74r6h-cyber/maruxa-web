import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { distribuirAvisosPedidoWeb, type PedidoWebParaAviso, type RegistroAvisoWeb } from '@/lib/avisos-pedido-web';
import { obtenerCanalPedidosWhatsapp } from '@/lib/whatsapp-canales';
import { enviarPorWhatsapp, resolverPlantillaWhatsapp } from '@/lib/whatsapp-api';

export async function avisarPasteleriaPedidoWeb(admin: SupabaseClient, empresaId: string, pedido: PedidoWebParaAviso) {
  const canal = obtenerCanalPedidosWhatsapp();
  const registrar = async (evento: RegistroAvisoWeb) => {
    const { error } = await admin.from('whatsapp_eventos').insert({
      empresa_id: empresaId,
      pedido_id: pedido.id,
      message_id: evento.messageId || `aviso-web-${crypto.randomUUID()}`,
      telefono: evento.telefono ? `+${evento.telefono}` : null,
      tipo: 'aviso_administrador',
      estado: evento.estado,
      observacion: `Pedido #${pedido.id} · ${evento.nombre}: ${evento.detalle}`,
      payload: { direccion: 'saliente', origen: 'aviso_pedido_web', funcionario_id: evento.funcionarioId, pedido_id: pedido.id, canal_phone_number_id: canal?.phoneNumberId || null, meta: evento.respuesta || null },
    });
    if (error) throw new Error(error.message);
  };

  const { data: funcionarios, error } = await admin.from('funcionarios')
    .select('id,nombre_completo,telefono,cargo,recibe_avisos_pedidos_whatsapp,funcionario_cargos(cargos_empresa(nombre))')
    .eq('empresa_id', empresaId).eq('activo', true);
  if (error) {
    const detalle = 'No se pudieron consultar los destinatarios de pastelería.';
    await registrar({ funcionarioId: null, telefono: null, nombre: 'pastelería', estado: 'error', detalle });
    return { enviados: 0, errores: [detalle] };
  }

  const nombre = process.env.WHATSAPP_ORDER_NOTIFICATION_TEMPLATE_NAME || 'aviso_nuevo_mensaje_admin';
  const plantilla = canal ? await resolverPlantillaWhatsapp(canal, nombre, process.env.WHATSAPP_ORDER_NOTIFICATION_TEMPLATE_LANGUAGE || 'en_US') : null;
  return distribuirAvisosPedidoWeb({
    pedido,
    funcionarios: (funcionarios || []) as Parameters<typeof distribuirAvisosPedidoWeb>[0]['funcionarios'],
    registrar,
    enviar: async (telefono, parametros) => {
      if (!canal) return { error: 'El canal de avisos de pedidos no está configurado.' };
      if (plantilla?.encontrada === false) return { error: 'La plantilla de aviso no está disponible en la cuenta de WhatsApp.' };
      const { respuesta, data } = await enviarPorWhatsapp(canal, {
        messaging_product: 'whatsapp', to: telefono, type: 'template',
        template: { name: plantilla?.nombre || nombre, language: { code: plantilla?.idioma || 'en_US' }, components: [{ type: 'body', parameters: parametros.map((text) => ({ type: 'text', text })) }] },
      });
      return respuesta.ok
        ? { messageId: data?.messages?.[0]?.id || null, respuesta: data }
        : { error: String(data?.error?.message || `WhatsApp respondió ${respuesta.status}`).slice(0, 500), respuesta: data };
    },
  });
}
