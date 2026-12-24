import { debeRecibirPedido } from './repartidores.ts';
import { detallePlantilla2447, type ProductoAviso2447 } from './presentacion-pedido-2447.ts';

type Funcionario = Parameters<typeof debeRecibirPedido>[0] & { id: string; telefono?: string | null };
export type PedidoWebParaAviso = {
  id: number;
  cliente: string;
  telefono: string;
  productos: ProductoAviso2447[];
  total: number;
  fecha_retiro: string;
  hora_retiro: string;
  observaciones?: string | null;
};
type ResultadoEnvio = { messageId?: string | null; error?: string | null; respuesta?: unknown };
export type RegistroAvisoWeb = { funcionarioId: string | null; telefono: string | null; nombre: string; estado: 'aceptado' | 'error' | 'desconocido'; messageId?: string | null; detalle: string; respuesta?: unknown };

function parametro(valor: unknown, alternativo: string, maximo = 900) {
  return (String(valor ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim() || alternativo).slice(0, maximo);
}

export function parametrosAvisoPedidoWeb(pedido: PedidoWebParaAviso, nombre: string) {
  const retiro = `Retiro: ${pedido.fecha_retiro || 'fecha por confirmar'} a las ${pedido.hora_retiro?.slice(0, 5) || 'hora por confirmar'}.`;
  return [
    parametro(nombre, 'Trabajador'),
    String(pedido.id),
    parametro(pedido.cliente, 'Cliente no identificado'),
    parametro(pedido.telefono, 'Sin teléfono'),
    'Retiro en local',
    'Sin repartidor asignado',
    detallePlantilla2447(pedido.productos),
    `$${Number(pedido.total || 0).toLocaleString('es-CL')}`,
    parametro([retiro, pedido.observaciones].filter(Boolean).join(' '), 'Sin observaciones'),
  ];
}

export async function distribuirAvisosPedidoWeb({ pedido, funcionarios, enviar, registrar }: {
  pedido: PedidoWebParaAviso;
  funcionarios: Funcionario[];
  enviar: (telefono: string, parametros: string[]) => Promise<ResultadoEnvio>;
  registrar: (evento: RegistroAvisoWeb) => Promise<void>;
}) {
  const destinatarios = funcionarios.filter((funcionario) => debeRecibirPedido(funcionario, null));
  const errores: string[] = [];
  let enviados = 0;

  async function registrarSeguro(evento: RegistroAvisoWeb) {
    try { await registrar(evento); }
    catch { errores.push(`No se pudo registrar el estado del aviso de ${evento.nombre}.`); }
  }

  if (!destinatarios.length) {
    const detalle = 'No hay trabajadores seleccionados para recibir pedidos.';
    errores.push(detalle);
    await registrarSeguro({ funcionarioId: null, telefono: null, nombre: 'pastelería', estado: 'error', detalle });
    return { enviados, errores };
  }

  await Promise.all(destinatarios.map(async (funcionario) => {
    const nombre = String(funcionario.nombre_completo || 'Trabajador').trim();
    const telefono = String(funcionario.telefono || '').replace(/\D/g, '');
    let resultado: ResultadoEnvio;
    let incierto = false;
    if (!telefono) resultado = { error: 'No tiene teléfono configurado.' };
    else {
      try { resultado = await enviar(telefono, parametrosAvisoPedidoWeb(pedido, nombre)); }
      catch {
        incierto = true;
        resultado = { error: 'No se pudo confirmar el envío; revisar antes de reenviar.' };
      }
    }
    const fallo = resultado.error || null;
    if (fallo) errores.push(`${nombre}: ${fallo}`);
    else {
      enviados++;
      if (!resultado.messageId) errores.push(`${nombre}: WhatsApp no entregó un identificador para verificar la entrega.`);
    }
    await registrarSeguro({
      funcionarioId: funcionario.id,
      telefono: telefono || null,
      nombre,
      estado: incierto ? 'desconocido' : fallo ? 'error' : 'aceptado',
      messageId: resultado.messageId,
      detalle: fallo || (resultado.messageId ? 'Aceptado por WhatsApp; entrega pendiente de confirmación.' : 'Aceptado sin identificador de seguimiento.'),
      respuesta: resultado.respuesta,
    });
  }));
  return { enviados, errores };
}
