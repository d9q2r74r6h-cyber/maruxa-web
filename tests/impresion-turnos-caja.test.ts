import assert from 'node:assert/strict';
import test from 'node:test';
import { paginasTurnosCaja } from '../lib/impresion-turnos-caja.ts';

test('reúne tres turnos de 2, 3 y 2 panaderos en una hoja', () => {
  const turnos = [2, 3, 2].map((cantidadFilas) => ({ cantidadFilas }));
  const paginas = paginasTurnosCaja(turnos);
  assert.equal(paginas.length, 1);
  assert.deepEqual(paginas[0].secciones, turnos);
  assert.ok(paginas[0].altoFila >= 15);
  assert.ok(paginas[0].altoFila * 7 + 3 * 14 <= 160);
});

test('conserva el orden cuando hay más de tres turnos', () => {
  const turnos = [1, 2, 3, 4].map((cantidadFilas) => ({ cantidadFilas }));
  const paginas = paginasTurnosCaja(turnos);
  assert.deepEqual(paginas.map((pagina) => pagina.secciones.length), [3, 1]);
  assert.deepEqual(paginas.flatMap((pagina) => pagina.secciones), turnos);
  assert.deepEqual(paginasTurnosCaja([]), []);
});
