/** Distribuye hasta tres turnos en cada hoja y reserva espacio para las firmas. */
export function paginasTurnosCaja<T extends { cantidadFilas: number }>(secciones: T[]) {
  const paginas: Array<{ secciones: T[]; altoFila: number }> = [];
  for (let indice = 0; indice < secciones.length; indice += 3) {
    const turnos = secciones.slice(indice, indice + 3);
    const filas = turnos.reduce((total, turno) => total + turno.cantidadFilas, 0);
    const altoFila = Math.max(8, Math.min(15, (160 - turnos.length * 14) / Math.max(1, filas)));
    paginas.push({ secciones: turnos, altoFila });
  }
  return paginas;
}
