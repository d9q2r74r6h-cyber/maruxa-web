import assert from 'node:assert/strict';
import test from 'node:test';
import { formatoDetalleReparto } from '../lib/impresion-reparto.ts';

test('ajusta el alto de todas las filas al espacio de una sola hoja', () => {
  for (const cantidad of [1, 22, 25, 30, 60, 100]) {
    const formato = formatoDetalleReparto(cantidad);
    const alto = Number.parseFloat(formato['--alto-fila']);
    assert.ok(alto <= 6.2);
    assert.ok(alto * cantidad <= 155.00001);
    assert.ok(Number.parseFloat(formato['--texto-fila']) > 0);
  }
});

test('ofrece más espacio para escribir en una lista de 25 clientes', () => {
  assert.ok(Number.parseFloat(formatoDetalleReparto(25)['--alto-fila']) > 5);
});
