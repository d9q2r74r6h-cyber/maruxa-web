export type LineaConSeptimo = { funcionario_id?: string | null; septimo?: number | string | null; septimo_anticipado_para?: string | null };
type TurnoConSeptimo = { lineas?: LineaConSeptimo[] | null };
export type CajaConSeptimo = {
  fecha: string;
  estado: string;
  turnos_panaderos?: TurnoConSeptimo[] | null;
  panaderos_primer_turno?: LineaConSeptimo[] | null;
  panaderos_segundo_turno?: LineaConSeptimo[] | null;
};

const DIAS = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];

export function fijarMontoSeptimo(estado: string, anticipado: boolean, manual: boolean) {
  return manual || (estado === 'cerrada' && anticipado);
}

export function conflictoYaGuardado(anticipadoAhora: boolean, montoActual: number, montoGuardado: number) {
  return !anticipadoAhora && montoGuardado > 0 && Math.abs(montoActual - montoGuardado) < 0.01;
}

export function resumirBaseSeptimo(dias: Array<{ fecha: string; monto: number }>) {
  const detalle = dias.filter((dia) => Number.isFinite(dia.monto) && dia.monto > 0);
  const suma = detalle.reduce((total, dia) => total + dia.monto, 0);
  return { suma, calculado: suma / 6, diasTrabajados: detalle.length, fechas: detalle.map((dia) => dia.fecha), detalle };
}

export function correspondeSeptimo({ enTurno, habitualHoy, seleccionado, anticipoPrevio, registradoHoy }: { enTurno: boolean; habitualHoy: boolean; seleccionado: boolean; anticipoPrevio: boolean; registradoHoy: boolean }) {
  return enTurno && (seleccionado || (habitualHoy && (!anticipoPrevio || registradoHoy)));
}

export function anticiposDeLineas(lineas: LineaConSeptimo[]) {
  const resultado: Record<string, string> = {};
  for (const linea of lineas) {
    if (linea.funcionario_id && linea.septimo_anticipado_para && Number(linea.septimo) > 0) resultado[linea.funcionario_id] = linea.septimo_anticipado_para;
  }
  return resultado;
}

/** Asigna el séptimo una sola vez aunque el panadero esté en varios turnos. */
export function asignarSeptimo(id: string | undefined, monto: number, anticipos: Record<string, string>, asignados: Set<string>) {
  if (!id || asignados.has(id)) return { septimo: 0, anticipadoPara: null, primeraLinea: false };
  asignados.add(id);
  if (!Number.isFinite(monto) || monto <= 0) return { septimo: 0, anticipadoPara: null, primeraLinea: true };
  return { septimo: monto, anticipadoPara: anticipos[id] || null, primeraLinea: true };
}

/** Montos por fila, compartidos por la pantalla y las hojas impresas. */
export function septimosPorLinea(
  lineas: Array<{ funcionario_id?: string | null; nombre?: string | null }>,
  septimos: ReadonlyMap<string, { monto: number }>,
  previos: ReadonlySet<string> = new Set()
) {
  const asignados = new Set(previos);
  const montos = lineas.map((linea) => {
    if (!linea.nombre?.trim() || !linea.funcionario_id) return 0;
    return asignarSeptimo(linea.funcionario_id, septimos.get(linea.funcionario_id)?.monto || 0, {}, asignados).septimo;
  });
  return { montos, asignados };
}

/** Fecha habitual futura, determinada por el día anterior al descanso. */
export function proximoPagoSeptimo(fecha: string, descanso: string | null | undefined): string | null {
  const dia = String(descanso || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
  if (!DIAS.includes(dia) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  const base = new Date(`${fecha}T12:00:00Z`);
  if (Number.isNaN(base.getTime()) || base.toISOString().slice(0, 10) !== fecha) return null;
  for (let distancia = 1; distancia <= 7; distancia += 1) {
    const candidata = new Date(base.getTime() + distancia * 86_400_000);
    if (DIAS[(candidata.getUTCDay() + 1) % 7] === dia) return candidata.toISOString().slice(0, 10);
  }
  return null;
}

/** Encuentra un anticipo para la misma fecha de pago, incluso en cajas en borrador. */
export function anticipoRegistrado(cajas: CajaConSeptimo[], funcionarioId: string, fechaPago: string) {
  for (const caja of cajas) {
    if (caja.fecha >= fechaPago) continue;
    const lineas = caja.turnos_panaderos?.length
      ? caja.turnos_panaderos.flatMap((turno) => turno.lineas || [])
      : [...(caja.panaderos_primer_turno || []), ...(caja.panaderos_segundo_turno || [])];
    const linea = lineas.find((item) => item.funcionario_id === funcionarioId && item.septimo_anticipado_para === fechaPago && Number(item.septimo) > 0);
    if (linea) return { fecha: caja.fecha, estado: caja.estado, monto: Number(linea.septimo) };
  }
  return null;
}

/** Séptimo previo, sea habitual o anticipado, para advertir antes de otro pago. */
export function ultimoSeptimoRegistrado(cajas: CajaConSeptimo[], funcionarioId: string) {
  const ordenadas = [...cajas].sort((a, b) => b.fecha.localeCompare(a.fecha));
  for (const caja of ordenadas) {
    const lineas = caja.turnos_panaderos?.length
      ? caja.turnos_panaderos.flatMap((turno) => turno.lineas || [])
      : [...(caja.panaderos_primer_turno || []), ...(caja.panaderos_segundo_turno || [])];
    const linea = lineas.find((item) => item.funcionario_id === funcionarioId && Number(item.septimo) > 0);
    if (linea) return { fecha: caja.fecha, estado: caja.estado, monto: Number(linea.septimo) };
  }
  return null;
}
