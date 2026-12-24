import assert from 'node:assert/strict';
import test from 'node:test';
import { ejecutarReapertura, type OperacionesReapertura } from '../lib/reabrir-caja.ts';

function escenario(cambios: Partial<OperacionesReapertura> = {}) {
  const llamadas: Array<[string, ...unknown[]]> = [];
  const operaciones: OperacionesReapertura = {
    usuario: async () => ({ id: 'admin' }),
    perfil: async () => ({ empresa_id: 'empresa-1', funcionario_id: null, rol: 'administrador', activo: true }),
    reabrir: async (empresa, fecha) => { llamadas.push(['reabrir', empresa, fecha]); return { id: 'caja-1', fecha, estado: 'borrador', cerrado_en: null }; },
    auditar: async (usuario, perfil, caja) => { llamadas.push(['auditar', usuario, perfil.empresa_id, caja.id]); return true; },
    ...cambios,
  };
  return { operaciones, llamadas };
}

test('un administrador reabre la fecha en su empresa y registra auditoría', async () => {
  const { operaciones, llamadas } = escenario();
  const resultado = await ejecutarReapertura('2026-12-22', operaciones);
  assert.equal(resultado.ok, true);
  assert.deepEqual(llamadas, [['reabrir', 'empresa-1', '2026-12-22'], ['auditar', 'admin', 'empresa-1', 'caja-1']]);
  if (resultado.ok) assert.equal(resultado.caja.estado, 'borrador');
});

test('rechaza usuarios sin sesión o sin rol de administrador antes de modificar la caja', async () => {
  for (const cambios of [
    { usuario: async () => null },
    { perfil: async () => ({ empresa_id: 'empresa-1', funcionario_id: null, rol: 'operador', activo: true }) },
    { perfil: async () => ({ empresa_id: 'empresa-1', funcionario_id: null, rol: 'administrador', activo: false }) },
  ]) {
    const { operaciones, llamadas } = escenario(cambios);
    const resultado = await ejecutarReapertura('2026-12-22', operaciones);
    assert.equal(resultado.ok, false);
    assert.deepEqual(llamadas, []);
  }
});

test('rechaza fechas inválidas y no registra auditoría si la caja no estaba cerrada', async () => {
  const escenarioFecha = escenario();
  assert.equal((await ejecutarReapertura('2026-02-30', escenarioFecha.operaciones)).ok, false);
  assert.deepEqual(escenarioFecha.llamadas, []);
  const escenarioCaja = escenario({ reabrir: async () => null });
  const resultado = await ejecutarReapertura('2026-12-22', escenarioCaja.operaciones);
  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.equal(resultado.status, 409);
  assert.deepEqual(escenarioCaja.llamadas, []);
});

test('informa si la reapertura fue guardada pero falló la auditoría', async () => {
  const { operaciones } = escenario({ auditar: async () => { throw new Error('sin conexión'); } });
  const resultado = await ejecutarReapertura('2026-12-22', operaciones);
  assert.equal(resultado.ok, true);
  if (resultado.ok) assert.equal(resultado.auditoriaGuardada, false);
});
