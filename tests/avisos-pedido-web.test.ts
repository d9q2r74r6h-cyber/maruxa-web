import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { distribuirAvisosPedidoWeb, parametrosAvisoPedidoWeb, type RegistroAvisoWeb } from '../lib/avisos-pedido-web.ts';

const pedido = { id: 59, cliente: 'Cliente', telefono: '56912345678', productos: [{ nombre: 'TORTA PANQUEQUE NARANJA', tamano: '20 personas', cantidad: 1 }], total: 23989, fecha_retiro: '2026-12-24', hora_retiro: '13:30' };

test('la plantilla incluye la presentación y el retiro elegido por el cliente', () => {
  const valores = parametrosAvisoPedidoWeb(pedido, 'Pastelero');
  assert.equal(valores.length, 9);
  assert.match(valores[6], /TORTA PANQUEQUE NARANJA · PARA 20 PERSONAS/);
  assert.match(valores[8], /2026-12-24 a las 13:30/);
});

test('envía a los trabajadores seleccionados y registra cada resultado', async () => {
  const eventos: RegistroAvisoWeb[] = [];
  const enviados: string[] = [];
  const resultado = await distribuirAvisosPedidoWeb({
    pedido,
    funcionarios: [
      { id: 'a', nombre_completo: 'Pastelero', telefono: '+56 9 1234 5678', recibe_avisos_pedidos_whatsapp: true },
      { id: 'b', nombre_completo: 'Pastelera', telefono: '+56 9 8765 4321', recibe_avisos_pedidos_whatsapp: true },
      { id: 'c', nombre_completo: 'No seleccionado', telefono: '56911111111', recibe_avisos_pedidos_whatsapp: false },
    ],
    enviar: async (telefono, parametros) => {
      enviados.push(telefono);
      assert.match(parametros[6], /20 PERSONAS/);
      if (enviados.length === 1) return { messageId: 'wamid.1' };
      throw new Error('falló la conexión');
    },
    registrar: async (evento) => { eventos.push(evento); },
  });
  assert.deepEqual(enviados, ['56912345678', '56987654321']);
  assert.deepEqual(eventos.map((evento) => evento.estado).sort(), ['aceptado', 'desconocido']);
  assert.equal(resultado.enviados, 1);
  assert.match(resultado.errores[0], /No se pudo confirmar/);
});

test('no declara entrega al recibir solo aceptación y advierte si falta el identificador', async () => {
  const eventos: RegistroAvisoWeb[] = [];
  const resultado = await distribuirAvisosPedidoWeb({ pedido, funcionarios: [{ id: 'a', nombre_completo: 'Pastelero', telefono: '56912345678', recibe_avisos_pedidos_whatsapp: true }], enviar: async () => ({}), registrar: async (evento) => { eventos.push(evento); } });
  assert.equal(eventos[0].estado, 'aceptado');
  assert.match(resultado.errores[0], /identificador/);
});

test('registra el problema cuando no hay destinatarios o no tienen teléfono', async () => {
  const eventos: RegistroAvisoWeb[] = [];
  const sinDestinatarios = await distribuirAvisosPedidoWeb({ pedido, funcionarios: [], enviar: async () => { throw new Error('no debería enviar'); }, registrar: async (evento) => { eventos.push(evento); } });
  assert.equal(sinDestinatarios.enviados, 0);
  assert.equal(eventos[0].estado, 'error');
  const sinTelefono = await distribuirAvisosPedidoWeb({ pedido, funcionarios: [{ id: 'a', nombre_completo: 'Pastelero', recibe_avisos_pedidos_whatsapp: true }], enviar: async () => { throw new Error('no debería enviar'); }, registrar: async (evento) => { eventos.push(evento); } });
  assert.match(sinTelefono.errores[0], /teléfono/);
});
