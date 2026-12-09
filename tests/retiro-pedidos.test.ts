import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { describirRetiro, retiroCoincideConRecepcion, retiroPendienteWhatsApp, validarDatosRetiroCliente } from '../lib/retiro-pedidos.ts';
import { crearEnlaceRetiro, hashEnlaceRetiro, urlEnlaceRetiro } from '../lib/enlace-retiro.ts';

test('un carrito de WhatsApp no inventa fecha ni hora de retiro', () => {
  assert.deepEqual(retiroPendienteWhatsApp(), { fecha_retiro: null, hora_retiro: null });
  assert.equal(describirRetiro(null, null), 'Fecha y hora por confirmar');
});

test('se muestran claramente fechas y horas pendientes', () => {
  assert.equal(describirRetiro('2026-12-10', null), '2026-12-10 (hora por confirmar)');
  assert.equal(describirRetiro(null, '14:30:00'), 'Fecha por confirmar, a las 14:30');
  assert.equal(describirRetiro('2026-12-10', '14:30:00'), '2026-12-10 a las 14:30');
});

test('advierte sobre fechas antiguas que coinciden con recepción en hora chilena', () => {
  const pedido = { origen: 'whatsapp_carrito', fecha_retiro: '2026-12-09', hora_retiro: '10:15:00', created_at: '2026-12-09T13:15:25Z' };
  assert.equal(retiroCoincideConRecepcion(pedido), true);
  assert.equal(retiroCoincideConRecepcion({ ...pedido, hora_retiro: '11:00' }), false);
  assert.equal(retiroCoincideConRecepcion({ ...pedido, origen: 'web' }), false);
  assert.equal(retiroCoincideConRecepcion({ ...pedido, fecha_retiro: null }), false);
});

test('el enlace es aleatorio, se guarda como hash y expira a los 30 días', () => {
  const primero = crearEnlaceRetiro(new Date('2026-12-09T12:00:00Z'));
  const segundo = crearEnlaceRetiro(new Date('2026-12-09T12:00:00Z'));
  assert.notEqual(primero.token, segundo.token);
  assert.equal(primero.hash, hashEnlaceRetiro(primero.token));
  assert.notEqual(primero.hash, primero.token);
  assert.equal(primero.expira, '2027-01-08T12:00:00.000Z');
  assert.equal(hashEnlaceRetiro('token-inválido'), '');
  assert.equal(urlEnlaceRetiro(primero.token), `https://www.panaderiamaruxa.cl/completar-pedido#${primero.token}`);
});

test('valida el nombre, domingo y anticipación antes de guardar', () => {
  const ahora = new Date('2026-12-09T12:00:00Z');
  assert.deepEqual(validarDatosRetiroCliente('  Ana   Pérez ', '2026-12-10', '10:00', true, ahora), {
    cliente: 'Ana Pérez', fecha_retiro: '2026-12-10', hora_retiro: '10:00',
  });
  assert.throws(() => validarDatosRetiroCliente(' ', '2026-12-10', '10:00', true, ahora), /nombre/i);
  assert.throws(() => validarDatosRetiroCliente('Ana', '2026-12-09', '18:00', true, ahora), /24 horas/i);
  assert.throws(() => validarDatosRetiroCliente('Ana', '2026-12-13', '10:00', true, ahora), /domingo/i);
  assert.throws(() => validarDatosRetiroCliente('Ana', '2026-02-30', '10:00', false, ahora), /inválida/i);
});
