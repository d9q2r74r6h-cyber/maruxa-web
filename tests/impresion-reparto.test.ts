import assert from 'node:assert/strict';
import test from 'node:test';
import { formatoDetalleReparto } from '../lib/impresion-reparto.ts';

test('ajusta el alto de todas las filas al espacio de una sola hoja', () => {
  for (const cantidad of [1, 22, 30, 60, 100]) {
    const formato = formatoDetalleReparto(cantidad);
    const alto = Number.parseFloat(formato['--alto-fila']);
    assert.ok(alto <= 7);
    assert.ok(alto * cantidad <= 160.00001);
    assert.ok(Number.parseFloat(formato['--texto-fila']) > 0);
  }
});
