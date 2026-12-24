export type ProductoAviso2447 = {
  nombre?: string | null;
  cantidad?: number | null;
  tamano?: string | null;
  codigo?: string | null;
};

function personasEn(valor: string | null | undefined, soloNumero = false): number | null {
  const texto = String(valor || '').trim();
  const coincidencia = texto.match(/(?:^|[\s-])(\d{1,3})\s*(?:personas?|pers\.?|porciones?|pax|p)(?=$|[\s).,-])/i)
    || (soloNumero ? texto.match(/^(\d{1,3})$/) : null);
  const personas = coincidencia ? Number(coincidencia[1]) : 0;
  return personas > 0 && personas <= 300 ? personas : null;
}

export function presentacionTorta2447(producto: ProductoAviso2447) {
  const nombre = String(producto.nombre || '').trim();
  const esTorta = /\btortas?\b/i.test(nombre) || /^PRO-TOR-/i.test(String(producto.codigo || '').trim());
  if (!esTorta) return { esTorta: false, personas: null, pendiente: false };
  const candidatas = [personasEn(producto.tamano, true), personasEn(producto.codigo), personasEn(nombre)].filter((valor): valor is number => valor !== null);
  const diferentes = [...new Set(candidatas)];
  return { esTorta: true, personas: diferentes.length === 1 ? diferentes[0] : null, pendiente: diferentes.length !== 1 };
}

export function nombreProducto2447(producto: ProductoAviso2447) {
  const nombre = String(producto.nombre || '').trim() || 'Producto sin nombre';
  const presentacion = presentacionTorta2447(producto);
  if (presentacion.esTorta && presentacion.personas) {
    const sinSufijo = nombre.replace(/\s*[-–(]?\s*\d{1,3}\s*(?:personas?|pers\.?|porciones?|pax|p)\)?\s*$/i, '').trim();
    return `${sinSufijo || nombre} · PARA ${presentacion.personas} PERSONAS`;
  }
  if (presentacion.esTorta) return `${nombre} · TAMAÑO POR CONFIRMAR (NO PREPARAR SIN CONFIRMAR)`;
  const tamano = String(producto.tamano || '').trim();
  return tamano && !nombre.toLocaleLowerCase('es-CL').includes(tamano.toLocaleLowerCase('es-CL')) ? `${nombre} · ${tamano}` : nombre;
}

export function detalleProductos2447(productos: ProductoAviso2447[]) {
  return productos.map((producto) => `${producto.cantidad ?? 0} x ${nombreProducto2447(producto)}`).join(', ') || 'Sin productos detallados';
}

export function detallePlantilla2447(productos: ProductoAviso2447[], limite = 700) {
  const detalle = detalleProductos2447(productos).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (detalle.length <= limite) return detalle;
  const aviso = 'ATENCIÓN: DETALLE INCOMPLETO. REVISAR PEDIDO ANTES DE PREPARAR. ';
  return `${aviso}${detalle.slice(0, Math.max(0, limite - aviso.length))}`;
}
