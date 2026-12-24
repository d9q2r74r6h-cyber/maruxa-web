import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { aplicarDescuentosEnTurnos, calcularPagoConDescuento, repartirDescuentoDemasia } from '../lib/descuento-demasia.ts';
import { resumirBaseSeptimo } from '../lib/septimo-anticipado.ts';

test('reparte medio quintal entre las personas elegidas, sin duplicar turnos', () => {
  const resultado = repartirDescuentoDemasia(0.5, 8000, ['ana', 'juan', 'ana']);
  assert.equal(resultado.total, 4000);
  assert.deepEqual([...resultado.montos], [['ana', 2000], ['juan', 2000]]);
});

test('reparte los pesos indivisibles conservando el total', () => {
  const resultado = repartirDescuentoDemasia(0.5, 8000, ['a', 'b', 'c']);
  assert.deepEqual([...resultado.montos.values()], [1334, 1333, 1333]);
  assert.equal([...resultado.montos.values()].reduce((a, b) => a + b, 0), resultado.total);
});

test('no aplica descuentos cuando no hay panaderos seleccionados', () => {
  const resultado = repartirDescuentoDemasia(0.5, 8000, []);
  assert.equal(resultado.total, 0);
  assert.equal(resultado.montos.size, 0);
});

test('aplica el descuento solo una vez si la persona aparece en dos turnos', () => {
  const turnos = [
    { lineas: [{ id: 'linea-1', funcionario_id: 'a', nombre: 'Ana' }] },
    { lineas: [{ id: 'linea-2', funcionario_id: 'a', nombre: 'Ana' }, { id: 'linea-3', funcionario_id: 'b', nombre: 'Juan' }] },
  ];
  const resultado = aplicarDescuentosEnTurnos(turnos, repartirDescuentoDemasia(0.5, 8000, ['a', 'b']).montos);
  assert.deepEqual(resultado.flatMap((turno) => turno.lineas.map((linea) => linea.descuento_demasia_monto)), [2000, 0, 2000]);
  assert.equal(turnos[0].lineas[0].id, 'linea-1');
});

test('reduce el pago y la base del séptimo sin incluir bonos ni dominical', () => {
  const total = calcularPagoConDescuento(25000, 6000, 2000, 1000, 2000);
  assert.equal(total, 32000);
  const resumen = resumirBaseSeptimo([{ fecha: '2026-12-24', monto: total - 2000 - 1000 }]);
  assert.equal(resumen.suma, 29000);
  assert.equal(resumen.calculado, 29000 / 6);
});
