'use client';

import {
  memo,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type WheelEvent,
} from 'react';
import { ArrowDown, ArrowUp, ClipboardPaste, Loader2, Printer, Save, X } from 'lucide-react';
import {
  calcularLiquidacion,
  descontarAbonoLiquidacionDelSaldo,
} from '@/lib/liquidacion-repartos';
import { supabase } from '@/lib/supabase';
import { useAdminSession } from '@/components/AdminSession';
import { formatoDetalleReparto } from '@/lib/impresion-reparto';

type Cliente = {
  id: string;
  razon_social: string;
  sigla: string | null;
  repartidor_nombre: string | null;
  precio_base: number | null;
  activo: boolean;
};

type Funcionario = {
  id: string;
  nombre_completo: string;
  cargo: string;
  trabaja_comision: boolean;
  porcentaje_comision: number;
};

type Liquidacion = { diasLibres: number; anticipo: number; abono: number; versionArrastre?: number; porcentajeComision?: number };
type SaldosAnteriores = { reparto: number; liquidacion: number };

type Planilla = {
  id: string;
  anio: number;
  mes: number;
  repartidor_id: string | null;
  repartidor_nombre: string;
  saldo_inicial: number;
  estado: string;
  observaciones: string | null;
};

type Detalle = {
  id?: string;
  cliente_id: string | null;
  cliente_sigla: string;
  cliente_nombre: string | null;
  fecha: string;
  precio_unitario: number;
  kilos_vendidos: number;
  kilos_devueltos: number;
  monto_ajuste: number;
};

type Fila = {
  key: string;
  cliente_id: string | null;
  sigla: string;
  nombre: string;
  precio: number;
  dias: Record<number, { vendidos: number; devueltos: number; ajuste: number }>;
};

type BorradorPlanilla = {
  filas: Fila[];
  abonos: Record<number, number>;
  pasteles?: Record<number, number>;
  saldoInicial: number;
  liquidacion?: Liquidacion;
  actualizadoEn: string;
};

type ResultadoImportacion = {
  filas: Fila[];
  filasLeidas: number;
  clientesSinDatos: number;
  diasConDatos: number;
  kilosVendidos: number;
  kilosDevueltos: number;
};

function numero(valor: unknown) {
  const n = Number(String(valor ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function montoPesos(valor: unknown) {
  const original = String(valor ?? '').trim();
  const negativo = original.startsWith('-');
  const digitos = original.replace(/\D/g, '');
  if (!digitos) return 0;
  const monto = Number(digitos);
  return Number.isFinite(monto) ? (negativo ? -monto : monto) : 0;
}

function montoPesosGuardado(valor: unknown) {
  const numerico = Number(valor || 0);
  if (Number.isFinite(numerico) && Number.isInteger(numerico)) return numerico;
  return montoPesos(valor);
}

function normalizarNombre(valor: string | null | undefined) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function correspondeAlRepartidor(
  asignado: string | null | undefined,
  seleccionado: string
) {
  const nombreAsignado = normalizarNombre(asignado);
  const nombreSeleccionado = normalizarNombre(seleccionado);
  if (!nombreAsignado) return true;
  if (nombreAsignado === nombreSeleccionado) return true;

  return ['albornoz', 'tapia', 'panaderia'].some(
    (referencia) =>
      nombreAsignado.includes(referencia) &&
      nombreSeleccionado.includes(referencia)
  );
}

function clienteCorrespondeAlRepartidor(
  asignado: string | null | undefined,
  seleccionado: string
) {
  // Un cliente sin repartidor debe quedar fuera de todas las planillas
  // hasta que se le asigne uno explícitamente.
  if (!normalizarNombre(asignado)) return false;
  return correspondeAlRepartidor(asignado, seleccionado);
}

function apellidoPestana(nombre: string) {
  const normalizado = normalizarNombre(nombre);
  if (normalizado.includes('tapia')) return 'TAPIA';
  if (normalizado.includes('albornoz')) return 'ALBORNOZ';
  if (normalizado.includes('panaderia')) return 'PANADERIA';

  return (
    nombre
      .trim()
      .split(/\s+/)
      .at(-1)
      ?.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase() || 'REPARTO'
  );
}

function reconciliarFilasBorrador(filasCargadas: Fila[], filasBorrador: Fila[]) {
  const resultado = filasBorrador.map((fila) => ({
    ...fila,
    dias: { ...fila.dias },
  }));
  const porClienteId = new Map(
    resultado
      .filter((fila) => fila.cliente_id)
      .map((fila) => [fila.cliente_id as string, fila])
  );
  const porSigla = new Map(resultado.map((fila) => [fila.sigla, fila]));

  filasCargadas.forEach((filaCargada) => {
    const existente =
      (filaCargada.cliente_id
        ? porClienteId.get(filaCargada.cliente_id)
        : undefined) || porSigla.get(filaCargada.sigla);

    if (!existente) {
      const nueva = { ...filaCargada, dias: { ...filaCargada.dias } };
      resultado.push(nueva);
      porSigla.set(nueva.sigla, nueva);
      if (nueva.cliente_id) porClienteId.set(nueva.cliente_id, nueva);
      return;
    }

    existente.cliente_id = filaCargada.cliente_id;
    existente.sigla = filaCargada.sigla;
    existente.nombre = filaCargada.nombre;
    if (!existente.precio) existente.precio = filaCargada.precio;
  });

  return resultado;
}

function kilos(valor: unknown) {
  return Math.max(0, numero(valor));
}

function dinero(valor: number) {
  return `$${Math.round(valor).toLocaleString('es-CL')}`;
}

function diasDelMes(anio: number, mes: number) {
  return new Date(anio, mes, 0).getDate();
}

function fechaDia(anio: number, mes: number, dia: number) {
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

function letraDiaSemana(anio: number, mes: number, dia: number) {
  const letras = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
  return letras[new Date(anio, mes - 1, dia).getDay()] || '';
}

function esDomingo(anio: number, mes: number, dia: number) {
  return new Date(anio, mes - 1, dia).getDay() === 0;
}

function nombreMes(mes: number) {
  return new Intl.DateTimeFormat('es-CL', { month: 'long' }).format(
    new Date(2026, mes - 1, 1)
  );
}

const mesesDelAnio = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function moverEnGrilla(event: KeyboardEvent<HTMLInputElement>) {
  const teclasNavegacion = [
    'Enter',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ];
  if (!teclasNavegacion.includes(event.key)) return;

  const input = event.currentTarget;
  const columna = input.dataset.columna;
  if (!columna) return;

  const fila = input.closest('tr');
  event.preventDefault();

  let siguiente: HTMLInputElement | null | undefined;
  if (
    event.key === 'Enter' ||
    event.key === 'ArrowUp' ||
    event.key === 'ArrowDown'
  ) {
    const subir = event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey);
    const siguienteFila = subir
      ? fila?.previousElementSibling
      : fila?.nextElementSibling;
    siguiente = siguienteFila?.querySelector<HTMLInputElement>(
      `input[data-columna="${columna}"]`
    );

    if (!siguiente) {
      const coincidenciaDia = columna.match(/^(\d+)-(vendidos|devueltos)$/);
      if (coincidenciaDia) {
        const diaActual = Number(coincidenciaDia[1]);
        const campo = coincidenciaDia[2];
        const diaDestino = diaActual + (subir ? -1 : 1);
        const entradasDestino = Array.from(
          fila?.parentElement?.querySelectorAll<HTMLInputElement>(
            `input[data-columna="${diaDestino}-${campo}"]`
          ) || []
        );
        siguiente = subir
          ? entradasDestino.at(-1) || null
          : entradasDestino[0] || null;
      }
    }
  } else if (fila) {
    const entradas = Array.from(
      fila.querySelectorAll<HTMLInputElement>('input[data-columna]')
    );
    const indice = entradas.indexOf(input);
    siguiente =
      entradas[indice + (event.key === 'ArrowLeft' ? -1 : 1)] || null;
  }

  if (!siguiente) return;
  siguiente.focus();
  siguiente.select();
}

function evitarCambioNumeroConRueda(event: WheelEvent<HTMLDivElement>) {
  const objetivo = event.target;

  if (objetivo instanceof HTMLInputElement && objetivo.type === 'number') {
    objetivo.blur();
  }
}

function filaDesdeCliente(cliente: Cliente): Fila {
  return {
    key: cliente.id,
    cliente_id: cliente.id,
    sigla: cliente.sigla || cliente.razon_social,
    nombre: cliente.razon_social,
    precio: Number(cliente.precio_base || 0),
    dias: {},
  };
}

function ordenClientesGuardado(valor: string | null | undefined): string[] {
  if (!valor) return [];

  try {
    const datos = JSON.parse(valor);
    return Array.isArray(datos?.orden_clientes)
      ? datos.orden_clientes.filter(
          (item: unknown): item is string => typeof item === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

function pastelesGuardados(
  valor: string | null | undefined
): Record<number, number> {
  if (!valor) return {};

  try {
    const datos = JSON.parse(valor);
    if (!datos?.pasteles_por_dia || typeof datos.pasteles_por_dia !== 'object') {
      return {};
    }

    return Object.fromEntries(
      Object.entries(datos.pasteles_por_dia).map(([dia, monto]) => [
        Number(dia),
        numero(monto),
      ])
    );
  } catch {
    return {};
  }
}

function observacionesPlanilla(
  ordenClientes: string[],
  pasteles: Record<number, number>,
  liquidacion: Liquidacion = { diasLibres: 0, anticipo: 0, abono: 0 },
  saldoInicialDefinido = true
) {
  return JSON.stringify({
    orden_clientes: ordenClientes,
    pasteles_por_dia: pasteles,
    liquidacion,
    saldo_inicial_definido: saldoInicialDefinido,
  });
}

function saldoInicialFueDefinido(valor: string | null | undefined) {
  try {
    return JSON.parse(valor || '{}')?.saldo_inicial_definido === true;
  } catch {
    return false;
  }
}

function liquidacionGuardada(valor: string | null | undefined): Liquidacion {
  try {
    const liquidacion = JSON.parse(valor || '{}')?.liquidacion;
    return {
      diasLibres: numero(liquidacion?.diasLibres),
      anticipo: numero(liquidacion?.anticipo),
      abono: numero(liquidacion?.abono),
      versionArrastre: liquidacion?.versionArrastre,
      porcentajeComision: liquidacion?.porcentajeComision,
    };
  } catch {
    return { diasLibres: 0, anticipo: 0, abono: 0 };
  }
}

function claveBorradorPlanilla(planillaId: string) {
  return `maruxa-repartos-borrador-${planillaId}`;
}

function leerBorradorPlanilla(planillaId: string): BorradorPlanilla | null {
  if (typeof window === 'undefined') return null;

  try {
    const guardado = window.localStorage.getItem(claveBorradorPlanilla(planillaId));
    if (!guardado) return null;
    const borrador = JSON.parse(guardado) as BorradorPlanilla;
    return Array.isArray(borrador?.filas) ? borrador : null;
  } catch {
    return null;
  }
}

type FilaKilosProps = {
  fila: Fila; indice: number; cantidadFilas: number; dias: number[]; anio: number; mes: number; guardandoOrden: boolean;
  actualizarCelda: (key: string, dia: number, campo: 'vendidos' | 'devueltos' | 'ajuste', valor: string) => void;
  actualizarPrecio: (key: string, valor: string) => void;
  moverFila: (key: string, direccion: -1 | 1) => void;
};
const FilaKilos = memo(function FilaKilos({ fila, indice, cantidadFilas, dias, anio, mes, guardandoOrden, actualizarCelda, actualizarPrecio, moverFila }: FilaKilosProps) {
  return (
                  <tr
                    key={fila.key}
                    className="group border-b border-[#4B2818]/10 hover:bg-[#FFF3DF]/45"
                  >
                    <td className="sticky left-0 z-[5] w-[170px] min-w-[170px] max-w-[170px] overflow-hidden bg-white px-2 py-1 font-black uppercase text-[#2A1710] transition-colors group-focus-within:bg-amber-200">
                      <div className="flex items-center gap-1">
                        <div className="no-print flex shrink-0 gap-0.5">
                          <button type="button" disabled={guardandoOrden || indice === 0} onClick={() => void moverFila(fila.key, -1)} title="Subir cliente" aria-label={`Subir ${fila.nombre}`} className="rounded border border-[#4B2818]/15 p-1 text-[#A51F2B] disabled:opacity-25"><ArrowUp className="h-3.5 w-3.5" /></button>
                          <button type="button" disabled={guardandoOrden || indice === cantidadFilas - 1} onClick={() => void moverFila(fila.key, 1)} title="Bajar cliente" aria-label={`Bajar ${fila.nombre}`} className="rounded border border-[#4B2818]/15 p-1 text-[#A51F2B] disabled:opacity-25"><ArrowDown className="h-3.5 w-3.5" /></button>
                        </div>
                        <div className="min-w-0 leading-tight" title={fila.nombre}>
                          <span className="block truncate">{fila.sigla}</span>
                          {normalizarNombre(fila.sigla) !==
                            normalizarNombre(fila.nombre) && (
                            <span className="block truncate text-[9px] font-bold normal-case text-[#4B2818]/60">
                              {fila.nombre}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="sticky left-[170px] z-[5] w-[72px] min-w-[72px] max-w-[72px] bg-white px-1 py-1 transition-colors group-focus-within:bg-amber-200">
                      <input
                        type="number"
                        data-columna="precio"
                        value={fila.precio || ''}
                        onChange={(e) => actualizarPrecio(fila.key, e.target.value)}
                        onKeyDown={moverEnGrilla}
                        className="sin-spinner h-8 w-16 rounded border border-[#4B2818]/15 px-1 text-right font-bold group-focus-within:bg-amber-50"
                      />
                    </td>
                    {dias.map((dia) => {
                      const celda = fila.dias[dia] || {
                        vendidos: 0,
                        devueltos: 0,
                        ajuste: 0,
                      };
                      return (
                        <Fragment key={dia}>
                          <td key={`${fila.key}-${dia}-v`} className={`border-l border-[#4B2818]/10 px-1 py-1 transition-colors group-focus-within:!bg-amber-100 ${esDomingo(anio, mes, dia) ? 'bg-amber-100' : ''}`}>
                            <input
                              type="number"
                              min="0"
                              data-columna={`${dia}-vendidos`}
                              value={celda.vendidos || ''}
                              onChange={(e) =>
                                actualizarCelda(fila.key, dia, 'vendidos', e.target.value)
                              }
                              onKeyDown={moverEnGrilla}
                              className="sin-spinner h-8 w-14 rounded border border-[#4B2818]/15 px-1 text-right font-bold group-focus-within:bg-amber-50"
                            />
                          </td>
                          <td key={`${fila.key}-${dia}-d`} className={`px-1 py-1 transition-colors group-focus-within:!bg-amber-100 ${esDomingo(anio, mes, dia) ? 'bg-amber-100' : ''}`}>
                            <input
                              type="number"
                              min="0"
                              data-columna={`${dia}-devueltos`}
                              value={celda.devueltos || ''}
                              onChange={(e) =>
                                actualizarCelda(fila.key, dia, 'devueltos', e.target.value)
                              }
                              onKeyDown={moverEnGrilla}
                              className="sin-spinner h-8 w-14 rounded border border-red-200 bg-red-50 px-1 text-right font-bold text-red-800 group-focus-within:bg-amber-50"
                            />
                          </td>
                        </Fragment>
                      );
                    })}
                    <td className="border-l border-[#4B2818]/10 px-2 py-1 text-right font-black text-[#A51F2B]">
                      {dinero(
                        dias.reduce((total, dia) => {
                          const celda = fila.dias[dia] || {
                            vendidos: 0,
                            devueltos: 0,
                            ajuste: 0,
                          };
                          return (
                            total +
                            celda.vendidos * fila.precio -
                            celda.devueltos * fila.precio +
                            celda.ajuste
                          );
                        }, 0)
                      )}
                    </td>
                  </tr>
  );
});

export default function RepartosPage() {
  const { perfil } = useAdminSession();
  const hoy = new Date();
  const [anio, setAnio] = useState(2026);
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [repartidor, setRepartidor] = useState('');
  const [repartidorId, setRepartidorId] = useState<string | null>(null);
  const [saldoInicial, setSaldoInicial] = useState(0);
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [copiasDetalle, setCopiasDetalle] = useState<3 | 4>(3);
  const [mostrarImpresionDetalle, setMostrarImpresionDetalle] = useState(false);
  const [abonos, setAbonos] = useState<Record<number, number>>({});
  const [pasteles, setPasteles] = useState<Record<number, number>>({});
  const [abonoLiquidacionAnterior, setAbonoLiquidacionAnterior] = useState(0);
  const [liquidacion, setLiquidacion] = useState<Liquidacion>({
    diasLibres: 0,
    anticipo: 0,
    abono: 0,
  });
  const [vistaPlanilla, setVistaPlanilla] = useState<'ingreso' | 'totales'>(
    'ingreso'
  );
  const [cambiosPendientes, setCambiosPendientes] = useState(false);
  const [planilla, setPlanilla] = useState<Planilla | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [guardandoOrden, setGuardandoOrden] = useState(false);
  const [replicandoOrden, setReplicandoOrden] = useState(false);
  const [mostrarImportador, setMostrarImportador] = useState(false);
  const [textoImportacion, setTextoImportacion] = useState('');
  const [resultadoImportacion, setResultadoImportacion] =
    useState<ResultadoImportacion | null>(null);
  const [errorImportacion, setErrorImportacion] = useState('');
  const grillaIngresoRef = useRef<HTMLDivElement | null>(null);
  const planillaDesplazadaRef = useRef('');
  const anioActual = hoy.getFullYear();
  const aniosDisponibles = Array.from(
    { length: Math.max(anioActual + 1, anio) - 2023 },
    (_, indice) => Math.max(anioActual + 1, anio) - indice
  );

  const cargaPlanillaRef = useRef(0);
  const abonosFueraDelMes = Object.entries(abonos).filter(
    ([dia, monto]) => numero(monto) !== 0 &&
      (!Number.isInteger(Number(dia)) || Number(dia) < 1 || Number(dia) > diasDelMes(anio, mes))
  );

  function limpiarPlanillaAbierta() {
    setAbonoLiquidacionAnterior(0);
    cargaPlanillaRef.current += 1;
    setPlanilla(null);
    setFilas([]);
    setAbonos({});
    setPasteles({});
    setLiquidacion({ diasLibres: 0, anticipo: 0, abono: 0 });
    setSaldoInicial(0);
    setCambiosPendientes(false);
  }

  function guardarBorradorActual() {
    if (!planilla || typeof window === 'undefined') return;

    const borrador: BorradorPlanilla = {
      filas,
      abonos,
      pasteles,
      saldoInicial,
      liquidacion,
      actualizadoEn: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem(
        claveBorradorPlanilla(planilla.id),
        JSON.stringify(borrador)
      );
    } catch {
      // La advertencia al abandonar sigue protegiendo si no hay almacenamiento local.
    }
  }

  function cambiarContexto(accion: () => void) {
    if (guardando) return;
    if (cambiosPendientes) guardarBorradorActual();
    setCargando(true);
    accion();
    limpiarPlanillaAbierta();
  }

  async function cargarBase() {
    if (!perfil) return;
    setCargando(true);

    const [{ data: funcionariosData }, { data: clientesData, error: errorClientes }] =
      await Promise.all([
        supabase
          .from('funcionarios')
          .select('*')
          .eq('empresa_id', perfil.empresa_id)
          .eq('activo', true)
          .order('nombre_completo'),
        supabase
          .from('clientes')
          .select('id,razon_social,sigla,repartidor_nombre,precio_base,activo')
          .eq('empresa_id', perfil.empresa_id)
          .eq('activo', true)
          .order('razon_social'),
      ]);

    if (errorClientes) {
      alert(errorClientes.message);
      setCargando(false);
      return;
    }

    const repartidores = ((funcionariosData || []) as Funcionario[]).filter(
      (item) => item.cargo.toLowerCase() === 'repartidor'
    );

    setFuncionarios(repartidores);
    setClientes((clientesData || []) as Cliente[]);

    if (!repartidor && repartidores[0]) {
      setRepartidor(repartidores[0].nombre_completo);
      setRepartidorId(repartidores[0].id);
    }

    setCargando(false);
  }

  useEffect(() => {
    cargarBase();
  }, [perfil]);

  const dias = useMemo(
    () => Array.from({ length: diasDelMes(anio, mes) }, (_, i) => i + 1),
    [anio, mes]
  );

  const resumen = useMemo(() => {
    let kilosVendidos = 0;
    let kilosDevueltos = 0;
    let ventaBruta = 0;
    let devolucion = 0;
    let ajustes = 0;

    filas.forEach((fila) => {
      dias.forEach((dia) => {
        const celda = fila.dias[dia] || { vendidos: 0, devueltos: 0, ajuste: 0 };
        kilosVendidos += celda.vendidos;
        kilosDevueltos += celda.devueltos;
        ventaBruta += celda.vendidos * fila.precio;
        devolucion += celda.devueltos * fila.precio;
        ajustes += celda.ajuste;
      });
    });

    const totalAbonos = Object.values(abonos).reduce(
      (total, valor) => total + numero(valor),
      0
    );
    const neto = ventaBruta - devolucion + ajustes;

    return {
      kilosVendidos,
      kilosDevueltos,
      ventaBruta,
      devolucion,
      ajustes,
      neto,
      totalAbonos,
      saldo: saldoInicial + neto - totalAbonos,
    };
  }, [abonos, dias, filas, saldoInicial]);

  function clientesDelRepartidor() {
    return clientes.filter(
      (cliente) =>
        clienteCorrespondeAlRepartidor(
          cliente.repartidor_nombre,
          repartidor
        )
    );
  }

  async function obtenerSaldoMesAnterior(): Promise<SaldosAnteriores | null> {
    if (!perfil || !repartidor.trim()) return null;

    // Leer páginas completas evita truncar meses con más de 1.000 movimientos.
    async function leerTodas<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
      const resultado: T[] = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await consulta(desde, desde + 999);
        if (error) throw error;
        resultado.push(...(data || []));
        if (!data || data.length < 1000) return resultado;
      }
    }

    const anteriores = await leerTodas<Planilla>((desde, hasta) => supabase
      .from('reparto_planillas').select('*')
      .eq('empresa_id', perfil.empresa_id).lte('anio', anio)
      .order('updated_at', { ascending: false }).order('id')
      .range(desde, hasta));
    const porMes = new Map<number, Planilla[]>();
    for (const item of anteriores) {
      const periodo = item.anio * 12 + item.mes - 1;
      if (periodo >= anio * 12 + mes - 1) continue;
      if (!((repartidorId && item.repartidor_id === repartidorId) ||
        correspondeAlRepartidor(item.repartidor_nombre, repartidor))) continue;
      porMes.set(periodo, [...(porMes.get(periodo) || []), item]);
    }
    const cadena: Planilla[][] = [];
    for (let periodo = anio * 12 + mes - 2; porMes.has(periodo); periodo--) {
      cadena.unshift(porMes.get(periodo)!);
    }
    if (!cadena.length) return null;

    type MovimientoSaldo = { planilla_id: string; precio_unitario: number; kilos_vendidos: number; kilos_devueltos: number; monto_ajuste: number };
    type AbonoSaldo = { planilla_id: string; monto: number };
    // Agrupar meses limita las peticiones simultáneas y el tamaño de la URL.
    const ids = cadena.flat().map((item) => item.id);
    const detalles: MovimientoSaldo[] = [];
    const abonos: AbonoSaldo[] = [];
    for (let inicio = 0; inicio < ids.length; inicio += 40) {
      const lote = ids.slice(inicio, inicio + 40);
      const [movimientos, entregas] = await Promise.all([
        leerTodas<MovimientoSaldo>((desde, hasta) => supabase.from('reparto_planilla_detalles')
          .select('planilla_id,precio_unitario,kilos_vendidos,kilos_devueltos,monto_ajuste')
          .in('planilla_id', lote).order('id').range(desde, hasta)),
        leerTodas<AbonoSaldo>((desde, hasta) => supabase.from('reparto_planilla_abonos')
          .select('planilla_id,monto').in('planilla_id', lote).order('id').range(desde, hasta)),
      ]);
      detalles.push(...movimientos);
      abonos.push(...entregas);
    }
    const cantidades = new Map<string, number>();
    const netos = new Map<string, number>();
    const entregados = new Map<string, number>();
    for (const item of detalles) {
      cantidades.set(item.planilla_id, (cantidades.get(item.planilla_id) || 0) + 1);
      netos.set(item.planilla_id, (netos.get(item.planilla_id) || 0) +
        (numero(item.kilos_vendidos) - numero(item.kilos_devueltos)) * numero(item.precio_unitario) + numero(item.monto_ajuste));
    }
    for (const item of abonos) {
      entregados.set(item.planilla_id, (entregados.get(item.planilla_id) || 0) + numero(item.monto));
    }
    let saldo: number | null = null;
    let saldoLiquidacion = 0;
    for (const compatibles of cadena) {
      const anterior = [...compatibles].sort((a, b) =>
        (cantidades.get(b.id) || 0) - (cantidades.get(a.id) || 0))[0];
      const pastelesMes = Object.values(pastelesGuardados(anterior.observaciones))
        .reduce((total, monto) => total + numero(monto), 0);
      const cierre = liquidacionGuardada(anterior.observaciones);
      // Arrastrar solo lo que el repartidor dejó abonado en ese mes.
      saldoLiquidacion = Math.round(cierre.abono) || 0;
      saldo = descontarAbonoLiquidacionDelSaldo(
        (saldo ?? montoPesosGuardado(anterior.saldo_inicial)) +
          (netos.get(anterior.id) || 0) +
          pastelesMes -
          (entregados.get(anterior.id) || 0),
        saldoLiquidacion
      );
    }
    return { reparto: saldo!, liquidacion: saldoLiquidacion };
  }

  async function abrirPlanilla() {
    const cargaActual = ++cargaPlanillaRef.current;
    const cargaVigente = () => cargaActual === cargaPlanillaRef.current;
    if (!perfil || !repartidor.trim()) {
      alert('Selecciona un repartidor.');
      return;
    }

    setCargando(true);
    let saldoAnteriorConsulta: Promise<SaldosAnteriores | null> | undefined;
    const consultarSaldoAnterior = () => saldoAnteriorConsulta ??= obtenerSaldoMesAnterior();

    const { data: planillasPeriodo, error: errorBusqueda } = await supabase
      .from('reparto_planillas')
      .select('*')
      .eq('empresa_id', perfil.empresa_id)
      .eq('anio', anio)
      .eq('mes', mes)
      .order('updated_at', { ascending: false });

    if (!cargaVigente()) return;
    let errorPlanilla = errorBusqueda;
    const compatibles = (planillasPeriodo || []).filter(
      (item) =>
        (repartidorId && item.repartidor_id === repartidorId) ||
        correspondeAlRepartidor(item.repartidor_nombre, repartidor)
    );
    let planillaData = compatibles[0] || null;

    if (!errorPlanilla && compatibles.length > 1) {
      const ids = compatibles.map((item) => item.id);
      const { data: detallesCompatibles, error: errorConteo } = await supabase
        .from('reparto_planilla_detalles')
        .select('planilla_id')
        .in('planilla_id', ids);
      if (!cargaVigente()) return;
      if (errorConteo) {
        errorPlanilla = errorConteo;
      } else {
        const cantidades = new Map<string, number>();
        (detallesCompatibles || []).forEach((detalle) =>
          cantidades.set(
            detalle.planilla_id,
            (cantidades.get(detalle.planilla_id) || 0) + 1
          )
        );
        planillaData = [...compatibles].sort(
          (a, b) =>
            (cantidades.get(b.id) || 0) - (cantidades.get(a.id) || 0)
        )[0];
      }
    }

    if (!errorPlanilla && !planillaData) {
      let saldoMesAnterior = 0;
      try {
        saldoMesAnterior = (await consultarSaldoAnterior())?.reparto ?? 0;
      } catch (error) {
        alert(
          error instanceof Error
            ? `No se pudo obtener el saldo del mes anterior: ${error.message}`
            : 'No se pudo obtener el saldo del mes anterior.'
        );
      }

      if (!cargaVigente()) return;
      const resultadoCreacion = await supabase
        .from('reparto_planillas')
        .insert({
          empresa_id: perfil.empresa_id,
          anio,
          mes,
          repartidor_id: repartidorId,
          repartidor_nombre: repartidor.trim(),
          saldo_inicial: saldoMesAnterior,
          observaciones: observacionesPlanilla([], {}, undefined, true),
        })
        .select('*')
        .single();

      planillaData = resultadoCreacion.data;
      errorPlanilla = resultadoCreacion.error;
    }

    if (!cargaVigente()) return;
    if (errorPlanilla || !planillaData) {
      alert(errorPlanilla?.message || 'No se pudo cargar la planilla.');
      setCargando(false);
      return;
    }

    let saldoCargado = montoPesosGuardado(planillaData.saldo_inicial);
    let saldoArrastrado = false;
    try {
      const saldoAnterior = await consultarSaldoAnterior();
      if (!cargaVigente()) return;
      setAbonoLiquidacionAnterior(saldoAnterior?.liquidacion ?? 0);
      // Sin planilla anterior se conserva el saldo de apertura ingresado.
      if (saldoAnterior !== null) {
        saldoArrastrado = true;
        saldoCargado = saldoAnterior.reparto;
        if (saldoCargado !== montoPesosGuardado(planillaData.saldo_inicial)) {
          const { error: errorSaldoInicial } = await supabase
            .from('reparto_planillas')
            .update({ saldo_inicial: saldoCargado })
            .eq('id', planillaData.id);
          if (errorSaldoInicial) throw errorSaldoInicial;
          planillaData = { ...planillaData, saldo_inicial: saldoCargado };
        }
      }
    } catch (error) {
      if (!cargaVigente()) return;
      alert(error instanceof Error
        ? `No se pudo actualizar el saldo del mes anterior: ${error.message}`
        : 'No se pudo actualizar el saldo del mes anterior. Intenta abrir la planilla nuevamente.');
      setCargando(false);
      return;
    }

    if (!cargaVigente()) return;
    const [detallesRespuesta, abonosRespuesta] = await Promise.all([
      supabase
        .from('reparto_planilla_detalles')
        .select('*')
        .eq('planilla_id', planillaData.id),
      supabase
        .from('reparto_planilla_abonos')
        .select('*')
        .eq('planilla_id', planillaData.id),
    ]);

    if (!cargaVigente()) return;
    if (detallesRespuesta.error || abonosRespuesta.error) {
      alert(
        detallesRespuesta.error?.message ||
          abonosRespuesta.error?.message ||
          'No se pudieron cargar los datos de la planilla.'
      );
      setCargando(false);
      return;
    }

    const detallesData = detallesRespuesta.data;
    const abonosData = abonosRespuesta.data;

    const baseFilas = clientesDelRepartidor().map(filaDesdeCliente);
    const mapa = new Map(baseFilas.map((fila) => [fila.sigla, fila]));
    const filasPorClienteId = new Map(
      baseFilas
        .filter((fila) => fila.cliente_id)
        .map((fila) => [fila.cliente_id as string, fila])
    );

    ((detallesData || []) as Detalle[]).forEach((detalle) => {
      const dia = Number(String(detalle.fecha).slice(8, 10));
      const existente =
        (detalle.cliente_id
          ? filasPorClienteId.get(detalle.cliente_id)
          : undefined) ||
        mapa.get(detalle.cliente_sigla) ||
        {
          key: detalle.cliente_sigla,
          cliente_id: detalle.cliente_id,
          sigla: detalle.cliente_sigla,
          nombre: detalle.cliente_nombre || detalle.cliente_sigla,
          precio: Number(detalle.precio_unitario || 0),
          dias: {},
        };

      existente.precio = Number(detalle.precio_unitario || existente.precio || 0);
      const celdaExistente = existente.dias[dia] || {
        vendidos: 0,
        devueltos: 0,
        ajuste: 0,
      };
      existente.dias[dia] = {
        vendidos:
          celdaExistente.vendidos + kilos(detalle.kilos_vendidos),
        devueltos:
          celdaExistente.devueltos + kilos(detalle.kilos_devueltos),
        ajuste: celdaExistente.ajuste + Number(detalle.monto_ajuste || 0),
      };
      mapa.set(existente.sigla, existente);
      if (existente.cliente_id) {
        filasPorClienteId.set(existente.cliente_id, existente);
      }
    });

    const abonosPorDia: Record<number, number> = {};
    (abonosData || []).forEach((abono: any) => {
      const dia = Number(String(abono.fecha).slice(8, 10));
      abonosPorDia[dia] = Number(abono.monto || 0);
    });

    let observacionesOrden = planillaData.observaciones;
    if (ordenClientesGuardado(observacionesOrden).length === 0) {
      const { data: plantillasOrden } = await supabase
        .from('reparto_planillas')
        .select('observaciones')
        .eq('empresa_id', perfil.empresa_id)
        .eq('repartidor_nombre', repartidor.trim())
        .not('observaciones', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(24);

      observacionesOrden =
        (plantillasOrden || []).find(
          (item) => ordenClientesGuardado(item.observaciones).length > 0
        )?.observaciones || null;
    }

    const ordenGuardado = ordenClientesGuardado(observacionesOrden);
    const posicionGuardada = new Map<string, number>(
      ordenGuardado.map((key, indice) => [key, indice])
    );
    const filasCargadas = Array.from(mapa.values()).sort((a, b) => {
      const posicionA = posicionGuardada.get(a.key);
      const posicionB = posicionGuardada.get(b.key);
      if (posicionA === undefined && posicionB === undefined) return 0;
      if (posicionA === undefined) return 1;
      if (posicionB === undefined) return -1;
      return posicionA - posicionB;
    });

    if (!cargaVigente()) return;
    setPlanilla(planillaData as Planilla);
    setSaldoInicial(saldoCargado);
    const borrador = leerBorradorPlanilla(planillaData.id);
    setFilas(
      borrador
        ? reconciliarFilasBorrador(filasCargadas, borrador.filas)
        : filasCargadas
    );
    setAbonos(borrador?.abonos || abonosPorDia);
    setPasteles(
      borrador?.pasteles || pastelesGuardados(planillaData.observaciones)
    );
    setLiquidacion(
      borrador?.liquidacion || liquidacionGuardada(planillaData.observaciones)
    );
    if (borrador && !saldoArrastrado) setSaldoInicial(montoPesosGuardado(borrador.saldoInicial));
    setCambiosPendientes(Boolean(borrador));
    setCargando(false);
  }

  useEffect(() => {
    if (!perfil || !repartidor.trim()) return;
    void abrirPlanilla();
  }, [perfil, anio, mes, repartidor, repartidorId, clientes]);

  useEffect(() => {
    if (
      !planilla ||
      cargando ||
      vistaPlanilla !== 'ingreso' ||
      filas.length === 0
    ) {
      return;
    }

    const clave = `${planilla.id}-${anio}-${mes}`;
    if (planillaDesplazadaRef.current === clave) return;

    const diasConDatos = filas.flatMap((fila) =>
      Object.entries(fila.dias)
        .filter(([, valores]) =>
          Boolean(valores.vendidos || valores.devueltos || valores.ajuste)
        )
        .map(([dia]) => Number(dia))
    );
    const ultimoDiaIngresado = diasConDatos.length
      ? Math.max(...diasConDatos)
      : 0;
    const diaDestino = Math.min(
      ultimoDiaIngresado > 0 ? ultimoDiaIngresado + 1 : 1,
      diasDelMes(anio, mes)
    );

    planillaDesplazadaRef.current = clave;
    const timeout = window.setTimeout(() => {
      const contenedor = grillaIngresoRef.current;
      if (!contenedor) return;

      const anchoColumnasFijas = 242;
      const anchoDia = 128;
      contenedor.scrollLeft = Math.max(
        0,
        anchoColumnasFijas + (diaDestino - 1) * anchoDia -
          anchoColumnasFijas
      );

      const entrada = contenedor.querySelector<HTMLInputElement>(
        `input[data-columna="${diaDestino}-vendidos"]`
      );
      entrada?.focus({ preventScroll: true });
      entrada?.select();
    }, 100);

    return () => window.clearTimeout(timeout);
  }, [anio, cargando, filas, mes, planilla, vistaPlanilla]);

  useEffect(() => {
    if (
      !planilla ||
      cargando ||
      !cambiosPendientes ||
      typeof window === 'undefined'
    ) {
      return;
    }

    const borrador: BorradorPlanilla = {
      filas,
      abonos,
      pasteles,
      saldoInicial,
      liquidacion,
      actualizadoEn: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(
        claveBorradorPlanilla(planilla.id),
        JSON.stringify(borrador)
      );
    } catch {
      // La planilla sigue operativa aunque el navegador no permita almacenamiento local.
    }
  }, [
    abonos,
    cambiosPendientes,
    cargando,
    filas,
    pasteles,
    liquidacion,
    planilla,
    saldoInicial,
  ]);

  useEffect(() => {
    if (!cambiosPendientes) return;

    function advertirCierre(event: BeforeUnloadEvent) {
      guardarBorradorActual();
      event.preventDefault();
      event.returnValue = '';
    }

    function advertirNavegacion(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const enlace = (event.target as Element | null)?.closest('a[href]');
      if (!enlace || enlace.getAttribute('target') === '_blank') return;

      const destino = new URL(enlace.getAttribute('href') || '', window.location.href);
      if (destino.href === window.location.href) return;

      guardarBorradorActual();
      const salir = window.confirm(
        'Hay cambios pendientes sin guardar en la base de datos. El borrador quedó respaldado solo en este equipo. ¿Quieres salir de Repartos?'
      );
      if (!salir) {
        event.preventDefault();
        event.stopPropagation();
      }
    }

    window.addEventListener('beforeunload', advertirCierre);
    document.addEventListener('click', advertirNavegacion, true);
    return () => {
      window.removeEventListener('beforeunload', advertirCierre);
      document.removeEventListener('click', advertirNavegacion, true);
    };
  }, [abonos, cambiosPendientes, filas, liquidacion, pasteles, planilla, saldoInicial]);

  const actualizarCelda = useCallback(function actualizarCelda(
    filaKey: string,
    dia: number,
    campo: 'vendidos' | 'devueltos' | 'ajuste',
    valor: string
  ) {
    setCambiosPendientes(true);
    setFilas((actuales) =>
      actuales.map((fila) => {
        if (fila.key !== filaKey) return fila;
        const celda = fila.dias[dia] || { vendidos: 0, devueltos: 0, ajuste: 0 };
        return {
          ...fila,
          dias: {
            ...fila.dias,
            [dia]: {
              ...celda,
              [campo]: campo === 'ajuste' ? numero(valor) : kilos(valor),
            },
          },
        };
      })
    );
  }, []);

  const actualizarPrecio = useCallback(function actualizarPrecio(filaKey: string, valor: string) {
    setCambiosPendientes(true);
    setFilas((actuales) =>
      actuales.map((fila) =>
        fila.key === filaKey ? { ...fila, precio: numero(valor) } : fila
      )
    );
  }, []);

  const moverFilaRef = useRef(moverFila);
  useEffect(() => { moverFilaRef.current = moverFila; });
  const moverFilaEstable = useCallback((key: string, direccion: -1 | 1) => { void moverFilaRef.current(key, direccion); }, []);

  async function moverFila(filaKey: string, direccion: -1 | 1) {
    if (!planilla || guardandoOrden) return;

    const indice = filas.findIndex((fila) => fila.key === filaKey);
    const destino = indice + direccion;
    if (indice < 0 || destino < 0 || destino >= filas.length) return;

    const ordenAnterior = filas;
    const siguientes = [...filas];
    [siguientes[indice], siguientes[destino]] = [
      siguientes[destino],
      siguientes[indice],
    ];

    setFilas(siguientes);
    setGuardandoOrden(true);
    const { error } = await supabase
      .from('reparto_planillas')
      .update({
        observaciones: observacionesPlanilla(
          siguientes.map((fila) => fila.key),
          pasteles,
          liquidacion
        ),
      })
      .eq('id', planilla.id);
    setGuardandoOrden(false);

    if (error) {
      setFilas(ordenAnterior);
      alert(`No se pudo guardar el nuevo orden: ${error.message}`);
    }
  }

  async function replicarOrdenEnTodosLosMeses() {
    if (!perfil || !planilla || !repartidor.trim() || filas.length === 0) return;

    setReplicandoOrden(true);
    const { data: planillasRepartidor, error: errorCarga } = await supabase
      .from('reparto_planillas')
      .select('id,observaciones,saldo_inicial')
      .eq('empresa_id', perfil.empresa_id)
      .eq('repartidor_nombre', repartidor.trim());

    const resultados = errorCarga
      ? []
      : await Promise.all(
          (planillasRepartidor || []).map((item) =>
            supabase
              .from('reparto_planillas')
              .update({
                observaciones: observacionesPlanilla(
                  filas.map((fila) => fila.key),
                  pastelesGuardados(item.observaciones),
                  liquidacionGuardada(item.observaciones),
                  saldoInicialFueDefinido(item.observaciones) ||
                    montoPesosGuardado(item.saldo_inicial) !== 0
                ),
              })
              .eq('id', item.id)
          )
        );
    const error = errorCarga || resultados.find((resultado) => resultado.error)?.error;
    setReplicandoOrden(false);

    if (error) {
      alert(`No se pudo replicar el orden: ${error.message}`);
      return;
    }

    const observacionesActuales = observacionesPlanilla(
      filas.map((fila) => fila.key),
      pasteles,
      liquidacion
    );
    setPlanilla((actual) =>
      actual ? { ...actual, observaciones: observacionesActuales } : actual
    );
    alert(
      'Orden aplicado a todos los meses existentes. Los meses nuevos heredaran este mismo orden.'
    );
  }

  async function guardarPlanilla() {
    if (guardando || cargando) return;
    if (planilla && (planilla.anio !== anio || planilla.mes !== mes)) {
      alert('Espera a que termine de cargar el mes seleccionado.');
      return;
    }
    if (abonosFueraDelMes.length > 0) {
      guardarBorradorActual();
      alert('Hay abonos en días que no existen en este mes. Revisa su fecha o quítalos de esta planilla en Abonos por revisar antes de guardar. Los montos se conservan en el borrador.');
      return;
    }
    if (!planilla) {
      await abrirPlanilla();
      return;
    }

    setGuardando(true);

    const { error: errorPlanilla } = await supabase
      .from('reparto_planillas')
      .update({
        saldo_inicial: saldoInicial,
        observaciones: observacionesPlanilla(
          filas.map((fila) => fila.key),
          pasteles,
          { ...liquidacion, versionArrastre: 1, porcentajeComision }
        ),
      })
      .eq('id', planilla.id);

    if (errorPlanilla) {
      alert(errorPlanilla.message);
      setGuardando(false);
      return;
    }

    const detalles = filas.flatMap((fila) =>
      dias.flatMap((dia) => {
        const celda = fila.dias[dia] || { vendidos: 0, devueltos: 0, ajuste: 0 };
        if (!celda.vendidos && !celda.devueltos && !celda.ajuste) return [];
        return {
          planilla_id: planilla.id,
          cliente_id: fila.cliente_id,
          cliente_sigla: fila.sigla,
          cliente_nombre: fila.nombre,
          fecha: fechaDia(anio, mes, dia),
          precio_unitario: fila.precio,
          kilos_vendidos: celda.vendidos,
          kilos_devueltos: celda.devueltos,
          monto_ajuste: celda.ajuste,
        };
      })
    );

    const abonosGuardar = Object.entries(abonos)
      .filter(([, monto]) => numero(monto) > 0)
      .map(([dia, monto]) => ({
        planilla_id: planilla.id,
        fecha: fechaDia(anio, mes, Number(dia)),
        monto: numero(monto),
      }));

    const [detallesExistentesRespuesta, abonosExistentesRespuesta] =
      await Promise.all([
        supabase
          .from('reparto_planilla_detalles')
          .select('id,cliente_sigla,fecha')
          .eq('planilla_id', planilla.id),
        supabase
          .from('reparto_planilla_abonos')
          .select('id,fecha')
          .eq('planilla_id', planilla.id),
      ]);

    if (detallesExistentesRespuesta.error || abonosExistentesRespuesta.error) {
      alert(
        detallesExistentesRespuesta.error?.message ||
          abonosExistentesRespuesta.error?.message ||
          'No se pudo verificar la planilla antes de guardar.'
      );
      setGuardando(false);
      return;
    }

    if (detalles.length > 0) {
      const { error } = await supabase
        .from('reparto_planilla_detalles')
        .upsert(detalles, {
          onConflict: 'planilla_id,cliente_sigla,fecha',
        });
      if (error) {
        alert(`No se guardó la planilla. Tus datos siguen visibles: ${error.message}`);
        setGuardando(false);
        return;
      }
    }

    if (abonosGuardar.length > 0) {
      const { error } = await supabase
        .from('reparto_planilla_abonos')
        .upsert(abonosGuardar, { onConflict: 'planilla_id,fecha' });
      if (error) {
        alert(`No se guardaron los abonos. Los datos anteriores se conservaron: ${error.message}`);
        setGuardando(false);
        return;
      }
    }

    const clavesDetalles = new Set(
      detalles.map((detalle) => `${detalle.cliente_sigla}|${detalle.fecha}`)
    );
    const detallesAEliminar = (detallesExistentesRespuesta.data || [])
      .filter(
        (detalle) =>
          !clavesDetalles.has(`${detalle.cliente_sigla}|${detalle.fecha}`)
      )
      .map((detalle) => detalle.id);

    const fechasAbonos = new Set(abonosGuardar.map((abono) => abono.fecha));
    const abonosAEliminar = (abonosExistentesRespuesta.data || [])
      .filter((abono) => !fechasAbonos.has(abono.fecha))
      .map((abono) => abono.id);

    if (detallesAEliminar.length > 0) {
      const { error } = await supabase
        .from('reparto_planilla_detalles')
        .delete()
        .in('id', detallesAEliminar);
      if (error) {
        alert(`La planilla se guardó, pero no se pudieron limpiar filas antiguas: ${error.message}`);
        setGuardando(false);
        return;
      }
    }

    if (abonosAEliminar.length > 0) {
      const { error } = await supabase
        .from('reparto_planilla_abonos')
        .delete()
        .in('id', abonosAEliminar);
      if (error) {
        alert(`La planilla se guardó, pero no se pudieron limpiar abonos antiguos: ${error.message}`);
        setGuardando(false);
        return;
      }
    }

    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(claveBorradorPlanilla(planilla.id));
    }
    setLiquidacion((actual) => ({ ...actual, versionArrastre: 1, porcentajeComision }));
    setCambiosPendientes(false);
    setGuardando(false);
    alert('Planilla guardada.');
  }

  function totalDia(dia: number, tipo: 'vendidos' | 'devueltos' | 'monto' | 'devolucion') {
    return filas.reduce((total, fila) => {
      const celda = fila.dias[dia] || { vendidos: 0, devueltos: 0, ajuste: 0 };
      if (tipo === 'vendidos') return total + celda.vendidos;
      if (tipo === 'devueltos') return total + celda.devueltos;
      if (tipo === 'devolucion') return total + celda.devueltos * fila.precio;
      return total + celda.vendidos * fila.precio + celda.ajuste;
    }, 0);
  }

  function analizarImportacion() {
    setErrorImportacion('');
    setResultadoImportacion(null);
    if (!planilla) {
      setErrorImportacion('La planilla del reparto todavía no está cargada.');
      return;
    }
    if (filas.length === 0) {
      setErrorImportacion('Este reparto no tiene clientes disponibles para importar.');
      return;
    }

    const lineas = textoImportacion
      .split(/\r?\n/)
      .map((linea) => linea.split('\t'))
      .filter((celdas) => celdas.some((celda) => celda.trim()));
    const cantidadColumnasDias = dias.length * 2;
    const filasImportables = lineas
      .filter((celdas) => {
        const noVacios = celdas.map((celda) => celda.trim()).filter(Boolean);
        const esEncabezadoDias =
          noVacios.length >= dias.length &&
          noVacios.slice(0, dias.length).every(
            (valor, indice) => Number(valor) === dias[indice]
          );
        return (
          !esEncabezadoDias &&
          !noVacios.every((valor) => valor.toUpperCase() === 'K')
        );
      })
      .map((celdas) => {
        // Las dos primeras columnas son Cliente y Precio. Aunque el archivo
        // venga recortado al final o mantenga 31 días, se toman desde el día 1.
        const primeraCelda = celdas[0]?.trim() || '';
        const segundaCelda = celdas[1]?.trim() || '';
        const tieneNombreYPrecio =
          Boolean(primeraCelda) &&
          !/^-?\d+(?:[.,]\d+)?$/.test(primeraCelda) &&
          /^\d+(?:[.,]\d+)?$/.test(segundaCelda);
        const tieneDosColumnasVacias = !primeraCelda && !segundaCelda;
        const tieneColumnasCliente =
          celdas.length >= cantidadColumnasDias + 2 ||
          tieneNombreYPrecio ||
          tieneDosColumnasVacias;
        const esFilaCliente =
          tieneColumnasCliente &&
          Boolean(
            primeraCelda || /^\d+(?:[.,]\d+)?$/.test(segundaCelda)
          );
        if (tieneColumnasCliente) {
          const valores = celdas.slice(2, 2 + cantidadColumnasDias);
          while (valores.length < cantidadColumnasDias) valores.push('');
          return {
            valores,
            esFilaCliente,
            nombre: primeraCelda,
            precio: numero(segundaCelda),
          };
        }
        const valores = celdas.slice(0, cantidadColumnasDias);
        while (valores.length < cantidadColumnasDias) valores.push('');
        return {
          valores,
          esFilaCliente: false,
          nombre: '',
          precio: 0,
        };
      })
      .filter(
        ({ valores: celdas, esFilaCliente }) => {
          const valores = celdas.map((celda) => celda.trim());
          const noVacios = valores.filter(Boolean);
          return (
            celdas.length === cantidadColumnasDias &&
            (esFilaCliente ||
              valores.some((valor) => /^-?\d+(?:[.,]\d+)?$/.test(valor))) &&
            !noVacios.every((valor) => valor.toUpperCase() === 'K')
          );
        }
      );
    const filasNumericas = filasImportables.map(({ valores }) => valores);

    if (filasNumericas.length === 0) {
      setErrorImportacion(
        'No se reconocieron filas de clientes. Copia desde la columna Cliente hasta el último día.'
      );
      return;
    }

    // Excel suele incluir al final una fila de totales. Se reconoce comparando
    // sus columnas con la suma de las filas anteriores y nunca se asigna a un cliente.
    const ultimaFila = filasNumericas.at(-1);
    const filasAnteriores = filasNumericas.slice(0, -1);
    const coincidenciasTotal = ultimaFila
      ? ultimaFila.reduce((coincidencias, valor, indice) => {
          const totalAnterior = filasAnteriores.reduce(
            (suma, fila) => suma + numero(fila[indice]),
            0
          );
          const valorTotal = numero(valor);
          return coincidencias +
            (valor.trim() && Math.abs(valorTotal - totalAnterior) < 0.001 ? 1 : 0);
        }, 0)
      : 0;
    const columnasTotalConValor = ultimaFila?.filter((valor) => valor.trim()).length || 0;
    const tieneFilaTotal =
      filasAnteriores.length > 0 &&
      columnasTotalConValor > 0 &&
      coincidenciasTotal >= Math.max(3, Math.ceil(columnasTotalConValor * 0.6));
    const datosClientes = tieneFilaTotal
      ? filasImportables.slice(0, -1)
      : filasImportables;
    const siguientes = filas.map((fila) => ({ ...fila, dias: {} }));
    const indicesUtilizados = new Set<number>();

    datosClientes.forEach((origen, indiceOrigen) => {
      const nombreOrigen = normalizarNombre(origen.nombre);
      let indiceDestino = nombreOrigen
        ? siguientes.findIndex(
            (fila, indice) =>
              !indicesUtilizados.has(indice) &&
              [fila.sigla, fila.nombre].some(
                (nombre) => normalizarNombre(nombre) === nombreOrigen
              )
          )
        : -1;

      if (indiceDestino < 0 && origen.precio > 0) {
        indiceDestino = siguientes.findIndex(
          (fila, indice) =>
            !indicesUtilizados.has(indice) && fila.precio === origen.precio
        );
      }
      if (indiceDestino < 0 && origen.precio > 0) {
        indiceDestino = siguientes.findIndex(
          (fila) => fila.precio === origen.precio
        );
      }
      if (indiceDestino < 0) {
        indiceDestino = Math.min(indiceOrigen, siguientes.length - 1);
      }
      if (indiceDestino < 0) return;

      indicesUtilizados.add(indiceDestino);
      const destino = siguientes[indiceDestino];
      dias.forEach((dia, indiceDia) => {
        const anterior = destino.dias[dia] || {
          vendidos: 0,
          devueltos: 0,
          ajuste: 0,
        };
        destino.dias[dia] = {
          vendidos: anterior.vendidos + kilos(origen.valores[indiceDia * 2]),
          devueltos:
            anterior.devueltos + kilos(origen.valores[indiceDia * 2 + 1]),
          ajuste: anterior.ajuste,
        };
      });
    });
    const diasConDatos = dias.filter((dia) =>
      siguientes.some(
        (fila) => fila.dias[dia]?.vendidos || fila.dias[dia]?.devueltos
      )
    ).length;
    const kilosVendidos = siguientes.reduce(
      (total, fila) =>
        total +
        dias.reduce(
          (subtotal, dia) => subtotal + (fila.dias[dia]?.vendidos || 0),
          0
        ),
      0
    );
    const kilosDevueltos = siguientes.reduce(
      (total, fila) =>
        total +
        dias.reduce(
          (subtotal, dia) => subtotal + (fila.dias[dia]?.devueltos || 0),
          0
        ),
      0
    );
    setResultadoImportacion({
      filas: siguientes,
      filasLeidas: datosClientes.length,
      clientesSinDatos: Math.max(0, filas.length - indicesUtilizados.size),
      diasConDatos,
      kilosVendidos,
      kilosDevueltos,
    });
    setErrorImportacion('');
  }

  function aplicarImportacion() {
    if (!resultadoImportacion) return;
    const hayDatos = filas.some((fila) =>
      dias.some(
        (dia) =>
          fila.dias[dia]?.vendidos ||
          fila.dias[dia]?.devueltos ||
          fila.dias[dia]?.ajuste
      )
    );
    if (
      hayDatos &&
      !window.confirm(
        `Esta accion reemplazara las casillas visibles de ${nombreMes(mes)} ${anio}. ¿Continuar?`
      )
    ) {
      return;
    }
    setFilas(resultadoImportacion.filas);
    setCambiosPendientes(true);
    setMostrarImportador(false);
    setTextoImportacion('');
    setResultadoImportacion(null);
  }

  const totalesDiarios = useMemo(() => {
    let saldoAnterior = saldoInicial;

    return dias.map((dia) => {
      const kilosDia = totalDia(dia, 'vendidos');
      const venta = totalDia(dia, 'monto');
      const cacho = totalDia(dia, 'devolucion');
      const pastelesDia = numero(pasteles[dia]);
      const ventaPan = venta - cacho;
      const precioPan = kilosDia > 0 ? ventaPan / kilosDia : 0;
      const total = ventaPan + pastelesDia;
      const subTotal = saldoAnterior + total;
      const entregado = numero(abonos[dia]);
      const saldo = subTotal - entregado;
      const resultado = {
        dia,
        venta,
        cacho,
        pasteles: pastelesDia,
        total,
        kilos: kilosDia,
        precioPan,
        saldoAnterior,
        subTotal,
        entregado,
        saldo,
      };
      saldoAnterior = saldo;
      return resultado;
    });
  }, [abonos, dias, filas, pasteles, saldoInicial]);

  const funcionarioActual = funcionarios.find(
    (funcionario) => funcionario.nombre_completo === repartidor
  );
  const totalMensual = useMemo(
    () => ({
      venta: totalesDiarios.reduce((total, item) => total + item.venta, 0),
      cacho: totalesDiarios.reduce((total, item) => total + item.cacho, 0),
      pasteles: totalesDiarios.reduce((total, item) => total + item.pasteles, 0),
      total: totalesDiarios.reduce((total, item) => total + item.total, 0),
      kilos: totalesDiarios.reduce((total, item) => total + item.kilos, 0),
      entregado: totalesDiarios.reduce(
        (total, item) => total + item.entregado,
        0
      ),
      saldo: totalesDiarios.at(-1)?.saldo || 0,
    }),
    [totalesDiarios]
  );
  const porcentajeComision = liquidacion.porcentajeComision ?? (funcionarioActual?.trabaja_comision ? numero(funcionarioActual.porcentaje_comision) : 0);
  const { baseComision, montoComision, valorDiaComision, montoLiquidacion, subtotalLiquidacion, totalLiquidacion } = calcularLiquidacion({
    entregado: totalMensual.entregado, porcentaje: porcentajeComision,
    diasLibres: liquidacion.diasLibres, anticipo: liquidacion.anticipo,
    abono: liquidacion.abono, abonoAnterior: abonoLiquidacionAnterior,
  });
  const saldoMesSiguiente = descontarAbonoLiquidacionDelSaldo(
    totalMensual.saldo,
    liquidacion.abono
  );

  function imprimirLiquidacion() {
    document.body.classList.add('imprimiendo-liquidacion');
    const limpiarModoImpresion = () =>
      document.body.classList.remove('imprimiendo-liquidacion');
    window.addEventListener('afterprint', limpiarModoImpresion, { once: true });
    window.print();
    window.setTimeout(limpiarModoImpresion, 1000);
  }

  function imprimirDetalleReparto() {
    document.body.classList.add('imprimiendo-detalle-reparto');
    const limpiarModoImpresion = () =>
      document.body.classList.remove('imprimiendo-detalle-reparto');
    window.addEventListener('afterprint', limpiarModoImpresion, { once: true });
    window.print();
    window.setTimeout(limpiarModoImpresion, 1000);
  }

  return (
    <div className="pagina-repartos space-y-5 pb-12" onWheel={evitarCambioNumeroConRueda}>
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-wide text-[#A51F2B]">
            Comercial
          </p>
          <h1 className="mt-2 text-3xl font-black text-[#2A1710]">
            Repartos mensuales
          </h1>
          <p className="mt-1 text-sm font-semibold text-[#4B2818]/65">
            Registro de kilos vendidos, devoluciones y abonos por repartidor.
          </p>
        </div>

        <div
          className={`inline-flex w-fit items-center rounded-full px-3 py-1.5 text-xs font-black ${
            cambiosPendientes
              ? 'bg-amber-100 text-amber-800'
              : 'bg-emerald-100 text-emerald-700'
          }`}
        >
          {cambiosPendientes
            ? 'Cambios pendientes · borrador en este equipo'
            : 'Guardado'}
        </div>
      </header>

      <nav className="flex overflow-x-auto rounded-lg border border-[#4B2818]/15 bg-white p-1">
        {mesesDelAnio.map((nombre, indice) => {
          const numeroMes = indice + 1;
          const activo = numeroMes === mes;

          return (
            <button
              key={nombre}
              type="button"
              onClick={() => {
                if (activo) return;
                cambiarContexto(() => setMes(numeroMes));
              }}
              className={`min-w-max flex-1 rounded-md px-3 py-2 text-xs font-black transition ${
                activo
                  ? 'bg-[#A51F2B] text-white'
                  : 'text-[#4B2818] hover:bg-[#FFF3DF]'
              }`}
            >
              {nombre}
            </button>
          );
        })}
      </nav>

      <section className="grid gap-3 rounded-lg border border-[#4B2818]/15 bg-white p-4 md:grid-cols-[120px_180px] md:items-end">
        <label className="grid gap-1 text-xs font-black text-[#4B2818]">
          Año
          <select
            value={anio}
            onChange={(e) => {
              const siguienteAnio = Number(e.target.value);
              if (siguienteAnio === anio) return;
              cambiarContexto(() => setAnio(siguienteAnio));
            }}
            className="h-10 rounded-md border border-[#4B2818]/20 px-3 font-bold"
          >
            {aniosDisponibles.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1 text-xs font-black text-[#4B2818]">
          Saldo inicial
          <input
            type="text"
            inputMode="numeric"
            value={saldoInicial ? Math.round(saldoInicial).toLocaleString('es-CL') : ''}
            placeholder="$0"
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setCambiosPendientes(true);
              setSaldoInicial(montoPesos(e.target.value));
            }}
            className="h-10 rounded-md border border-[#4B2818]/20 px-3 text-right font-bold"
          />
        </label>

      </section>

      {abonosFueraDelMes.length > 0 && !cargando && (
        <section role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-4 text-[#4B2818]">
          <h2 className="font-black">Abonos por revisar</h2>
          <p className="mt-1 text-sm">Estos abonos tienen un día que no existe en este mes. Si un abono no pertenece a esta planilla, quítalo. Solo elige otra fecha si comprobaste que corresponde a este mes y repartidor.</p>
          {abonosFueraDelMes.map(([dia, monto]) => (
            <label key={dia} className="mt-3 flex flex-wrap items-center gap-3 text-sm font-bold">
              Día {dia}: {dinero(numero(monto))}
              <select
                aria-label={'Fecha correcta del abono del día ' + dia}
                value=""
                className="rounded border bg-white p-2"
                onChange={(event) => {
                  const destino = Number(event.target.value);
                  if (!dias.includes(destino)) return;
                  setAbonos((actuales) => {
                    const siguientes = { ...actuales };
                    siguientes[destino] = numero(siguientes[destino]) + numero(siguientes[Number(dia)]);
                    delete siguientes[Number(dia)];
                    return siguientes;
                  });
                  setCambiosPendientes(true);
                }}
              >
                <option value="" disabled>Elegir día correcto</option>
                {dias.map((diaValido) => <option key={diaValido} value={diaValido}>Día {diaValido}</option>)}
              </select>
              <button
                type="button"
                className="rounded border border-red-700 px-3 py-2 font-bold text-red-700"
                onClick={() => {
                  setAbonos((actuales) => {
                    const siguientes = { ...actuales };
                    delete siguientes[Number(dia)];
                    return siguientes;
                  });
                  setCambiosPendientes(true);
                }}
              >
                No pertenece a esta planilla: quitar
              </button>
            </label>
          ))}
        </section>
      )}

      <section className="grid gap-3 md:grid-cols-4">
        {[
          ['Venta bruta', dinero(resumen.ventaBruta)],
          ['Devolucion', dinero(resumen.devolucion)],
          ['Neto mes', dinero(resumen.neto)],
          ['Saldo', dinero(resumen.saldo)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-[#4B2818]/15 bg-white p-4">
            <p className="text-xs font-black uppercase tracking-wide text-[#4B2818]/55">
              {label}
            </p>
            <p className="mt-1 text-2xl font-black text-[#2A1710]">{value}</p>
          </div>
        ))}
      </section>

      {mostrarImportador && (
        <section className="rounded-lg border-2 border-[#A51F2B]/25 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-black text-[#2A1710]">
                Importar desde Excel
              </h2>
              <p className="mt-1 text-sm font-semibold text-[#4B2818]/65">
                Copia el rango completo y pegalo aqui. Las filas se asignaran en
                el mismo orden de los clientes visibles; los valores sin cliente
                conservaran el precio de esa fila.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMostrarImportador(false);
                setResultadoImportacion(null);
              }}
              className="rounded-md p-2 text-[#4B2818]/60 hover:bg-[#FFF3DF]"
              aria-label="Cerrar importador"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <textarea
            value={textoImportacion}
            onChange={(event) => {
              setTextoImportacion(event.target.value);
              setResultadoImportacion(null);
              setErrorImportacion('');
            }}
            placeholder="Pega aqui las filas copiadas desde Excel..."
            className="mt-4 min-h-40 w-full rounded-md border border-[#4B2818]/20 bg-[#FFFDF8] p-3 font-mono text-xs outline-none focus:border-[#A51F2B]"
          />
          {errorImportacion && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-800">
              {errorImportacion}
            </div>
          )}
          {resultadoImportacion && (
            <div className="mt-3 grid gap-2 rounded-md bg-[#FFF3DF] p-3 text-sm font-bold text-[#4B2818] sm:grid-cols-4">
              <span>{resultadoImportacion.filasLeidas} filas importadas</span>
              {resultadoImportacion.clientesSinDatos > 0 && (
                <span className="text-amber-800">
                  {resultadoImportacion.clientesSinDatos} clientes actuales quedan vacíos
                </span>
              )}
              <span>{resultadoImportacion.diasConDatos} dias con datos</span>
              <span>{resultadoImportacion.kilosVendidos.toLocaleString('es-CL')} kg vendidos</span>
              <span>{resultadoImportacion.kilosDevueltos.toLocaleString('es-CL')} kg devueltos</span>
            </div>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                try {
                  analizarImportacion();
                } catch (error) {
                  setResultadoImportacion(null);
                  setErrorImportacion(
                    error instanceof Error
                      ? `No se pudieron revisar los datos: ${error.message}`
                      : 'No se pudieron revisar los datos pegados.'
                  );
                }
              }}
              disabled={!textoImportacion.trim()}
              className="h-10 rounded-md border border-[#A51F2B] px-4 text-sm font-black text-[#A51F2B] disabled:opacity-50"
            >
              Revisar datos
            </button>
            <button
              type="button"
              onClick={aplicarImportacion}
              disabled={!resultadoImportacion}
              className="h-10 rounded-md bg-[#A51F2B] px-4 text-sm font-black text-white disabled:opacity-50"
            >
              Cargar en la grilla
            </button>
          </div>
        </section>
      )}

      <section className={vistaPlanilla === 'ingreso' ? 'min-w-0' : 'hidden'}>
        {!planilla ? (
          <p className="p-8 text-center text-sm font-bold text-[#4B2818]/60">
            {cargando
              ? 'Cargando planilla...'
              : 'Selecciona un repartidor para registrar ventas y devoluciones.'}
          </p>
        ) : (
          <div ref={grillaIngresoRef} className="max-h-[620px] overflow-auto">
            <table
              className="table-fixed border-collapse text-xs"
              style={{ width: 170 + 72 + dias.length * 128 + 112 }}
            >
              <colgroup>
                <col style={{ width: 170 }} />
                <col style={{ width: 72 }} />
                {dias.flatMap((dia) => [
                  <col key={`${dia}-vendidos-col`} style={{ width: 64 }} />,
                  <col key={`${dia}-devueltos-col`} style={{ width: 64 }} />,
                ])}
                <col style={{ width: 112 }} />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-[#2A1710] text-white">
                <tr>
                  <th
                    colSpan={2}
                    className="sticky left-0 z-20 w-[242px] min-w-[242px] max-w-[242px] bg-[#2A1710] px-2 py-2 text-left"
                  >
                    <span className="grid grid-cols-[1fr_auto_72px] items-center gap-2">
                      <span className="flex items-center gap-1">
                        <span>Cliente</span>
                        <button type="button" onClick={() => setMostrarImpresionDetalle(true)} disabled={cargando || filas.length === 0} aria-label="Imprimir hoja de kilos" title="Imprimir hoja de kilos" className="inline-flex h-6 w-6 items-center justify-center rounded text-white/90 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40">
                          <Printer className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </span>
                      <span className="text-center capitalize">
                        <span className="block">{mesesDelAnio[mes - 1]}</span>
                        <span className="block text-[10px] text-white/70">
                          {anio}
                        </span>
                      </span>
                      <span className="text-right">Precio</span>
                    </span>
                  </th>
                  {dias.map((dia) => {
                    const domingo = esDomingo(anio, mes, dia);

                    return (
                      <th
                        key={dia}
                        className={`border-l px-2 py-1 text-center ${
                          domingo
                            ? 'border-amber-500 bg-amber-400 text-amber-950'
                            : 'border-white/10'
                        }`}
                        colSpan={2}
                      >
                        <span className="block text-[10px] font-black">
                          {letraDiaSemana(anio, mes, dia)}
                        </span>
                        <span className="block">{dia}</span>
                      </th>
                    );
                  })}
                  <th className="border-l border-white/10 px-2 py-2 text-right">Total</th>
                </tr>
                <tr>
                  <th className="sticky left-0 z-20 bg-[#2A1710]" />
                  <th className="sticky left-[170px] z-20 bg-[#2A1710]" />
                  {dias.map((dia) => {
                    const domingo = esDomingo(anio, mes, dia);

                    return (
                    <>
                      <th key={`${dia}-v`} className={`border-l px-2 py-1 text-center ${domingo ? 'border-amber-500 bg-amber-400 text-amber-950' : 'border-white/10'}`}>
                        V
                      </th>
                      <th key={`${dia}-d`} className={`px-2 py-1 text-center ${domingo ? 'bg-amber-400 text-amber-950' : ''}`}>
                        D
                      </th>
                    </>
                    );
                  })}
                  <th />
                </tr>
              </thead>
              <tbody>
                {filas.map((fila, indice) => (
                  <FilaKilos key={fila.key} fila={fila} indice={indice} cantidadFilas={filas.length}
                    dias={dias} anio={anio} mes={mes} guardandoOrden={guardandoOrden}
                    actualizarCelda={actualizarCelda} actualizarPrecio={actualizarPrecio} moverFila={moverFilaEstable} />
                ))}
                <tr className="border-t-2 border-[#2A1710] bg-[#FFF3DF] font-black">
                  <td className="sticky left-0 z-[5] bg-[#FFF3DF] px-2 py-2">Total kg</td>
                  <td className="sticky left-[170px] z-[5] bg-[#FFF3DF]" />
                  {dias.map((dia) => (
                    <>
                      <td key={`${dia}-tv`} className={`border-l border-[#4B2818]/10 px-2 py-2 text-right ${esDomingo(anio, mes, dia) ? 'bg-amber-200' : ''}`}>
                        {totalDia(dia, 'vendidos').toLocaleString('es-CL')}
                      </td>
                      <td key={`${dia}-td`} className={`px-2 py-2 text-right text-red-700 ${esDomingo(anio, mes, dia) ? 'bg-amber-200' : ''}`}>
                        {totalDia(dia, 'devueltos').toLocaleString('es-CL')}
                      </td>
                    </>
                  ))}
                  <td />
                </tr>

                <tr className="bg-white font-black">
                  <td className="sticky left-0 z-[5] bg-white px-2 py-2">Monto dia</td>
                  <td className="sticky left-[170px] z-[5] bg-white" />
                  {dias.map((dia) => (
                    <>
                      <td key={`${dia}-mv`} className={`border-l border-[#4B2818]/10 px-2 py-2 text-right ${esDomingo(anio, mes, dia) ? 'bg-amber-100' : ''}`}>
                        {dinero(totalDia(dia, 'monto'))}
                      </td>
                      <td key={`${dia}-md`} className={`px-2 py-2 text-right text-red-700 ${esDomingo(anio, mes, dia) ? 'bg-amber-100' : ''}`}>
                        {dinero(totalDia(dia, 'devolucion'))}
                      </td>
                    </>
                  ))}
                  <td />
                </tr>

              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={vistaPlanilla === 'totales' ? 'min-w-0' : 'hidden'}>
        {!planilla ? (
          <p className="p-8 text-center text-sm font-bold text-[#4B2818]/60">
            {cargando ? 'Cargando planilla y calculando saldo anterior...' : 'Selecciona un repartidor para consultar sus totales.'}
          </p>
        ) : (
          <div className="max-h-[620px] overflow-auto rounded-lg border border-[#4B2818]/15 bg-white">
            <table className="w-full min-w-[1200px] table-fixed border-collapse text-sm">
              <colgroup>
                <col style={{ width: 70 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 140 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 120 }} />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-[#2A1710] text-white">
                <tr>
                  <th className="px-3 py-3 text-left">Día</th>
                  <th className="px-3 py-3 text-right">Venta</th>
                  <th className="px-3 py-3 text-right">Cacho</th>
                  <th className="px-3 py-3 text-right">Pasteles</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3 text-right">Kilos</th>
                  <th className="px-3 py-3 text-right">Precio/p.</th>
                  <th className="px-3 py-3 text-right">Saldo anterior</th>
                  <th className="px-3 py-3 text-right">Sub Total</th>
                  <th className="px-3 py-3 text-right">Entregado</th>
                  <th className="px-3 py-3 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#4B2818]/10">
                {totalesDiarios.map((item) => (
                  <tr
                    key={item.dia}
                    className={
                      esDomingo(anio, mes, item.dia)
                        ? 'bg-amber-100'
                        : 'hover:bg-[#FFF3DF]/45'
                    }
                  >
                    <td className="px-3 py-2 font-black">
                      {letraDiaSemana(anio, mes, item.dia)} {item.dia}
                    </td>
                    <td className="px-3 py-2 text-right font-black">
                      {dinero(item.venta)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-red-700">
                      {dinero(item.cacho)}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="text"
                        inputMode="decimal"
                        data-columna="totales-pasteles"
                        value={item.pasteles || ''}
                        onChange={(event) => {
                          setCambiosPendientes(true);
                          setPasteles((actuales) => ({
                            ...actuales,
                            [item.dia]: Math.max(0, numero(event.target.value)),
                          }));
                        }}
                        onKeyDown={moverEnGrilla}
                        className="sin-spinner ml-auto block h-9 w-24 rounded border border-[#4B2818]/15 bg-white px-2 text-right font-bold"
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-black">
                      {dinero(item.total)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold">
                      {item.kilos.toLocaleString('es-CL', {
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-black text-[#A51F2B]">
                      {dinero(item.precioPan)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {dinero(item.saldoAnterior)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold">
                      {dinero(item.subTotal)}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="text"
                        inputMode="decimal"
                        data-columna="totales-entregado"
                        value={item.entregado || ''}
                        onChange={(event) => {
                          setCambiosPendientes(true);
                          setAbonos((actuales) => ({
                            ...actuales,
                            [item.dia]: Math.max(0, numero(event.target.value)),
                          }));
                        }}
                        onKeyDown={moverEnGrilla}
                        className="ml-auto block h-9 w-24 rounded border border-emerald-200 bg-emerald-50 px-2 text-right font-bold text-emerald-800"
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-black">
                      {dinero(item.saldo)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-[#A51F2B] bg-[#FFF3DF] font-black text-[#2A1710]">
                <tr>
                  <td className="px-3 py-3">TOTAL MES</td>
                  <td className="px-3 py-3 text-right">{dinero(totalMensual.venta)}</td>
                  <td className="px-3 py-3 text-right text-red-700">{dinero(totalMensual.cacho)}</td>
                  <td className="px-3 py-3 text-right">{dinero(totalMensual.pasteles)}</td>
                  <td className="px-3 py-3 text-right">{dinero(totalMensual.total)}</td>
                  <td className="px-3 py-3 text-right">{totalMensual.kilos.toLocaleString('es-CL', { maximumFractionDigits: 2 })}</td>
                  <td />
                  <td />
                  <td />
                  <td className="px-3 py-3 text-right text-emerald-800">{dinero(totalMensual.entregado)}</td>
                  <td className="px-3 py-3 text-right">{dinero(totalMensual.saldo)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {vistaPlanilla === 'totales' && planilla && funcionarioActual?.trabaja_comision && (
        <section className="liquidacion-imprimible overflow-hidden rounded-xl border border-[#4B2818]/15 bg-white shadow-sm">
          <div className="solo-pantalla flex flex-col gap-3 border-b border-[#4B2818]/10 bg-gradient-to-r from-[#FFF3DF] to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A51F2B]">Cierre mensual</p>
              <h3 className="mt-1 text-lg font-black text-[#2A1710]">Liquidación · {funcionarioActual.nombre_completo}</h3>
              <p className="mt-1 text-xs font-bold capitalize text-[#4B2818]/65">{nombreMes(mes)} {anio}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={imprimirLiquidacion} className="no-imprimir inline-flex items-center gap-2 rounded-full border border-[#A51F2B]/25 bg-white px-4 py-2 text-xs font-black text-[#A51F2B] transition hover:bg-[#FFF3DF]">
                <Printer size={16} /> Imprimir
              </button>
              <div className="inline-flex w-fit items-baseline gap-2 rounded-full bg-[#A51F2B] px-4 py-2 text-white shadow-sm">
                <span className="text-[10px] font-black uppercase tracking-wide text-white/75">Comisión</span>
                <span className="text-xl font-black">{porcentajeComision.toLocaleString('es-CL')}%</span>
              </div>
            </div>
          </div>

          <div className="solo-pantalla p-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border border-[#D9C4A7] bg-white px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide">Abono del mes anterior</p><p className="mt-1 text-lg font-black">{dinero(abonoLiquidacionAnterior)}</p></div>
              <div className="rounded-lg border border-[#D9C4A7] bg-white px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide">Base comisión</p><p className="mt-1 text-lg font-black">{dinero(baseComision)}</p><p className="mt-1 text-xs text-[#4B2818]/70">Entregado {dinero(totalMensual.entregado)} + abono anterior {dinero(abonoLiquidacionAnterior)}</p></div>
              <div className="rounded-lg border border-[#E9D7BC] bg-[#FFF9EF] px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide text-[#4B2818]/55">Monto comisión</p><p className="mt-1 text-xl font-black text-[#2A1710]">{dinero(montoComision)}</p></div>
              <div className="rounded-lg border border-[#E9D7BC] bg-[#FFF9EF] px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide text-[#4B2818]/55">Días base</p><p className="mt-1 text-xl font-black text-[#2A1710]">30</p></div>
              <div className="rounded-lg border border-[#E9D7BC] bg-[#FFF9EF] px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide text-[#4B2818]/55">Valor día</p><p className="mt-1 text-xl font-black text-[#2A1710]">{dinero(valorDiaComision)}</p></div>
            </div>

            <div className="mt-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[88px_repeat(5,minmax(0,1fr))]">
              <label className="grid gap-1 text-center text-[10px] font-black uppercase tracking-wide text-[#4B2818]/60">Libres
                <input type="number" min="0" max="9" value={liquidacion.diasLibres || ''} onChange={(event) => { setCambiosPendientes(true); setLiquidacion((actual) => ({ ...actual, diasLibres: Math.min(9, Math.max(0, numero(event.target.value))) })); }} className="h-14 w-full rounded-lg border-2 border-[#D9C4A7] bg-white text-center text-2xl font-black text-[#2A1710] outline-none focus:border-[#A51F2B]" />
              </label>
              <div className="rounded-lg border border-[#E9D7BC] bg-[#FFF3DF] px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide text-[#4B2818]/55">Liquidación</p><p className="mt-1 text-lg font-black text-[#2A1710]">{dinero(montoLiquidacion)}</p></div>
              <label className="grid min-w-0 gap-1 text-[10px] font-black uppercase tracking-wide text-[#A51F2B]">Anticipo<input type="text" inputMode="numeric" value={liquidacion.anticipo || ''} onChange={(event) => { setCambiosPendientes(true); setLiquidacion((actual) => ({ ...actual, anticipo: Math.max(0, numero(event.target.value)) })); }} className="h-14 min-w-0 w-full rounded-lg border-2 border-red-200 bg-white px-4 text-right text-lg font-black outline-none focus:border-[#A51F2B]" /></label>
              <div className="rounded-lg border border-red-100 bg-red-50 px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wide text-red-700">Sub-Total</p><p className="mt-1 text-lg font-black text-red-700">{dinero(subtotalLiquidacion)}</p></div>
              <label className="grid min-w-0 gap-1 text-[10px] font-black uppercase tracking-wide text-[#4B2818]/60">Abono para el mes siguiente<input type="text" inputMode="numeric" value={liquidacion.abono || ''} onChange={(event) => { setCambiosPendientes(true); setLiquidacion((actual) => ({ ...actual, abono: Math.max(0, numero(event.target.value)) })); }} className="h-14 min-w-0 w-full rounded-lg border-2 border-[#D9C4A7] bg-white px-4 text-right text-lg font-black outline-none focus:border-[#A51F2B]" /></label>
              <div className="rounded-lg bg-[#2A1710] px-4 py-3 text-white shadow-md"><p className="text-[10px] font-black uppercase tracking-wide text-white/65">Total por retirar</p><p className="mt-1 text-xl font-black">{dinero(totalLiquidacion)}</p></div>
            </div>

            <div className="mt-4 rounded-lg border-2 border-emerald-200 bg-emerald-50 px-4 py-4">
              <p className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-800">Rebaja aplicada al saldo del reparto</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div><p className="text-xs font-bold text-[#4B2818]/65">Saldo actual</p><p className="mt-1 text-lg font-black text-[#2A1710]">{dinero(totalMensual.saldo)}</p></div>
                <div><p className="text-xs font-bold text-[#4B2818]/65">Menos abono de liquidación</p><p className="mt-1 text-lg font-black text-emerald-800">− {dinero(liquidacion.abono)}</p></div>
                <div><p className="text-xs font-bold text-[#4B2818]/65">Saldo inicial del mes siguiente</p><p className="mt-1 text-xl font-black text-emerald-900">{dinero(saldoMesSiguiente)}</p></div>
              </div>
              <p className="mt-3 text-xs font-bold text-emerald-900/75">Al guardar la planilla, esta rebaja se reflejará automáticamente al abrir el mes siguiente.</p>
            </div>

          </div>

          <div className="detalle-liquidacion-impresion hidden">
            <header className="encabezado-liquidacion-impresion">
              <div>
                <p>CIERRE MENSUAL · {nombreMes(mes).toUpperCase()} {anio}</p>
                <h1>Liquidación · {funcionarioActual.nombre_completo}</h1>
              </div>
              <strong>COMISIÓN {porcentajeComision.toLocaleString('es-CL')}%</strong>
            </header>

            <table className="tabla-dias-impresion">
              <thead>
                <tr>
                  <th>Día</th><th>Venta</th><th>Cacho</th><th>Pasteles</th><th>Total</th><th>Kilos</th><th>Precio/p.</th><th>Saldo ant.</th><th>Sub total</th><th>Entregado</th><th>Saldo</th>
                </tr>
              </thead>
              <tbody>
                {totalesDiarios.map((item) => (
                  <tr key={`impresion-${item.dia}`}>
                    <td>{letraDiaSemana(anio, mes, item.dia)} {item.dia}</td>
                    <td>{dinero(item.venta)}</td>
                    <td>{dinero(item.cacho)}</td>
                    <td>{dinero(item.pasteles)}</td>
                    <td>{dinero(item.total)}</td>
                    <td>{item.kilos.toLocaleString('es-CL', { maximumFractionDigits: 2 })}</td>
                    <td>{dinero(item.precioPan)}</td>
                    <td>{dinero(item.saldoAnterior)}</td>
                    <td>{dinero(item.subTotal)}</td>
                    <td>{dinero(item.entregado)}</td>
                    <td>{dinero(item.saldo)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>TOTAL</td><td>{dinero(totalMensual.venta)}</td><td>{dinero(totalMensual.cacho)}</td><td>{dinero(totalMensual.pasteles)}</td><td>{dinero(totalMensual.total)}</td><td>{totalMensual.kilos.toLocaleString('es-CL', { maximumFractionDigits: 2 })}</td><td colSpan={3} /><td>{dinero(totalMensual.entregado)}</td><td>{dinero(totalMensual.saldo)}</td>
                </tr>
              </tfoot>
            </table>

            <div className="resumen-liquidacion-impresion">
              <div><span>Abono anterior</span><strong>{dinero(abonoLiquidacionAnterior)}</strong></div>
              <div><span>Base comisión</span><strong>{dinero(baseComision)}</strong></div>
              <div><span>Monto comisión</span><strong>{dinero(montoComision)}</strong></div>
              <div><span>Días libres</span><strong>{liquidacion.diasLibres}</strong></div>
              <div><span>Liquidación</span><strong>{dinero(montoLiquidacion)}</strong></div>
              <div><span>Anticipo</span><strong>{dinero(liquidacion.anticipo)}</strong></div>
              <div><span>Abono próximo mes</span><strong>{dinero(liquidacion.abono)}</strong></div>
              <div><span>Total por retirar</span><strong>{dinero(totalLiquidacion)}</strong></div>
            </div>

            <div className="saldo-impresion">
              <span>Saldo actual: <strong>{dinero(totalMensual.saldo)}</strong></span>
              <span>− Abono liquidación: <strong>{dinero(liquidacion.abono)}</strong></span>
              <span>= Saldo inicial mes siguiente: <strong>{dinero(saldoMesSiguiente)}</strong></span>
            </div>

            <div className="firmas-liquidacion-impresion">
              <div>Firma repartidor · {funcionarioActual.nombre_completo}</div>
              <div>Firma empresa</div>
            </div>
          </div>
        </section>
      )}

      {mostrarImpresionDetalle && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onKeyDown={(event) => { if (event.key === 'Escape') setMostrarImpresionDetalle(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-imprimir-reparto" className="w-full max-w-sm rounded-xl bg-white p-5 text-[#2A1710] shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <h2 id="titulo-imprimir-reparto" className="text-lg font-black">Imprimir hoja de kilos</h2>
              <button type="button" onClick={() => setMostrarImpresionDetalle(false)} aria-label="Cerrar" className="rounded p-1 hover:bg-[#FFF3DF]"><X className="h-5 w-5" /></button>
            </div>
            <label className="mt-4 grid gap-1 text-sm font-bold">
              Copias por hoja
              <select autoFocus value={copiasDetalle} onChange={(event) => setCopiasDetalle(Number(event.target.value) as 3 | 4)} className="h-10 rounded-md border border-[#4B2818]/30 bg-white px-3 font-bold">
                <option value={3}>3 copias</option>
                <option value={4}>4 copias</option>
              </select>
            </label>
            <button type="button" onClick={() => { setMostrarImpresionDetalle(false); imprimirDetalleReparto(); }} className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#A51F2B] px-4 text-sm font-black text-white">
              <Printer className="h-4 w-4" aria-hidden="true" /> Imprimir
            </button>
          </div>
        </div>
      )}

      <div className="detalle-reparto-imprimible hidden" aria-hidden="true">
          <div className="hoja-detalle-reparto" style={{ gridTemplateColumns: `repeat(${copiasDetalle}, 64mm)`, ...formatoDetalleReparto(filas.length) } as CSSProperties}>
            {Array.from({ length: copiasDetalle }, (_, copia) => (
              <section key={copia} className="copia-detalle-reparto">
                <header>
                  <span className="espacio-detalle-reparto" />
                  <strong>REPARTO · {repartidor}</strong>
                </header>
                <table>
                  <colgroup><col style={{ width: '54%' }} /><col style={{ width: '18%' }} /><col style={{ width: '28%' }} /></colgroup>
                  <thead><tr><th>Cliente</th><th>Precio</th><th>Total kg</th></tr></thead>
                  <tbody>
                    {filas.map((fila) => (
                      <tr key={fila.key}>
                        <td><strong>{fila.sigla || fila.nombre || 'Cliente sin nombre'}</strong>{fila.sigla && fila.nombre && fila.nombre !== fila.sigla && <small>{fila.nombre}</small>}</td>
                        <td>{dinero(fila.precio)}</td>
                        <td aria-label={`Total en kilos de ${fila.sigla}`}>&nbsp;</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="espacio-detalle-reparto total-detalle-reparto" />
              </section>
            ))}
          </div>
      </div>

      <nav className="!mt-0 flex w-full gap-1 overflow-x-auto rounded-b-lg border border-t-0 border-[#4B2818]/20 bg-[#F2E3CC] p-2 shadow-sm">
        {funcionarios.flatMap((funcionario) => {
          const apellido = apellidoPestana(funcionario.nombre_completo);
          return (['ingreso', 'totales'] as const).map((vista) => {
            const activo =
              funcionario.nombre_completo === repartidor &&
              vistaPlanilla === vista;
            const etiqueta = vista === 'totales' ? `ARR_${apellido}` : apellido;

            return (
              <button
                key={`${funcionario.id}-${vista}`}
                type="button"
                onClick={() => {
                  if (activo) return;
                  if (funcionario.nombre_completo === repartidor) {
                    setVistaPlanilla(vista);
                    return;
                  }
                  cambiarContexto(() => {
                    setVistaPlanilla(vista);
                    setRepartidor(funcionario.nombre_completo);
                    setRepartidorId(funcionario.id);
                  });
                }}
                className={`min-w-[132px] shrink-0 rounded-md border px-4 py-2.5 text-xs font-black tracking-wide transition ${
                  activo
                    ? 'border-[#2A1710] bg-[#2A1710] text-white shadow-sm'
                    : 'border-[#4B2818]/15 bg-white text-[#4B2818] hover:border-[#A51F2B]/40 hover:bg-[#FFF9EF]'
                }`}
              >
                {etiqueta}
              </button>
            );
          });
        })}
      </nav>

      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={() => {
            setMostrarImportador((actual) => !actual);
            setResultadoImportacion(null);
          }}
          disabled={guardando || cargando || !planilla || vistaPlanilla !== 'ingreso'}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-[#4B2818]/30 bg-white px-5 text-sm font-black text-[#4B2818] disabled:opacity-60"
        >
          <ClipboardPaste className="h-4 w-4" />
          Pegar desde Excel
        </button>
        <button
          type="button"
          onClick={replicarOrdenEnTodosLosMeses}
          disabled={replicandoOrden || guardando || cargando || !planilla}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-[#A51F2B] bg-white px-5 text-sm font-black text-[#A51F2B] disabled:opacity-60"
        >
          {replicandoOrden && <Loader2 className="h-4 w-4 animate-spin" />}
          Aplicar orden a todos los meses
        </button>
        <button
          type="button"
          onClick={guardarPlanilla}
          disabled={guardando || cargando}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#A51F2B] px-6 text-sm font-black text-white disabled:opacity-60"
        >
          {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Guardar
        </button>
      </div>
    </div>
  );
}
