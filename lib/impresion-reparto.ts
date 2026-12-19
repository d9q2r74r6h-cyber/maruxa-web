/** Ajusta el detalle al espacio disponible en una hoja A4 horizontal. */
export function formatoDetalleReparto(cantidadClientes: number) {
  const altoFila = Math.min(7, 160 / Math.max(1, cantidadClientes));
  const escala = altoFila / 7;
  return {
    '--alto-fila': `${altoFila}mm`,
    '--texto-fila': `${8 * escala}pt`,
    '--texto-secundario': `${6 * escala}pt`,
    '--relleno-fila': `${0.8 * escala}mm`,
  };
}
