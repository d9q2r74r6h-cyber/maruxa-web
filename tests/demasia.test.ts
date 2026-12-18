import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calcularDemasiaPlanilla,
  compararDemasia,
  demasiaCajaAPlanilla,
} from '../lib/demasia.ts';

test('calcula la demasía de Planilla desde amasado y panaderos', () => {
  assert.equal(calcularDemasiaPlanilla(5.25, 2), 1.25);
  assert.equal(calcularDemasiaPlanilla(11.25, 4), 3.25);
});

test('mantiene la equivalencia de los quintales enteros', () => {
  for (const qq of [0, 1, 2, 3, 4, 10]) {
    assert.equal(demasiaCajaAPlanilla(qq), qq);
    assert.equal(demasiaCajaAPlanilla(qq, { ajusteCajaAPlanilla: 0.5 }), qq);
  }
});

test('ajusta los valores fraccionarios de Caja a la escala de Planilla', () => {
  assert.equal(demasiaCajaAPlanilla(1.5), 1.25);
  assert.equal(demasiaCajaAPlanilla(3.5), 3.25);
  assert.equal(demasiaCajaAPlanilla(0), 0);
});

test('no alerta con 12 QQ amasados, 4 panaderos y 4 QQ en Caja', () => {
  assert.deepEqual(compararDemasia(12, 4, 4), {
    esperadaPlanilla: 4,
    cajaEnPlanilla: 4,
    diferencia: 0,
  });
});

test('mantiene las diferencias reales con quintales enteros', () => {
  assert.deepEqual(compararDemasia(12.25, 4, 4), {
    esperadaPlanilla: 4.25,
    cajaEnPlanilla: 4,
    diferencia: -0.25,
  });
});

test('no alerta cuando Caja y Planilla cuadran', () => {
  assert.deepEqual(compararDemasia(11.25, 4, 3.5), {
    esperadaPlanilla: 3.25,
    cajaEnPlanilla: 3.25,
    diferencia: 0,
  });
});

test('permite aplicar una vigencia posterior sin alterar la regla base', () => {
  assert.deepEqual(compararDemasia(11.25, 4, 3.75, { ajusteCajaAPlanilla: 0.5 }), {
    esperadaPlanilla: 3.25,
    cajaEnPlanilla: 3.25,
    diferencia: 0,
  });
});

test('mantiene el ajuste base cuando una vigencia viene incompleta', () => {
  assert.equal(demasiaCajaAPlanilla(1.5, {}), 1.25);
});
