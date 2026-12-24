import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { resumirAvisosPedido } from '../lib/estado-avisos-pedido.ts';

test('un aviso aceptado no se presenta como entregado', () => {
  assert.deepEqual(resumirAvisosPedido([{ id: '1', estado: 'aceptado', payload: { origen: 'aviso_pedido', funcionario_id: 'a' } }]), { total: 1, entregados: 0, pendientes: 1, fallidos: 0, manuales: 0 });
});

test('un reenvío entregado sustituye un intento anterior fallido del mismo destinatario', () => {
  assert.deepEqual(resumirAvisosPedido([
    { id: '2', created_at: '2026-12-23T14:00:00Z', estado: 'read', payload: { origen: 'reenvio_aviso_pedido', funcionario_id: 'a' } },
    { id: '1', created_at: '2026-12-23T13:00:00Z', estado: 'failed', payload: { origen: 'aviso_pedido', funcionario_id: 'a' } },
    { id: '3', created_at: '2026-12-23T13:00:00Z', estado: 'error', payload: { origen: 'aviso_pedido_web', funcionario_id: 'b' } },
    { id: '4', estado: 'read', payload: { origen: 'aviso_administrador', funcionario_id: 'c' } },
  ]), { total: 2, entregados: 1, pendientes: 0, fallidos: 1, manuales: 1 });
});
