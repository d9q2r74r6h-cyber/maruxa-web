/** Distribuye una corrección, en pesos enteros, sin descontar dos veces a una persona. */
export function repartirDescuentoDemasia(qq: number, tarifa: number, seleccionados: string[]) {
  const ids = [...new Set(seleccionados.filter(Boolean))];
  const total = Number.isFinite(qq) && Number.isFinite(tarifa) ? Math.round(Math.max(0, qq) * Math.max(0, tarifa)) : 0;
  const montos = new Map<string, number>();
  if (!ids.length) return { total: 0, montos };
  const base = Math.floor(total / ids.length);
  const resto = total % ids.length;
  ids.forEach((id, indice) => montos.set(id, base + (indice < resto ? 1 : 0)));
  return { total, montos };
}

export function calcularPagoConDescuento(base: number, demasia: number, bonos: number, dominical: number, descuento: number) {
  return base + demasia + bonos + dominical - descuento;
}

export function aplicarDescuentosEnTurnos<T extends { lineas: Array<{ id: string; funcionario_id?: string; nombre: string }> }>(turnos: T[], montos: Map<string, number>): Array<Omit<T, 'lineas'> & { lineas: Array<T['lineas'][number] & { descuento_demasia_monto: number }> }> {
  const yaDescontados = new Set<string>();
  return turnos.map((turno) => ({ ...turno, lineas: turno.lineas.map((linea) => {
    const id = linea.funcionario_id || linea.id;
    const monto = linea.nombre.trim() && !yaDescontados.has(id) ? montos.get(id) || 0 : 0;
    if (linea.nombre.trim() && montos.has(id)) yaDescontados.add(id);
    return { ...linea, descuento_demasia_monto: monto };
  }) })) as Array<Omit<T, 'lineas'> & { lineas: Array<T['lineas'][number] & { descuento_demasia_monto: number }> }>;
}
