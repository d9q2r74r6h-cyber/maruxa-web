import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esCanalRetiro2447, esPedidoRetiro2447 } from '../lib/canal-retiro.ts';

test('el enlace automático se limita al número 2447', () => {
  assert.equal(esCanalRetiro2447({ display_phone_number: '+56 9 8623 2447' }), true);
  assert.equal(esCanalRetiro2447({ display_phone_number: '+56 9 6678 5041', phone_number_id: 'principal' }, 'principal'), false);
  assert.equal(esCanalRetiro2447({ phone_number_id: 'principal' }, 'principal'), true);
  assert.equal(esCanalRetiro2447({ phone_number_id: 'secundario' }, 'principal'), false);
  assert.equal(esCanalRetiro2447({}, 'principal'), false);
  assert.equal(esCanalRetiro2447({ phone_number_id: 'principal' }, 'principal', '56966785041'), false);
});

test('el enlace manual usa el canal del mensaje correspondiente', () => {
  const pedido = { whatsapp_message_id: 'pedido', whatsapp_payload: { entry: [{ changes: [
    { value: { metadata: { display_phone_number: '+56 9 8623 2447' }, messages: [{ id: 'otro' }] } },
    { value: { metadata: { display_phone_number: '+56 9 6678 5041' }, messages: [{ id: 'pedido' }] } },
  ] }] } };
  assert.equal(esPedidoRetiro2447(pedido), false);
  assert.equal(esPedidoRetiro2447({ ...pedido, whatsapp_message_id: 'otro' }), true);
  assert.equal(esPedidoRetiro2447({ whatsapp_payload: null }), false);
});
