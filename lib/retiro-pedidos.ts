import { validarRetiro } from './pedidos.ts';

export function retiroPendienteWhatsApp() {
  return { fecha_retiro: null, hora_retiro: null };
}

export function validarDatosRetiroCliente(
  cliente: unknown,
  fecha: unknown,
  hora: unknown,
  requiereAnticipacion: boolean,
  ahora = new Date()
) {
  const nombre = typeof cliente === 'string' ? cliente.trim().replace(/\s+/g, ' ') : '';
  const dia = typeof fecha === 'string' ? fecha : '';
  const horario = typeof hora === 'string' ? hora : '';
  if (!nombre || nombre.length > 120) throw new Error('Ingresa tu nombre de hasta 120 caracteres.');
  const hoyChile = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ahora);
  validarRetiro(dia, horario, hoyChile, requiereAnticipacion, ahora);
  if (new Date(`${dia}T12:00:00Z`).getUTCDay() === 0) throw new Error('Los domingos no están disponibles para retiro.');
  return { cliente: nombre, fecha_retiro: dia, hora_retiro: horario };
}

export function describirRetiro(fecha?: string | null, hora?: string | null) {
  const dia = fecha?.trim() || '';
  const horaCorta = hora?.trim().slice(0, 5) || '';
  if (dia && horaCorta) return `${dia} a las ${horaCorta}`;
  if (dia) return `${dia} (hora por confirmar)`;
  if (horaCorta) return `Fecha por confirmar, a las ${horaCorta}`;
  return 'Fecha y hora por confirmar';
}

export function retiroCoincideConRecepcion(pedido: {
  origen?: string | null;
  fecha_retiro?: string | null;
  hora_retiro?: string | null;
  created_at?: string | null;
}) {
  if (pedido.origen !== 'whatsapp_carrito' || !pedido.fecha_retiro || !pedido.hora_retiro || !pedido.created_at) return false;
  const recibido = new Date(pedido.created_at);
  if (!Number.isFinite(recibido.getTime())) return false;
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(recibido);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value || '';
  return pedido.fecha_retiro === `${valor('year')}-${valor('month')}-${valor('day')}` &&
    pedido.hora_retiro.slice(0, 5) === `${valor('hour')}:${valor('minute')}`;
}
