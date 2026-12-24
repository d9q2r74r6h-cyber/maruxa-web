export type EventoAvisoPedido = {
  id: string;
  pedido_id?: number | null;
  estado?: string | null;
  created_at?: string | null;
  payload?: { pedido_id?: number | string | null; funcionario_id?: string | null; origen?: string | null } | null;
};

/** El último intento por destinatario determina el estado visible. */
export function resumirAvisosPedido(eventos: EventoAvisoPedido[]) {
  const porDestinatario = new Map<string, EventoAvisoPedido>();
  for (const evento of [...eventos].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))) {
    const origen = evento.payload?.origen;
    if (!['aviso_pedido', 'aviso_pedido_web', 'reenvio_aviso_pedido'].includes(String(origen))) continue;
    const id = String(evento.payload?.funcionario_id || evento.id);
    if (!porDestinatario.has(id)) porDestinatario.set(id, evento);
  }
  let entregados = 0;
  let pendientes = 0;
  let fallidos = 0;
  let manuales = 0;
  for (const evento of porDestinatario.values()) {
    const estado = String(evento.estado || '').toLowerCase();
    if (estado === 'read' || estado === 'delivered') entregados++;
    else if (['failed', 'error', 'undeliverable'].includes(estado)) fallidos++;
    else pendientes++;
    if (evento.payload?.origen === 'reenvio_aviso_pedido') manuales++;
  }
  return { total: porDestinatario.size, entregados, pendientes, fallidos, manuales };
}
