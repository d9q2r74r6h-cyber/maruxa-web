type MetadataWhatsapp = { phone_number_id?: string | null; display_phone_number?: string | null };

export function esCanalRetiro2447(metadata: MetadataWhatsapp | null | undefined, idPrincipal?: string | null, telefonoPrincipal?: string | null) {
  const telefono = String(metadata?.display_phone_number || '').replace(/\D/g, '');
  if (telefono) return telefono === '986232447' || telefono === '56986232447';
  const principal = String(telefonoPrincipal || '56986232447').replace(/\D/g, '');
  return (principal === '986232447' || principal === '56986232447') &&
    Boolean(metadata?.phone_number_id && idPrincipal && metadata.phone_number_id === idPrincipal);
}

export function esPedidoRetiro2447(pedido: { whatsapp_payload?: any; whatsapp_message_id?: string | null }, idPrincipal?: string | null, telefonoPrincipal?: string | null) {
  const entradas = Array.isArray(pedido.whatsapp_payload?.entry) ? pedido.whatsapp_payload.entry : [];
  for (const entrada of entradas) {
    for (const cambio of Array.isArray(entrada?.changes) ? entrada.changes : []) {
      const valor = cambio?.value;
      if (pedido.whatsapp_message_id && !(Array.isArray(valor?.messages) && valor.messages.some((mensaje: any) => mensaje.id === pedido.whatsapp_message_id))) continue;
      if (esCanalRetiro2447(valor?.metadata, idPrincipal, telefonoPrincipal)) return true;
    }
  }
  return false;
}
