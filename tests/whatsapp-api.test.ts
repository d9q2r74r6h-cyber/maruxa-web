import assert from 'node:assert/strict';
import test from 'node:test';
import { resolverPlantillaWhatsapp, resumirErrorWhatsapp } from '../lib/whatsapp-api.ts';

test('resume un error de plantilla de Meta sin exponer el detalle técnico', () => {
  const mensaje = resumirErrorWhatsapp(
    '{"error":{"message":"(#132001) Template name does not exist in the translation"}}'
  );

  assert.equal(
    mensaje,
    'La plantilla de aviso no está disponible o no está aprobada en Meta.'
  );
});

test('resume un error de permisos de WhatsApp', () => {
  assert.equal(
    resumirErrorWhatsapp('OAuthException: Invalid access token'),
    'WhatsApp rechazó la conexión. Revisa los permisos y el token del canal.'
  );
});

test('busca cada plantilla en la cuenta correspondiente al canal de envío', async () => {
  const anterior = {
    principal: process.env.WHATSAPP_PHONE_NUMBER_ID,
    pedidos: process.env.WHATSAPP_ORDERS_PHONE_NUMBER_ID,
    secundaria: process.env.WHATSAPP_SECONDARY_PHONE_NUMBER_ID,
    cuentaPrincipal: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID,
    cuentaPedidos: process.env.WHATSAPP_ORDERS_BUSINESS_ACCOUNT_ID,
    fetch: globalThis.fetch,
  };
  process.env.WHATSAPP_PHONE_NUMBER_ID = 'principal';
  process.env.WHATSAPP_ORDERS_PHONE_NUMBER_ID = 'pedidos';
  process.env.WHATSAPP_SECONDARY_PHONE_NUMBER_ID = 'pedidos';
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = 'cuenta-principal';
  process.env.WHATSAPP_ORDERS_BUSINESS_ACCOUNT_ID = 'cuenta-pedidos';
  const consultas: string[] = [];
  globalThis.fetch = async (url) => {
    const direccion = String(url);
    consultas.push(direccion);
    const idioma = direccion.includes('/cuenta-principal/') ? 'es_CL' : 'en_US';
    return new Response(JSON.stringify({ data: [{ name: 'aviso_nuevo_mensaje_admin', status: 'APPROVED', language: idioma }] }), { status: 200 });
  };

  try {
    const base = { accessToken: 'test', telefonoVisible: null, etiqueta: 'test', proveedor: 'meta' as const };
    const principal = await resolverPlantillaWhatsapp({ ...base, phoneNumberId: 'principal' }, 'aviso_nuevo_mensaje_admin', 'en_US');
    const pedidos = await resolverPlantillaWhatsapp({ ...base, phoneNumberId: 'pedidos' }, 'aviso_nuevo_mensaje_admin', 'es_CL');
    assert.equal(principal.idioma, 'es_CL');
    assert.equal(pedidos.idioma, 'en_US');
    assert.match(consultas[0], /\/cuenta-principal\/message_templates/);
    assert.match(consultas[1], /\/cuenta-pedidos\/message_templates/);
  } finally {
    globalThis.fetch = anterior.fetch;
    for (const [clave, valor] of Object.entries({
      WHATSAPP_PHONE_NUMBER_ID: anterior.principal,
      WHATSAPP_ORDERS_PHONE_NUMBER_ID: anterior.pedidos,
      WHATSAPP_SECONDARY_PHONE_NUMBER_ID: anterior.secundaria,
      WHATSAPP_BUSINESS_ACCOUNT_ID: anterior.cuentaPrincipal,
      WHATSAPP_ORDERS_BUSINESS_ACCOUNT_ID: anterior.cuentaPedidos,
    })) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  }
});
