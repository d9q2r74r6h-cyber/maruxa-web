import assert from 'node:assert/strict';
import test from 'node:test';
import { mostrarAvisoHorarioFiestas } from '../lib/aviso-horario-fiestas.ts';

test('el aviso aparece en diciembre y se retira al comenzar enero en Santiago', () => {
  assert.equal(mostrarAvisoHorarioFiestas(new Date('2026-12-22T15:00:00Z')), true);
  assert.equal(mostrarAvisoHorarioFiestas(new Date('2027-01-01T02:59:00Z')), true);
  assert.equal(mostrarAvisoHorarioFiestas(new Date('2027-01-01T03:00:00Z')), false);
  assert.equal(mostrarAvisoHorarioFiestas(new Date('2026-11-30T15:00:00Z')), false);
});
