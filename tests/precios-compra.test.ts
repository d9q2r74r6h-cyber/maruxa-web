import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { costoUnitarioPorPresentacion, precioVentaDesdeMargen, totalLineaCompra } from '../lib/precios-compra.ts';

test('compra por caja reparte el costo y calcula precio por unidad', () => {
  const costoUnitario = costoUnitarioPorPresentacion(6228, 1, 6);
  assert.equal(costoUnitario, 1038);
  assert.equal(precioVentaDesdeMargen(costoUnitario * 1.19, 35, 'markup', 10), 1670);
});

test('compra por unidad no divide por las unidades de la caja', () => {
  assert.equal(costoUnitarioPorPresentacion(6228, 1, 1), 6228);
  assert.equal(costoUnitarioPorPresentacion(12456, 2, 1), 6228);
});

test('respeta el margen comercial y no divide por cero', () => {
  assert.equal(precioVentaDesdeMargen(1190, 40, 'margen_comercial', 10), 1990);
  assert.equal(costoUnitarioPorPresentacion(6228, 0, 6), 0);
});

test('una cantidad vacía o cero no mantiene un total de compra anterior', () => {
  assert.equal(totalLineaCompra(0, 18479, 443496), 0);
  assert.equal(totalLineaCompra(1, 18479, 18479), 18479);
  assert.equal(totalLineaCompra(24, 18479, 443496), 443496);
  assert.equal(totalLineaCompra(2, 100, 199), 199);
});
