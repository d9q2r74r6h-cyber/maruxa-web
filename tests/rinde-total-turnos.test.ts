import assert from 'node:assert/strict';
import test from 'node:test';
import { calcularPlanillaRinde, completarDatosHistoricos, kilosConProductosIncluidos, resumirRindePorTurnos } from '../lib/planillas/planillas.ts';

test('trasladar sobrante entre turnos no altera la producción ni el rinde del día', () => {
  const calcular = (sobrante: number) => calcularPlanillaRinde({
    primera: { amasado: 1, masaOcupa: 0, masaQueda: 0, panRacion: 0, repartos: [50] },
    segunda: { amasado: 1, masaOcupa: 0, masaQueda: 0, panRacion: 0, repartos: [78] },
    panSobrante: sobrante,
  });
  const conSobrante = calcular(5);
  assert.equal(conSobrante.primera.kilos, 55);
  assert.equal(conSobrante.segunda.kilos, 73);
  assert.equal(conSobrante.total.kilos, 128);
  assert.equal(conSobrante.total.rinde, 64);
  assert.deepEqual(conSobrante.total, calcular(0).total);
  assert.equal(kilosConProductosIncluidos({ reparto: 50, pan_sobra: 5 }), 55);
  assert.equal(kilosConProductosIncluidos({ reparto: 78 }, 5), 73);
});

test('el cacho se suma por separado al total', () => {
  const planilla = calcularPlanillaRinde({
    primera: { amasado: 1, masaOcupa: 0, masaQueda: 0, panRacion: 0, repartos: [50] },
    segunda: { amasado: 1, masaOcupa: 0, masaQueda: 0, panRacion: 0, repartos: [78], cacho: 3 },
    panSobrante: 5,
  });
  assert.equal(planilla.total.kilos, 131);
  assert.equal(planilla.total.rinde, 65.5);
});

test('un sobrante real de cero no se reemplaza por el acumulado antiguo del día', () => {
  const actual = { pan_sobra: 0, amasado: 0 };
  const historico = { pan_sobra: 30, amasado: 7 };
  assert.deepEqual(completarDatosHistoricos(actual, historico), { pan_sobra: 0, amasado: 7 });
});

test('sin sacos ajustados no divide por cero', () => {
  assert.equal(resumirRindePorTurnos([{ kilos: 100, factor: 0 }]).rinde, 0);
});

test('suma factores por turno aunque ambos amasados tengan medio saco', () => {
  const planilla = calcularPlanillaRinde({
    primera: { amasado: 5.5, masaOcupa: 0, masaQueda: 0, panRacion: 0, repartos: [390] },
    segunda: { amasado: 6.5, masaOcupa: 0, masaQueda: 0, panRacion: 0, repartos: [455] },
    panSobrante: 0,
  });
  assert.equal(planilla.total.factorAmasado, 13);
  assert.equal(planilla.total.rinde, 65);
});
