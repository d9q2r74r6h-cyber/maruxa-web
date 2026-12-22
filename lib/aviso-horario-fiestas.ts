/** El aviso corresponde a diciembre de 2026, según la hora de Santiago. */
export function mostrarAvisoHorarioFiestas(ahora: Date): boolean {
  const fecha = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
  return fecha >= '2026-12-01' && fecha <= '2026-12-31';
}
