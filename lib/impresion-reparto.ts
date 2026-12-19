/** Ajusta el detalle al espacio disponible en una hoja A4 horizontal. */
export function formatoDetalleReparto(cantidadClientes: number) {
  const altoFila = Math.min(6.2, 155 / Math.max(1, cantidadClientes));
  const escala = Math.min(1, altoFila / 5);
  return {
    '--alto-fila': `${altoFila}mm`,
    '--texto-fila': `${7 * escala}pt`,
    '--texto-secundario': `${5 * escala}pt`,
    '--relleno-fila': `${0.25 * escala}mm`,
  };
}
