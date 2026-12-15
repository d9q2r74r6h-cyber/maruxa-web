'use client';

import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { supabase } from '@/lib/supabase';
import { obtenerEmpresaActual } from '@/lib/empresa';
import { separarUnidadesCaja } from '@/lib/nombre-producto-publico';
import { costoUnitarioPorPresentacion, precioVentaDesdeMargen, totalLineaCompra } from '@/lib/precios-compra';
import {
  porcentajeVariacionCosto,
  UMBRAL_ALERTA_VARIACION_COSTO,
  variacionCostoEsAnormal,
} from '@/lib/variacion-costos';
import { Save, Trash2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import type { CargaFactura } from '@/components/ImportarFactura';
const ImportarFactura = dynamic(() => import('@/components/ImportarFactura'), { ssr: false });

type Producto = {
  id: number;
  codigo: string | null;
  nombre: string;
  tipo_producto: string;
  familia_id: string | null;
  unidad_base: string | null;
  undxcaja?: number | null;
  contenido_por_unidad?: number | null;
  unidad_contenido?: string | null;
  stock_actual: number | null;
  costo_unitario: number | null;
  precio: number | null;
  proveedor_id?: string | null;
  proveedor?: {
    id: string;
    razon_social: string;
    nombre_fantasia: string | null;
    precio_iva_incluido: boolean | null;
  } | null;
  controla_stock: boolean | null;
  usar_configuracion_familia?: boolean | null;
  margen_personalizado?: number | null;
  tipo_margen_personalizado?: 'markup' | 'margen_comercial' | null;
};

type UltimaCompraProducto = {
  id?: string;
  producto_id: number;
  fecha: string;
  precio: number;
  costo_anterior?: number;
  precio_venta: number | null;
  margen_porcentaje: number | null;
  origen?:
    | 'historial'
    | 'ficha_actual'
    | 'ficha_anterior'
    | 'costo_anterior';
};

type ProveedorCompra = {
  id: string;
  razon_social: string;
  nombre_fantasia: string | null;
  precio_iva_incluido: boolean;
};

type CompraReciente = {
  id: string;
  proveedor: string | null;
  numero_factura: string | null;
  fecha: string;
  tipo_documento: string | null;
  fecha_vencimiento: string | null;
  condicion_pago: string | null;
  total: number | null;
};

type FamiliaProducto = {
  id: string;
  nombre: string;
  activo: boolean;
  mostrar_catalogo: boolean | null;
  tipo_margen: 'markup' | 'margen_comercial';
  margen_porcentaje: number;
  redondeo_precio: number;
};

type ItemCompra = {
  producto_id: string;
  busqueda_producto: string;
  undxcaja?: string;
  cantidad: string;
  costo_unitario: string;
  costo_total: string;
  margen_porcentaje: string;
  tipo_margen: 'markup' | 'margen_comercial';
  precio_venta: string;
  precio_listado: boolean;
  texto_listado_1: string;
  texto_listado_2: string;
  nuevo_producto?: boolean;
  familia_id_nueva?: string;
  tipo_producto_nuevo?: TipoProductoCompra;
  es_materia_prima_nueva?: boolean;
  unidad_base_nueva?: string;
  unidad_base_catalogo?: string;
  contenido_por_unidad_nuevo?: string;
  unidad_contenido_nueva?: string;
  contenido_por_unidad_catalogo?: string;
  unidad_contenido_catalogo?: string;
  codigo_proveedor?: string;
  unidad_compra?: UnidadCompra;
};

type BorradorCompra = {
  version: 1;
  guardado_en: string;
  proveedor_id: string;
  proveedor_texto: string;
  fecha_factura: string;
  numero_factura: string;
  tipo_documento: string;
  fecha_vencimiento: string;
  condicion_pago: string;
  orden_compra: string;
  referencia_documento: string;
  observaciones_factura: string;
  descuento_factura: string;
  valor_despacho_factura: string;
  impuesto_adicional_factura: string;
  precio_iva_incluido: boolean;
  items: ItemCompra[];
};

type CampoFocoItem = 'producto' | 'costo' | 'margen' | 'precio';

type TipoProductoCompra = 'producto' | 'ingrediente' | 'envase';
type UnidadCompra = 'unidad' | 'caja';

type ProductoEdicion = {
  codigo: string;
  nombre: string;
  tipo_producto: TipoProductoCompra;
  familia_id: string;
  unidad_base: string;
  undxcaja: string;
  contenido_por_unidad: string;
  unidad_contenido: string;
  costo_unitario: string;
  stock_actual: string;
  controla_stock: boolean;
};

type ItemCompraConsolidado = {
  producto_id: string;
  cantidad: number;
  costo_unitario: number;
};

type VariacionCosto = {
  producto_id: number;
  nombre: string;
  unidad_base: string | null;
  costo_anterior: number;
  costo_compra: number;
  costo_nuevo: number;
  variacion_porcentaje: number;
  cantidad: number;
  stock_anterior: number;
  stock_nuevo: number;
};

type RecetaAfectada = {
  receta_id: string;
  receta_nombre: string;
  producto_nombre: string;
  ingredientes_afectados: string[];
  costo_kg_anterior: number;
  costo_kg_nuevo: number;
  costo_unidad_anterior: number;
  costo_unidad_nuevo: number;
  precio_sugerido_anterior: number;
  precio_sugerido_nuevo: number;
  variacion_porcentaje: number;
};

function itemCompraVacio(): ItemCompra {
  return {
    producto_id: '',
    busqueda_producto: '',
    cantidad: '1',
    costo_unitario: '',
    costo_total: '',
    margen_porcentaje: '',
    tipo_margen: 'markup',
    precio_venta: '',
    precio_listado: true,
    texto_listado_1: '',
    texto_listado_2: '',
    unidad_compra: 'unidad',
  };
}

function claveBorradorCompra(empresaId: string) {
  return `maruxa:borrador-compra:v1:${empresaId}`;
}

function numero(valor: string | number | null | undefined) {
  return Number(String(valor ?? 0).replace(',', '.')) || 0;
}

function dinero(valor: number) {
  return `$${Math.round(Number(valor || 0)).toLocaleString('es-CL')}`;
}

function entradaPeso(valor: string | number | null | undefined) {
  const monto = numero(valor);
  return monto ? dinero(monto) : '';
}

function valorPesoEntrada(valor: string) {
  return valor.replace(/\D/g, '');
}

function entradaPorcentaje(valor: string | number | null | undefined) {
  const porcentaje = numero(valor);
  return porcentaje
    ? `${porcentaje.toLocaleString('es-CL', { maximumFractionDigits: 2 })}%`
    : '';
}

function valorPorcentajeEntrada(valor: string) {
  return valor.replace(/[^0-9,.]/g, '').replace(',', '.');
}

function entero(valor: number) {
  return Math.round(Number(valor || 0));
}

function totalBaseItem(item: ItemCompra) {
  return totalLineaCompra(numero(item.cantidad), numero(item.costo_unitario), numero(item.costo_total));
}

function totalFinalItem(item: ItemCompra) {
  return totalBaseItem(item);
}

function unidadesPorCompra(item: ItemCompra) {
  return item.unidad_compra === 'caja'
    ? Math.max(1, entero(numero(item.undxcaja)))
    : 1;
}

function cantidadInventario(item: ItemCompra) {
  return numero(item.cantidad) * unidadesPorCompra(item);
}

function costoUnitarioCompra(item: ItemCompra) {
  const cantidad = numero(item.cantidad);
  return cantidad > 0 ? entero(totalFinalItem(item) / cantidad) : 0;
}

function costoUnitarioEfectivo(item: ItemCompra) {
  return costoUnitarioPorPresentacion(
    totalFinalItem(item), numero(item.cantidad), unidadesPorCompra(item)
  );
}

function desgloseIva(valor: number, iva: number, ivaIncluido: boolean) {
  if (valor <= 0) return { neto: 0, iva: 0, total: 0 };

  if (ivaIncluido) {
    const neto = valor / (1 + iva / 100);
    return { neto, iva: valor - neto, total: valor };
  }

  const montoIva = valor * (iva / 100);
  return { neto: valor, iva: montoIva, total: valor + montoIva };
}

function normalizarTexto(texto: string) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function etiquetaDocumentoCompra(tipo: string | null | undefined) {
  const etiquetas: Record<string, string> = {
    factura: 'Factura',
    factura_exenta: 'Factura exenta',
    nota_credito: 'Nota de crédito',
    guia_despacho: 'Guía de despacho',
    otro: 'Otro documento',
  };

  return etiquetas[tipo || 'factura'] || 'Documento';
}

function crearSlug(texto: string) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function normalizarCodigo(texto: string | null | undefined) {
  return String(texto || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Ñ/g, 'N')
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 3);
}

function calcularPrecioSugerido(costoUnidad: number, producto: any) {
  const familiaRelacion = producto?.familias_productos;
  const familia = Array.isArray(familiaRelacion)
    ? familiaRelacion[0]
    : familiaRelacion;
  const usaFamilia = producto?.usar_configuracion_familia ?? true;
  const margen = usaFamilia
    ? numero(familia?.margen_porcentaje)
    : numero(producto?.margen_personalizado);
  const tipoMargen = usaFamilia
    ? familia?.tipo_margen || 'markup'
    : producto?.tipo_margen_personalizado || 'markup';
  const redondeoFamilia = numero(familia?.redondeo_precio);
  const redondeoPersonalizado = numero(producto?.redondeo_personalizado);
  const redondeo = usaFamilia
    ? redondeoFamilia
    : redondeoPersonalizado || redondeoFamilia;

  let precio =
    tipoMargen === 'margen_comercial' && margen < 100
      ? costoUnidad / (1 - margen / 100)
      : costoUnidad * (1 + margen / 100);

  if (redondeo > 0) {
    precio = Math.ceil(precio / redondeo) * redondeo;
  }

  return precio;
}

export default function AdminComprasPage() {
  const [empresaId, setEmpresaId] = useState('');
  const [productos, setProductos] = useState<Producto[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorCompra[]>([]);
  const [comprasRecientes, setComprasRecientes] = useState<CompraReciente[]>([]);
  const [proveedorId, setProveedorId] = useState('');
  const [proveedorTexto, setProveedorTexto] = useState('');
  const [fechaFactura, setFechaFactura] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [numeroFactura, setNumeroFactura] = useState('');
  const [tipoDocumento, setTipoDocumento] = useState('factura');
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [condicionPago, setCondicionPago] = useState('contado');
  const [ordenCompra, setOrdenCompra] = useState('');
  const [referenciaDocumento, setReferenciaDocumento] = useState('');
  const [observacionesFactura, setObservacionesFactura] = useState('');
  const [descuentoFactura, setDescuentoFactura] = useState('');
  const [valorDespachoFactura, setValorDespachoFactura] = useState('');
  const [impuestoAdicionalFactura, setImpuestoAdicionalFactura] = useState('');
  const [precioIvaIncluido, setPrecioIvaIncluido] = useState(false);
  const [ivaPorcentaje, setIvaPorcentaje] = useState(19);
  const [mostrarProveedores, setMostrarProveedores] = useState(false);
  const [buscandoProveedores, setBuscandoProveedores] = useState(false);
  const [familias, setFamilias] = useState<FamiliaProducto[]>([]);
  const [guardandoFamiliaId, setGuardandoFamiliaId] = useState<number | null>(null);
  const [mensajeFamilia, setMensajeFamilia] = useState<Record<number, string>>({});
  const guardadoFamiliaEnCurso = useRef(false);
  const [items, setItems] = useState<ItemCompra[]>([]);
  const [focoPendiente, setFocoPendiente] = useState<{
    index: number;
    campo: CampoFocoItem;
  } | null>(null);
  const [indiceBusquedaActivo, setIndiceBusquedaActivo] = useState<
    number | null
  >(null);
  const inputsProducto = useRef<Record<number, HTMLInputElement | null>>({});
  const inputsCosto = useRef<Record<number, HTMLInputElement | null>>({});
  const inputsMargen = useRef<Record<number, HTMLInputElement | null>>({});
  const inputsPrecio = useRef<Record<number, HTMLInputElement | null>>({});
  const botonAgregarProducto = useRef<HTMLButtonElement | null>(null);
  const [resultadosBusqueda, setResultadosBusqueda] = useState<Record<number, Producto[]>>({});
  const [ultimasCompras, setUltimasCompras] = useState<Record<number, UltimaCompraProducto[]>>({});
  const [mostrarCrearProducto, setMostrarCrearProducto] = useState(false);
  const [indiceItemCreacion, setIndiceItemCreacion] = useState<number | null>(null);
  const [nuevoProducto, setNuevoProducto] = useState({
    codigo: '',
    nombre: '',
    tipo_producto: 'producto' as TipoProductoCompra,
    familia_id: '',
    unidad_base: 'KG',
    undxcaja: '',
    contenido_por_unidad: '',
    unidad_contenido: 'GR',
    costo_unitario: '',
    stock_actual: '',
    controla_stock: true,
  });
  const [coincidenciasNuevoProducto, setCoincidenciasNuevoProducto] = useState<Producto[]>([]);
  const [buscandoNuevoProducto, setBuscandoNuevoProducto] = useState(false);
  const [productoEditandoId, setProductoEditandoId] = useState<number | null>(null);
  const [productoEditando, setProductoEditando] = useState<ProductoEdicion>({
    codigo: '',
    nombre: '',
    tipo_producto: 'ingrediente',
    familia_id: '',
    unidad_base: 'KG',
    undxcaja: '',
    contenido_por_unidad: '',
    unidad_contenido: 'GR',
    costo_unitario: '',
    stock_actual: '',
    controla_stock: true,
  });
  const [guardandoProductoEditado, setGuardandoProductoEditado] = useState(false);
  const [fichaEditandoId, setFichaEditandoId] = useState<number | null>(null);
  const [fichaEditando, setFichaEditando] = useState({
    fecha: '',
    nombre: '',
    undxcaja: '',
    familiaId: '',
    costo: '',
    margen: '',
    precioVenta: '',
  });
  const [guardandoFicha, setGuardandoFicha] = useState(false);
  const [historialEditandoId, setHistorialEditandoId] = useState<string | null>(null);
  const [historialEditando, setHistorialEditando] = useState({
    fecha: '',
    nombre: '',
    undxcaja: '',
    familiaId: '',
    costo: '',
    margen: '',
    precioVenta: '',
  });
  const [guardandoHistorial, setGuardandoHistorial] = useState(false);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [borradorInicializado, setBorradorInicializado] = useState(false);
  const [borradorDisponible, setBorradorDisponible] = useState<BorradorCompra | null>(null);
  const [mensajeBorrador, setMensajeBorrador] = useState('');
  const [productoDesdeInforme, setProductoDesdeInforme] = useState(false);
  const productoEnlaceAplicado = useRef(false);
  const [variacionesCompra, setVariacionesCompra] = useState<VariacionCosto[]>([]);
  const [mostrarVariaciones, setMostrarVariaciones] = useState(false);
  const [recetasAfectadas, setRecetasAfectadas] = useState<RecetaAfectada[]>([]);
  const [cargandoRecetasAfectadas, setCargandoRecetasAfectadas] = useState(false);
  const variacionesAnormalesCompra = useMemo(
    () =>
      variacionesCompra.filter((item) =>
        variacionCostoEsAnormal(item.costo_anterior, item.costo_nuevo)
      ),
    [variacionesCompra]
  );

  const resumenFactura = useMemo(() => {
    const productos = items.reduce(
      (acumulado, item) => {
        const desglose = desgloseIva(
          totalFinalItem(item),
          ivaPorcentaje,
          precioIvaIncluido
        );
        return {
          neto: acumulado.neto + desglose.neto,
          iva: acumulado.iva + desglose.iva,
        };
      },
      { neto: 0, iva: 0 }
    );
    const descuento = numero(descuentoFactura);
    const despacho = numero(valorDespachoFactura);
    const impuestoAdicional = numero(impuestoAdicionalFactura);
    const baseAfecta = Math.max(0, productos.neto - descuento + despacho + impuestoAdicional);
    const tasaIva = tipoDocumento === 'factura_exenta' ? 0 : ivaPorcentaje;
    const iva = baseAfecta * (tasaIva / 100);

    return {
      netoProductos: productos.neto,
      descuento,
      despacho,
      impuestoAdicional,
      baseAfecta,
      iva,
      total: baseAfecta + iva,
    };
  }, [
    descuentoFactura,
    impuestoAdicionalFactura,
    items,
    ivaPorcentaje,
    precioIvaIncluido,
    tipoDocumento,
    valorDespachoFactura,
  ]);
  const totalCompra = resumenFactura.total;

  const familiaNuevoProducto = familias.find(
    (familia) => familia.id === nuevoProducto.familia_id
  );
  const prefijoTipoProducto: Record<TipoProductoCompra, string> = {
    producto: 'PRO',
    ingrediente: 'ING',
    envase: 'ENV',
  };
  const baseCodigoNuevoProducto =
    familiaNuevoProducto?.nombre || nuevoProducto.nombre || 'GEN';
  const prefijoCodigoNuevoProducto = `${
    prefijoTipoProducto[nuevoProducto.tipo_producto]
  }-${normalizarCodigo(baseCodigoNuevoProducto) || 'GEN'}`;
  const codigoSugeridoNuevoProducto = useMemo(() => {
    if (nuevoProducto.codigo.trim()) {
      return nuevoProducto.codigo.trim().toUpperCase();
    }

    const usados = new Set(
      productos
        .map((producto) => String(producto.codigo || '').toUpperCase())
        .filter((codigo) => codigo.startsWith(`${prefijoCodigoNuevoProducto}-`))
    );
    let correlativo = usados.size + 1;
    let codigo = `${prefijoCodigoNuevoProducto}-${String(correlativo).padStart(3, '0')}`;

    while (usados.has(codigo)) {
      correlativo += 1;
      codigo = `${prefijoCodigoNuevoProducto}-${String(correlativo).padStart(3, '0')}`;
    }

    return codigo;
  }, [nuevoProducto.codigo, prefijoCodigoNuevoProducto, productos]);

  function formatearFecha(valor: string) {
    if (!valor) return '-';

    return new Date(valor).toLocaleDateString('es-CL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  async function cargarProductos(mostrarCarga = true) {
    if (mostrarCarga) setLoading(true);

    const empresa = await obtenerEmpresaActual();

    if (!empresa) {
      alert('No se pudo identificar la empresa.');
      if (mostrarCarga) setLoading(false);
      return;
    }

    setEmpresaId(empresa.id);
    setIvaPorcentaje(numero(empresa.iva_porcentaje ?? 19) || 19);

    const [{ data, error }, { data: familiasData }, { data: comprasData, error: errorCompras }] = await Promise.all([
      supabase
      .from('productos')
      .select(`
        id,
        codigo,
        nombre,
        tipo_producto,
        familia_id,
        unidad_base,
        undxcaja,
        contenido_por_unidad,
        unidad_contenido,
        stock_actual,
        costo_unitario,
        precio,
        proveedor_id,
        proveedor:proveedores(id,nombre_fantasia,razon_social,precio_iva_incluido),
        controla_stock,
        usar_configuracion_familia,
        margen_personalizado,
        tipo_margen_personalizado
      `)
      .eq('empresa_id', empresa.id)
      .in('tipo_producto', ['producto', 'ingrediente', 'envase'])
      .eq('activo', true)
      .order('nombre', { ascending: true }),
      supabase
        .from('familias_productos')
        .select('id,nombre,activo,mostrar_catalogo,tipo_margen,margen_porcentaje,redondeo_precio')
        .eq('empresa_id', empresa.id)
        .eq('activo', true)
        .order('nombre', { ascending: true }),
      supabase
        .from('compras')
        .select('id,proveedor,numero_factura,fecha,tipo_documento,fecha_vencimiento,condicion_pago,total')
        .eq('empresa_id', empresa.id)
        .order('fecha', { ascending: false })
        .limit(8),
    ]);

    if (error) {
      alert(error.message);
      if (mostrarCarga) setLoading(false);
      return;
    }

    const productosNormalizados = (data || []).map((producto) => ({
      ...producto,
      proveedor: Array.isArray(producto.proveedor)
        ? producto.proveedor[0] || null
        : producto.proveedor || null,
    }));
    setProductos(productosNormalizados as Producto[]);
    setFamilias((familiasData as FamiliaProducto[]) || []);
    if (errorCompras) {
      console.error('No se pudieron cargar los últimos documentos de compra.', errorCompras);
      setComprasRecientes([]);
    } else {
      setComprasRecientes((comprasData as CompraReciente[]) || []);
    }
    if (mostrarCarga) setLoading(false);
  }

  useEffect(() => {
    cargarProductos();
  }, []);

  useEffect(() => {
    if (!focoPendiente) return;

    const referencias: Record<CampoFocoItem, Record<number, HTMLInputElement | null>> = {
      producto: inputsProducto.current,
      costo: inputsCosto.current,
      margen: inputsMargen.current,
      precio: inputsPrecio.current,
    };
    const input = referencias[focoPendiente.campo][focoPendiente.index];

    if (!input) return;

    input.focus();
    input.select();
    setFocoPendiente(null);
  }, [focoPendiente, items]);

  useEffect(() => {
    if (loading || productoEnlaceAplicado.current || productos.length === 0) {
      return;
    }

    const productoId = new URLSearchParams(window.location.search).get('producto');
    if (!productoId) return;
    setProductoDesdeInforme(true);

    const producto = productos.find(
      (item) => String(item.id) === String(productoId)
    );
    if (!producto) return;

    const { margen, tipoMargen } = configuracionMargenProducto(producto);
    setItems([
      {
        ...itemCompraVacio(),
        producto_id: String(producto.id),
        busqueda_producto: `${producto.nombre} - ${producto.tipo_producto}`,
        margen_porcentaje: String(margen || ''),
        tipo_margen: tipoMargen,
      },
    ]);
    productoEnlaceAplicado.current = true;
  }, [loading, productos]);

  function crearBorradorCompra(): BorradorCompra {
    return {
      version: 1,
      guardado_en: new Date().toISOString(),
      proveedor_id: proveedorId,
      proveedor_texto: proveedorTexto,
      fecha_factura: fechaFactura,
      numero_factura: numeroFactura,
      tipo_documento: tipoDocumento,
      fecha_vencimiento: fechaVencimiento,
      condicion_pago: condicionPago,
      orden_compra: ordenCompra,
      referencia_documento: referenciaDocumento,
      observaciones_factura: observacionesFactura,
      descuento_factura: descuentoFactura,
      valor_despacho_factura: valorDespachoFactura,
      impuesto_adicional_factura: impuestoAdicionalFactura,
      precio_iva_incluido: precioIvaIncluido,
      items,
    };
  }

  function tieneContenidoBorrador(borrador: BorradorCompra) {
    return Boolean(
      borrador.numero_factura.trim() ||
      borrador.fecha_vencimiento ||
      borrador.orden_compra.trim() ||
      borrador.referencia_documento.trim() ||
      borrador.observaciones_factura.trim() ||
      borrador.descuento_factura ||
      borrador.valor_despacho_factura ||
      borrador.impuesto_adicional_factura ||
      borrador.items.some((item) =>
        Boolean(
          item.producto_id ||
          item.busqueda_producto.trim() ||
          item.costo_unitario ||
          item.costo_total ||
          item.codigo_proveedor?.trim() ||
          item.nuevo_producto
        )
      )
    );
  }

  function guardarBorradorLocal(manual = false) {
    if (!empresaId) return false;

    const borrador = crearBorradorCompra();
    if (!tieneContenidoBorrador(borrador)) {
      window.localStorage.removeItem(claveBorradorCompra(empresaId));
      if (manual) setMensajeBorrador('Aún no hay datos para guardar en el borrador.');
      return false;
    }

    window.localStorage.setItem(
      claveBorradorCompra(empresaId),
      JSON.stringify(borrador)
    );
    if (manual) setMensajeBorrador('Borrador guardado solo en este equipo.');
    return true;
  }

  function eliminarBorradorLocal(mensaje?: string) {
    if (empresaId) window.localStorage.removeItem(claveBorradorCompra(empresaId));
    setBorradorDisponible(null);
    if (mensaje !== undefined) setMensajeBorrador(mensaje);
  }

  function descartarBorradorLocal() {
    eliminarBorradorLocal('Borrador descartado.');
  }

  function recuperarBorrador() {
    if (!borradorDisponible) return;

    const borrador = borradorDisponible;
    setProveedorId(borrador.proveedor_id || '');
    setProveedorTexto(borrador.proveedor_texto || '');
    setFechaFactura(borrador.fecha_factura || new Date().toISOString().slice(0, 10));
    setNumeroFactura(borrador.numero_factura || '');
    setTipoDocumento(borrador.tipo_documento || 'factura');
    setFechaVencimiento(borrador.fecha_vencimiento || '');
    setCondicionPago(borrador.condicion_pago || 'contado');
    setOrdenCompra(borrador.orden_compra || '');
    setReferenciaDocumento(borrador.referencia_documento || '');
    setObservacionesFactura(borrador.observaciones_factura || '');
    setDescuentoFactura(borrador.descuento_factura || '');
    setValorDespachoFactura(borrador.valor_despacho_factura || '');
    setImpuestoAdicionalFactura(borrador.impuesto_adicional_factura || '');
    setPrecioIvaIncluido(Boolean(borrador.precio_iva_incluido));
    setItems((borrador.items || []).map((item) => ({ ...itemCompraVacio(), ...item })));
    setBorradorDisponible(null);
    setMensajeBorrador('Borrador recuperado. Revisa los datos antes de registrar la factura.');
  }

  useEffect(() => {
    if (!empresaId || loading || borradorInicializado) return;

    try {
      const guardado = window.localStorage.getItem(claveBorradorCompra(empresaId));
      if (!guardado) {
        setBorradorInicializado(true);
        return;
      }

      const borrador = JSON.parse(guardado) as Partial<BorradorCompra>;
      if (borrador.version === 1 && Array.isArray(borrador.items)) {
        setBorradorDisponible(borrador as BorradorCompra);
      } else {
        window.localStorage.removeItem(claveBorradorCompra(empresaId));
      }
    } catch {
      window.localStorage.removeItem(claveBorradorCompra(empresaId));
    }

    setBorradorInicializado(true);
  }, [borradorInicializado, empresaId, loading]);

  useEffect(() => {
    if (
      !empresaId ||
      loading ||
      !borradorInicializado ||
      borradorDisponible ||
      guardando
    ) {
      return;
    }

    const temporizador = window.setTimeout(() => {
      guardarBorradorLocal();
    }, 600);

    return () => window.clearTimeout(temporizador);
  }, [
    borradorDisponible,
    borradorInicializado,
    condicionPago,
    descuentoFactura,
    empresaId,
    fechaFactura,
    fechaVencimiento,
    guardando,
    impuestoAdicionalFactura,
    items,
    loading,
    numeroFactura,
    observacionesFactura,
    ordenCompra,
    precioIvaIncluido,
    proveedorId,
    proveedorTexto,
    referenciaDocumento,
    tipoDocumento,
    valorDespachoFactura,
  ]);

  useEffect(() => {
    if (!mostrarProveedores) return;

    const timer = setTimeout(async () => {
      const empresa = await obtenerEmpresaActual();
      if (!empresa) return;

      setBuscandoProveedores(true);
      let consulta = supabase
        .from('proveedores')
        .select('*')
        .eq('empresa_id', empresa.id)
        .eq('activo', true)
        .order('razon_social', { ascending: true })
        .limit(20);

      const termino = proveedorTexto.trim();
      if (termino) {
        consulta = consulta.or(
          `razon_social.ilike.%${termino}%,nombre_fantasia.ilike.%${termino}%`
        );
      }

      const { data, error } = await consulta;
      setProveedores(
        error
          ? []
          : (data || []).map((item) => {
              const guardadoLocal = window.localStorage.getItem(
                `proveedor-iva-incluido:${item.id}`
              );
              return {
                id: item.id,
                razon_social: item.razon_social,
                nombre_fantasia: item.nombre_fantasia || null,
                precio_iva_incluido:
                  typeof item.precio_iva_incluido === 'boolean'
                    ? item.precio_iva_incluido
                    : guardadoLocal !== 'false',
              };
            })
      );
      setBuscandoProveedores(false);
    }, 250);

    return () => clearTimeout(timer);
  }, [mostrarProveedores, proveedorTexto]);

  function redondeoVentaItem(item: ItemCompra) {
    const producto = productos.find(
      (actual) => String(actual.id) === String(item.producto_id)
    );
    return redondeoVentaProducto(producto, item.familia_id_nueva);
  }

  function redondeoVentaProducto(
    producto: Pick<Producto, 'familia_id'> | undefined,
    familiaIdAlternativa?: string
  ) {
    const familia = familias.find(
      (actual) =>
        actual.id === (producto?.familia_id || familiaIdAlternativa)
    );

    return Math.max(1, numero(familia?.redondeo_precio) || 10);
  }

  function conPrecioRecalculado(
    item: ItemCompra,
    incluido = precioIvaIncluido,
    redondeo = redondeoVentaItem(item)
  ): ItemCompra {
    const costo = costoUnitarioEfectivo(item);
    if (costo <= 0) return { ...item, precio_venta: '' };
    const costoVenta = desgloseIva(costo, ivaPorcentaje, incluido).total;
    return {
      ...item,
      precio_venta: String(precioVentaDesdeMargen(
        costoVenta, numero(item.margen_porcentaje), item.tipo_margen, redondeo
      ) || ''),
    };
  }

  function recalcularPreciosPorIva(incluido: boolean) {
    setItems((actuales) =>
      actuales.map((item) => conPrecioRecalculado(item, incluido))
    );
  }

  async function cambiarPrecioIvaProveedor(incluido: boolean) {
    setPrecioIvaIncluido(incluido);
    recalcularPreciosPorIva(incluido);
    window.localStorage.setItem(
      `proveedor-iva-incluido:${proveedorId}`,
      String(incluido)
    );
    if (!proveedorId) return;

    const { error } = await supabase
      .from('proveedores')
      .update({ precio_iva_incluido: incluido })
      .eq('id', proveedorId);

    if (!error) {
      setProveedores((actuales) =>
        actuales.map((proveedor) =>
          proveedor.id === proveedorId
            ? { ...proveedor, precio_iva_incluido: incluido }
            : proveedor
        )
      );
    }
  }

  async function seleccionarProveedor(proveedor: ProveedorCompra) {
    setProveedorId(proveedor.id);
    setProveedorTexto(
      proveedor.nombre_fantasia?.trim() || proveedor.razon_social
    );
    setMostrarProveedores(false);

    const configuracionLocal = window.localStorage.getItem(
      `proveedor-iva-incluido:${proveedor.id}`
    );
    let ivaIncluidoProveedor = proveedor.precio_iva_incluido ?? true;

    const { data, error } = await supabase
      .from('proveedores')
      .select('precio_iva_incluido')
      .eq('id', proveedor.id)
      .single();

    if (!error && typeof data?.precio_iva_incluido === 'boolean') {
      ivaIncluidoProveedor = data.precio_iva_incluido;
      window.localStorage.setItem(
        `proveedor-iva-incluido:${proveedor.id}`,
        String(ivaIncluidoProveedor)
      );
    } else if (
      configuracionLocal === 'true' ||
      configuracionLocal === 'false'
    ) {
      ivaIncluidoProveedor = configuracionLocal === 'true';
    }

    setPrecioIvaIncluido(ivaIncluidoProveedor);
    recalcularPreciosPorIva(ivaIncluidoProveedor);
  }

  async function cargarUltimasCompras(
    productoIds: number[],
    forzarRecarga = false
  ) {
    const idsPendientes = [...new Set(productoIds)].filter(
      (id) => id && (forzarRecarga || !ultimasCompras[id])
    );

    if (idsPendientes.length === 0) return;

    const empresa = await obtenerEmpresaActual();

    if (!empresa) {
      setUltimasCompras((actuales) => {
        const siguiente = { ...actuales };
        idsPendientes.forEach((id) => {
          siguiente[id] = [];
        });
        return siguiente;
      });
      return;
    }

    const { data, error } = await supabase
      .from('producto_costos_historial')
      .select('id,producto_id,created_at,costo_anterior,costo_nuevo,margen_porcentaje,precio_venta,referencia_tipo')
      .eq('empresa_id', empresa.id)
      .in('producto_id', idsPendientes)
      .order('created_at', { ascending: false })
      .limit(idsPendientes.length * 6);

    if (error) {
      setUltimasCompras((actuales) => {
        const siguiente = { ...actuales };
        idsPendientes.forEach((id) => {
          if (siguiente[id] === undefined) siguiente[id] = [];
        });
        return siguiente;
      });
      return;
    }

    const agrupadas = new Map<number, UltimaCompraProducto[]>();

    for (const item of data || []) {
      const productoId = Number(item.producto_id);
      const actuales = agrupadas.get(productoId) || [];

      if (actuales.length >= 5) continue;

      actuales.push({
        id: item.id,
        producto_id: productoId,
        fecha: item.created_at,
        precio: numero(item.costo_nuevo),
        costo_anterior: numero(item.costo_anterior),
        precio_venta:
          item.precio_venta === null ? null : numero(item.precio_venta),
        margen_porcentaje:
          item.margen_porcentaje === null
            ? null
            : numero(item.margen_porcentaje),
        origen:
          item.referencia_tipo === 'ficha_anterior'
            ? 'ficha_anterior'
            : 'historial',
      });
      agrupadas.set(productoId, actuales);
    }

    for (const [productoId, registros] of agrupadas) {
      if (registros.length !== 1) continue;

      const costoAnterior = numero(registros[0].costo_anterior);
      if (!costoAnterior || costoAnterior === numero(registros[0].precio)) continue;

      registros.push({
        producto_id: productoId,
        fecha: registros[0].fecha,
        precio: costoAnterior,
        precio_venta: null,
        margen_porcentaje: null,
        origen: 'costo_anterior',
      });
    }

    setUltimasCompras((actuales) => {
      const siguiente = { ...actuales };

      for (const id of idsPendientes) {
        siguiente[id] = agrupadas.get(id) || [];
      }

      return siguiente;
    });
  }

  useEffect(() => {
    const ids = new Set<number>();

    for (const item of items) {
      if (item.producto_id) {
        ids.add(Number(item.producto_id));
        continue;
      }

      const termino = normalizarTexto(item.busqueda_producto);

      if (termino.length < 2) continue;

      productos
        .filter((productoItem) =>
          normalizarTexto(
            `${productoItem.codigo || ''} ${productoItem.nombre} ${productoItem.tipo_producto}`
          ).includes(termino)
        )
        .slice(0, 8)
        .forEach((productoItem) => ids.add(productoItem.id));
    }

    if (ids.size === 0) return;

    const timer = setTimeout(() => {
      cargarUltimasCompras([...ids]);
    }, 250);

    return () => clearTimeout(timer);
  }, [items, productos, ultimasCompras]);

  useEffect(() => {
    const termino = nuevoProducto.nombre.trim();

    if (!mostrarCrearProducto || termino.length < 2) {
      setCoincidenciasNuevoProducto([]);
      setBuscandoNuevoProducto(false);
      return;
    }

    const timer = setTimeout(async () => {
      setBuscandoNuevoProducto(true);

      const empresa = await obtenerEmpresaActual();

      if (!empresa) {
        setBuscandoNuevoProducto(false);
        return;
      }

      const { data, error } = await supabase
        .from('productos')
        .select(`
          id,
          codigo,
          nombre,
          tipo_producto,
          familia_id,
          unidad_base,
          undxcaja,
          contenido_por_unidad,
          unidad_contenido,
          stock_actual,
          costo_unitario,
          controla_stock
        `)
        .eq('empresa_id', empresa.id)
        .in('tipo_producto', ['producto', 'ingrediente', 'envase'])
        .eq('activo', true)
        .or(`nombre.ilike.%${termino}%,codigo.ilike.%${termino}%`)
        .order('nombre', { ascending: true })
        .limit(8);

      if (!error) {
        setCoincidenciasNuevoProducto((data as Producto[]) || []);
      }

      setBuscandoNuevoProducto(false);
    }, 250);

    return () => clearTimeout(timer);
  }, [mostrarCrearProducto, nuevoProducto.nombre]);

  function agregarItem() {
    const indicePendiente = items.findIndex((item) => !item.producto_id);

    if (indicePendiente >= 0) {
      setFocoPendiente({ index: indicePendiente, campo: 'producto' });
      return;
    }

    const nuevoIndice = items.length;
    setItems((actuales) => [...actuales, itemCompraVacio()]);
    setFocoPendiente({ index: nuevoIndice, campo: 'producto' });
  }

  async function seleccionarProductoItem(index: number, producto: Producto) {
    actualizarItem(index, 'producto_id', String(producto.id));
    setIndiceBusquedaActivo(null);

    if (producto.proveedor_id) {
      let proveedorProducto = producto.proveedor;

      if (!proveedorProducto) {
        const { data } = await supabase
          .from('proveedores')
          .select('id,razon_social,nombre_fantasia,precio_iva_incluido')
          .eq('id', producto.proveedor_id)
          .maybeSingle();
        proveedorProducto = data;
      }

      if (proveedorProducto) {
        await seleccionarProveedor({
          id: String(producto.proveedor_id),
          razon_social: proveedorProducto.razon_social,
          nombre_fantasia: proveedorProducto.nombre_fantasia || null,
          precio_iva_incluido:
            typeof proveedorProducto.precio_iva_incluido === 'boolean'
              ? proveedorProducto.precio_iva_incluido
              : true,
        });
      }
    }

    setFocoPendiente({ index, campo: 'costo' });
  }

  function usarProductoNuevo(index: number) {
    const nombre = items[index]?.busqueda_producto.trim();
    if (!nombre) return;

    if (!proveedorId) {
      alert('Selecciona el proveedor en la parte superior.');
      return;
    }
    setItems((actuales) =>
      actuales.map((actual, indice) =>
        indice === index
          ? {
              ...actual,
              producto_id: `nuevo-${index}`,
              nuevo_producto: true,
              familia_id_nueva: '',
              tipo_producto_nuevo: 'producto',
              margen_porcentaje: '',
              tipo_margen: 'markup',
              precio_venta: '',
            }
          : actual
      )
    );
    setFocoPendiente({ index, campo: 'costo' });
  }

  function confirmarProductoConEnter(
    event: KeyboardEvent<HTMLInputElement>,
    index: number,
    coincidencias: Producto[]
  ) {
    if (event.key !== 'Enter') return;
    event.preventDefault();

    const item = items[index];
    if (item?.producto_id) {
      setFocoPendiente({ index, campo: 'costo' });
      return;
    }

    const termino = normalizarTexto(item?.busqueda_producto || '');
    if (!termino) return;

    const coincidenciaExacta = coincidencias.find(
      (producto) =>
        normalizarTexto(producto.nombre) === termino ||
        normalizarTexto(producto.codigo || '') === termino
    );
    const producto = coincidenciaExacta || coincidencias[0];

    if (producto) {
      void seleccionarProductoItem(index, producto);
      return;
    }

    usarProductoNuevo(index);
  }

  function avanzarConEnter(
    event: KeyboardEvent<HTMLInputElement>,
    index: number,
    siguiente: CampoFocoItem | 'agregar'
  ) {
    if (event.key !== 'Enter') return;
    event.preventDefault();

    if (siguiente === 'agregar') {
      botonAgregarProducto.current?.focus();
      return;
    }

    setFocoPendiente({ index, campo: siguiente });
  }

  function seleccionarFamiliaItemNuevo(index: number, familiaId: string) {
    const familia = familias.find((item) => item.id === familiaId);
    setItems((actuales) =>
      actuales.map((item, indice) =>
        indice === index
          ? conPrecioRecalculado({
              ...item,
              familia_id_nueva: familiaId,
              margen_porcentaje: familia
                ? String(numero(familia.margen_porcentaje) || '')
                : '',
              tipo_margen: familia?.tipo_margen || 'markup',
            }, precioIvaIncluido, redondeoVentaProducto(undefined, familiaId))
          : item
      )
    );
  }

  async function cambiarFamiliaProducto(producto: Producto, familiaId: string) {
    if (guardadoFamiliaEnCurso.current || familiaId === (producto.familia_id || '')) return;
    if (familiaId && !familias.some((familia) => familia.id === familiaId)) return;
    guardadoFamiliaEnCurso.current = true;
    setGuardandoFamiliaId(producto.id);
    setMensajeFamilia((actual) => ({ ...actual, [producto.id]: '' }));
    try {
      const empresa = await obtenerEmpresaActual();
      if (!empresa) throw new Error('No se pudo identificar la empresa.');
      const { data, error } = await supabase
        .from('productos')
        .update({ familia_id: familiaId || null })
        .eq('empresa_id', empresa.id)
        .eq('id', producto.id)
        .select('id,familia_id')
        .single();
      if (error) throw error;
      if (!data) throw new Error('No se pudo guardar la familia.');
      setProductos((actuales) => actuales.map((actual) =>
        actual.id === producto.id ? { ...actual, familia_id: data.familia_id } : actual
      ));
      if (producto.usar_configuracion_familia !== false) {
        const familia = familias.find((actual) => actual.id === familiaId);
        setItems((actuales) => actuales.map((item) =>
          String(item.producto_id) === String(producto.id)
            ? conPrecioRecalculado({
                ...item,
                margen_porcentaje: String(numero(familia?.margen_porcentaje) || ''),
                tipo_margen: familia?.tipo_margen || 'markup',
              }, precioIvaIncluido, redondeoVentaProducto(undefined, familiaId))
            : item
        ));
      }
      if (productoEditandoId === producto.id) {
        setProductoEditando((actual) => ({ ...actual, familia_id: familiaId }));
      }
      setMensajeFamilia((actual) => ({ ...actual, [producto.id]: 'Familia guardada' }));
    } catch (error) {
      setMensajeFamilia((actual) => ({ ...actual, [producto.id]: 'No se guardó la familia. Intenta nuevamente.' }));
      alert(error instanceof Error ? error.message : 'No se pudo guardar la familia del producto.');
    } finally {
      guardadoFamiliaEnCurso.current = false;
      setGuardandoFamiliaId(null);
    }
  }

  function eliminarItem(index: number) {
    setItems(items.filter((_, i) => i !== index));
  }

  function aplicarMargenPrimeroATodos() {
    setItems((actuales) => {
      const margen = actuales[0]?.margen_porcentaje?.trim();
      if (!margen) return actuales;

      return actuales.map((item, index) => {
        if (index === 0) return item;
        const actualizado = { ...item, margen_porcentaje: margen };
        return costoUnitarioEfectivo(actualizado) > 0
          ? conPrecioRecalculado(actualizado)
          : actualizado;
      });
    });
  }

  function configuracionMargenProducto(producto: Producto | undefined) {
    const familia = familias.find((item) => item.id === producto?.familia_id);
    const usaFamilia = producto?.usar_configuracion_familia !== false;

    return {
      margen: usaFamilia
        ? numero(familia?.margen_porcentaje)
        : numero(producto?.margen_personalizado),
      tipoMargen: usaFamilia
        ? familia?.tipo_margen || 'markup'
        : producto?.tipo_margen_personalizado || 'markup',
    } as const;
  }

  function actualizarItem(index: number, campo: keyof ItemCompra, valor: string) {
    setItems(
      items.map((item, i) => {
        if (i !== index) return item;

        if (campo === 'producto_id') {
          const producto = productos.find((p) => String(p.id) === String(valor));
          const { margen, tipoMargen } = configuracionMargenProducto(producto);

          return {
            ...item,
            producto_id: valor,
            busqueda_producto: producto
              ? `${producto.nombre} - ${producto.tipo_producto}`
              : item.busqueda_producto,
            undxcaja: producto?.undxcaja ? String(producto.undxcaja) : '',
            costo_unitario: '',
            costo_total: '',
            margen_porcentaje: String(margen || ''),
            tipo_margen: tipoMargen,
            precio_venta: '',
            texto_listado_1: '',
            texto_listado_2: '',
            unidad_compra: 'unidad',
          };
        }

        if (campo === 'busqueda_producto') {
          return {
            ...item,
            producto_id: '',
            busqueda_producto: valor,
            undxcaja: '',
            nuevo_producto: false,
            familia_id_nueva: '',
          };
        }

        if (campo === 'cantidad') {
          const cantidad = numero(valor);
          const costoUnitario = numero(item.costo_unitario);

          return conPrecioRecalculado({
            ...item,
            cantidad: valor,
            costo_total:
              cantidad > 0 && costoUnitario > 0
                ? String(cantidad * costoUnitario)
                : item.costo_total,
          });
        }

        if (campo === 'costo_unitario') {
          const cantidad = numero(item.cantidad);
          const costoUnitario = numero(valor);
          return conPrecioRecalculado({
            ...item,
            costo_unitario: valor,
            costo_total:
              cantidad > 0 && costoUnitario > 0
                ? String(cantidad * costoUnitario)
                : '',
          });
        }

        if (campo === 'margen_porcentaje') {
          return {
            ...item,
            margen_porcentaje: valor,
            precio_venta: String(
              precioVentaDesdeMargen(
                desgloseIva(
                  costoUnitarioEfectivo(item),
                  ivaPorcentaje,
                  precioIvaIncluido
                ).total,
                numero(valor),
                item.tipo_margen,
                redondeoVentaItem(item)
              ) || ''
            ),
          };
        }

        if (campo === 'costo_total') {
          const cantidad = numero(item.cantidad);
          const totalLinea = numero(valor);

          return conPrecioRecalculado({
            ...item,
            costo_total: valor,
            costo_unitario:
              cantidad > 0 && totalLinea > 0
                ? String(entero(totalLinea / cantidad))
                : item.costo_unitario,
          });
        }

        if (campo === 'unidad_compra' || campo === 'undxcaja') {
          return conPrecioRecalculado({ ...item, [campo]: valor });
        }

        return {
          ...item,
          [campo]: valor,
        };
      })
    );
  }

  function abrirEdicionProducto(producto: Producto) {
    setProductoEditandoId(producto.id);
    setProductoEditando({
      codigo: producto.codigo || '',
      nombre: producto.nombre || '',
      tipo_producto: (producto.tipo_producto || 'ingrediente') as TipoProductoCompra,
      familia_id: producto.familia_id || '',
      unidad_base: producto.unidad_base || 'KG',
      undxcaja: String(producto.undxcaja || ''),
      contenido_por_unidad: String(producto.contenido_por_unidad || ''),
      unidad_contenido: producto.unidad_contenido || 'GR',
      costo_unitario: String(producto.costo_unitario || ''),
      stock_actual: String(producto.stock_actual || ''),
      controla_stock: producto.controla_stock ?? true,
    });
  }

  function cerrarEdicionProducto() {
    setProductoEditandoId(null);
    setProductoEditando({
      codigo: '',
      nombre: '',
      tipo_producto: 'ingrediente',
      familia_id: '',
      unidad_base: 'KG',
      undxcaja: '',
      contenido_por_unidad: '',
      unidad_contenido: 'GR',
      costo_unitario: '',
      stock_actual: '',
      controla_stock: true,
    });
  }

  async function guardarProductoEditado() {
    if (!productoEditandoId) return;

    if (!productoEditando.nombre.trim()) {
      alert('Ingresa el nombre del producto.');
      return;
    }

    if (
      productoEditando.undxcaja &&
      (!Number.isInteger(Number(productoEditando.undxcaja)) ||
        Number(productoEditando.undxcaja) <= 0)
    ) {
      alert('Las unidades por caja deben ser un número entero mayor que cero.');
      return;
    }

    setGuardandoProductoEditado(true);

    const datosNombre = separarUnidadesCaja(
      productoEditando.nombre,
      productoEditando.undxcaja
    );
    const datos = {
      codigo: productoEditando.codigo.trim().toUpperCase() || null,
      nombre: datosNombre.nombre,
      undxcaja: datosNombre.undxcaja,
      tipo_producto: productoEditando.tipo_producto,
      familia_id: productoEditando.familia_id || null,
      unidad_base: productoEditando.unidad_base,
      contenido_por_unidad: numero(productoEditando.contenido_por_unidad) || null,
      unidad_contenido: productoEditando.unidad_contenido || null,
      costo_unitario: numero(productoEditando.costo_unitario),
      stock_actual: numero(productoEditando.stock_actual),
      controla_stock: productoEditando.controla_stock,
    };

    const { error } = await supabase
      .from('productos')
      .update(datos)
      .eq('id', productoEditandoId);

    setGuardandoProductoEditado(false);

    if (error) {
      alert(error.message);
      return;
    }

    setProductos((actuales) =>
      actuales
        .map((producto) =>
          producto.id === productoEditandoId
            ? {
                ...producto,
                ...datos,
              }
            : producto
        )
        .sort((a, b) => a.nombre.localeCompare(b.nombre))
    );

    setItems((actuales) =>
      actuales.map((item) =>
        String(item.producto_id) === String(productoEditandoId)
          ? {
              ...item,
              busqueda_producto: `${datos.nombre} - ${datos.tipo_producto}`,
              costo_unitario: item.costo_unitario || String(datos.costo_unitario || ''),
            }
          : item
      )
    );

    cerrarEdicionProducto();
  }

  function editarFichaVigente(producto: Producto, margenFamilia: number) {
    setFichaEditandoId(producto.id);
    setFichaEditando({
      fecha: new Date().toISOString().slice(0, 10),
      nombre: producto.nombre,
      undxcaja: String(producto.undxcaja || ''),
      familiaId: producto.familia_id || '',
      costo: String(producto.costo_unitario || ''),
      margen: String(
        producto.usar_configuracion_familia === false
          ? producto.margen_personalizado || ''
          : margenFamilia || ''
      ),
      precioVenta: String(producto.precio || ''),
    });
  }

  function cambiarFamiliaFicha(familiaId: string) {
    const familia = familias.find((actual) => actual.id === familiaId);
    const margen = numero(familia?.margen_porcentaje);
    const costo = numero(fichaEditando.costo);
    const precioVenta = costo
      ? precioVentaDesdeMargen(
          desgloseIva(costo, ivaPorcentaje, false).total,
          margen,
          familia?.tipo_margen || 'markup',
          Math.max(1, numero(familia?.redondeo_precio))
        )
      : 0;

    setFichaEditando((actual) => ({
      ...actual,
      familiaId,
      margen: String(margen || ''),
      precioVenta: String(precioVenta || ''),
    }));
  }

  async function guardarFichaVigente(producto: Producto) {
    setGuardandoFicha(true);
    const empresa = await obtenerEmpresaActual();
    if (!empresa) {
      setGuardandoFicha(false);
      alert('No se pudo identificar la empresa.');
      return;
    }
    const familiaSeleccionada = familias.find(
      (familia) => familia.id === fichaEditando.familiaId
    );
    const cambios = {
      nombre: fichaEditando.nombre.trim(),
      undxcaja: numero(fichaEditando.undxcaja) || null,
      familia_id: fichaEditando.familiaId || null,
      costo_unitario: numero(fichaEditando.costo),
      precio: numero(fichaEditando.precioVenta),
      usar_configuracion_familia: false,
      margen_personalizado: numero(fichaEditando.margen),
      tipo_margen_personalizado:
        familiaSeleccionada?.tipo_margen ||
        producto.tipo_margen_personalizado ||
        ('markup' as const),
    };
    if (!cambios.nombre) {
      setGuardandoFicha(false);
      alert('El nombre del producto no puede quedar vacío.');
      return;
    }
    if (
      fichaEditando.undxcaja &&
      (!Number.isInteger(Number(fichaEditando.undxcaja)) ||
        Number(fichaEditando.undxcaja) <= 0)
    ) {
      setGuardandoFicha(false);
      alert('Las unidades por caja deben ser un número entero mayor que cero.');
      return;
    }
    const { error } = await supabase
      .from('productos')
      .update(cambios)
      .eq('id', producto.id);

    if (error) {
      setGuardandoFicha(false);
      alert(error.message);
      return;
    }

    setProductos((actuales) =>
      actuales
        .map((item) =>
          item.id === producto.id ? { ...item, ...cambios } : item
        )
        .sort((a, b) => a.nombre.localeCompare(b.nombre))
    );
    setItems((actuales) =>
      actuales.map((item) =>
        String(item.producto_id) === String(producto.id)
          ? {
              ...item,
              busqueda_producto: `${cambios.nombre} - ${producto.tipo_producto}`,
              undxcaja: fichaEditando.undxcaja,
            }
          : item
      )
    );

    const fechaRegistro = fichaEditando.fecha || new Date().toISOString().slice(0, 10);
    const { data: historialCreado, error: errorHistorial } = await supabase
      .from('producto_costos_historial')
      .insert({
        empresa_id: empresa.id,
        producto_id: producto.id,
        costo_anterior: numero(producto.costo_unitario),
        costo_nuevo: cambios.costo_unitario,
        variacion_porcentaje: 0,
        margen_porcentaje: cambios.margen_personalizado || null,
        precio_venta: cambios.precio || null,
        created_at: `${fechaRegistro}T12:00:00`,
      })
      .select('id,created_at')
      .single();

    setGuardandoFicha(false);
    if (errorHistorial) {
      alert(`La ficha se actualizó, pero no se pudo guardar la fecha: ${errorHistorial.message}`);
      setFichaEditandoId(null);
      return;
    }
    setUltimasCompras((actuales) => ({
      ...actuales,
      [producto.id]: [
        {
          id: historialCreado.id,
          producto_id: producto.id,
          fecha: historialCreado.created_at,
          precio: cambios.costo_unitario,
          precio_venta: cambios.precio || null,
          margen_porcentaje: cambios.margen_personalizado || null,
          origen: 'historial' as const,
        },
        ...(actuales[producto.id] || []),
      ].slice(0, 5),
    }));
    setFichaEditandoId(null);
  }

  function editarRegistroHistorial(
    historial: UltimaCompraProducto,
    producto: Producto
  ) {
    if (!historial.id) return;
    const familia = familias.find(
      (actual) => actual.id === producto.familia_id
    );
    const margenAplicado =
      historial.margen_porcentaje ??
      (producto.usar_configuracion_familia === false
        ? numero(producto.margen_personalizado)
        : numero(familia?.margen_porcentaje));
    const tipoMargenAplicado =
      producto.usar_configuracion_familia === false
        ? producto.tipo_margen_personalizado || 'markup'
        : familia?.tipo_margen || 'markup';
    const precioCalculado = historial.precio
      ? precioVentaDesdeMargen(
          desgloseIva(historial.precio, ivaPorcentaje, false).total,
          margenAplicado,
          tipoMargenAplicado,
          Math.max(1, numero(familia?.redondeo_precio))
        )
      : 0;
    setHistorialEditandoId(historial.id);
    setHistorialEditando({
      fecha: historial.fecha.slice(0, 10),
      nombre: producto.nombre,
      undxcaja: String(producto.undxcaja || ''),
      familiaId: producto.familia_id || '',
      costo: String(historial.precio || ''),
      margen: String(margenAplicado || ''),
      precioVenta: String(
        (historial.precio_venta ?? precioCalculado) || producto.precio || ''
      ),
    });
  }

  function cambiarFamiliaHistorial(familiaId: string) {
    const familia = familias.find((actual) => actual.id === familiaId);
    const margen = numero(familia?.margen_porcentaje);
    const costo = numero(historialEditando.costo);
    const precioVenta = costo
      ? precioVentaDesdeMargen(
          desgloseIva(costo, ivaPorcentaje, false).total,
          margen,
          familia?.tipo_margen || 'markup',
          Math.max(1, numero(familia?.redondeo_precio))
        )
      : 0;

    setHistorialEditando((actual) => ({
      ...actual,
      familiaId,
      margen: String(margen || ''),
      precioVenta: String(precioVenta || ''),
    }));
  }

  async function guardarRegistroHistorial(productoId: number) {
    if (!historialEditandoId) return;
    setGuardandoHistorial(true);
    const cambios = {
      created_at: `${historialEditando.fecha}T12:00:00`,
      costo_nuevo: numero(historialEditando.costo),
      margen_porcentaje: numero(historialEditando.margen) || null,
      precio_venta: numero(historialEditando.precioVenta) || null,
    };
    const nombreProducto = historialEditando.nombre.trim();

    if (!nombreProducto) {
      setGuardandoHistorial(false);
      alert('El nombre del producto no puede quedar vacío.');
      return;
    }
    if (
      historialEditando.undxcaja &&
      (!Number.isInteger(Number(historialEditando.undxcaja)) ||
        Number(historialEditando.undxcaja) <= 0)
    ) {
      setGuardandoHistorial(false);
      alert('Las unidades por caja deben ser un número entero mayor que cero.');
      return;
    }

    const { error } = await supabase
      .from('producto_costos_historial')
      .update(cambios)
      .eq('id', historialEditandoId);

    if (error) {
      setGuardandoHistorial(false);
      alert(error.message);
      return;
    }

    const { data: registroVigente, error: errorRegistroVigente } = await supabase
      .from('producto_costos_historial')
      .select('id')
      .eq('producto_id', productoId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (errorRegistroVigente) {
      setGuardandoHistorial(false);
      alert(errorRegistroVigente.message);
      return;
    }

    const esRegistroVigente = registroVigente?.id === historialEditandoId;
    const familiaSeleccionada = familias.find(
      (familia) => familia.id === historialEditando.familiaId
    );
    const margenIngresado = numero(historialEditando.margen);
    const usaMargenFamilia =
      margenIngresado === numero(familiaSeleccionada?.margen_porcentaje);
    const cambiosProducto = {
      nombre: nombreProducto,
      undxcaja: numero(historialEditando.undxcaja) || null,
      familia_id: historialEditando.familiaId || null,
      ...(esRegistroVigente
        ? {
            costo_unitario: cambios.costo_nuevo,
            precio: cambios.precio_venta || 0,
            usar_configuracion_familia: usaMargenFamilia,
            margen_personalizado: usaMargenFamilia ? null : margenIngresado || null,
            tipo_margen_personalizado: usaMargenFamilia
              ? null
              : familiaSeleccionada?.tipo_margen || 'markup',
          }
        : {}),
    };
    const { error: errorProducto } = await supabase
      .from('productos')
      .update(cambiosProducto)
      .eq('id', productoId);

    setGuardandoHistorial(false);
    if (errorProducto) {
      alert(errorProducto.message);
      return;
    }

    setUltimasCompras((actuales) => ({
      ...actuales,
      [productoId]: (actuales[productoId] || []).map((registro) =>
        registro.id === historialEditandoId
          ? {
              ...registro,
              fecha: cambios.created_at,
              precio: cambios.costo_nuevo,
              margen_porcentaje: cambios.margen_porcentaje,
              precio_venta: cambios.precio_venta,
            }
          : registro
      ),
    }));
    setProductos((actuales) =>
      actuales.map((producto) =>
        producto.id === productoId
          ? {
              ...producto,
              ...cambiosProducto,
            }
          : producto
      )
    );
    setItems((actuales) =>
      actuales.map((item) =>
        String(item.producto_id) === String(productoId)
          ? {
              ...item,
              busqueda_producto: `${nombreProducto} - producto`,
              undxcaja: historialEditando.undxcaja,
            }
          : item
      )
    );
    setHistorialEditandoId(null);
  }

  function costoVisibleHistorial(
    historial: UltimaCompraProducto,
    productoId: number
  ) {
    if (historial.id && historialEditandoId === historial.id) {
      return numero(historialEditando.costo);
    }
    if (
      historial.origen === 'ficha_actual' &&
      fichaEditandoId === productoId
    ) {
      return numero(fichaEditando.costo);
    }
    return numero(historial.precio);
  }

  async function generarCodigoProductoCompra(
    empresaId: string | number,
    nombre = nuevoProducto.nombre,
    familiaId = nuevoProducto.familia_id,
    tipoProducto: TipoProductoCompra = nuevoProducto.tipo_producto
  ) {
    const familia = familias.find((item) => item.id === familiaId);
    const prefijo = `${prefijoTipoProducto[tipoProducto]}-${
      normalizarCodigo(familia?.nombre || nombre || 'GEN') || 'GEN'
    }`;

    const { data, error } = await supabase
      .from('productos')
      .select('codigo')
      .eq('empresa_id', empresaId)
      .ilike('codigo', `${prefijo}-%`);

    if (error) {
      throw new Error(error.message);
    }

    const usados = new Set(
      (data || [])
        .map((item) => String(item.codigo || '').toUpperCase())
        .filter(Boolean)
    );

    let correlativo = usados.size + 1;
    let codigo = `${prefijo}-${String(correlativo).padStart(3, '0')}`;

    while (usados.has(codigo)) {
      correlativo += 1;
      codigo = `${prefijo}-${String(correlativo).padStart(3, '0')}`;
    }

    return codigo;
  }

  async function crearProductoRapido() {
    if (!nuevoProducto.nombre.trim()) {
      alert('Ingresa el nombre del producto.');
      return;
    }
    if (
      nuevoProducto.undxcaja &&
      (!Number.isInteger(Number(nuevoProducto.undxcaja)) ||
        Number(nuevoProducto.undxcaja) <= 0)
    ) {
      alert('Las unidades por caja deben ser un número entero mayor que cero.');
      return;
    }

    if (!proveedorId) {
      alert('Selecciona un proveedor antes de crear el producto.');
      return;
    }

    const datosNombre = separarUnidadesCaja(
      nuevoProducto.nombre,
      nuevoProducto.undxcaja
    );
    const productoExistente = productos.find(
      (producto) =>
        normalizarTexto(producto.nombre) ===
        normalizarTexto(datosNombre.nombre)
    );

    if (productoExistente) {
      const { margen, tipoMargen } =
        configuracionMargenProducto(productoExistente);
      const itemExistente: ItemCompra = {
        producto_id: String(productoExistente.id),
        busqueda_producto: `${productoExistente.nombre} - ${productoExistente.tipo_producto}`,
        cantidad: '1',
        costo_unitario: '',
        costo_total: '',
        margen_porcentaje: String(margen || ''),
        tipo_margen: tipoMargen,
        precio_venta: '',
        precio_listado: true,
        texto_listado_1: '',
        texto_listado_2: '',
      };
      setItems((actuales) =>
        indiceItemCreacion === null
          ? [...actuales, itemExistente]
          : actuales.map((item, indice) =>
              indice === indiceItemCreacion ? itemExistente : item
            )
      );
      setIndiceItemCreacion(null);
      setMostrarCrearProducto(false);
      return;
    }

    const empresa = await obtenerEmpresaActual();

    if (!empresa) {
      alert('No se pudo identificar la empresa.');
      return;
    }

    const tipo = nuevoProducto.tipo_producto;
    const categoria =
      tipo === 'producto'
        ? 'Productos'
        : tipo === 'ingrediente'
          ? 'Materias primas'
          : 'Insumos';
    const costo = numero(nuevoProducto.costo_unitario);
    const stockInicial = numero(nuevoProducto.stock_actual);
    const familiaSeleccionada = familias.find(
      (familia) => familia.id === nuevoProducto.familia_id
    );
    const margenFamilia = numero(familiaSeleccionada?.margen_porcentaje);
    const tipoMargenFamilia = familiaSeleccionada?.tipo_margen || 'markup';
    const redondeoFamilia = Math.max(
      1,
      numero(familiaSeleccionada?.redondeo_precio)
    );
    const precioVentaCalculado = costo
      ? precioVentaDesdeMargen(
          desgloseIva(costo, ivaPorcentaje, precioIvaIncluido).total,
          margenFamilia,
          tipoMargenFamilia,
          redondeoFamilia
        )
      : 0;
    let codigoFinal = nuevoProducto.codigo.trim().toUpperCase();

    if (!codigoFinal) {
      try {
        codigoFinal = await generarCodigoProductoCompra(
          empresa.id,
          datosNombre.nombre
        );
      } catch (error) {
        alert(error instanceof Error ? error.message : 'No se pudo generar el codigo.');
        return;
      }
    }

    const { data, error } = await supabase
      .from('productos')
      .insert({
        empresa_id: empresa.id,
        proveedor_id: proveedorId,
        codigo: codigoFinal,
        nombre: datosNombre.nombre,
        undxcaja: datosNombre.undxcaja,
        descripcion: '',
        precio: precioVentaCalculado,
        categoria,
        imagen: null,
        destacado: false,
        slug: crearSlug(datosNombre.nombre),
        tipo_producto: tipo,
        es_materia_prima: tipo === 'ingrediente',
        familia_id: nuevoProducto.familia_id || null,
        unidad_base: nuevoProducto.unidad_base,
        costo_unitario: costo,
        iva_porcentaje: Number(empresa.iva_porcentaje ?? 19),
        impuesto_adicional_porcentaje: 0,
        stock_actual: stockInicial,
        stock_minimo: 0,
        activo: true,
        controla_stock: nuevoProducto.controla_stock,
      })
      .select(`
        id,
        codigo,
        nombre,
        tipo_producto,
        familia_id,
        unidad_base,
        undxcaja,
        stock_actual,
        costo_unitario,
        precio,
        controla_stock
      `)
      .single();

    if (error) {
      alert(error.message);
      return;
    }

    const productoCreado = data as Producto;

    setProductos((actuales) =>
      [...actuales, productoCreado].sort((a, b) =>
        a.nombre.localeCompare(b.nombre)
      )
    );
    const itemProductoCreado = {
        producto_id: String(productoCreado.id),
        busqueda_producto: `${productoCreado.nombre} - ${productoCreado.tipo_producto}`,
        cantidad: '1',
        costo_unitario: costo ? String(costo) : '',
        costo_total: costo ? String(costo) : '',
        margen_porcentaje: margenFamilia ? String(margenFamilia) : '',
        tipo_margen: tipoMargenFamilia,
        precio_venta: precioVentaCalculado
          ? String(precioVentaCalculado)
          : '',
        precio_listado: true,
        texto_listado_1: '',
        texto_listado_2: '',
      };
    setItems((actuales) =>
      indiceItemCreacion === null
        ? [...actuales, itemProductoCreado]
        : actuales.map((item, indice) =>
            indice === indiceItemCreacion ? itemProductoCreado : item
          )
    );
    setNuevoProducto({
      codigo: '',
      nombre: '',
      tipo_producto: 'producto',
      familia_id: '',
      unidad_base: 'KG',
      undxcaja: '',
      contenido_por_unidad: '',
      unidad_contenido: 'GR',
      costo_unitario: '',
      stock_actual: '',
      controla_stock: true,
    });
    setIndiceItemCreacion(null);
    setMostrarCrearProducto(false);
  }

  function consolidarItemsValidos(itemsFuente: ItemCompra[] = items) {
    const agrupados = new Map<string, ItemCompraConsolidado>();

    for (const item of itemsFuente) {
      if (
        !item.producto_id ||
        numero(item.cantidad) <= 0 ||
        numero(item.costo_unitario) <= 0
      ) {
        continue;
      }

      const cantidad = cantidadInventario(item);
      const costoUnitario = desgloseIva(
        costoUnitarioEfectivo(item),
        ivaPorcentaje,
        precioIvaIncluido
      ).neto;
      const actual = agrupados.get(item.producto_id);

      if (!actual) {
        agrupados.set(item.producto_id, {
          producto_id: item.producto_id,
          cantidad,
          costo_unitario: costoUnitario,
        });
        continue;
      }

      const costoTotal =
        actual.cantidad * actual.costo_unitario + cantidad * costoUnitario;
      const cantidadTotal = actual.cantidad + cantidad;

      agrupados.set(item.producto_id, {
        producto_id: item.producto_id,
        cantidad: cantidadTotal,
        costo_unitario: cantidadTotal > 0 ? entero(costoTotal / cantidadTotal) : 0,
      });
    }

    return [...agrupados.values()];
  }

  function calcularVariaciones(
    itemsConsolidados: ItemCompraConsolidado[],
    productosFuente: Producto[] = productos
  ) {
    return itemsConsolidados
      .map((item) => {
        const producto = productosFuente.find((p) => String(p.id) === String(item.producto_id));

        if (!producto) return null;

        const stockAnterior = numero(producto.stock_actual);
        const costoAnterior = numero(producto.costo_unitario);
        const stockNuevo = stockAnterior;
        const costoNuevo = item.costo_unitario;

        const variacionPorcentaje = porcentajeVariacionCosto(
          costoAnterior,
          costoNuevo
        );

        return {
          producto_id: producto.id,
          nombre: producto.nombre,
          unidad_base: producto.unidad_base,
          costo_anterior: costoAnterior,
          costo_compra: item.costo_unitario,
          costo_nuevo: costoNuevo,
          variacion_porcentaje: variacionPorcentaje,
          cantidad: item.cantidad,
          stock_anterior: stockAnterior,
          stock_nuevo: stockNuevo,
        };
      })
      .filter(Boolean) as VariacionCosto[];
  }

  async function cargarRecetasAfectadas(variaciones: VariacionCosto[]) {
    const variacionesPorProducto = new Map(
      variaciones.map((item) => [item.producto_id, item])
    );
    const productoIds = [...variacionesPorProducto.keys()];

    setRecetasAfectadas([]);

    if (productoIds.length === 0) return;

    setCargandoRecetasAfectadas(true);

    const { data: relaciones, error: errorRelaciones } = await supabase
      .from('receta_ingredientes')
      .select('receta_id')
      .in('ingrediente_id', productoIds);

    if (errorRelaciones) {
      alert(errorRelaciones.message);
      setCargandoRecetasAfectadas(false);
      return;
    }

    const recetaIds = [
      ...new Set((relaciones || []).map((item: any) => item.receta_id)),
    ];

    if (recetaIds.length === 0) {
      setCargandoRecetasAfectadas(false);
      return;
    }

    const { data: detalles, error: errorDetalles } = await supabase
      .from('receta_ingredientes')
      .select(`
        receta_id,
        ingrediente_id,
        cantidad,
        productos (
          id,
          nombre,
          costo_unitario,
          iva_porcentaje,
          impuesto_adicional_porcentaje,
          tipo_producto
        ),
        recetas (
          id,
          nombre,
          producto_id,
          rendimiento_kg,
          unidades_producidas,
          costos_indirectos_porcentaje,
          productos (
            nombre,
            usar_configuracion_familia,
            margen_personalizado,
            tipo_margen_personalizado,
            redondeo_personalizado,
            familias_productos (
              nombre,
              margen_porcentaje,
              tipo_margen,
              redondeo_precio
            )
          )
        )
      `)
      .in('receta_id', recetaIds);

    if (errorDetalles) {
      alert(errorDetalles.message);
      setCargandoRecetasAfectadas(false);
      return;
    }

    const recetasMap = new Map<string, any[]>();

    for (const detalle of detalles || []) {
      const lista = recetasMap.get(detalle.receta_id) || [];
      lista.push(detalle);
      recetasMap.set(detalle.receta_id, lista);
    }

    const afectadas: RecetaAfectada[] = [];

    for (const [recetaId, recetaDetalles] of recetasMap.entries()) {
      const receta = Array.isArray(recetaDetalles[0]?.recetas)
        ? recetaDetalles[0]?.recetas[0]
        : recetaDetalles[0]?.recetas;

      if (!receta) continue;

      let subtotalAnterior = 0;
      let subtotalNuevo = 0;
      const ingredientesAfectados = new Set<string>();

      for (const detalle of recetaDetalles) {
        const recurso = Array.isArray(detalle.productos)
          ? detalle.productos[0]
          : detalle.productos;
        const variacion = variacionesPorProducto.get(Number(detalle.ingrediente_id));
        const cantidad = numero(detalle.cantidad);
        const iva = numero(recurso?.iva_porcentaje);
        const adicional = numero(recurso?.impuesto_adicional_porcentaje);
        const factorImpuestos = 1 + iva / 100 + adicional / 100;
        const costoBase = numero(recurso?.costo_unitario);
        const costoAnterior = variacion?.costo_anterior ?? costoBase;
        const costoNuevo = variacion?.costo_nuevo ?? costoBase;

        subtotalAnterior += cantidad * costoAnterior * factorImpuestos;
        subtotalNuevo += cantidad * costoNuevo * factorImpuestos;

        if (variacion) {
          ingredientesAfectados.add(recurso?.nombre || variacion.nombre);
        }
      }

      const indirectos = numero(receta.costos_indirectos_porcentaje);
      const costoAnteriorTotal = subtotalAnterior * (1 + indirectos / 100);
      const costoNuevoTotal = subtotalNuevo * (1 + indirectos / 100);
      const rendimientoKg = numero(receta.rendimiento_kg);
      const unidades = numero(receta.unidades_producidas);
      const costoKgAnterior =
        rendimientoKg > 0 ? costoAnteriorTotal / rendimientoKg : 0;
      const costoKgNuevo =
        rendimientoKg > 0 ? costoNuevoTotal / rendimientoKg : 0;
      const costoUnidadAnterior =
        unidades > 0 ? costoAnteriorTotal / unidades : 0;
      const costoUnidadNuevo =
        unidades > 0 ? costoNuevoTotal / unidades : 0;
      const productoTerminado = Array.isArray(receta.productos)
        ? receta.productos[0]
        : receta.productos;

      afectadas.push({
        receta_id: recetaId,
        receta_nombre: receta.nombre,
        producto_nombre: productoTerminado?.nombre || receta.nombre,
        ingredientes_afectados: [...ingredientesAfectados],
        costo_kg_anterior: costoKgAnterior,
        costo_kg_nuevo: costoKgNuevo,
        costo_unidad_anterior: costoUnidadAnterior,
        costo_unidad_nuevo: costoUnidadNuevo,
        precio_sugerido_anterior: calcularPrecioSugerido(
          costoUnidadAnterior,
          productoTerminado
        ),
        precio_sugerido_nuevo: calcularPrecioSugerido(
          costoUnidadNuevo,
          productoTerminado
        ),
        variacion_porcentaje:
          costoUnidadAnterior > 0
            ? ((costoUnidadNuevo - costoUnidadAnterior) / costoUnidadAnterior) * 100
            : 0,
      });
    }

    setRecetasAfectadas(
      afectadas.sort(
        (a, b) => Math.abs(b.variacion_porcentaje) - Math.abs(a.variacion_porcentaje)
      )
    );
    setCargandoRecetasAfectadas(false);
  }

  async function calcularVariacionesPrevias() {
    const itemsValidos = consolidarItemsValidos();

    if (itemsValidos.length === 0) {
      alert('Agrega productos validos para ver variacion de costos.');
      return;
    }

    const variaciones = calcularVariaciones(itemsValidos);

    setVariacionesCompra(variaciones);
    setMostrarVariaciones(true);
    await cargarRecetasAfectadas(variaciones);
  }

  async function cargarCostosFactura({ factura, proveedor, productos: seleccionados, nuevos, presentaciones }: CargaFactura) {
    if (guardando || loading) throw new Error('Espera a que termine la operación actual.');
    if (items.length || mostrarCrearProducto) throw new Error('Guarda o quita los productos pendientes del formulario antes de cargar esta factura.');
    const tipoNuevoPorLinea = new Map(nuevos.map(item => [item.indice, item.tipo_producto]));
    const nombreNuevoPorLinea = new Map(nuevos.map(item => [item.indice, item.nombre?.trim()]));
    const materiaPrimaNuevaPorLinea = new Map(nuevos.map(item => [item.indice, Boolean(item.es_materia_prima)]));
    const unidadBaseNuevaPorLinea = new Map(nuevos.map(item => [item.indice, item.unidad_base]));
    const unidadesCajaNuevaPorLinea = new Map(nuevos.map(item => [item.indice, item.undxcaja]));
    const contenidoNuevoPorLinea = new Map(nuevos.map(item => [item.indice, item.contenido_por_unidad]));
    const unidadContenidoNuevaPorLinea = new Map(nuevos.map(item => [item.indice, item.unidad_contenido]));
    const compraPorCajaPorLinea = new Map(presentaciones.map(item => [item.indice, item.compra_por_caja]));
    const nuevosItems: ItemCompra[] = factura.lineas.map((linea, indiceLinea) => {
      // La asociación viene del revisor de factura. Como respaldo se consulta el
      // catálogo ya cargado: así un ID numérico/restaurado no convierte un producto
      // existente en uno nuevo ni reemplaza su nombre por el de la factura.
      const producto = seleccionados.find(p => String(p.id) === String(linea.productoId))
        || productos.find(p => String(p.id) === String(linea.productoId));
      const tipoProductoNuevo = tipoNuevoPorLinea.get(indiceLinea);
      const nombreProductoNuevo = nombreNuevoPorLinea.get(indiceLinea);
      const esMateriaPrimaNueva = Boolean(materiaPrimaNuevaPorLinea.get(indiceLinea));
      const unidadBaseNueva = unidadBaseNuevaPorLinea.get(indiceLinea) || 'UN';
      const unidadesCajaNueva = Number(unidadesCajaNuevaPorLinea.get(indiceLinea));
      const contenidoNuevo = Number(contenidoNuevoPorLinea.get(indiceLinea));
      const unidadContenidoNueva = unidadContenidoNuevaPorLinea.get(indiceLinea);
      const compraPorCaja = Boolean(compraPorCajaPorLinea.get(indiceLinea));
      const codigoProveedor = linea.codigo.trim().toLocaleUpperCase('es-CL').replace(/[^\p{L}\p{N}]/gu, '');
      if (!producto && !tipoProductoNuevo) throw new Error('Falta asociar un producto o definir el tipo de uno nuevo.');
      if (!producto) {
        return {
          ...itemCompraVacio(),
          producto_id: `nuevo-importado-${indiceLinea}`,
          busqueda_producto: nombreProductoNuevo || linea.nombre,
          cantidad: String(linea.cantidad),
          costo_unitario: String(linea.montoNeto / linea.cantidad),
          costo_total: String(linea.montoNeto),
          nuevo_producto: true,
          familia_id_nueva: '',
          tipo_producto_nuevo: tipoProductoNuevo,
          es_materia_prima_nueva: esMateriaPrimaNueva,
          unidad_base_nueva: unidadBaseNueva,
          undxcaja: Number.isInteger(unidadesCajaNueva) && unidadesCajaNueva > 1 ? String(unidadesCajaNueva) : '',
          contenido_por_unidad_nuevo: Number.isFinite(contenidoNuevo) && contenidoNuevo > 0 ? String(contenidoNuevo) : '',
          unidad_contenido_nueva: unidadContenidoNueva || '',
          unidad_compra: compraPorCaja && unidadesCajaNueva > 1 ? 'caja' : 'unidad',
          codigo_proveedor: codigoProveedor || undefined,
        };
      }
      const { margen, tipoMargen } = configuracionMargenProducto(producto);
      const itemImportado: ItemCompra = {
        ...itemCompraVacio(), producto_id: String(producto.id),
        busqueda_producto: producto.nombre, cantidad: String(linea.cantidad),
        costo_unitario: String(linea.montoNeto / linea.cantidad), costo_total: String(linea.montoNeto),
        margen_porcentaje: String(margen || ''), tipo_margen: tipoMargen,
        unidad_base_catalogo: producto.unidad_base || 'UN',
        undxcaja: producto.undxcaja ? String(producto.undxcaja) : '',
        contenido_por_unidad_catalogo: producto.contenido_por_unidad ? String(producto.contenido_por_unidad) : '',
        unidad_contenido_catalogo: producto.unidad_contenido || '',
        unidad_compra: compraPorCaja && Number(producto.undxcaja) > 1 ? 'caja' : 'unidad',
        codigo_proveedor: codigoProveedor || undefined,
      };
      const costoVenta = desgloseIva(
        costoUnitarioEfectivo(itemImportado),
        ivaPorcentaje,
        false
      ).total;

      return {
        ...itemImportado,
        // El precio se propone con el costo recién leído, no con un precio antiguo
        // (o vacío) de la ficha. El usuario aún puede ajustarlo en la grilla.
        precio_venta: String(
          precioVentaDesdeMargen(
            costoVenta,
            margen,
            tipoMargen,
            redondeoVentaProducto(producto)
          ) || ''
        ),
      };
    });
    setProductos(actuales => {
      const mapa = new Map(actuales.map(p => [p.id, p]));
      seleccionados.forEach(p => mapa.set(p.id, p));
      return [...mapa.values()];
    });
    setProveedorId(proveedor.id);
    setProveedorTexto(proveedor.nombre_fantasia || proveedor.razon_social);
    setNumeroFactura(factura.folio);
    setFechaFactura(factura.fecha || new Date().toISOString().slice(0, 10));
    setTipoDocumento(factura.tipo === '34' ? 'factura_exenta' : 'factura');
    // El lector convierte cada línea a neto; no modificar la preferencia del proveedor.
    setPrecioIvaIncluido(false);
    setItems(nuevosItems);
    setResultadosBusqueda({});
    setIndiceBusquedaActivo(null);
  }

  async function guardarCompra() {
    if (guardadoFamiliaEnCurso.current) return;
    const empresa = await obtenerEmpresaActual();

    if (!empresa) {
      alert('No se pudo identificar la empresa.');
      return;
    }

    let itemsTrabajo = [...items];
    let productosTrabajo = [...productos];
    const nuevosPendientes = itemsTrabajo.filter((item) => item.nuevo_producto);

    const lineaSinCantidad = itemsTrabajo.find((item) =>
      (item.producto_id || item.nuevo_producto || item.busqueda_producto.trim()) &&
      (!Number.isFinite(numero(item.cantidad)) || numero(item.cantidad) <= 0)
    );
    if (lineaSinCantidad && !productoDesdeInforme) {
      alert(`Ingresa una cantidad mayor que cero para ${lineaSinCantidad.busqueda_producto || 'el producto'}, o elimina la línea antes de registrar la factura.`);
      return;
    }

    const unidadesCajaInvalidas = itemsTrabajo.some(
      (item) =>
        item.undxcaja &&
        (!Number.isInteger(Number(item.undxcaja)) || Number(item.undxcaja) <= 0)
    );

    if (unidadesCajaInvalidas) {
      alert('Las unidades por caja deben ser un número entero mayor que cero.');
      return;
    }

    // Se revisa antes de crear productos o mover stock: el mismo folio puede
    // existir para proveedores distintos, pero no debe registrarse dos veces
    // para el mismo proveedor y tipo de documento.
    if (!productoDesdeInforme && proveedorId && numeroFactura.trim()) {
      setGuardando(true);
      const { data: documentosMismoFolio, error: errorDocumentoDuplicado } =
        await supabase
          .from('compras')
          .select('id,proveedor,numero_factura,fecha,tipo_documento,total')
          .eq('empresa_id', empresa.id)
          .eq('numero_factura', numeroFactura.trim())
          .eq('tipo_documento', tipoDocumento)
          .limit(20);
      setGuardando(false);

      if (errorDocumentoDuplicado) {
        alert(
          `No se pudo verificar si el documento ya estaba registrado: ${errorDocumentoDuplicado.message}`
        );
        return;
      }

      const proveedorSeleccionado = proveedores.find(
        (proveedor) => proveedor.id === proveedorId
      );
      const nombresProveedor = new Set(
        [
          proveedorTexto,
          proveedorSeleccionado?.razon_social,
          proveedorSeleccionado?.nombre_fantasia,
        ]
          .filter((nombre): nombre is string => Boolean(nombre?.trim()))
          .map(normalizarTexto)
      );
      const documentoDuplicado = (documentosMismoFolio || []).find((compra) =>
        nombresProveedor.has(normalizarTexto(String(compra.proveedor || '')))
      );

      if (documentoDuplicado) {
        alert(
          `${etiquetaDocumentoCompra(tipoDocumento)} Nº ${numeroFactura.trim()} ya fue registrada para este proveedor el ${formatearFecha(documentoDuplicado.fecha)} por ${dinero(numero(documentoDuplicado.total))}. No se modificó stock ni costos.`
        );
        return;
      }
    }

    if (nuevosPendientes.length > 0) {
      if (!proveedorId) {
        alert('Selecciona el proveedor en la parte superior.');
        return;
      }

      setGuardando(true);

      for (const itemNuevo of nuevosPendientes) {
        const datosNombre = separarUnidadesCaja(
          itemNuevo.busqueda_producto,
          itemNuevo.undxcaja
        );
        const nombre = datosNombre.nombre;
        const familiaId = itemNuevo.familia_id_nueva;
        const familia = familias.find((item) => item.id === familiaId);
        const tipoProducto = itemNuevo.tipo_producto_nuevo || 'producto';
        const categoria =
          tipoProducto === 'producto'
            ? 'Productos'
            : tipoProducto === 'ingrediente'
              ? 'Materias primas'
              : 'Insumos';
        const costoNeto = desgloseIva(
          numero(itemNuevo.costo_unitario),
          ivaPorcentaje,
          precioIvaIncluido
        ).neto;

        if (!nombre || !familiaId || costoNeto <= 0) {
          setGuardando(false);
          alert('Completa el nombre, la familia y el costo del producto nuevo.');
          return;
        }

        let codigo = '';
        try {
          codigo = await generarCodigoProductoCompra(
            empresa.id,
            nombre,
            familiaId,
            tipoProducto
          );
        } catch (error) {
          setGuardando(false);
          alert(error instanceof Error ? error.message : 'No se pudo generar el codigo.');
          return;
        }

        const margenIngresado = numero(itemNuevo.margen_porcentaje);
        const usaMargenFamilia =
          margenIngresado === numero(familia?.margen_porcentaje) &&
          itemNuevo.tipo_margen === (familia?.tipo_margen || 'markup');

        const { data: productoCreado, error: errorProductoNuevo } = await supabase
          .from('productos')
          .insert({
            empresa_id: empresa.id,
            proveedor_id: proveedorId,
            codigo,
            nombre,
            undxcaja: datosNombre.undxcaja,
            descripcion: '',
            precio: numero(itemNuevo.precio_venta),
            categoria,
            imagen: null,
            destacado: false,
            slug: crearSlug(nombre),
            tipo_producto: tipoProducto,
            es_materia_prima: tipoProducto === 'ingrediente' || Boolean(itemNuevo.es_materia_prima_nueva),
            familia_id: familiaId,
            unidad_base: itemNuevo.unidad_base_nueva || 'UN',
            contenido_por_unidad: numero(itemNuevo.contenido_por_unidad_nuevo) || null,
            unidad_contenido: itemNuevo.unidad_contenido_nueva || null,
            costo_unitario: costoNeto,
            iva_porcentaje: Number(empresa.iva_porcentaje ?? 19),
            impuesto_adicional_porcentaje: 0,
            stock_actual: 0,
            stock_minimo: 0,
            activo: true,
            controla_stock: true,
            usar_configuracion_familia: usaMargenFamilia,
            margen_personalizado: usaMargenFamilia ? null : margenIngresado || null,
            tipo_margen_personalizado: usaMargenFamilia
              ? null
              : itemNuevo.tipo_margen,
          })
          .select(`
            id,codigo,nombre,tipo_producto,familia_id,unidad_base,undxcaja,contenido_por_unidad,unidad_contenido,stock_actual,
            costo_unitario,precio,proveedor_id,controla_stock,
            usar_configuracion_familia,margen_personalizado,tipo_margen_personalizado
          `)
          .single();

        if (errorProductoNuevo || !productoCreado) {
          setGuardando(false);
          alert(errorProductoNuevo?.message || 'No se pudo crear el producto.');
          return;
        }

        const productoNormalizado = productoCreado as Producto;
        productosTrabajo.push(productoNormalizado);
        itemsTrabajo = itemsTrabajo.map((item) =>
          item === itemNuevo
            ? {
                ...item,
                producto_id: String(productoNormalizado.id),
                busqueda_producto: `${productoNormalizado.nombre} - producto`,
                nuevo_producto: false,
                familia_id_nueva: '',
              }
            : item
        );
      }

      setProductos(
        [...productosTrabajo].sort((a, b) => a.nombre.localeCompare(b.nombre))
      );
      setItems(itemsTrabajo);
    }

    const itemsConsolidados = consolidarItemsValidos(itemsTrabajo);

    if (itemsConsolidados.length === 0) {
      const productoId = itemsTrabajo.find((item) => item.producto_id)?.producto_id;

      if (productoDesdeInforme && productoId && proveedorId) {
        setGuardando(true);
        const { error } = await supabase
          .from('productos')
          .update({ proveedor_id: proveedorId })
          .eq('id', Number(productoId));

        setGuardando(false);
        if (error) {
          alert(error.message);
          return;
        }

        window.location.assign('/admin/informes/precios');
        return;
      }

      if (productoDesdeInforme && !proveedorId) {
        alert('Selecciona un proveedor para este producto.');
        return;
      }

      alert('Agrega productos y costos válidos.');
      return;
    }

    if (!proveedorId || !numeroFactura.trim()) {
      alert('Selecciona el proveedor e ingresa el número de factura.');
      return;
    }

    const variacionesPrevias = calcularVariaciones(
      itemsConsolidados,
      productosTrabajo
    );
    const variacionesAnormales = variacionesPrevias.filter((variacion) =>
      variacionCostoEsAnormal(
        variacion.costo_anterior,
        variacion.costo_nuevo
      )
    );

    if (variacionesAnormales.length > 0) {
      setVariacionesCompra(variacionesPrevias);
      setMostrarVariaciones(true);
      void cargarRecetasAfectadas(variacionesPrevias);

      const detalle = variacionesAnormales
        .slice(0, 4)
        .map(
          (variacion) =>
            `• ${variacion.nombre}: ${dinero(variacion.costo_anterior)} → ${dinero(variacion.costo_nuevo)} (${variacion.variacion_porcentaje > 0 ? '+' : ''}${variacion.variacion_porcentaje.toLocaleString('es-CL', { maximumFractionDigits: 1 })}%)`
        )
        .join('\n');
      const adicionales =
        variacionesAnormales.length > 4
          ? `\n• y ${variacionesAnormales.length - 4} producto(s) más.`
          : '';
      const continuar = confirm(
        `ALERTA DE COSTO: hay ${variacionesAnormales.length} variación(es) igual o superior a ${UMBRAL_ALERTA_VARIACION_COSTO}%.\n\n${detalle}${adicionales}\n\nEl precio de venta no cambiará automáticamente. Revisa la variación y confirma solo si la factura está correcta.`
      );
      if (!continuar) {
        setGuardando(false);
        return;
      }
    }

    setGuardando(true);

    const { data: compra, error: errorCompra } = await supabase
      .from('compras')
      .insert({
        empresa_id: empresa.id,
        proveedor: proveedorTexto.trim(),
        numero_factura: numeroFactura.trim(),
        fecha: fechaFactura,
        tipo_documento: tipoDocumento,
        fecha_vencimiento: fechaVencimiento || null,
        condicion_pago: condicionPago,
        orden_compra: ordenCompra.trim() || null,
        referencia: referenciaDocumento.trim() || null,
        observaciones: observacionesFactura.trim() || null,
        subtotal_productos: resumenFactura.netoProductos,
        valor_despacho: resumenFactura.despacho,
        impuesto_adicional: resumenFactura.impuestoAdicional,
        descuento: resumenFactura.descuento,
        total: totalCompra,
      })
      .select('id')
      .single();

    if (errorCompra || !compra) {
      alert(errorCompra?.message || 'No se pudo registrar la factura.');
      setGuardando(false);
      return;
    }

    const detallesFactura = itemsTrabajo
      .filter(
        (item) =>
          item.producto_id &&
          numero(item.cantidad) > 0 &&
          numero(item.costo_unitario) > 0
      )
      .map((item) => {
        const costo = desgloseIva(
          costoUnitarioCompra(item),
          ivaPorcentaje,
          precioIvaIncluido
        ).neto;
        return {
          compra_id: compra.id,
          producto_id: Number(item.producto_id),
          cantidad: numero(item.cantidad),
          costo_unitario: costo,
          subtotal: costo * numero(item.cantidad),
        };
      });
    const { error: errorDetalle } = await supabase
      .from('compra_detalle')
      .insert(detallesFactura);
    if (errorDetalle) {
      alert(errorDetalle.message);
      setGuardando(false);
      return;
    }

    const variacionesRegistradas = calcularVariaciones(
      itemsConsolidados,
      productosTrabajo
    );
    const variacionesPorProducto = new Map(
      variacionesRegistradas.map((item) => [item.producto_id, item])
    );
    const historialesCreados: UltimaCompraProducto[] = [];
    const productoIdsCompra = itemsConsolidados.map((item) =>
      Number(item.producto_id)
    );
    const { data: historialExistente, error: errorHistorialExistente } =
      await supabase
        .from('producto_costos_historial')
        .select('producto_id')
        .eq('empresa_id', empresa.id)
        .in('producto_id', productoIdsCompra);

    if (errorHistorialExistente) {
      alert(errorHistorialExistente.message);
      setGuardando(false);
      return;
    }

    const productosConHistorial = new Set(
      (historialExistente || []).map((item) => Number(item.producto_id))
    );
    const fechaCompra = new Date();

    for (const item of itemsConsolidados) {
      const producto = productosTrabajo.find((p) => String(p.id) === String(item.producto_id));

      if (!producto) continue;

      const itemIngresado = itemsTrabajo.find(
        (detalle) => String(detalle.producto_id) === String(producto.id)
      );
      const precioVenta = numero(itemIngresado?.precio_venta);
      const margenIngresado = numero(itemIngresado?.margen_porcentaje);

      const variacion = variacionesPorProducto.get(producto.id);
      const cantidad = item.cantidad;
      const stockAnterior = numero(producto.stock_actual);
      const costoAnterior = variacion?.costo_anterior ?? numero(producto.costo_unitario);
      const costoCompra = variacion?.costo_compra ?? item.costo_unitario;
      const variacionPorcentaje = variacion?.variacion_porcentaje ?? 0;
      const familiaProducto = familias.find(
        (familia) => familia.id === producto.familia_id
      );
      const margenFamilia = numero(familiaProducto?.margen_porcentaje);
      const tipoMargenIngresado = itemIngresado?.tipo_margen || 'markup';
      const margenEsPersonalizado =
        margenIngresado > 0 &&
        (producto.usar_configuracion_familia === false ||
          margenIngresado !== margenFamilia ||
          tipoMargenIngresado !== (familiaProducto?.tipo_margen || 'markup'));

      if (
        !productosConHistorial.has(producto.id) &&
        costoAnterior > 0 &&
        (costoAnterior !== costoCompra ||
          numero(producto.precio) !== precioVenta)
      ) {
        const { margen: margenFichaAnterior } =
          configuracionMargenProducto(producto);
        const { data: fichaAnterior, error: errorFichaAnterior } = await supabase
          .from('producto_costos_historial')
          .insert({
            empresa_id: empresa.id,
            producto_id: producto.id,
            costo_anterior: costoAnterior,
            costo_nuevo: costoAnterior,
            variacion_porcentaje: 0,
            margen_porcentaje: margenFichaAnterior || null,
            precio_venta: numero(producto.precio) || null,
            referencia_tipo: 'ficha_anterior',
            created_at: new Date(fechaCompra.getTime() - 1000).toISOString(),
          })
          .select('id,producto_id,created_at,costo_nuevo,margen_porcentaje,precio_venta')
          .single();

        if (errorFichaAnterior) {
          alert(errorFichaAnterior.message);
          setGuardando(false);
          return;
        }

        historialesCreados.push({
          id: fichaAnterior.id,
          producto_id: Number(fichaAnterior.producto_id),
          fecha: fichaAnterior.created_at,
          precio: numero(fichaAnterior.costo_nuevo),
          margen_porcentaje:
            fichaAnterior.margen_porcentaje === null
              ? null
              : numero(fichaAnterior.margen_porcentaje),
          precio_venta:
            fichaAnterior.precio_venta === null
              ? null
              : numero(fichaAnterior.precio_venta),
          origen: 'ficha_anterior',
        });
        productosConHistorial.add(producto.id);
      }

      const { error: errorProducto } = await supabase
        .from('productos')
        .update({
          stock_actual: stockAnterior + cantidad,
          costo_unitario: costoCompra,
          precio: precioVenta || numero(producto.precio),
          unidad_base: itemIngresado?.unidad_base_catalogo || producto.unidad_base || 'UN',
          contenido_por_unidad:
            itemIngresado?.contenido_por_unidad_catalogo !== undefined
              ? numero(itemIngresado.contenido_por_unidad_catalogo) || null
              : producto.contenido_por_unidad || null,
          unidad_contenido:
            itemIngresado?.unidad_contenido_catalogo || producto.unidad_contenido || null,
          undxcaja:
            itemIngresado?.undxcaja !== undefined
              ? numero(itemIngresado.undxcaja) || null
              : producto.undxcaja || null,
          proveedor_id: proveedorId || producto.proveedor_id || null,
          ...(margenIngresado > 0
            ? {
                usar_configuracion_familia: !margenEsPersonalizado,
                margen_personalizado: margenEsPersonalizado
                  ? margenIngresado
                  : producto.margen_personalizado,
                tipo_margen_personalizado: margenEsPersonalizado
                  ? tipoMargenIngresado
                  : producto.tipo_margen_personalizado,
              }
            : {}),
        })
        .eq('id', producto.id);

      if (errorProducto) {
        alert(errorProducto.message);
        setGuardando(false);
        return;
      }

      if (producto.controla_stock) {
        const { error: errorMovimiento } = await supabase
          .from('movimientos_stock')
          .insert({
            empresa_id: empresa.id,
            producto_id: producto.id,
            tipo_movimiento: 'compra',
            cantidad,
            referencia_tipo: 'compra',
            referencia_id: compra.id,
            observacion: `Factura ${numeroFactura.trim()}`,
          });
        if (errorMovimiento) {
          alert(errorMovimiento.message);
          setGuardando(false);
          return;
        }
      }

      const { data: historialCreado, error: errorHistorialCosto } = await supabase
        .from('producto_costos_historial')
        .insert({
          empresa_id: empresa.id,
          producto_id: producto.id,
          costo_anterior: costoAnterior,
          costo_nuevo: costoCompra,
          variacion_porcentaje: variacionPorcentaje,
          margen_porcentaje: margenIngresado || null,
          precio_venta: precioVenta || null,
          referencia_tipo: 'compra',
          referencia_id: compra.id,
          created_at: fechaCompra.toISOString(),
        })
        .select('id,producto_id,created_at,costo_anterior,costo_nuevo,margen_porcentaje,precio_venta')
        .single();

      if (errorHistorialCosto) {
        alert(errorHistorialCosto.message);
        setGuardando(false);
        return;
      }

      historialesCreados.push({
        id: historialCreado.id,
        producto_id: Number(historialCreado.producto_id),
        fecha: historialCreado.created_at,
        precio: numero(historialCreado.costo_nuevo),
        costo_anterior: numero(historialCreado.costo_anterior),
        margen_porcentaje:
          historialCreado.margen_porcentaje === null
            ? null
            : numero(historialCreado.margen_porcentaje),
        precio_venta:
          historialCreado.precio_venta === null
            ? null
            : numero(historialCreado.precio_venta),
      });
    }

    const equivalenciasPorCodigo = new Map<string, {
      empresa_id: string;
      proveedor_id: string;
      producto_id: number;
      codigo_proveedor: string;
      compra_por_caja: boolean;
    }>();
    for (const item of itemsTrabajo) {
      const codigoProveedor = item.codigo_proveedor?.trim();
      const productoId = Number(item.producto_id);
      if (!codigoProveedor || !Number.isFinite(productoId) || productoId <= 0) continue;
      equivalenciasPorCodigo.set(codigoProveedor, {
        empresa_id: empresa.id,
        proveedor_id: proveedorId,
        producto_id: productoId,
        codigo_proveedor: codigoProveedor,
        compra_por_caja: item.unidad_compra === 'caja',
      });
    }
    if (equivalenciasPorCodigo.size) {
      const { error: errorEquivalencias } = await supabase
        .from('productos_proveedor')
        .upsert([...equivalenciasPorCodigo.values()], {
          onConflict: 'empresa_id,proveedor_id,codigo_proveedor',
        });
      if (errorEquivalencias) {
        console.error('No se pudieron guardar los códigos del proveedor.', errorEquivalencias);
        alert('La factura se registró, pero no se pudieron guardar sus códigos de proveedor para la próxima importación.');
      }
    }

    // El lote ya fue guardado: la siguiente carga debe empezar sin valores anteriores.
    setItems([]);
    eliminarBorradorLocal('');
    setResultadosBusqueda({});
    setIndiceBusquedaActivo(null);
    setFocoPendiente(null);
    setUltimasCompras((actuales) => {
      const siguientes = { ...actuales };

      for (const historial of historialesCreados) {
        const anteriores = siguientes[historial.producto_id] || [];
        siguientes[historial.producto_id] = [
          historial,
          ...anteriores.filter((item) => item.id !== historial.id),
        ].slice(0, 5);
      }

      return siguientes;
    });
    await cargarUltimasCompras(
      historialesCreados.map((historial) => historial.producto_id),
      true
    );
    setVariacionesCompra(variacionesRegistradas);
    setMostrarVariaciones(true);
    await cargarRecetasAfectadas(variacionesRegistradas);

    await cargarProductos(false);

    setGuardando(false);
    setNumeroFactura('');
    setFechaVencimiento('');
    setOrdenCompra('');
    setReferenciaDocumento('');
    setObservacionesFactura('');
    setDescuentoFactura('');
    setValorDespachoFactura('');
    setImpuestoAdicionalFactura('');
    if (productoDesdeInforme) {
      window.location.assign('/admin/informes/precios');
    }
  }

  return (
    <>
      <h1 className="text-2xl font-black text-maruxa-chocolate md:text-3xl">
        Inventario <span className="text-maruxa-rojo">·</span> Ingreso de factura de compra
      </h1>

      {borradorDisponible ? (
        <section className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="font-black">Hay una factura sin registrar guardada en este equipo.</p>
            <p className="mt-1 text-sm font-bold">
              Último guardado: {new Date(borradorDisponible.guardado_en).toLocaleString('es-CL')}.
              Recuperarla no registra la factura ni modifica el stock.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={recuperarBorrador} className="h-10 rounded-md bg-[#A51F2B] px-4 text-sm font-black text-white">
              Recuperar borrador
            </button>
            <button type="button" onClick={descartarBorradorLocal} className="inline-flex h-10 items-center gap-2 rounded-md border border-amber-800/35 bg-white px-4 text-sm font-black text-amber-950">
              <Trash2 className="h-4 w-4" /> Descartar
            </button>
          </div>
        </section>
      ) : (
        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-[#4B2818]/15 bg-white p-4 md:flex-row md:items-center md:justify-between">
          <p className="text-sm font-bold text-maruxa-cafe/70">
            {mensajeBorrador || 'El formulario se respalda automáticamente en este equipo. No se registra nada hasta confirmar la factura.'}
          </p>
          <button type="button" onClick={() => guardarBorradorLocal(true)} className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-[#A51F2B]/35 px-4 text-sm font-black text-[#A51F2B]">
            <Save className="h-4 w-4" /> Guardar borrador
          </button>
        </div>
      )}

      <ImportarFactura onApply={cargarCostosFactura} />

      {comprasRecientes.length > 0 && (
        <section className="mt-4 overflow-hidden rounded-[28px] border border-[#4B2818]/15 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#4B2818]/10 px-5 py-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[.18em] text-maruxa-rojo">
                Control de compras
              </p>
              <h2 className="mt-1 text-lg font-black text-maruxa-chocolate">
                Últimos documentos registrados
              </h2>
            </div>
            <span className="rounded-full bg-maruxa-crema px-3 py-1 text-[11px] font-black text-maruxa-cafe/70">
              Últimos {comprasRecientes.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[760px] w-full text-left text-sm">
              <thead className="bg-[#FFF8ED] text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/65">
                <tr>
                  <th className="px-5 py-3">Fecha</th>
                  <th className="px-4 py-3">Documento</th>
                  <th className="px-4 py-3">Proveedor</th>
                  <th className="px-4 py-3">Pago / vencimiento</th>
                  <th className="px-5 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {comprasRecientes.map((compra) => (
                  <tr key={compra.id} className="border-t border-[#4B2818]/10 hover:bg-maruxa-crema/30">
                    <td className="px-5 py-3 font-bold text-maruxa-chocolate">
                      {formatearFecha(compra.fecha)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="block font-black text-maruxa-chocolate">
                        {etiquetaDocumentoCompra(compra.tipo_documento)}
                      </span>
                      <span className="text-xs font-bold text-maruxa-cafe/60">
                        {compra.numero_factura ? `Nº ${compra.numero_factura}` : 'Sin folio'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold text-maruxa-chocolate">
                      {compra.proveedor || 'Sin proveedor'}
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-maruxa-cafe/70">
                      <span className="block">
                        {compra.condicion_pago || 'Sin condición'}
                      </span>
                      {compra.fecha_vencimiento && (
                        <span className="block text-maruxa-rojo">
                          Vence {formatearFecha(compra.fecha_vencimiento)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right font-black text-maruxa-chocolate">
                      {dinero(numero(compra.total))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="mt-4 rounded-[34px] bg-white p-6 shadow-premium [overflow-anchor:none]">
        {loading ? (
          <p className="font-black">Cargando productos...</p>
        ) : (
          <>
            <div className="rounded-[28px] border border-[#4B2818]/15 bg-[#FFF8ED] p-5">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-[11px] font-black uppercase tracking-[.18em] text-maruxa-rojo">Documento de compra</p>
                  <h2 className="mt-1 text-lg font-black text-maruxa-chocolate">Identificación y condiciones comerciales</h2>
                </div>
                <span className="rounded-full bg-white px-3 py-1 text-[11px] font-black text-maruxa-cafe/65">Paso 1 de 3</span>
              </div>
              <div className="grid gap-3 md:grid-cols-12">
              <label className="grid gap-1.5 md:col-span-2">
                <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Tipo documento</span>
                <select value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value)} className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate">
                  <option value="factura">Factura</option>
                  <option value="factura_exenta">Factura exenta</option>
                  <option value="nota_credito">Nota de crédito</option>
                  <option value="guia_despacho">Guía de despacho</option>
                  <option value="otro">Otro documento</option>
                </select>
              </label>
              <label className="grid gap-1.5 md:col-span-2">
                <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Fecha factura</span>
                <input type="date" value={fechaFactura} onChange={(e) => setFechaFactura(e.target.value)} className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate" />
              </label>
              <label className="grid gap-1.5 md:col-span-2">
                <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Vencimiento</span>
                <input type="date" value={fechaVencimiento} onChange={(e) => setFechaVencimiento(e.target.value)} className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate" />
              </label>
              <label className="grid gap-1.5 md:col-span-2">
                <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Folio / N° documento</span>
                <input value={numeroFactura} onChange={(e) => setNumeroFactura(e.target.value)} placeholder="Ej. 12345" className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate" />
              </label>
              <label className="grid gap-1.5 md:col-span-2">
                <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Condición de pago</span>
                <select value={condicionPago} onChange={(e) => setCondicionPago(e.target.value)} className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate">
                  <option value="contado">Contado</option>
                  <option value="credito_15">Crédito 15 días</option>
                  <option value="credito_30">Crédito 30 días</option>
                  <option value="credito_60">Crédito 60 días</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="otro">Otra condición</option>
                </select>
              </label>
              <div className="relative grid gap-1.5 md:col-span-4">
              <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">
                Proveedor
              </span>
              <input
                value={proveedorTexto}
                onFocus={() => setMostrarProveedores(true)}
                onBlur={() =>
                  setTimeout(() => setMostrarProveedores(false), 150)
                }
                onChange={(e) => {
                  setProveedorTexto(e.target.value);
                  setProveedorId('');
                  setPrecioIvaIncluido(false);
                  setMostrarProveedores(true);
                }}
                placeholder="Buscar proveedor existente..."
                autoComplete="off"
                className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate"
              />
              {mostrarProveedores && (
                <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-2xl border bg-white shadow-xl">
                  {buscandoProveedores ? (
                    <p className="px-4 py-3 text-sm font-bold text-gray-500">
                      Buscando proveedores...
                    </p>
                  ) : proveedores.length > 0 ? (
                    proveedores.map((proveedor) => (
                      <button
                        key={proveedor.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void seleccionarProveedor(proveedor)}
                        className="block w-full px-4 py-3 text-left text-sm font-bold hover:bg-maruxa-crema"
                      >
                        <span className="block">
                          {proveedor.nombre_fantasia || proveedor.razon_social}
                        </span>
                        {proveedor.nombre_fantasia && (
                          <span className="mt-0.5 block text-[11px] font-bold text-maruxa-cafe/55">
                            {proveedor.razon_social}
                          </span>
                        )}
                      </button>
                    ))
                  ) : (
                    <p className="px-4 py-3 text-sm font-bold text-gray-500">
                      No se encontraron proveedores.
                    </p>
                  )}
                </div>
              )}
              </div>
              </div>

              <div className="mt-4 grid gap-3 border-t border-maruxa-cafe/10 pt-4 md:grid-cols-12">
                <label className="grid gap-1.5 md:col-span-3">
                  <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Orden de compra</span>
                  <input value={ordenCompra} onChange={(e) => setOrdenCompra(e.target.value)} placeholder="Ej. OC-1042" className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate" />
                </label>
                <label className="grid gap-1.5 md:col-span-3">
                  <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Guía / referencia</span>
                  <input value={referenciaDocumento} onChange={(e) => setReferenciaDocumento(e.target.value)} placeholder="Guía, recepción u otra referencia" className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate" />
                </label>
                <label className="grid gap-1.5 md:col-span-6">
                  <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Observaciones internas</span>
                  <input value={observacionesFactura} onChange={(e) => setObservacionesFactura(e.target.value)} placeholder="Notas para administración, recepción o bodega" className="rounded-2xl border bg-white px-4 py-3 font-bold text-maruxa-chocolate" />
                </label>
              </div>
            </div>

            {proveedorId && (
              <label className="mt-3 flex items-center gap-3 rounded-2xl border border-maruxa-rojo/15 bg-[#FFF8ED] px-4 py-3 text-sm font-black text-maruxa-chocolate">
                <input
                  type="checkbox"
                  checked={precioIvaIncluido}
                  onChange={(e) => cambiarPrecioIvaProveedor(e.target.checked)}
                  className="h-4 w-4 accent-maruxa-rojo"
                />
                Precio IVA incluido
                <span className="ml-auto text-xs font-bold text-maruxa-cafe/60">
                  {precioIvaIncluido
                    ? 'Ingresar valor bruto'
                    : 'Ingresar valor neto + IVA'}
                </span>
              </label>
            )}

            <div className="mt-6 rounded-[28px] bg-maruxa-crema p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h3 className="text-xl font-black text-maruxa-chocolate">Detalle de la factura</h3>
                  <p className="mt-1 text-xs font-semibold text-maruxa-cafe/65">Revisa la cantidad, el costo y el precio de venta de cada producto.</p>
                </div>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={aplicarMargenPrimeroATodos}
                    disabled={!items[0]?.margen_porcentaje?.trim() || guardando}
                    className="w-fit rounded-xl border border-maruxa-rojo/25 bg-white px-4 py-2 text-xs font-black text-maruxa-rojo hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Aplicar primer margen a todos
                  </button>
                )}
              </div>

              <div className="mt-4 grid gap-3">
              <div className="hidden w-full grid-cols-[minmax(160px,1fr)_105px_90px_65px_65px_75px_90px_65px_60px_70px_60px_80px_70px] items-center gap-2 rounded-xl bg-[#4B2818] px-3 py-3 2xl:grid">
                {['Producto', 'Familia', 'Tipo', 'Cant.', 'Unid./caja', 'Compra', 'Costo', 'Neto', 'IVA', 'Total', 'Margen', 'P. venta', 'Acción'].map((titulo) => (
                  <span key={titulo} className="min-w-0 text-[9px] font-black uppercase tracking-wide text-white">
                    {titulo}
                  </span>
                ))}
              </div>
              {items.length === 0 && !mostrarCrearProducto && (
                <div className="rounded-2xl border border-dashed border-maruxa-rojo/25 bg-white px-5 py-8 text-center">
                  <p className="font-black text-maruxa-chocolate">
                    Presiona Agregar producto para comenzar.
                  </p>
                  <p className="mt-1 text-xs font-bold text-maruxa-cafe/60">
                    Primero buscarás el producto; sus precios aparecerán solo después de seleccionarlo.
                  </p>
                </div>
              )}
              {mostrarCrearProducto && (
                <div
                  style={{ order: indiceItemCreacion ?? items.length }}
                  className="rounded-[24px] border-2 border-red-700/20 bg-white p-4 shadow-sm"
                >
                  <h4 className="text-lg font-black text-maruxa-chocolate">
                    Este producto no existe: créalo aquí
                  </h4>
                  <p className="mt-1 text-xs font-bold text-maruxa-cafe/65">
                    Se asociará al proveedor {proveedorTexto || 'seleccionado arriba'} y tomará el margen de la familia elegida.
                  </p>

                  <div className="mt-4 grid gap-4 md:grid-cols-12">
                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Codigo
                      </span>
                      <input
                        value={nuevoProducto.codigo}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            codigo: e.target.value,
                          })
                        }
                        placeholder="Codigo"
                        className="w-full rounded-2xl border px-4 py-3 font-bold uppercase"
                      />
                      <span className="text-[11px] font-bold text-maruxa-cafe/60">
                        Sugerido: {codigoSugeridoNuevoProducto}
                      </span>
                    </label>

                    <label className="relative grid gap-1 md:col-span-3">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Nombre
                      </span>
                      <input
                        value={nuevoProducto.nombre}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            nombre: e.target.value,
                          })
                        }
                        placeholder="Nombre"
                        className="w-full rounded-2xl border px-4 py-3 font-bold"
                      />

                      {nuevoProducto.nombre.trim().length >= 2 &&
                        (buscandoNuevoProducto ||
                          coincidenciasNuevoProducto.length > 0) && (
                        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-2xl border bg-white shadow-xl">
                          {buscandoNuevoProducto ? (
                            <div className="px-4 py-3 text-sm font-black text-gray-500">
                              Buscando...
                            </div>
                          ) : coincidenciasNuevoProducto.length > 0 ? (
                            coincidenciasNuevoProducto.map((producto) => (
                              <button
                                key={producto.id}
                                type="button"
                                onClick={() => {
                                  const { margen, tipoMargen } =
                                    configuracionMargenProducto(producto);
                                  const itemExistente = {
                                      producto_id: String(producto.id),
                                      busqueda_producto: `${producto.nombre} - ${producto.tipo_producto}`,
                                      cantidad: '1',
                                      costo_unitario: '',
                                      costo_total: '',
                                      margen_porcentaje: String(margen || ''),
                                      tipo_margen: tipoMargen,
                                      precio_venta: '',
                                      precio_listado: true,
                                      texto_listado_1: '',
                                      texto_listado_2: '',
                                    };
                                  setItems((actuales) =>
                                    indiceItemCreacion === null
                                      ? [...actuales, itemExistente]
                                      : actuales.map((item, indice) =>
                                          indice === indiceItemCreacion
                                            ? itemExistente
                                            : item
                                        )
                                  );
                                  setIndiceItemCreacion(null);
                                  setMostrarCrearProducto(false);
                                  setNuevoProducto({
                                    codigo: '',
                                    nombre: '',
                                    tipo_producto: 'producto',
                                    familia_id: '',
                                    unidad_base: 'KG',
                                    undxcaja: '',
                                    contenido_por_unidad: '',
                                    unidad_contenido: 'GR',
                                    costo_unitario: '',
                                    stock_actual: '',
                                    controla_stock: true,
                                  });
                                }}
                                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-bold hover:bg-maruxa-crema"
                              >
                                <span>
                                  {producto.codigo ? `${producto.codigo} | ` : ''}
                                  {producto.nombre}
                                </span>
                                <span className="text-xs text-gray-500">
                                  {producto.tipo_producto} - stock{' '}
                                  {numero(producto.stock_actual).toLocaleString('es-CL')}
                                </span>
                              </button>
                            ))
                          ) : null}
                        </div>
                      )}
                    </label>

                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Tipo
                      </span>
                      <select
                        value={nuevoProducto.tipo_producto}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            tipo_producto: e.target.value as TipoProductoCompra,
                          })
                        }
                        className="rounded-2xl border px-4 py-3 font-bold"
                      >
                        <option value="producto">Producto</option>
                        <option value="ingrediente">Materia prima</option>
                        <option value="envase">Insumo</option>
                      </select>
                    </label>

                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Unidades por caja
                      </span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={nuevoProducto.undxcaja}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            undxcaja: e.target.value,
                          })
                        }
                        placeholder="Ej: 36"
                        className="rounded-2xl border px-4 py-3 text-right font-bold"
                      />
                    </label>

                    <label className="grid gap-1 md:col-span-3">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Familia
                      </span>
                      <select
                        value={nuevoProducto.familia_id}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            familia_id: e.target.value,
                          })
                        }
                        className="rounded-2xl border px-4 py-3 font-bold"
                      >
                        <option value="">Familia</option>
                        {familias.map((familia) => (
                          <option key={familia.id} value={familia.id}>
                            {familia.nombre}
                          </option>
                        ))}
                      </select>
                      {familiaNuevoProducto && (
                        <span className="text-[11px] font-black text-maruxa-rojo">
                          Margen de familia: {entradaPorcentaje(familiaNuevoProducto.margen_porcentaje)} · {familiaNuevoProducto.tipo_margen === 'markup' ? 'Markup' : 'Margen comercial'}
                        </span>
                      )}
                    </label>

                    <label className="grid gap-1 md:col-span-2">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Unidad
                      </span>
                      <select
                        value={nuevoProducto.unidad_base}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            unidad_base: e.target.value,
                          })
                        }
                        className="rounded-2xl border px-4 py-3 font-bold"
                      >
                        <option value="KG">KG</option>
                        <option value="GR">GR</option>
                        <option value="LT">LT</option>
                        <option value="ML">ML</option>
                        <option value="UN">UN</option>
                      </select>
                    </label>

                    <label className="grid gap-1 md:col-span-3">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Costo proveedor{' '}
                        {precioIvaIncluido
                          ? 'bruto (IVA incluido)'
                          : 'neto + IVA'}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={entradaPeso(nuevoProducto.costo_unitario)}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            costo_unitario: valorPesoEntrada(e.target.value),
                          })
                        }
                        placeholder="$0"
                        className="rounded-2xl border px-4 py-3 text-right font-bold"
                      />
                    </label>

                    <label className="grid gap-1 md:col-span-3">
                      <span className="text-[11px] font-black uppercase tracking-wide text-maruxa-cafe/60">
                        Stock
                      </span>
                      <input
                        type="number"
                        value={nuevoProducto.stock_actual}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            stock_actual: e.target.value,
                          })
                        }
                        placeholder="0"
                        className="rounded-2xl border px-4 py-3 text-right font-bold"
                      />
                    </label>

                  </div>

                  <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <label className="flex items-center gap-3 text-sm font-black text-maruxa-chocolate">
                      <input
                        type="checkbox"
                        checked={nuevoProducto.controla_stock}
                        onChange={(e) =>
                          setNuevoProducto({
                            ...nuevoProducto,
                            controla_stock: e.target.checked,
                          })
                        }
                      />
                      Controla stock
                    </label>

                    <button
                      type="button"
                      onClick={crearProductoRapido}
                      className="rounded-full bg-red-700 px-8 py-3 text-sm font-black text-white shadow-lg"
                    >
                      Crear producto
                    </button>
                  </div>
                </div>
              )}

                {items.map((item, index) => {
                  if (
                    mostrarCrearProducto &&
                    indiceItemCreacion === index
                  ) {
                    return null;
                  }
                  const producto = productos.find((p) => String(p.id) === String(item.producto_id));
                  const esProductoNuevo = item.nuevo_producto === true;
                  const mostrarDetalle = Boolean(producto || esProductoNuevo);
                  const unidadesCajaVista =
                    item.undxcaja !== undefined
                      ? numero(item.undxcaja)
                      : numero(producto?.undxcaja);
                  const familiaProducto = familias.find(
                    (familia) =>
                      familia.id ===
                      (producto?.familia_id || item.familia_id_nueva)
                  );
                  const historialCargado = producto
                    ? ultimasCompras[producto.id]
                    : undefined;
                  const historialVisible: UltimaCompraProducto[] =
                    historialCargado?.length
                      ? historialCargado
                      : historialCargado &&
                          producto &&
                          (numero(producto.costo_unitario) > 0 ||
                            numero(producto.precio) > 0)
                        ? [
                            {
                              producto_id: producto.id,
                              fecha: new Date().toISOString(),
                              precio: numero(producto.costo_unitario),
                              precio_venta: numero(producto.precio) || null,
                              margen_porcentaje:
                                numero(
                                  producto.usar_configuracion_familia === false
                                    ? producto.margen_personalizado
                                    : familiaProducto?.margen_porcentaje
                                ) || null,
                              origen: 'ficha_actual',
                            },
                          ]
                        : [];
                  const impuestosItem = desgloseIva(
                    totalFinalItem(item),
                    ivaPorcentaje,
                    precioIvaIncluido
                  );
                  const busquedaNormalizada = normalizarTexto(item.busqueda_producto);
                  const terminosBusqueda = busquedaNormalizada
                    .split(/\s+/)
                    .filter(Boolean);
                  const productosFiltrados =
                    busquedaNormalizada.length > 0
                      ? productos
                          .filter((productoItem) => {
                            const textoProducto = normalizarTexto(
                              `${productoItem.codigo || ''} ${productoItem.nombre} ${productoItem.tipo_producto}`
                            );
                            return terminosBusqueda.every((termino) =>
                              textoProducto.includes(termino)
                            );
                          })
                      : proveedorId
                        ? productos
                            .filter(
                              (productoItem) =>
                                String(productoItem.proveedor_id || '') === proveedorId
                            )
                        : [];

                  return (
                    <div
                      key={index}
                      style={{ order: index }}
                      className={`relative grid gap-2 rounded-2xl border border-maruxa-cafe/10 bg-white p-3 shadow-sm 2xl:items-start 2xl:[&>div>input]:h-10 2xl:[&>div.grid>div.flex]:h-10 2xl:[&>label>input]:h-10 2xl:[&>label>select]:h-10 2xl:[&>button]:h-10 2xl:[&>div>span:first-child]:hidden 2xl:[&>div>label>span:first-child]:hidden 2xl:[&>label>span:first-child]:hidden ${
                        mostrarDetalle
                          ? 'md:grid-cols-2 2xl:w-full 2xl:grid-cols-[minmax(160px,1fr)_105px_90px_65px_65px_75px_90px_65px_60px_70px_60px_80px_70px]'
                          : 'grid-cols-[minmax(0,1fr)_auto] items-end'
                      }`}
                    >
                      <div className={`relative z-20 grid min-w-0 gap-1 ${mostrarDetalle ? 'md:col-span-2 2xl:col-span-1' : ''}`}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          Producto
                        </span>
                        <input
                          ref={(elemento) => {
                            inputsProducto.current[index] = elemento;
                          }}
                          value={item.busqueda_producto}
                          onFocus={() => setIndiceBusquedaActivo(index)}
                          onBlur={() =>
                            setTimeout(
                              () =>
                                setIndiceBusquedaActivo((actual) =>
                                  actual === index ? null : actual
                                ),
                              150
                            )
                          }
                          onChange={(e) =>
                            actualizarItem(index, 'busqueda_producto', e.target.value)
                          }
                          onKeyDown={(event) =>
                            confirmarProductoConEnter(
                              event,
                              index,
                              productosFiltrados
                            )
                          }
                          placeholder="Buscar producto..."
                          className="w-full rounded-lg border px-2 py-1 text-xs font-bold"
                        />
                        {esProductoNuevo && (
                          <span className="w-fit rounded-full bg-amber-100 px-2 py-1 text-[10px] font-black uppercase text-amber-800 xl:hidden">
                            Nuevo producto
                          </span>
                        )}
                        {!item.producto_id && !item.busqueda_producto && (
                          <span className="text-[11px] font-bold text-maruxa-cafe/55 xl:hidden">
                            Digita el nombre completo y selecciona una coincidencia.
                          </span>
                        )}

                        {!item.producto_id &&
                          indiceBusquedaActivo === index &&
                          (item.busqueda_producto || proveedorId) &&
                          !(
                            mostrarCrearProducto &&
                            indiceItemCreacion === index
                          ) && (
                          <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto overscroll-contain rounded-xl border bg-white shadow-xl [overflow-anchor:none]">
                            {productosFiltrados.length === 0 ? (
                              <button
                                type="button"
                                onClick={() => usarProductoNuevo(index)}
                                className="w-full px-3 py-2 text-left text-xs font-black text-red-700 hover:bg-red-50"
                              >
                                Usar "{item.busqueda_producto}" como producto nuevo
                              </button>
                            ) : (
                              productosFiltrados.map((productoItem) => (
                                <button
                                  key={productoItem.id}
                                  type="button"
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() =>
                                    void seleccionarProductoItem(index, productoItem)
                                  }
                                  className="flex w-full flex-col gap-1 px-3 py-2 text-left text-xs font-bold hover:bg-maruxa-crema"
                                >
                                  <span className="flex w-full items-center justify-between gap-3">
                                    <span>
                                      {productoItem.codigo
                                        ? `${productoItem.codigo} | `
                                        : ''}
                                      {productoItem.nombre}
                                    </span>
                                    <span className="text-gray-500">
                                      {productoItem.tipo_producto}
                                    </span>
                                  </span>
                                  <span className="text-[11px] font-black text-maruxa-rojo">
                                    Proveedor:{' '}
                                    {productoItem.proveedor?.nombre_fantasia ||
                                      productoItem.proveedor?.razon_social ||
                                      'Sin proveedor asignado'}
                                  </span>
                                  <span className="text-[11px] font-bold text-gray-500">
                                    Últimos registros:{' '}
                                    {ultimasCompras[productoItem.id]?.length
                                      ? ultimasCompras[productoItem.id]
                                          .map(
                                            (compra) =>
                                              `${formatearFecha(compra.fecha)} ${dinero(compra.precio)}`
                                          )
                                          .join(' | ')
                                      : 'sin historial'}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>

                      {mostrarDetalle && (
                        <label className="grid min-w-0 content-start gap-1">
                          <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                            Familia
                          </span>
                          <select
                            aria-label={`Familia de ${producto?.nombre || item.busqueda_producto}`}
                            value={producto?.familia_id || item.familia_id_nueva || ''}
                            disabled={guardando || guardandoFamiliaId !== null || productoEditandoId !== null || fichaEditandoId !== null || historialEditandoId !== null}
                            onChange={(event) => {
                              if (producto) {
                                void cambiarFamiliaProducto(producto, event.target.value);
                              } else {
                                seleccionarFamiliaItemNuevo(index, event.target.value);
                              }
                            }}
                            className="w-full min-w-0 rounded-lg border bg-white px-2 py-1 text-xs font-bold text-maruxa-chocolate disabled:opacity-60"
                          >
                            <option value="" disabled={esProductoNuevo}>Sin familia asignada</option>
                            {producto?.familia_id && !familias.some((familia) => familia.id === producto.familia_id) && (
                              <option value={producto.familia_id}>Familia actual (inactiva)</option>
                            )}
                            {familias.map((familia) => (
                              <option key={familia.id} value={familia.id}>{familia.nombre}</option>
                            ))}
                          </select>
                          <span role="status" className="text-[10px] font-semibold text-maruxa-cafe/65 2xl:hidden">
                            {producto
                              ? guardandoFamiliaId === producto.id
                                ? 'Guardando familia…'
                                : mensajeFamilia[producto.id] || 'Se guarda al seleccionar.'
                              : 'Al crear.'}
                          </span>
                        </label>
                      )}

                      {esProductoNuevo && (
                        <label className="grid min-w-0 content-start gap-1">
                          <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                            Tipo
                          </span>
                          <select
                            value={item.tipo_producto_nuevo || 'producto'}
                            onChange={(event) =>
                              actualizarItem(
                                index,
                                'tipo_producto_nuevo',
                                event.target.value
                              )
                            }
                            className="w-full min-w-0 rounded-lg border bg-white px-2 py-1 text-xs font-bold text-maruxa-chocolate"
                          >
                            <option value="producto">Producto terminado</option>
                            <option value="envase">Insumo</option>
                            <option value="ingrediente">Materia prima</option>
                          </select>
                          <span className="text-[10px] font-semibold text-maruxa-cafe/55 2xl:hidden">
                            Nuevo.
                          </span>
                        </label>
                      )}

                      {mostrarDetalle && !esProductoNuevo && (
                        <div className="grid min-w-0 content-start gap-1">
                          <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                            Tipo
                          </span>
                          <div className="flex min-w-0 items-center truncate rounded-lg border border-maruxa-cafe/10 bg-maruxa-crema/60 px-2 py-1 text-xs font-bold text-maruxa-chocolate">
                            {producto?.tipo_producto === 'ingrediente'
                              ? 'Materia prima'
                              : producto?.tipo_producto === 'envase'
                                ? 'Insumo'
                                : 'Producto'}
                          </div>
                        </div>
                      )}

                      <label className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          {item.unidad_compra === 'caja' ? 'Cajas' : 'Cant.'}
                        </span>
                        <input
                          type="number"
                          aria-label={`Cantidad de ${producto?.nombre || item.busqueda_producto}`}
                          min="0.001"
                          step="0.001"
                          value={item.cantidad}
                          onChange={(e) => actualizarItem(index, 'cantidad', e.target.value)}
                          placeholder="0"
                          className="w-full min-w-0 rounded-lg border px-2 py-1 text-right text-xs font-black text-maruxa-chocolate"
                        />
                        <span className="text-[10px] font-semibold text-maruxa-cafe/55 2xl:hidden">
                          Stock.
                        </span>
                        {(item.producto_id || item.nuevo_producto) && numero(item.cantidad) <= 0 && (
                          <span role="alert" className="text-[10px] font-bold text-red-700">Ingresa una cantidad mayor que cero.</span>
                        )}
                      </label>

                      <label className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          Unid./caja
                        </span>
                        <input
                          type="number"
                          aria-label={`Unidades por caja de ${producto?.nombre || item.busqueda_producto}`}
                          min="1"
                          step="1"
                          value={item.undxcaja ?? String(producto?.undxcaja || '')}
                          onChange={(e) =>
                            actualizarItem(index, 'undxcaja', e.target.value)
                          }
                          placeholder="0"
                          className="w-full min-w-0 rounded-lg border px-2 py-1 text-right text-xs font-bold"
                        />
                      </label>

                      <label className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          Compra
                        </span>
                        <select
                          aria-label={`Presentación de compra de ${producto?.nombre || item.busqueda_producto}`}
                          value={item.unidad_compra || 'unidad'}
                          onChange={(e) =>
                            actualizarItem(index, 'unidad_compra', e.target.value)
                          }
                          className="w-full min-w-0 rounded-lg border bg-white px-2 py-1 text-xs font-bold text-maruxa-chocolate"
                        >
                          <option value="unidad">Unidad</option>
                          <option value="caja" disabled={unidadesCajaVista <= 1}>Caja</option>
                        </select>
                        <span className="text-[10px] font-semibold text-maruxa-cafe/55 2xl:hidden">
                          {item.unidad_compra === 'caja' && unidadesCajaVista > 1
                            ? `${cantidadInventario(item).toLocaleString('es-CL')} un. · ${dinero(costoUnitarioEfectivo(item))} ${precioIvaIncluido ? 'bruto' : 'neto'}/un.`
                            : unidadesCajaVista > 1
                              ? 'Se factura por unidad; no multiplica la cantidad.'
                              : 'Cantidad facturada.'}
                        </span>
                      </label>

                      <label className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          {item.unidad_compra === 'caja' ? 'Costo caja' : 'Costo un.'}
                          {precioIvaIncluido ? ' bruto' : ' neto'}
                        </span>
                        <input
                          ref={(elemento) => {
                            inputsCosto.current[index] = elemento;
                          }}
                          type="text"
                          aria-label={`Costo de compra de ${producto?.nombre || item.busqueda_producto}`}
                          inputMode="numeric"
                          value={entradaPeso(item.costo_unitario)}
                          onChange={(e) =>
                            actualizarItem(
                              index,
                              'costo_unitario',
                              valorPesoEntrada(e.target.value)
                            )
                          }
                          onKeyDown={(event) =>
                            avanzarConEnter(event, index, 'margen')
                          }
                          placeholder="$0"
                          title="El IVA se aplicará según la configuración del proveedor"
                          className="w-full min-w-0 rounded-lg border px-2 py-1 text-right text-xs font-bold"
                        />
                      </label>

                      <div className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          Neto
                        </span>
                        <div className="flex items-center justify-end rounded-lg border border-maruxa-cafe/10 bg-maruxa-crema/60 px-2 py-1 text-xs font-black text-maruxa-chocolate">
                          {dinero(impuestosItem.neto)}
                        </div>
                      </div>

                      <div className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          IVA
                        </span>
                        <div className="flex items-center justify-end rounded-lg border border-maruxa-cafe/10 bg-maruxa-crema/60 px-2 py-1 text-xs font-black text-maruxa-chocolate">
                          {dinero(impuestosItem.iva)}
                        </div>
                      </div>

                      <div className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          Total
                        </span>
                        <div className="flex items-center justify-end rounded-lg border border-maruxa-rojo/15 bg-red-50 px-2 py-1 text-xs font-black text-maruxa-rojo">
                          {dinero(impuestosItem.total)}
                        </div>
                      </div>

                      <div className={mostrarDetalle ? 'grid min-w-0 content-start gap-1' : 'hidden'}>
                        <label className="grid min-w-0 gap-1">
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          Margen
                        </span>
                        <input
                          ref={(elemento) => {
                            inputsMargen.current[index] = elemento;
                          }}
                          type="text"
                          aria-label={`Margen de ${producto?.nombre || item.busqueda_producto}`}
                          inputMode="decimal"
                          value={entradaPorcentaje(item.margen_porcentaje)}
                          onChange={(e) =>
                            actualizarItem(
                              index,
                              'margen_porcentaje',
                              valorPorcentajeEntrada(e.target.value)
                            )
                          }
                          onKeyDown={(event) =>
                            avanzarConEnter(event, index, 'precio')
                          }
                          placeholder="0%"
                          className="w-full min-w-0 rounded-lg border px-2 py-1 text-right text-xs font-bold"
                        />
                        </label>
                      </div>

                      <label className={mostrarDetalle ? 'grid min-w-0 gap-1' : 'hidden'}>
                        <span className="flex min-h-4 items-end text-[10px] font-black uppercase leading-tight tracking-wide text-maruxa-cafe/60">
                          P. venta
                        </span>
                        <input
                          ref={(elemento) => {
                            inputsPrecio.current[index] = elemento;
                          }}
                          type="text"
                          aria-label={`Precio de venta de ${producto?.nombre || item.busqueda_producto}`}
                          inputMode="numeric"
                          value={entradaPeso(item.precio_venta)}
                          onChange={(e) =>
                            actualizarItem(
                              index,
                              'precio_venta',
                              valorPesoEntrada(e.target.value)
                            )
                          }
                          onKeyDown={(event) =>
                            avanzarConEnter(event, index, 'agregar')
                          }
                          placeholder="$0"
                          className="w-full min-w-0 rounded-lg border px-2 py-1 text-right text-xs font-black text-maruxa-rojo"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => eliminarItem(index)}
                        className="min-h-10 self-end justify-self-stretch rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-black text-red-700 hover:bg-red-100 2xl:self-start"
                      >
                        Eliminar
                      </button>

                      {producto && (
                        <section className="rounded-xl border border-maruxa-rojo/15 bg-[#FFF8ED] p-4 md:col-span-2 2xl:col-span-full">
                          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-maruxa-rojo/15 pb-3">
                            <div>
                              <p className="text-[11px] font-black uppercase tracking-[.2em] text-maruxa-rojo">
                                Historial de precios
                              </p>
                              <h4 className="mt-1 font-black text-maruxa-chocolate">
                                Últimos valores ingresados para {producto.nombre}
                              </h4>
                              {unidadesCajaVista > 0 ? (
                                <p className="mt-1 text-xs font-black text-maruxa-cafe/60">
                                  Caja de {unidadesCajaVista.toLocaleString('es-CL')} unidades
                                </p>
                              ) : null}
                            </div>
                            <span className="rounded-full bg-white px-3 py-1 text-[11px] font-black text-maruxa-cafe/60">
                              Registro histórico
                            </span>
                          </div>

                          {historialCargado === undefined ? (
                            <p className="py-4 text-sm font-bold text-maruxa-cafe/60">
                              Cargando historial...
                            </p>
                          ) : historialVisible.length === 0 ? (
                            <p className="py-4 text-sm font-bold text-maruxa-cafe/60">
                              Este producto todavía no tiene valores anteriores registrados.
                            </p>
                          ) : (
                            <div className="mt-3 overflow-x-auto">
                              <table className="w-full min-w-[950px] table-fixed text-xs">
                                <colgroup>
                                  <col className="w-[10%]" />
                                  <col className="w-[18%]" />
                                  <col className="w-[7%]" />
                                  <col className="w-[12%]" />
                                  <col className="w-[8%]" />
                                  <col className="w-[6%]" />
                                  <col className="w-[7%]" />
                                  <col className="w-[8%]" />
                                  <col className="w-[12%]" />
                                  <col className="w-[12%]" />
                                </colgroup>
                                <thead>
                                  <tr className="text-left text-[10px] font-black uppercase tracking-normal text-maruxa-cafe/60">
                                    <th className="px-1.5 py-2">Fecha</th>
                                    <th className="px-1.5 py-2">Producto</th>
                                    <th className="px-1.5 py-2 text-right">Unid./caja</th>
                                    <th className="px-1.5 py-2">Familia</th>
                                    <th className="px-1.5 py-2 text-right">Neto</th>
                                    <th className="px-1.5 py-2 text-right">IVA</th>
                                    <th className="px-1.5 py-2 text-right">Total</th>
                                    <th className="px-1.5 py-2 text-right">Margen</th>
                                    <th className="px-1.5 py-2 text-right">Precio venta</th>
                                    <th className="px-1.5 py-2 text-right">Acciones</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {historialVisible.map((historial, historialIndex) => (
                                    <tr
                                      key={
                                        historial.id ||
                                        `${historial.origen || 'registro'}-${historial.producto_id}-${historialIndex}`
                                      }
                                      className="border-t border-maruxa-cafe/10 bg-white/70"
                                    >
                                      <td className="px-1.5 py-2 font-bold">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <input
                                            type="date"
                                            value={historialEditando.fecha}
                                            onChange={(e) =>
                                              setHistorialEditando((actual) => ({
                                                ...actual,
                                                fecha: e.target.value,
                                              }))
                                            }
                                            className="w-full min-w-0 rounded-lg border px-1.5 py-1 text-[10px] font-bold"
                                          />
                                        ) : historial.origen === 'ficha_actual' &&
                                        fichaEditandoId === producto.id ? (
                                          <input
                                            type="date"
                                            value={fichaEditando.fecha}
                                            onChange={(e) =>
                                              setFichaEditando((actual) => ({
                                                ...actual,
                                                fecha: e.target.value,
                                              }))
                                            }
                                            className="w-full min-w-0 rounded-lg border px-1.5 py-1 text-[10px] font-bold"
                                          />
                                        ) : (
                                          formatearFecha(historial.fecha)
                                        )}
                                        {historial.origen === 'ficha_actual' && (
                                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800">
                                            Ficha vigente
                                          </span>
                                        )}
                                        {historial.origen === 'costo_anterior' && (
                                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800">
                                            Costo anterior
                                          </span>
                                        )}
                                        {historial.origen === 'ficha_anterior' && (
                                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800">
                                            Ficha anterior
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 font-bold">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <input
                                            value={historialEditando.nombre}
                                            onChange={(e) =>
                                              setHistorialEditando((actual) => ({
                                                ...actual,
                                                nombre: e.target.value,
                                              }))
                                            }
                                            className="w-full min-w-0 rounded-lg border px-1.5 py-1 text-[10px] font-bold"
                                          />
                                        ) : historial.origen === 'ficha_actual' &&
                                          fichaEditandoId === producto.id ? (
                                          <input
                                            value={fichaEditando.nombre}
                                            onChange={(e) =>
                                              setFichaEditando((actual) => ({
                                                ...actual,
                                                nombre: e.target.value,
                                              }))
                                            }
                                            className="w-full min-w-0 rounded-lg border px-1.5 py-1 text-[10px] font-bold"
                                          />
                                        ) : (
                                          producto.nombre
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right font-black">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <input
                                            type="number"
                                            min="1"
                                            step="1"
                                            value={historialEditando.undxcaja}
                                            onChange={(e) =>
                                              setHistorialEditando((actual) => ({
                                                ...actual,
                                                undxcaja: e.target.value,
                                              }))
                                            }
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-black"
                                          />
                                        ) : historial.origen === 'ficha_actual' &&
                                          fichaEditandoId === producto.id ? (
                                          <input
                                            type="number"
                                            min="1"
                                            step="1"
                                            value={fichaEditando.undxcaja}
                                            onChange={(e) =>
                                              setFichaEditando((actual) => ({
                                                ...actual,
                                                undxcaja: e.target.value,
                                              }))
                                            }
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-black"
                                          />
                                        ) : unidadesCajaVista > 0 ? (
                                          unidadesCajaVista.toLocaleString('es-CL')
                                        ) : (
                                          '—'
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 font-bold">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <select
                                            value={historialEditando.familiaId}
                                            onChange={(e) =>
                                              cambiarFamiliaHistorial(e.target.value)
                                            }
                                            className="w-full min-w-0 rounded-lg border bg-white px-1.5 py-1 text-[10px] font-bold"
                                          >
                                            <option value="">Sin familia</option>
                                            {familias.map((familia) => (
                                              <option
                                                key={familia.id}
                                                value={familia.id}
                                              >
                                                {familia.nombre}
                                              </option>
                                            ))}
                                          </select>
                                        ) : historial.origen === 'ficha_actual' &&
                                          fichaEditandoId === producto.id ? (
                                          <select
                                            value={fichaEditando.familiaId}
                                            onChange={(e) =>
                                              cambiarFamiliaFicha(e.target.value)
                                            }
                                            className="w-full min-w-0 rounded-lg border bg-white px-1.5 py-1 text-[10px] font-bold"
                                          >
                                            <option value="">Sin familia</option>
                                            {familias.map((familia) => (
                                              <option
                                                key={familia.id}
                                                value={familia.id}
                                              >
                                                {familia.nombre}
                                              </option>
                                            ))}
                                          </select>
                                        ) : (
                                          familiaProducto?.nombre || 'Sin familia'
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right font-black">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <input
                                            value={entradaPeso(historialEditando.costo)}
                                            onChange={(e) =>
                                              setHistorialEditando((actual) => ({
                                                ...actual,
                                                costo: valorPesoEntrada(e.target.value),
                                              }))
                                            }
                                            inputMode="numeric"
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-black"
                                          />
                                        ) : historial.origen === 'ficha_actual' &&
                                        fichaEditandoId === producto.id ? (
                                          <input
                                            value={entradaPeso(fichaEditando.costo)}
                                            onChange={(e) =>
                                              setFichaEditando((actual) => ({
                                                ...actual,
                                                costo: valorPesoEntrada(e.target.value),
                                              }))
                                            }
                                            inputMode="numeric"
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-black"
                                          />
                                        ) : (
                                          dinero(historial.precio)
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right font-bold">
                                        {dinero(
                                          costoVisibleHistorial(
                                            historial,
                                            producto.id
                                          ) *
                                            (ivaPorcentaje / 100)
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right font-black">
                                        {dinero(
                                          costoVisibleHistorial(
                                            historial,
                                            producto.id
                                          ) *
                                            (1 + ivaPorcentaje / 100)
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right font-bold">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <input
                                            value={entradaPorcentaje(historialEditando.margen)}
                                            onChange={(e) =>
                                              setHistorialEditando((actual) => ({
                                                ...actual,
                                                margen: valorPorcentajeEntrada(e.target.value),
                                              }))
                                            }
                                            inputMode="decimal"
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-bold"
                                          />
                                        ) : historial.origen === 'ficha_actual' &&
                                        fichaEditandoId === producto.id ? (
                                          <input
                                            value={entradaPorcentaje(fichaEditando.margen)}
                                            onChange={(e) =>
                                              setFichaEditando((actual) => ({
                                                ...actual,
                                                margen: valorPorcentajeEntrada(e.target.value),
                                              }))
                                            }
                                            inputMode="decimal"
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-bold"
                                          />
                                        ) : historial.margen_porcentaje === null ? (
                                          'No registrado'
                                        ) : (
                                          entradaPorcentaje(historial.margen_porcentaje)
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right font-black text-maruxa-rojo">
                                        {historial.id &&
                                        historialEditandoId === historial.id ? (
                                          <input
                                            value={entradaPeso(historialEditando.precioVenta)}
                                            onChange={(e) =>
                                              setHistorialEditando((actual) => ({
                                                ...actual,
                                                precioVenta: valorPesoEntrada(e.target.value),
                                              }))
                                            }
                                            inputMode="numeric"
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-black text-maruxa-rojo"
                                          />
                                        ) : historial.origen === 'ficha_actual' &&
                                        fichaEditandoId === producto.id ? (
                                          <input
                                            value={entradaPeso(fichaEditando.precioVenta)}
                                            onChange={(e) =>
                                              setFichaEditando((actual) => ({
                                                ...actual,
                                                precioVenta: valorPesoEntrada(e.target.value),
                                              }))
                                            }
                                            inputMode="numeric"
                                            className="w-full min-w-0 rounded-lg border px-1 py-1 text-right text-[10px] font-black text-maruxa-rojo"
                                          />
                                        ) : historial.precio_venta === null ? (
                                          'No registrado'
                                        ) : (
                                          dinero(historial.precio_venta)
                                        )}
                                      </td>
                                      <td className="px-1.5 py-2 text-right">
                                        {historial.id ? (
                                          historialEditandoId === historial.id ? (
                                            <div className="flex justify-end gap-1">
                                              <button
                                                type="button"
                                                onClick={() => setHistorialEditandoId(null)}
                                                className="rounded-lg border bg-white px-2 py-1 text-[11px] font-black"
                                              >
                                                Cancelar
                                              </button>
                                              <button
                                                type="button"
                                                disabled={guardandoHistorial}
                                                onClick={() => guardarRegistroHistorial(producto.id)}
                                                className="rounded-lg bg-red-700 px-2 py-1 text-[11px] font-black text-white shadow-sm disabled:opacity-50"
                                              >
                                                {guardandoHistorial ? 'Guardando...' : 'Guardar'}
                                              </button>
                                            </div>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                editarRegistroHistorial(
                                                  historial,
                                                  producto
                                                )
                                              }
                                              className="rounded-lg border border-maruxa-rojo/30 bg-white px-3 py-1 text-[11px] font-black text-maruxa-rojo"
                                            >
                                              Modificar
                                            </button>
                                          )
                                        ) : historial.origen === 'ficha_actual' &&
                                          (fichaEditandoId === producto.id ? (
                                            <div className="flex justify-end gap-1">
                                              <button
                                                type="button"
                                                onClick={() => setFichaEditandoId(null)}
                                                className="rounded-lg border bg-white px-2 py-1 text-[11px] font-black"
                                              >
                                                Cancelar
                                              </button>
                                              <button
                                                type="button"
                                                disabled={guardandoFicha}
                                                onClick={() => guardarFichaVigente(producto)}
                                                className="rounded-lg bg-red-700 px-2 py-1 text-[11px] font-black text-white shadow-sm disabled:opacity-50"
                                              >
                                                {guardandoFicha ? 'Guardando...' : 'Guardar'}
                                              </button>
                                            </div>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                editarFichaVigente(
                                                  producto,
                                                  numero(familiaProducto?.margen_porcentaje)
                                                )
                                              }
                                              className="rounded-lg border border-maruxa-rojo/30 bg-white px-3 py-1 text-[11px] font-black text-maruxa-rojo"
                                            >
                                              Modificar
                                            </button>
                                          ))}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </section>
                      )}

                      {producto && productoEditandoId === producto.id && (
                        <div className="grid gap-4 rounded-2xl border border-red-100 bg-red-50/60 p-4 md:col-span-2 2xl:col-span-full">
                          <div className="grid gap-3 md:grid-cols-12">
                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Codigo
                              </span>
                              <input
                                value={productoEditando.codigo}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    codigo: e.target.value,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-sm font-bold uppercase"
                              />
                            </label>

                            <label className="grid gap-1 md:col-span-4">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Nombre
                              </span>
                              <input
                                value={productoEditando.nombre}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    nombre: e.target.value,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-sm font-bold"
                              />
                            </label>

                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Unidades por caja
                              </span>
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={productoEditando.undxcaja}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    undxcaja: e.target.value,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-right text-sm font-bold"
                              />
                            </label>

                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Tipo
                              </span>
                              <select
                                value={productoEditando.tipo_producto}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    tipo_producto: e.target.value as TipoProductoCompra,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-sm font-bold"
                              >
                                <option value="producto">Producto</option>
                                <option value="ingrediente">Materia prima</option>
                                <option value="envase">Insumo</option>
                              </select>
                            </label>

                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Familia
                              </span>
                              <select
                                value={productoEditando.familia_id}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    familia_id: e.target.value,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-sm font-bold"
                              >
                                <option value="">Sin familia</option>
                                {familias.map((familia) => (
                                  <option key={familia.id} value={familia.id}>
                                    {familia.nombre}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <div className="grid gap-3 md:grid-cols-12">
                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Unidad
                              </span>
                              <select
                                value={productoEditando.unidad_base}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    unidad_base: e.target.value,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-sm font-bold"
                              >
                                <option value="KG">KG</option>
                                <option value="GR">GR</option>
                                <option value="LT">LT</option>
                                <option value="ML">ML</option>
                                <option value="UN">UN</option>
                              </select>
                            </label>

                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Costo
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={entradaPeso(productoEditando.costo_unitario)}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    costo_unitario: valorPesoEntrada(e.target.value),
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-right text-sm font-bold"
                              />
                            </label>

                            <label className="grid gap-1 md:col-span-2">
                              <span className="text-[11px] font-black uppercase text-maruxa-cafe/60">
                                Stock
                              </span>
                              <input
                                type="number"
                                value={productoEditando.stock_actual}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    stock_actual: e.target.value,
                                  })
                                }
                                className="rounded-xl border px-3 py-2 text-right text-sm font-bold"
                              />
                            </label>

                            <label className="flex items-center gap-2 self-end text-xs font-black text-maruxa-chocolate md:col-span-2">
                              <input
                                type="checkbox"
                                checked={productoEditando.controla_stock}
                                onChange={(e) =>
                                  setProductoEditando({
                                    ...productoEditando,
                                    controla_stock: e.target.checked,
                                  })
                                }
                              />
                              Controla stock
                            </label>

                            <div className="flex flex-wrap justify-end gap-2 self-end md:col-span-4">
                              <button
                                type="button"
                                onClick={cerrarEdicionProducto}
                                className="rounded-full border border-gray-300 bg-white px-4 py-2 text-xs font-black"
                              >
                                Cancelar
                              </button>

                              <button
                                type="button"
                                onClick={guardarProductoEditado}
                                disabled={guardandoProductoEditado}
                                className="rounded-full bg-red-700 px-5 py-2 text-xs font-black text-white disabled:opacity-50"
                              >
                                {guardandoProductoEditado ? 'Guardando...' : 'Guardar producto'}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {!mostrarCrearProducto && (
                  <div className="order-last flex justify-end pt-1">
                    <button
                      ref={botonAgregarProducto}
                      type="button"
                      onClick={agregarItem}
                      className="rounded-full bg-red-700 px-6 py-3 text-sm font-black text-white shadow-lg"
                    >
                      + Agregar producto
                    </button>
                  </div>
                )}
              </div>
            </div>

            {(items.some((item) => Boolean(item.producto_id)) || productoDesdeInforme) && (
              <>
                <section className="mt-6 rounded-[28px] border border-[#4B2818]/12 bg-[#FFF8ED] p-5">
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[.18em] text-maruxa-rojo">Ajustes del documento</p>
                      <h3 className="mt-1 text-lg font-black text-maruxa-chocolate">Descuentos, despacho e impuestos</h3>
                    </div>
                    <span className="text-xs font-bold text-maruxa-cafe/60">Todos los ajustes se ingresan en valor neto.</span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <label className="grid gap-1.5">
                      <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Descuento global</span>
                      <input value={entradaPeso(descuentoFactura)} onChange={(e) => setDescuentoFactura(valorPesoEntrada(e.target.value))} inputMode="numeric" placeholder="$0" className="rounded-2xl border bg-white px-4 py-3 text-right font-black text-maruxa-chocolate" />
                    </label>
                    <label className="grid gap-1.5">
                      <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Flete / despacho</span>
                      <input value={entradaPeso(valorDespachoFactura)} onChange={(e) => setValorDespachoFactura(valorPesoEntrada(e.target.value))} inputMode="numeric" placeholder="$0" className="rounded-2xl border bg-white px-4 py-3 text-right font-black text-maruxa-chocolate" />
                    </label>
                    <label className="grid gap-1.5">
                      <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">Impuesto o recargo</span>
                      <input value={entradaPeso(impuestoAdicionalFactura)} onChange={(e) => setImpuestoAdicionalFactura(valorPesoEntrada(e.target.value))} inputMode="numeric" placeholder="$0" className="rounded-2xl border bg-white px-4 py-3 text-right font-black text-maruxa-chocolate" />
                    </label>
                  </div>
                </section>

                <section className="mt-4 rounded-[28px] bg-[#2A1710] p-5 text-white shadow-lg">
                  <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
                    <div className="min-w-0">
                      <p className="text-[11px] font-black uppercase tracking-[.18em] text-white/65">Resumen de la factura</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                        <div className="rounded-2xl bg-white/10 px-4 py-3"><p className="text-[10px] font-black uppercase text-white/60">Neto productos</p><p className="mt-1 font-black">{dinero(resumenFactura.netoProductos)}</p></div>
                        <div className="rounded-2xl bg-white/10 px-4 py-3"><p className="text-[10px] font-black uppercase text-white/60">Descuento</p><p className="mt-1 font-black">− {dinero(resumenFactura.descuento)}</p></div>
                        <div className="rounded-2xl bg-white/10 px-4 py-3"><p className="text-[10px] font-black uppercase text-white/60">Ajustes</p><p className="mt-1 font-black">{dinero(resumenFactura.despacho + resumenFactura.impuestoAdicional)}</p></div>
                        <div className="rounded-2xl bg-white/10 px-4 py-3"><p className="text-[10px] font-black uppercase text-white/60">IVA {tipoDocumento === 'factura_exenta' ? 'exento' : `${ivaPorcentaje}%`}</p><p className="mt-1 font-black">{dinero(resumenFactura.iva)}</p></div>
                        <div className="rounded-2xl bg-[#A51F2B] px-4 py-3"><p className="text-[10px] font-black uppercase text-white/75">Total documento</p><p className="mt-1 text-xl font-black">{dinero(totalCompra)}</p></div>
                      </div>
                      <p className="mt-3 text-xs font-bold text-white/65">Al registrar se guarda el documento, su detalle, los costos, el stock y la trazabilidad del proveedor.</p>
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={calcularVariacionesPrevias}
                        className="rounded-full border-2 border-white/60 bg-transparent px-6 py-3 font-black text-white transition hover:bg-white/10"
                      >
                        Ver variación de costos
                      </button>

                      <button
                        type="button"
                        onClick={guardarCompra}
                        disabled={guardando || guardandoFamiliaId !== null}
                        className="rounded-full bg-white px-6 py-3 font-black text-[#A51F2B] shadow-lg disabled:opacity-50"
                      >
                        {guardando
                          ? 'Guardando...'
                          : productoDesdeInforme && totalCompra === 0
                            ? 'Guardar proveedor'
                            : 'Registrar factura'}
                      </button>
                    </div>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </section>

      {mostrarVariaciones && (
        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-black text-maruxa-chocolate">
                Variación de costos
              </h2>

              <p className="mt-1 text-sm font-bold text-maruxa-cafe/70">
                Compara el costo vigente con el nuevo costo ingresado para cada producto.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMostrarVariaciones(false)}
              className="rounded-full border border-gray-300 bg-white px-5 py-3 text-sm font-black"
            >
              Ocultar
            </button>
          </div>

          {variacionesCompra.length === 0 ? (
            <p className="mt-5 rounded-2xl bg-maruxa-crema p-4 font-bold text-maruxa-cafe/70">
              No hay variaciones para mostrar.
            </p>
          ) : (
            <>
              {variacionesAnormalesCompra.length > 0 && (
                <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950">
                  <b>{variacionesAnormalesCompra.length}</b> producto(s) varían
                  un {UMBRAL_ALERTA_VARIACION_COSTO}% o más. Revisa la factura
                  antes de registrarla: no se modifica ningún precio de venta automáticamente.
                </div>
              )}
            <div className="mt-5 overflow-x-auto rounded-2xl border">
              <table className="w-full text-sm">
                <thead className="bg-red-700 text-white">
                  <tr>
                    <th className="px-4 py-3 text-left">Producto</th>
                    <th className="px-4 py-3 text-right">Cantidad</th>
                    <th className="px-4 py-3 text-right">Costo vigente</th>
                    <th className="px-4 py-3 text-right">Costo factura</th>
                    <th className="px-4 py-3 text-right">Costo aplicado</th>
                    <th className="px-4 py-3 text-right">Variación</th>
                    <th className="px-4 py-3 text-right">Estado</th>
                  </tr>
                </thead>

                <tbody>
                  {variacionesCompra.map((item) => {
                    const esAnormal = variacionCostoEsAnormal(
                      item.costo_anterior,
                      item.costo_nuevo
                    );
                    return (
                    <tr key={item.producto_id} className={`border-b last:border-none hover:bg-maruxa-crema/40 ${esAnormal ? 'bg-amber-50/70' : ''}`}>
                      <td className="px-4 py-3 font-bold">{item.nombre}</td>

                      <td className="px-4 py-3 text-right">
                        {item.cantidad.toLocaleString('es-CL', {
                          maximumFractionDigits: 4,
                        })}{' UN'}
                      </td>

                      <td className="px-4 py-3 text-right">
                        {dinero(item.costo_anterior)}
                      </td>

                      <td className="px-4 py-3 text-right">
                        {dinero(item.costo_compra)}
                      </td>

                      <td className="px-4 py-3 text-right font-black">
                        {dinero(item.costo_nuevo)}
                      </td>

                      <td
                        className={`px-4 py-3 text-right font-black ${
                          item.variacion_porcentaje > 0
                            ? 'text-red-700'
                            : item.variacion_porcentaje < 0
                              ? 'text-green-700'
                              : 'text-gray-600'
                        }`}
                      >
                        {item.variacion_porcentaje > 0 ? '+' : ''}
                        {item.variacion_porcentaje.toLocaleString('es-CL', {
                          maximumFractionDigits: 2,
                        })}
                        %
                      </td>
                      <td className="px-4 py-3 text-right">
                        {esAnormal ? (
                          <span className="rounded-full bg-amber-200 px-2 py-1 text-xs font-black text-amber-950">Revisar</span>
                        ) : (
                          <span className="text-xs font-bold text-emerald-700">Normal</span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}

          <div className="mt-8 rounded-[28px] border border-maruxa-rojo/10 bg-maruxa-crema p-5">
            <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
              <div>
                <h3 className="text-xl font-black text-maruxa-chocolate">
                  Recetas afectadas
                </h3>

                <p className="mt-1 text-sm font-bold text-maruxa-cafe/70">
                  Estimación del impacto en recetas que usan los productos actualizados.
                </p>
              </div>

              {cargandoRecetasAfectadas && (
                <p className="text-sm font-black text-maruxa-rojo">
                  Calculando...
                </p>
              )}
            </div>

            {!cargandoRecetasAfectadas && recetasAfectadas.length === 0 ? (
              <p className="mt-5 rounded-2xl bg-white p-4 font-bold text-maruxa-cafe/70">
                No se encontraron recetas vinculadas a estos productos.
              </p>
            ) : (
              recetasAfectadas.length > 0 && (
                <div className="mt-5 overflow-x-auto rounded-2xl border bg-white">
                  <table className="w-full text-sm">
                    <thead className="bg-maruxa-chocolate text-white">
                      <tr>
                        <th className="px-4 py-3 text-left">Producto terminado</th>
                        <th className="px-4 py-3 text-left">Receta</th>
                        <th className="px-4 py-3 text-left">Insumos afectados</th>
                        <th className="px-4 py-3 text-right">Costo kg</th>
                        <th className="px-4 py-3 text-right">Costo unidad</th>
                        <th className="px-4 py-3 text-right">Precio sugerido</th>
                        <th className="px-4 py-3 text-right">Variación</th>
                      </tr>
                    </thead>

                    <tbody>
                      {recetasAfectadas.map((receta) => (
                        <tr
                          key={receta.receta_id}
                          className="border-b last:border-none hover:bg-maruxa-crema/40"
                        >
                          <td className="px-4 py-3 font-black">
                            {receta.producto_nombre}
                          </td>

                          <td className="px-4 py-3 font-bold">
                            {receta.receta_nombre}
                          </td>

                          <td className="px-4 py-3">
                            {receta.ingredientes_afectados.join(', ')}
                          </td>

                          <td className="px-4 py-3 text-right">
                            {dinero(receta.costo_kg_anterior)}
                            <span className="mx-1 text-gray-400">-&gt;</span>
                            <b>{dinero(receta.costo_kg_nuevo)}</b>
                          </td>

                          <td className="px-4 py-3 text-right">
                            {dinero(receta.costo_unidad_anterior)}
                            <span className="mx-1 text-gray-400">-&gt;</span>
                            <b>{dinero(receta.costo_unidad_nuevo)}</b>
                          </td>

                          <td className="px-4 py-3 text-right">
                            {dinero(receta.precio_sugerido_anterior)}
                            <span className="mx-1 text-gray-400">-&gt;</span>
                            <b>{dinero(receta.precio_sugerido_nuevo)}</b>
                          </td>

                          <td
                            className={`px-4 py-3 text-right font-black ${
                              receta.variacion_porcentaje > 0
                                ? 'text-red-700'
                                : receta.variacion_porcentaje < 0
                                  ? 'text-green-700'
                                  : 'text-gray-600'
                            }`}
                          >
                            {receta.variacion_porcentaje > 0 ? '+' : ''}
                            {receta.variacion_porcentaje.toLocaleString('es-CL', {
                              maximumFractionDigits: 2,
                            })}
                            %
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        </section>
      )}
    </>
  );
}
