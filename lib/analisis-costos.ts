export const centros = [
  ['panaderia', 'Panadería'], ['cecinas', 'Cecinas'], ['pasteleria', 'Pastelería'],
  ['ventas', 'Sala de ventas'], ['reparto', 'Reparto'],
  ['administracion', 'Administración'], ['compartido', 'Compartido'],
] as const;
export type Centro = (typeof centros)[number][0];
export type GrupoVenta = 'Pan' | 'Cecinas' | 'Pastelería';
export type ImportacionVenta = {
  id: string; fecha_desde: string; fecha_hasta: string;
  detalle: Array<{ grupo: GrupoVenta; total: number | string }> | null;
};
export type CompraAnalisis = { id: string | number; fecha: string; proveedor: string | null; numero_factura: string | null; total: number | string | null };
export type GastoAnalisis = { cajaId: string; id?: string; monto?: number | string | null };

export function limitesMes(mes: string) {
  const [ano, numeroMes] = mes.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, numeroMes, 0)).getUTCDate();
  return { inicio: `${mes}-01`, fin: `${mes}-${String(ultimoDia).padStart(2, '0')}` };
}

export function desplazarMes(mes: string, desplazamiento: number) {
  const [ano, numeroMes] = mes.split('-').map(Number);
  const fecha = new Date(Date.UTC(ano, numeroMes - 1 + desplazamiento, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, '0')}`;
}

function numero(valor: unknown) {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** No prorratear informes agregados que abarcan más de un mes. */
export function ventasDelMes(importaciones: ImportacionVenta[], mes: string) {
  const { inicio, fin } = limitesMes(mes);
  const intersectan = importaciones.filter(x => x.fecha_desde <= fin && x.fecha_hasta >= inicio);
  const completos = intersectan.filter(x => x.fecha_desde >= inicio && x.fecha_hasta <= fin)
    .sort((a, b) => a.fecha_desde.localeCompare(b.fecha_desde));
  let anterior = '';
  let duplicados = false;
  let diasCubiertos = 0;
  for (const informe of completos) {
    if (anterior && informe.fecha_desde <= anterior) duplicados = true;
    const inicioMs = Date.parse(`${informe.fecha_desde}T00:00:00Z`);
    const finMs = Date.parse(`${informe.fecha_hasta}T00:00:00Z`);
    if (Number.isFinite(inicioMs) && Number.isFinite(finMs) && finMs >= inicioMs) diasCubiertos += Math.round((finMs - inicioMs) / 86400000) + 1;
    anterior = informe.fecha_hasta > anterior ? informe.fecha_hasta : anterior;
  }
  const ventas: Record<GrupoVenta, number> = { Pan: 0, Cecinas: 0, Pastelería: 0 };
  if (!duplicados) for (const informe of completos) for (const detalle of informe.detalle || []) {
    if (detalle.grupo in ventas) ventas[detalle.grupo] += numero(detalle.total);
  }
  const diasMes = Number(fin.slice(-2));
  return { ventas, informes: completos.length, diasCubiertos, diasMes, duplicados,
    cruzaMes: intersectan.length > completos.length,
    coberturaCompleta: !duplicados && intersectan.length === completos.length && diasCubiertos === diasMes };
}

export function crecimiento(actual: number, anterior: number, comparable: boolean) {
  return comparable && anterior > 0 ? ((actual - anterior) / anterior) * 100 : null;
}

export function resumirCompras(compras: CompraAnalisis[], asignaciones: Record<string, Centro>) {
  const porCentro = Object.fromEntries(centros.map(([id]) => [id, 0])) as Record<Centro, number>;
  let sinAsignar = 0;
  let total = 0;
  let pendientes = 0;
  for (const compra of compras) {
    const valor = numero(compra.total);
    total += valor;
    const centro = asignaciones[String(compra.id)];
    if (centro && centro in porCentro) porCentro[centro] += valor;
    else { sinAsignar += valor; pendientes++; }
  }
  return { total, sinAsignar, pendientes, porCentro };
}

export function resumirGastos(gastos: GastoAnalisis[], asignaciones: Record<string, Centro>) {
  const porCentro = Object.fromEntries(centros.map(([id]) => [id, 0])) as Record<Centro, number>;
  let sinAsignar = 0;
  for (const gasto of gastos) {
    const valor = numero(gasto.monto);
    const centro = gasto.id ? asignaciones[`${gasto.cajaId}:${gasto.id}`] : undefined;
    if (centro && centro in porCentro) porCentro[centro] += valor;
    else sinAsignar += valor;
  }
  return { porCentro, sinAsignar };
}
