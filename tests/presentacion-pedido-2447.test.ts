import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { detallePlantilla2447, detalleProductos2447, nombreProducto2447, presentacionTorta2447 } from '../lib/presentacion-pedido-2447.ts';

test('recupera la presentación de cada código del catálogo de WhatsApp', () => {
  for (const personas of [10, 15, 20, 25]) {
    const producto = { nombre: 'TORTA PANQUEQUE NARANJA', cantidad: 1, codigo: `PRO-TOR-006-${personas}p` };
    assert.equal(detalleProductos2447([producto]), `1 x TORTA PANQUEQUE NARANJA · PARA ${personas} PERSONAS`);
  }
});

test('usa tamaño estructurado y evita duplicar el tamaño ya incluido en el nombre', () => {
  assert.equal(nombreProducto2447({ nombre: 'TORTA NARANJA 15 personas', tamano: '15 personas' }), 'TORTA NARANJA · PARA 15 PERSONAS');
  assert.equal(nombreProducto2447({ nombre: 'TORTA NARANJA', tamano: '20 personas' }), 'TORTA NARANJA · PARA 20 PERSONAS');
});

test('el pedido web 59 incluye el tamaño guardado en un campo separado', () => {
  assert.equal(detallePlantilla2447([{ nombre: 'TORTA PANQUEQUE NARANJA', tamano: '20 personas', cantidad: 1 }]), '1 x TORTA PANQUEQUE NARANJA · PARA 20 PERSONAS');
});

test('avisa cuando falta el tamaño o las fuentes se contradicen', () => {
  assert.match(nombreProducto2447({ nombre: 'TORTA NARANJA', codigo: 'PRO-TOR-006' }), /TAMAÑO POR CONFIRMAR/);
  assert.match(nombreProducto2447({ nombre: 'TORTA NARANJA 15 personas', codigo: 'PRO-TOR-006-10p' }), /TAMAÑO POR CONFIRMAR/);
  assert.equal(presentacionTorta2447({ nombre: 'TORTA NARANJA', tamano: 'Grande' }).pendiente, true);
});

test('conserva la presentación de otros productos sin inventar personas', () => {
  assert.equal(nombreProducto2447({ nombre: 'Kuchen', tamano: 'Grande' }), 'Kuchen · Grande');
  assert.equal(nombreProducto2447({ nombre: 'Pan' }), 'Pan');
});

test('avisa si el detalle supera el límite de la plantilla', () => {
  const detalle = detallePlantilla2447(Array.from({ length: 30 }, () => ({ nombre: 'TORTA PANQUEQUE NARANJA', cantidad: 1, codigo: 'PRO-TOR-006-15p' })));
  assert.ok(detalle.length <= 700);
  assert.match(detalle, /^ATENCIÓN: DETALLE INCOMPLETO/);
});

test('el detalle para WhatsApp no contiene saltos ni tabulaciones', () => {
  const detalle = detallePlantilla2447([{ nombre: 'TORTA\nNARANJA', tamano: '20 personas', cantidad: 1 }]);
  assert.equal(detalle, '1 x TORTA NARANJA · PARA 20 PERSONAS');
});
