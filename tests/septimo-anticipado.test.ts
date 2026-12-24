import assert from 'node:assert/strict';
import test from 'node:test';
import { anticipoRegistrado, anticiposDeLineas, asignarSeptimo, conflictoYaGuardado, correspondeSeptimo, fijarMontoSeptimo, proximoPagoSeptimo, resumirBaseSeptimo, septimosPorLinea, ultimoSeptimoRegistrado } from '../lib/septimo-anticipado.ts';

test('determina el próximo pago a partir del día anterior al descanso', () => {
  assert.equal(proximoPagoSeptimo('2026-12-24', 'MARTES'), '2026-12-28');
  assert.equal(proximoPagoSeptimo('2026-12-24', 'SÁBADO'), '2026-12-25');
  assert.equal(proximoPagoSeptimo('2026-12-24', 'VIERNES'), '2026-12-31');
  assert.equal(proximoPagoSeptimo('2026-12-24', null), null);
  assert.equal(proximoPagoSeptimo('2026-02-30', 'LUNES'), null);
});

test('encuentra un anticipo por persona y fecha, sin sumar dos turnos', () => {
  const cajas = [{ fecha: '2026-12-24', estado: 'cerrada', turnos_panaderos: [{ lineas: [{ funcionario_id: 'A', septimo: 30000, septimo_anticipado_para: '2026-12-28' }] }, { lineas: [{ funcionario_id: 'A', septimo: 0 }] }] }];
  assert.deepEqual(anticipoRegistrado(cajas, 'A', '2026-12-28'), { fecha: '2026-12-24', estado: 'cerrada', monto: 30000 });
  assert.equal(anticipoRegistrado(cajas, 'A', '2026-12-29'), null);
  assert.equal(anticipoRegistrado(cajas, 'B', '2026-12-28'), null);
});

test('detecta anticipos guardados en borrador para que se revisen antes de pagar de nuevo', () => {
  const cajas = [{ fecha: '2026-12-24', estado: 'borrador', panaderos_primer_turno: [{ funcionario_id: 'A', septimo: 9000, septimo_anticipado_para: '2026-12-25' }] }];
  assert.equal(anticipoRegistrado(cajas, 'A', '2026-12-25')?.estado, 'borrador');
});

test('advierte del último séptimo anterior aunque no sea anticipado', () => {
  const cajas = [
    { fecha: '2026-12-20', estado: 'cerrada', panaderos_primer_turno: [{ funcionario_id: 'A', septimo: 30000 }] },
    { fecha: '2026-12-22', estado: 'borrador', panaderos_primer_turno: [{ funcionario_id: 'A', septimo: 20000 }] },
  ];
  assert.deepEqual(ultimoSeptimoRegistrado(cajas, 'A'), { fecha: '2026-12-22', estado: 'borrador', monto: 20000 });
  assert.equal(ultimoSeptimoRegistrado(cajas, 'B'), null);
});

test('evita sugerir el pago habitual ya anticipado y conserva pagos existentes para revisión', () => {
  const base = { enTurno: true, habitualHoy: true, seleccionado: false, anticipoPrevio: true, registradoHoy: false };
  assert.equal(correspondeSeptimo(base), false);
  assert.equal(correspondeSeptimo({ ...base, registradoHoy: true }), true);
  assert.equal(correspondeSeptimo({ ...base, anticipoPrevio: false }), true);
  assert.equal(correspondeSeptimo({ ...base, habitualHoy: false, seleccionado: true, anticipoPrevio: false }), true);
  assert.equal(correspondeSeptimo({ ...base, enTurno: false, seleccionado: true }), false);
});

test('recupera la selección de anticipos guardados sin incluir filas con monto cero', () => {
  const lineas = [{ funcionario_id: 'A', septimo: 30000, septimo_anticipado_para: '2026-12-28' }, { funcionario_id: 'B', septimo: 0, septimo_anticipado_para: '2026-12-28' }];
  assert.deepEqual(anticiposDeLineas(lineas), { A: '2026-12-28' });
});

test('calcula el anticipo con los días informados y siempre divide entre seis', () => {
  const resultado = resumirBaseSeptimo([{ fecha: '2026-12-22', monto: 24000 }, { fecha: '2026-12-23', monto: 30000 }, { fecha: '2026-12-24', monto: 36000 }]);
  assert.equal(resultado.suma, 90000);
  assert.equal(resultado.calculado, 15000);
  assert.equal(resultado.diasTrabajados, 3);
  assert.deepEqual(resultado.fechas, ['2026-12-22', '2026-12-23', '2026-12-24']);
});

test('conserva el anticipo al cerrar sin congelar el cálculo automático de un borrador', () => {
  assert.equal(fijarMontoSeptimo('borrador', true, false), false);
  assert.equal(fijarMontoSeptimo('cerrada', true, false), true);
  assert.equal(fijarMontoSeptimo('borrador', true, true), true);
});

test('distingue un pago ya guardado de un nuevo duplicado', () => {
  assert.equal(conflictoYaGuardado(false, 30000, 30000), true);
  assert.equal(conflictoYaGuardado(false, 30000, 0), false);
  assert.equal(conflictoYaGuardado(false, 31000, 30000), false);
  assert.equal(conflictoYaGuardado(true, 30000, 30000), false);
});

test('asigna el anticipo una sola vez cuando la persona está en dos turnos', () => {
  const asignados = new Set<string>();
  const seleccion = { A: '2026-12-28' };
  assert.deepEqual(asignarSeptimo('A', 30000, seleccion, asignados), { septimo: 30000, anticipadoPara: '2026-12-28', primeraLinea: true });
  assert.deepEqual(asignarSeptimo('A', 30000, seleccion, asignados), { septimo: 0, anticipadoPara: null, primeraLinea: false });
  assert.deepEqual(asignarSeptimo('B', 20000, seleccion, asignados), { septimo: 20000, anticipadoPara: null, primeraLinea: true });
  assert.equal(asignarSeptimo('C', 0, seleccion, asignados).primeraLinea, true);
  assert.equal(asignarSeptimo('C', 0, seleccion, asignados).primeraLinea, false);
});

test('el total del turno incluye los séptimos que aparecen en la hoja de firmas', () => {
  const lineas = [
    { nombre: 'JUAN', funcionario_id: 'juan', total: 36500 },
    { nombre: 'NELSON', funcionario_id: 'nelson', total: 35400 },
    { nombre: 'HUMBERTO', funcionario_id: 'humberto', total: 32000 },
    { nombre: 'JOSE', funcionario_id: 'jose', total: 32000 },
  ];
  const septimos = new Map([['juan', { monto: 24504 }], ['humberto', { monto: 36189 }], ['jose', { monto: 21688 }]]);
  const { montos } = septimosPorLinea(lineas, septimos);
  assert.deepEqual(montos, [24504, 0, 36189, 21688]);
  assert.equal(lineas[0].total + montos[0], 61004);
  assert.equal(lineas.reduce((suma, linea, indice) => suma + linea.total + montos[indice], 0), 218281);
});

test('no duplica el séptimo si el panadero aparece en más de un turno o en filas vacías', () => {
  const septimos = new Map([['a', { monto: 30000 }], ['b', { monto: 20000 }]]);
  const primero = septimosPorLinea([{ nombre: '', funcionario_id: 'b' }, { nombre: 'Ana', funcionario_id: 'a' }], septimos);
  const segundo = septimosPorLinea([{ nombre: 'Ana', funcionario_id: 'a' }, { nombre: 'Beto', funcionario_id: 'b' }], septimos, primero.asignados);
  assert.deepEqual(primero.montos, [0, 30000]);
  assert.deepEqual(segundo.montos, [0, 20000]);
});
