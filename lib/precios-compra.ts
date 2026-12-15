/** El importe anterior no debe computarse mientras la cantidad no sea válida. */
export function totalLineaCompra(cantidad: number, costoUnitario: number, totalIngresado: number) {
  if (!Number.isFinite(cantidad) || cantidad <= 0) return 0;
  return totalIngresado > 0 ? totalIngresado : cantidad * costoUnitario;
}

export function costoUnitarioPorPresentacion(
  total: number,
  cantidad: number,
  unidadesPorCompra: number
) {
  const unidades = cantidad * unidadesPorCompra;
  return unidades > 0 ? Math.round(total / unidades) : 0;
}

export function precioVentaDesdeMargen(
  costo: number,
  margen: number,
  tipoMargen: 'markup' | 'margen_comercial',
  redondeo = 1
) {
  const precio = tipoMargen === 'margen_comercial' && margen < 100
    ? costo / (1 - margen / 100)
    : costo * (1 + margen / 100);
  return redondeo > 0 ? Math.ceil(precio / redondeo) * redondeo : precio;
}
