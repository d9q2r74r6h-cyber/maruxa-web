'use client';

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Pencil, Plus, Printer, ReceiptText, RotateCcw, Save, Trash2, WalletCards } from 'lucide-react';
import { useAdminSession } from '@/components/AdminSession';
import { supabase } from '@/lib/supabase';
import { anticipoRegistrado, anticiposDeLineas, asignarSeptimo, conflictoYaGuardado, correspondeSeptimo, fijarMontoSeptimo, proximoPagoSeptimo, resumirBaseSeptimo, septimosPorLinea, ultimoSeptimoRegistrado } from '@/lib/septimo-anticipado';
import { paginasTurnosCaja } from '@/lib/impresion-turnos-caja';
import { aplicarDescuentosEnTurnos, calcularPagoConDescuento, repartirDescuentoDemasia } from '@/lib/descuento-demasia';

type Origen = 'casa' | 'externo';
type Funcion = 'batea' | 'cocedor' | 'oficial';
type ConceptoBono = { id: string; nombre: string; monto: number; activo: boolean };
type BonoAsignado = { id: string; concepto_id: string; nombre: string; monto: number };
type Linea = { id: string; nombre: string; monto: number; monto_es_base?: boolean; total_pago?: number; dominical?: number; septimo?: number; septimo_manual?: boolean; septimo_anticipado_para?: string | null; base_demasia?: number; descuento_demasia_monto?: number; bonos?: BonoAsignado[]; monto_manual?: boolean; funcionario_id?: string; origen?: Origen; funcion?: Funcion; tipo_eventual?: 'externo' | 'aprendiz'; participa_demasia?: boolean };
type BoletaNula = { id: string; folio: string; monto: number; motivo: string };
type AjusteDemasia = { qq: number; seleccionados: string[]; tarifa?: number; fechaOrigen?: string };
type Turno = { id: string; nombre: string; qq?: number; lineas: Linea[]; ajuste_demasia?: AjusteDemasia };
const idDescuento = (linea: Linea) => linea.funcionario_id || linea.id;
type TurnoPlan = { id: string; nombre: string; panaderos: Array<{ id: string; funcionario_id: string; nombre: string; origen: Origen; funcion: Funcion }> };
type Plantilla = { id: string; nombre: string; turnos: TurnoPlan[] };
type PlantillaDb = Partial<Plantilla> & { id: string; semana_desde?: string | null; dotacion?: Record<string, TurnoPlan[]> };
type CargoRelacionado = { nombre: string };
type Funcionario = { id: string; nombre_completo: string; nombre_corto?: string | null; dia_descanso?: string | null; cargo: string; recibe_dominical?: boolean; ciclo_dominical?: 'impar' | 'par' | null; funcionario_cargos?: { cargos_empresa?: CargoRelacionado | CargoRelacionado[] | null }[] };
type Cierre = {
  id: string;
  fecha: string;
  cajera_id: string | null;
  cajera_nombre: string;
  panaderos_primer_turno: Linea[];
  panaderos_segundo_turno: Linea[];
  turnos_panaderos?: Turno[];
  compras_gastos: Linea[];
  boletas_nulas?: BoletaNula[];
  total_ventas: number;
  efectivo: number;
  tarjetas: number;
  observacion: string | null;
  estado: 'borrador' | 'cerrada';
  es_festivo?: boolean;
  dotacion_id?: string | null;
};

const hoy = new Date().toISOString().slice(0, 10);
const MAX_MONTO_CAJA = 10_000_000;
function faltaColumnaBoletasNulas(error: { code?: string; message?: string } | null | undefined) {
  const detalle = `${error?.code || ''} ${error?.message || ''}`.toLocaleLowerCase('es-CL');
  return detalle.includes('boletas_nulas') && (detalle.includes('column') || detalle.includes('schema cache') || error?.code === 'PGRST204');
}
const nuevaLinea = (panadero = false): Linea => ({ id: crypto.randomUUID(), nombre: '', monto: 0, ...(panadero ? { origen: 'casa' as Origen, funcion: 'oficial' as Funcion, participa_demasia: true } : {}) });
const nuevaBoletaNula = (): BoletaNula => ({ id: crypto.randomUUID(), folio: '', monto: 0, motivo: '' });
const nuevoTurno = (numeroTurno: number): Turno => ({
  id: crypto.randomUUID(),
  nombre: `${numeroTurno}° turno`,
  qq: 0,
  lineas: [nuevaLinea(true)],
});
const dinero = (valor: number) => `$${Math.round(valor || 0).toLocaleString('es-CL')}`;
const numero = (valor: unknown) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  const texto = String(valor ?? '').trim().replace(/\s/g, '').replace(/[^\d,.-]/g, '');
  if (!texto) return 0;
  const negativo = texto.startsWith('-');
  const sinSigno = texto.replace(/-/g, '');
  let normalizado = sinSigno;
  if (sinSigno.includes(',')) {
    const ultimaComa = sinSigno.lastIndexOf(',');
    const ultimoPunto = sinSigno.lastIndexOf('.');
    normalizado = ultimoPunto > ultimaComa
      ? sinSigno.replace(/,/g, '')
      : sinSigno.replace(/\./g, '').replace(',', '.');
  } else {
    const partes = sinSigno.split('.');
    const puntoEsDecimal = partes.length === 2 && partes[1].length !== 3;
    normalizado = puntoEsDecimal ? sinSigno : sinSigno.replace(/\./g, '');
  }
  const resultado = Number(`${negativo ? '-' : ''}${normalizado}`);
  return Number.isFinite(resultado) ? resultado : 0;
};
const numeroDecimal = (valor: unknown) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  const texto = String(valor ?? '').trim().replace(/\s/g, '');
  if (!texto) return 0;
  return Number(texto.replace(',', '.')) || 0;
};
const TARIFAS = {
  normal: { casa: { batea: 26800, cocedor: 25700, oficial: 22500 }, externo: { batea: 31300, cocedor: 29000, oficial: 26000 } },
  festivo: { casa: { batea: 36600, cocedor: 35000, oficial: 30000 }, externo: { batea: 43400, cocedor: 41400, oficial: 35400 } },
};
type ConfigPago = { normal: typeof TARIFAS.normal; festivo: typeof TARIFAS.festivo; demasia_normal_qq: number; demasia_festivo_qq: number };
const CONFIG_PAGO_BASE: ConfigPago = { ...TARIFAS, demasia_normal_qq: 8000, demasia_festivo_qq: 12000 };
function montoBase(linea: Linea, esFestivo: boolean, demasia: number, config: ConfigPago = CONFIG_PAGO_BASE) {
  if (linea.monto_manual) return linea.monto_es_base ? numero(linea.monto) : Math.max(0, numero(linea.monto) - demasia);
  if (!linea.origen || !linea.funcion) return numero(linea.monto);
  return config[esFestivo ? 'festivo' : 'normal'][linea.origen][linea.funcion];
}
function montoLinea(linea: Linea, esFestivo: boolean, demasia: number, config: ConfigPago = CONFIG_PAGO_BASE) {
  return montoBase(linea, esFestivo, demasia, config) + demasia;
}
const recibeDemasia = (linea: Linea) => linea.participa_demasia !== false;
const totalBonos = (linea: Linea) => (linea.bonos || []).reduce((suma, bono) => suma + numero(bono.monto), 0);
function esPenultimoDomingo(fecha: string) { const dia=new Date(`${fecha}T12:00:00`); if(dia.getDay()!==0)return false; const siguiente=new Date(dia); const subsiguiente=new Date(dia); siguiente.setDate(dia.getDate()+7); subsiguiente.setDate(dia.getDate()+14); return siguiente.getMonth()===dia.getMonth()&&subsiguiente.getMonth()!==dia.getMonth(); }
function correspondeDominical(linea: Linea, fecha: string, funcionarios: Funcionario[]) { const persona=funcionarios.find((item)=>item.id===linea.funcionario_id); if(!persona?.recibe_dominical||!persona.ciclo_dominical||!esPenultimoDomingo(fecha))return false; const mes=new Date(`${fecha}T12:00:00`).getMonth()+1; return persona.ciclo_dominical===(mes%2?'impar':'par'); }
function trabajaEnSuDescanso(linea: Linea, fecha: string, funcionarios: Funcionario[]) { const persona=funcionarios.find((item)=>item.id===linea.funcionario_id); if(!persona?.dia_descanso)return false; const dia=DIAS_SEMANA[new Date(`${fecha}T12:00:00`).getDay()]; return dia===textoComparable(persona.dia_descanso); }
function lineaParaPago(linea: Linea, fecha: string, funcionarios: Funcionario[]) { return trabajaEnSuDescanso(linea,fecha,funcionarios)?{...linea,origen:'externo' as Origen}:linea; }
function lineasCalculadas(turno: Turno, esFestivo: boolean, config: ConfigPago = CONFIG_PAGO_BASE, fecha = hoy, funcionarios: Funcionario[] = []) {
  const tienePanaderoAsignado = (item: Linea) => Boolean(item.nombre.trim() || item.tipo_eventual === 'externo');
  const participantes = turno.lineas.filter((item) => tienePanaderoAsignado(item) && recibeDemasia(item));
  const demasia = participantes.length ? numeroDecimal(turno.qq) * (esFestivo ? config.demasia_festivo_qq : config.demasia_normal_qq) / participantes.length : 0;
  return turno.lineas.map((item) => {
    const itemPago=lineaParaPago(item,fecha,funcionarios);
    const demasiaIndividual = recibeDemasia(item) ? demasia : 0;
    const monto = tienePanaderoAsignado(item) ? montoBase(itemPago, esFestivo, demasiaIndividual, config) : 0;
    const dominical = correspondeDominical(itemPago, fecha, funcionarios) ? monto : 0;
    return { ...item, origen:itemPago.origen, monto, monto_es_base: true, dominical, total_pago: calcularPagoConDescuento(monto, demasiaIndividual, totalBonos(item), dominical, numero(item.descuento_demasia_monto)) };
  });
}
function pascua(anio: number) { const a=anio%19,b=Math.floor(anio/100),c=anio%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mes=Math.floor((h+l-7*m+114)/31),dia=(h+l-7*m+114)%31+1; return new Date(anio,mes-1,dia,12); }
function feriadoTrasladable(anio: number, mes: number, dia: number) { const base=new Date(anio,mes-1,dia,12), semana=base.getDay(); if(semana>=2&&semana<=4) base.setDate(base.getDate()-(semana-1)); else if(semana===5) base.setDate(base.getDate()+3); return base.toISOString().slice(0,10); }
function esFeriadoChile(fecha: string) { const valor=new Date(`${fecha}T12:00:00`); if(valor.getDay()===0) return true; const anio=valor.getFullYear(), clave=fecha.slice(5), fijos=new Set(['01-01','05-01','05-21','06-21','07-16','08-15','09-18','09-19','10-31','11-01','12-08','12-25']); const domingo=pascua(anio), viernes=new Date(domingo), sabado=new Date(domingo); viernes.setDate(domingo.getDate()-2); sabado.setDate(domingo.getDate()-1); return fijos.has(clave)||fecha===feriadoTrasladable(anio,6,29)||fecha===feriadoTrasladable(anio,10,12)||fecha===viernes.toISOString().slice(0,10)||fecha===sabado.toISOString().slice(0,10); }
function normalizarPlantilla(item: PlantillaDb): Plantilla { const anteriores=item.dotacion ? Object.values(item.dotacion).find((turnos) => Array.isArray(turnos)&&turnos.length) : undefined; return { id:item.id, nombre:item.nombre || `DOTACIÓN ${item.semana_desde || ''}`.trim(), turnos:item.turnos?.length ? item.turnos : anteriores || [] }; }
function esFuncionarioPanadero(funcionario: Funcionario) { return (funcionario.funcionario_cargos || []).some((relacion) => { const cargos=Array.isArray(relacion.cargos_empresa) ? relacion.cargos_empresa : relacion.cargos_empresa ? [relacion.cargos_empresa] : []; return cargos.some((cargo) => cargo.nombre.toLocaleLowerCase('es').includes('panadero')); }); }
function esFuncionarioCajera(funcionario: Funcionario) { return (funcionario.funcionario_cargos || []).some((relacion) => { const cargos=Array.isArray(relacion.cargos_empresa) ? relacion.cargos_empresa : relacion.cargos_empresa ? [relacion.cargos_empresa] : []; return cargos.some((cargo) => cargo.nombre.toLocaleLowerCase('es').includes('cajera')); }); }
const nombreBreve = (funcionario: Funcionario) => funcionario.nombre_corto?.trim() || funcionario.nombre_completo.split(/\s+/)[0];
const DIAS_SEMANA = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
const DIAS_SEMANA_VISIBLES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const nombreDiaSemana = (fecha: string) => DIAS_SEMANA_VISIBLES[new Date(`${fecha}T12:00:00`).getDay()] || '';
function textoComparable(valor: string) { return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(); }
function desplazarFecha(fecha: string, dias: number) { const valor=new Date(`${fecha}T12:00:00`); valor.setDate(valor.getDate()+dias); return valor.toISOString().slice(0,10); }
function esFechaIsoValida(fecha: string | null) { return Boolean(fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && !Number.isNaN(new Date(`${fecha}T12:00:00`).getTime())); }
function esDiaPagoSeptimo(funcionario: Funcionario, fecha: string) { if(!funcionario.dia_descanso || !esFechaIsoValida(fecha))return false; const siguiente=new Date(`${desplazarFecha(fecha,1)}T12:00:00`).getDay(); return DIAS_SEMANA[siguiente]===textoComparable(funcionario.dia_descanso).trim(); }
function lineasDeCierre(cierre: Cierre) { return cierre.turnos_panaderos?.length ? cierre.turnos_panaderos.flatMap((turno)=>turno.lineas) : [...(cierre.panaderos_primer_turno||[]),...(cierre.panaderos_segundo_turno||[])]; }
function firmaCaja(fecha: string, cajeraId: string, dotacionId: string, turnos: Turno[], gastos: Linea[], boletasNulas: BoletaNula[], totalVentas: number, efectivo: number, tarjetas: number, esFestivo: boolean, observacion: string, septimosManuales: Record<string, number>, anticiposSeleccionados: Record<string, string>, ajusteDemasia: AjusteDemasia = { qq: 0, seleccionados: [] }) {
  return JSON.stringify({
    fecha,
    cajeraId,
    dotacionId,
    turnos: turnos.map((turno) => ({
      nombre: turno.nombre,
      qq: numeroDecimal(turno.qq),
      lineas: turno.lineas.map((linea) => ({
        id: linea.id,
        nombre: linea.nombre,
        monto: numero(linea.monto),
        monto_es_base: Boolean(linea.monto_es_base),
        monto_manual: Boolean(linea.monto_manual),
        funcionario_id: linea.funcionario_id || '',
        origen: linea.origen || '',
        funcion: linea.funcion || '',
        tipo_eventual: linea.tipo_eventual || '',
        participa_demasia: recibeDemasia(linea),
        bonos: (linea.bonos || []).map((bono) => ({ concepto_id: bono.concepto_id, monto: numero(bono.monto) })),
      })),
    })),
    gastos: gastos.map((gasto) => ({ id: gasto.id, nombre: gasto.nombre, monto: numero(gasto.monto) })),
    boletasNulas: boletasNulas.map((boleta) => ({ id: boleta.id, folio: boleta.folio.trim(), monto: numero(boleta.monto), motivo: boleta.motivo.trim() })),
    totalVentas: numero(totalVentas),
    efectivo: numero(efectivo),
    tarjetas: numero(tarjetas),
    esFestivo,
    observacion: observacion.trim(),
    septimosManuales: Object.entries(septimosManuales).sort(([primero], [segundo]) => primero.localeCompare(segundo)),
    anticiposSeleccionados: Object.entries(anticiposSeleccionados).sort(([primero], [segundo]) => primero.localeCompare(segundo)),
    ajusteDemasia: { qq: ajusteDemasia.qq, tarifa: ajusteDemasia.tarifa, fechaOrigen: ajusteDemasia.fechaOrigen, seleccionados: [...ajusteDemasia.seleccionados] },
  });
}
function baseMasDemasiaGuardada(linea: Linea) { if(linea.base_demasia!==undefined)return numero(linea.base_demasia); return Math.max(0,numero(linea.total_pago??linea.monto)-totalBonos(linea)-numero(linea.dominical)-numero(linea.septimo)); }
function totalPanaderosGuardado(cierre: Cierre) { return lineasDeCierre(cierre).reduce((suma, linea) => suma + numero(linea.total_pago ?? linea.monto), 0); }
function totalComprasGastosGuardado(cierre: Cierre) { return (cierre.compras_gastos || []).reduce((suma, gasto) => suma + numero(gasto.monto), 0); }
function totalCuadreGuardado(cierre: Cierre) { return numero(cierre.efectivo) + numero(cierre.tarjetas) + totalPanaderosGuardado(cierre) + totalComprasGastosGuardado(cierre); }
function diferenciaGuardada(cierre: Cierre) { return numero(cierre.total_ventas) - totalCuadreGuardado(cierre); }
function tieneMontoFueraDeRango(cierre: Pick<Cierre, 'efectivo' | 'tarjetas' | 'total_ventas' | 'compras_gastos' | 'boletas_nulas' | 'panaderos_primer_turno' | 'panaderos_segundo_turno' | 'turnos_panaderos'>) {
  const lineas = cierre.turnos_panaderos?.flatMap((turno) => turno.lineas) || [...(cierre.panaderos_primer_turno || []), ...(cierre.panaderos_segundo_turno || [])];
  const montos = [cierre.efectivo, cierre.tarjetas, cierre.total_ventas, ...(cierre.compras_gastos || []).map((gasto) => gasto.monto), ...(cierre.boletas_nulas || []).map((boleta) => boleta.monto), ...lineas.flatMap((linea) => [linea.monto, linea.total_pago, linea.base_demasia, linea.dominical, linea.septimo, ...(linea.bonos || []).map((bono) => bono.monto)])];
  return montos.some((monto) => Math.abs(numero(monto)) > MAX_MONTO_CAJA);
}
function dotacionParaFecha(plantillas: Plantilla[], fecha: string) {
  const dia = new Date(`${fecha}T12:00:00`).getDay();
  const nombreDia = DIAS_SEMANA[dia];
  const festivo = esFeriadoChile(fecha);
  const datos = plantillas.map((plantilla) => ({ plantilla, nombre: textoComparable(plantilla.nombre) }));

  if (festivo) {
    const especial = datos.find(({ nombre }) => /FESTIV|FERIAD/.test(nombre))
      || (dia === 0 ? datos.find(({ nombre }) => /DOMINGO/.test(nombre)) : undefined);
    if (especial) return especial.plantilla;
  }

  const rango = datos.find(({ nombre }) => {
    for (let inicio = 0; inicio < DIAS_SEMANA.length; inicio += 1) {
      for (let fin = 0; fin < DIAS_SEMANA.length; fin += 1) {
        if (!new RegExp(`${DIAS_SEMANA[inicio]}\\s*(?:A|AL|-)\\s*${DIAS_SEMANA[fin]}`).test(nombre)) continue;
        const dias = inicio <= fin
          ? Array.from({ length: fin - inicio + 1 }, (_, indice) => inicio + indice)
          : [...Array.from({ length: 7 - inicio }, (_, indice) => inicio + indice), ...Array.from({ length: fin + 1 }, (_, indice) => indice)];
        if (dias.includes(dia)) return true;
      }
    }
    return false;
  });
  if (rango) return rango.plantilla;

  return datos.find(({ nombre }) => new RegExp(`(^|[^A-Z])${nombreDia}S?([^A-Z]|$)`).test(nombre))?.plantilla;
}
function funcionPanadero(funcionario?: Funcionario): Funcion | undefined {
  if (!funcionario) return undefined;
  const nombres = (funcionario.funcionario_cargos || []).flatMap((relacion) => {
    const cargos = Array.isArray(relacion.cargos_empresa) ? relacion.cargos_empresa : relacion.cargos_empresa ? [relacion.cargos_empresa] : [];
    return cargos.map((cargo) => cargo.nombre.toLocaleLowerCase('es'));
  });
  if (nombres.some((nombre) => nombre.includes('batea'))) return 'batea';
  if (nombres.some((nombre) => nombre.includes('cocedor'))) return 'cocedor';
  if (nombres.some((nombre) => nombre.includes('oficial'))) return 'oficial';
  return undefined;
}

function SueldoInput({ valor, nombre, manual, permitirSinNombre = false, onCommit, columna }: { valor: number; nombre: string; manual?: boolean; permitirSinNombre?: boolean; onCommit: (valor: number) => void; columna?: number }) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');

  useEffect(() => {
    if (!editando) setTexto(String(Math.round(valor || 0)));
  }, [valor, editando]);

  return (
    <input
      type="text"
      inputMode="numeric"
      disabled={!nombre.trim() && !permitirSinNombre}
      data-caja-columna={columna}
      aria-label={`Sueldo de ${nombre || 'panadero'}`}
      title="Sueldo editable"
      value={editando ? texto : nombre.trim() || permitirSinNombre ? dinero(valor) : ''}
      onFocus={(event) => {
        const input = event.currentTarget;
        setTexto(String(Math.round(valor || 0)));
        setEditando(true);
        requestAnimationFrame(() => input.select());
      }}
      onChange={(event) => {
        if (/^[\d.]*$/.test(event.target.value)) setTexto(event.target.value);
      }}
      onBlur={() => {
        onCommit(Math.max(0, numero(texto)));
        setEditando(false);
      }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      placeholder="$0"
      className={`h-10 rounded-md border px-2 text-right text-sm font-black outline-none focus:border-[#A51F2B] focus:ring-2 focus:ring-[#A51F2B]/15 disabled:cursor-not-allowed disabled:opacity-60 ${manual ? 'border-[#A51F2B]/45 bg-[#FFF1F2] text-[#A51F2B]' : 'border-[#E9D7BC] bg-[#FFF3DF]'}`}
    />
  );
}

function navegarGrillaCaja(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;

  const campo = event.target as HTMLElement;
  const columnaTexto = campo.dataset.cajaColumna;
  const fila = campo.closest<HTMLElement>('[data-caja-fila]');
  if (columnaTexto === undefined || !fila?.parentElement) return;

  const columna = Number(columnaTexto);
  const filas = Array.from(fila.parentElement.children).filter((element): element is HTMLElement => element instanceof HTMLElement && element.dataset.cajaFila === 'panaderos');
  const enfocar = (destino?: HTMLElement) => {
    if (!destino || (destino as HTMLInputElement).disabled) return false;
    destino.focus();
    return true;
  };
  const camposDe = (actual: HTMLElement) => Array.from(actual.querySelectorAll<HTMLElement>('[data-caja-columna]')).filter((element) => !(element as HTMLInputElement).disabled);

  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const columnas = camposDe(fila);
    const destinos = event.key === 'ArrowRight'
      ? columnas.filter((element) => Number(element.dataset.cajaColumna) > columna)
      : columnas.filter((element) => Number(element.dataset.cajaColumna) < columna).reverse();
    event.preventDefault();
    enfocar(destinos[0]);
    return;
  }

  const direccion = event.key === 'ArrowDown' ? 1 : -1;
  for (let posicion = filas.indexOf(fila) + direccion; posicion >= 0 && posicion < filas.length; posicion += direccion) {
    const destino = camposDe(filas[posicion]).find((element) => Number(element.dataset.cajaColumna) === columna);
    if (destino) {
      event.preventDefault();
      enfocar(destino);
      return;
    }
  }
  event.preventDefault();
}

function escaparHtml(valor: string) { return valor.replace(/[&<>"']/g, (caracter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[caracter] || caracter); }
function nombreParaImprimir(linea: Linea) {
  return linea.nombre.trim() || (linea.tipo_eventual === 'externo' ? 'EXTERNO' : '');
}
type SeptimoParaImprimir = { monto: number; anticipadoPara?: string };
function importeSeptimoImpreso(monto: number, id: string | undefined, septimos: Map<string, SeptimoParaImprimir>) {
  return `${dinero(monto)}${monto > 0 && id && septimos.get(id)?.anticipadoPara ? '<small style="display:block;font-size:7px;font-weight:normal">Anticipado</small>' : ''}`;
}
function imprimirHojaTurno(titulo: string, fecha: string, qq: number, lineas: Linea[], esFestivo: boolean, configPago: ConfigPago, funcionarios: Funcionario[], septimos: Map<string, SeptimoParaImprimir>, septimosPrevios: Set<string>, posicionTurno = 0) {
  const calculadas = lineasCalculadas({ id: '', nombre: titulo, qq, lineas }, esFestivo, configPago, fecha, funcionarios).filter(nombreParaImprimir);
  if (!calculadas.length) return alert('Agrega al menos un panadero antes de imprimir la hoja.');
  const ventana = window.open('', '_blank', 'width=1000,height=750');
  if (!ventana) return alert('El navegador bloqueó la ventana de impresión. Permite las ventanas emergentes para este sitio.');
  const participantes = calculadas.filter(recibeDemasia).length;
  const demasiaTotal = numeroDecimal(qq) * (esFestivo ? configPago.demasia_festivo_qq : configPago.demasia_normal_qq);
  const demasiaIndividual = participantes ? demasiaTotal / participantes : 0;
  const septimosLinea = septimosPorLinea(calculadas, septimos, septimosPrevios).montos;
  const filas = calculadas.map((linea, indice) => {
    const demasia = recibeDemasia(linea) ? demasiaIndividual : 0;
    const base = numero(linea.monto);
    const bonos = totalBonos(linea);
    const septimo = septimosLinea[indice];
    const total = numero(linea.total_pago ?? linea.monto) + septimo;
    const detalleBonos = (linea.bonos || []).map((bono) => escaparHtml(`${bono.nombre} ${dinero(bono.monto)}`)).join('<br>');
    return `<tr><td>${escaparHtml(nombreParaImprimir(linea))}</td><td>${escaparHtml((linea.funcion || '').toUpperCase())}</td><td class="monto">${dinero(base)}</td><td class="signo">+</td><td class="monto">${dinero(demasia)}${numero(linea.descuento_demasia_monto) > 0 ? `<small style="display:block;font-size:8px;color:#a51f2b">Descuento −${dinero(numero(linea.descuento_demasia_monto))}</small>` : ""}</td><td class="signo">+</td><td class="monto bonos">${dinero(bonos)}${detalleBonos ? `<small>${detalleBonos}</small>` : ''}</td><td class="signo">+</td><td class="monto">${dinero(linea.dominical||0)}</td><td class="signo">+</td><td class="monto">${importeSeptimoImpreso(septimo, linea.funcionario_id, septimos)}</td><td class="signo">=</td><td class="monto total-fila">${dinero(total)}</td><td class="firma"></td></tr>`;
  }).join('');
  const total = calculadas.reduce((suma, linea, indice) => suma + numero(linea.total_pago ?? linea.monto) + septimosLinea[indice], 0);
  ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hoja de pago ${escaparHtml(titulo)}</title><style>@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#24150f;margin:0}header{border-bottom:3px solid #9f1d2b;padding-bottom:10px;margin-bottom:14px}h1{font-family:Georgia,serif;margin:0 0 8px;font-size:23px}.datos{display:flex;gap:24px;font-weight:700;font-size:12px}table{width:100%;border-collapse:collapse;font-size:11px}th{background:#2a1710;color:#fff;text-align:left;padding:8px 5px}td{border:1px solid #bcae9e;padding:9px 5px;height:58px}.monto{text-align:right;font-size:13px;font-weight:700}.bonos small{display:block;margin-top:4px;font-size:8px;font-weight:400;line-height:1.3}.total-fila{color:#9f1d2b;font-size:15px}.signo{text-align:center;border-left:0;border-right:0;font-size:16px;font-weight:700}.firma{min-width:140px}tfoot td{height:auto;background:#fff4df;font-weight:700}.declaracion{margin-top:16px;font-size:11px;line-height:1.5}.pie{display:flex;justify-content:space-between;margin-top:36px}.linea{width:250px;border-top:1px solid #222;padding-top:6px;text-align:center;font-size:10px}</style></head><body><header><h1>Panadería Maruxa · Hoja de pago y recepción</h1><div class="datos"><span>Fecha: ${new Date(`${fecha}T12:00:00`).toLocaleDateString('es-CL')}</span><span>${escaparHtml(titulo)}</span><span>QQ: ${String(qq).replace('.', ',')}</span><span>${esFestivo ? 'Día festivo' : 'Día normal'}</span></div></header><table><thead><tr><th>Panadero</th><th>Función</th><th>Base</th><th></th><th>Demasía</th><th></th><th>Bonos</th><th></th><th>Dominical</th><th></th><th>7mo</th><th></th><th>Total</th><th>Firma</th></tr></thead><tbody>${filas}</tbody><tfoot><tr><td colspan="12">TOTAL PAGADO DEL TURNO</td><td class="monto">${dinero(total)}</td><td></td></tr></tfoot></table><p class="declaracion">Cada trabajador declara haber recibido conforme el monto indicado en esta hoja por el turno señalado.</p><div class="pie"><div class="linea">Nombre y firma de la cajera responsable</div><div class="linea">Fecha y hora de entrega</div></div><script>window.onload=()=>{window.print()}<\/script></body></html>`);
  ventana.document.head.insertAdjacentHTML('beforeend','<style>h1,.declaracion,.pie{display:none!important}header{padding-bottom:5px!important;margin-bottom:6px!important}.datos{font-size:10px!important}table{font-size:9px!important}th{padding:4px 3px!important}td{height:34px!important;padding:4px 3px!important}.monto{font-size:11px!important}</style>');
  if(posicionTurno%2===1){
    ventana.document.body.style.paddingTop='98mm';
    ventana.document.head.insertAdjacentHTML('beforeend','<style>header{padding-bottom:5px!important;margin-bottom:6px!important}h1{font-size:18px!important;margin-bottom:4px!important}.datos{font-size:10px!important}table{font-size:9px!important}th{padding:4px 3px!important}td{height:34px!important;padding:4px 3px!important}.monto{font-size:11px!important}.declaracion{margin-top:6px!important;font-size:9px!important}.pie{margin-top:14px!important}.linea{padding-top:4px!important;font-size:8px!important}</style>');
  }
  ventana.document.close();
}

function imprimirHojaDiaria(fecha: string, turnos: Turno[], esFestivo: boolean, configPago: ConfigPago, funcionarios: Funcionario[], septimos: Map<string, SeptimoParaImprimir>) {
  const conPanaderos=turnos.map((turno)=>({...turno,lineas:lineasCalculadas(turno,esFestivo,configPago,fecha,funcionarios).filter(nombreParaImprimir)})).filter((turno)=>turno.lineas.length);
  if(!conPanaderos.length)return alert('Agrega al menos un panadero antes de imprimir la hoja.');
  const ventana=window.open('','_blank','width=1000,height=750');
  if(!ventana)return alert('El navegador bloqueo la ventana de impresion. Permite las ventanas emergentes para este sitio.');
  let septimosUsados=new Set<string>();
  const secciones=conPanaderos.map((turno)=>{
    const asignacion = septimosPorLinea(turno.lineas, septimos, septimosUsados);
    septimosUsados = asignacion.asignados;
    const participantes=turno.lineas.filter(recibeDemasia).length;
    const demasiaTotal=numeroDecimal(turno.qq)*(esFestivo?configPago.demasia_festivo_qq:configPago.demasia_normal_qq);
    const demasiaIndividual=participantes?demasiaTotal/participantes:0;
    const filas=turno.lineas.map((linea, indice)=>{
      const demasia=recibeDemasia(linea)?demasiaIndividual:0;
      const septimo=asignacion.montos[indice];
      const total=numero(linea.total_pago)+septimo;
      return `<tr><td>${escaparHtml(nombreParaImprimir(linea))}</td><td>${escaparHtml((linea.funcion||'').toUpperCase())}</td><td class="monto">${dinero(linea.monto)}</td><td class="monto">${dinero(demasia)}${numero(linea.descuento_demasia_monto) > 0 ? `<small style="display:block;font-size:8px;color:#a51f2b">Descuento −${dinero(numero(linea.descuento_demasia_monto))}</small>` : ""}</td><td class="monto">${dinero(totalBonos(linea))}</td><td class="monto">${dinero(linea.dominical||0)}</td><td class="monto">${importeSeptimoImpreso(septimo, linea.funcionario_id, septimos)}</td><td class="monto total">${dinero(total)}</td><td class="firma"></td></tr>`;
    }).join('');
    return { cantidadFilas: turno.lineas.length, html: `<section class="turno"><div class="turno-titulo"><strong>Panaderos · ${escaparHtml(turno.nombre)}</strong><span>QQ: ${String(turno.qq||0).replace('.',',')}</span></div><table><thead><tr><th>Panadero</th><th>Funcion</th><th>Base</th><th>Demasia</th><th>Bonos</th><th>Dominical</th><th>7mo</th><th>Total</th><th>Firma</th></tr></thead><tbody>${filas}</tbody></table></section>` };
  });
  const paginas=paginasTurnosCaja(secciones).map((pagina)=>`<div class="pagina"><header><h1>Panaderia Maruxa · Hoja diaria de pagos y firmas</h1><div><span>Fecha: ${new Date(`${fecha}T12:00:00`).toLocaleDateString('es-CL')}</span><span>${esFestivo?'Dia festivo':'Dia normal'}</span></div></header><main${pagina.secciones.length===3?` class="tres-turnos" style="--alto-fila:${pagina.altoFila}mm"`:''}>${pagina.secciones.map((seccion)=>seccion.html).join('')}</main></div>`);
  ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Firmas ${fecha}</title><style>@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#24150f;margin:0}.pagina{min-height:194mm;page-break-after:always}.pagina:last-child{page-break-after:auto}header{height:22mm;border-bottom:3px solid #9f1d2b;padding-bottom:7px}h1{font-family:Georgia,serif;font-size:20px;margin:0 0 6px}header div,.turno-titulo{display:flex;justify-content:space-between;font-size:11px;font-weight:700}main{display:grid;grid-template-rows:1fr 1fr;min-height:170mm}.turno{padding-top:7mm;min-height:85mm}.turno:first-child{border-bottom:1px dashed #9f8c7d}.turno-titulo{margin-bottom:5px;font-size:13px}table{width:100%;border-collapse:collapse;font-size:9px}th{background:#2a1710;color:#fff;text-align:left;padding:5px 4px}td{border:1px solid #bcae9e;padding:5px 4px;height:18mm}.monto{text-align:right;font-weight:700}.total{color:#9f1d2b;font-size:11px}.firma{min-width:42mm}</style></head><body>${paginas.join('')}<script>window.onload=()=>window.print()<\/script></body></html>`);
  ventana.document.head.insertAdjacentHTML('beforeend','<style>.tres-turnos{display:flex;flex-direction:column;justify-content:space-between}.tres-turnos .turno{padding-top:2mm;min-height:0}.tres-turnos .turno:not(:last-child){border-bottom:1px dashed #9f8c7d;padding-bottom:2mm}.tres-turnos td{height:var(--alto-fila);padding:2px 4px}</style>');
  ventana.document.close();
}

function imprimirGastoDeCaja(fecha: string, turnos: Turno[], gastos: Linea[], boletasNulas: BoletaNula[], totalVentas: number, tarjetas: number, efectivo: number, esFestivo: boolean, configPago: ConfigPago, funcionarios: Funcionario[], septimos: Map<string, SeptimoParaImprimir>) {
  const ventana = window.open('', '_blank', 'width=1200,height=800');
  if (!ventana) return alert('El navegador bloqueó la ventana de impresión. Permite las ventanas emergentes para este sitio.');

  let septimosUsados = new Set<string>();
  let totalPanaderos = 0;
  const seccionesTurnos = turnos.map((turno, indice) => {
    const lineas = lineasCalculadas(turno, esFestivo, configPago, fecha, funcionarios)
      .filter(nombreParaImprimir);
    if (!lineas.length) return '';
    const asignacion = septimosPorLinea(lineas, septimos, septimosUsados);
    septimosUsados = asignacion.asignados;
    const participantes = lineas.filter(recibeDemasia).length;
    const demasiaTotal = numeroDecimal(turno.qq) * (esFestivo ? configPago.demasia_festivo_qq : configPago.demasia_normal_qq);
    const demasiaIndividual = participantes ? demasiaTotal / participantes : 0;

    const filas = lineas.map((linea, indice) => {
      const septimo = asignacion.montos[indice];
      const total = numero(linea.total_pago) + septimo;
      totalPanaderos += total;
      const demasia = recibeDemasia(linea) ? demasiaIndividual : 0;
      return `<tr><td>${escaparHtml(nombreParaImprimir(linea))}</td><td>${escaparHtml((linea.funcion || '').toUpperCase())}</td><td class="monto">${dinero(linea.monto)}</td><td class="monto">${dinero(demasia)}${numero(linea.descuento_demasia_monto) > 0 ? `<small style="display:block;font-size:8px;color:#a51f2b">Descuento −${dinero(numero(linea.descuento_demasia_monto))}</small>` : ""}</td><td class="monto">${dinero(totalBonos(linea))}</td><td class="monto">${dinero(linea.dominical || 0)}</td><td class="monto">${importeSeptimoImpreso(septimo, linea.funcionario_id, septimos)}</td><td class="monto total">${dinero(total)}</td></tr>`;
    }).join('');
    const nombreTurno = indice === 0 ? '1RA' : indice === 1 ? '2DA' : turno.nombre.toUpperCase();
    return `<section class="turno"><div class="turno-titulo"><strong>PANADEROS ${escaparHtml(nombreTurno)}</strong><span>QQ: ${String(turno.qq || 0).replace('.', ',')}</span></div><table><thead><tr><th>Panadero</th><th>Función</th><th>Base</th><th>Demasía</th><th>Bonos</th><th>Dominical</th><th>7mo</th><th>Total</th></tr></thead><tbody>${filas}</tbody></table></section>`;
  }).filter(Boolean).join('');

  const gastosValidos = gastos.filter((gasto) => gasto.nombre.trim() || numero(gasto.monto));
  const totalComprasGastos = gastosValidos.reduce((suma, gasto) => suma + numero(gasto.monto), 0);
  const filasGastos = gastosValidos.length
    ? gastosValidos.map((gasto) => `<tr><td>${escaparHtml(gasto.nombre.trim() || 'Gasto sin detalle')}</td><td class="monto">${dinero(gasto.monto)}</td></tr>`).join('')
    : '<tr><td colspan="2" class="vacio">Sin gastos registrados</td></tr>';
  const boletasValidas = boletasNulas.filter((boleta) => boleta.folio.trim());
  const totalBoletasNulas = boletasValidas.reduce((suma, boleta) => suma + numero(boleta.monto), 0);
  const filasBoletasNulas = boletasValidas
    .map((boleta) => '<tr><td>' + escaparHtml(boleta.folio.trim()) + '</td><td>' + escaparHtml(boleta.motivo.trim() || 'Sin motivo') + '</td><td class="monto">' + dinero(boleta.monto) + '</td></tr>')
    .join('');
  const totalGastos = totalPanaderos + totalComprasGastos;
  const totalComprobado = tarjetas + totalGastos + efectivo;
  const diferencia = totalVentas - totalComprobado;
  const cuadrada = Math.abs(diferencia) < 0.5;

  ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Gasto de caja ${fecha}</title><style>@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#24150f;margin:0}header{border-bottom:3px solid #9f1d2b;padding-bottom:7px;margin-bottom:8px}h1{font-family:Georgia,serif;font-size:20px;margin:0 0 5px}.datos{display:flex;gap:22px;font-size:11px;font-weight:700}.contenido{display:grid;grid-template-columns:minmax(0,2fr) minmax(250px,1fr);gap:10px;align-items:start}.turno{margin-bottom:8px}.turno:last-child{margin-bottom:0}.turno-titulo{display:flex;justify-content:space-between;padding:5px 7px;background:#fff3df;border:1px solid #d5bfa1;font-size:11px}.gastos{border:1px solid #d5bfa1}.gastos h2{margin:0;padding:7px;background:#2a1710;color:#fff;font-size:11px}.gastos table{border:0}table{width:100%;border-collapse:collapse;font-size:9px}th{background:#2a1710;color:#fff;text-align:left;padding:5px 4px}td{border:1px solid #d5bfa1;padding:5px 4px;height:10mm}.monto{text-align:right;font-weight:700;white-space:nowrap}.total{color:#9f1d2b;font-size:10px;font-weight:800}.vacio{text-align:center;color:#745f51;font-style:italic}.pie{margin-top:10px;border:2px solid #2a1710}.pie h2{margin:0;padding:6px 8px;background:#2a1710;color:#fff;font-size:11px}.resumen{display:grid;grid-template-columns:repeat(5,1fr)}.item{min-height:18mm;padding:6px 8px;border-right:1px solid #d5bfa1}.item:last-child{border-right:0}.etiqueta{font-size:8px;font-weight:800;text-transform:uppercase;color:#745f51}.valor{margin-top:3px;font-size:14px;font-weight:800;text-align:right}.formula{margin:0;padding:6px 8px;border-top:1px solid #d5bfa1;background:#fff9ef;font-size:10px;font-weight:700}.ok{color:#137348}.error{color:#a51f2b}</style></head><body><header><h1>Panadería Maruxa · Gasto diario de Caja</h1><div class="datos"><span>Fecha: ${new Date(`${fecha}T12:00:00`).toLocaleDateString('es-CL')}</span><span>${esFestivo ? 'Día festivo' : 'Día normal'}</span></div></header><main class="contenido"><div>${seccionesTurnos || '<section class="turno"><p class="vacio">Sin panaderos registrados.</p></section>'}</div><aside class="gastos"><h2>GASTOS DEL DÍA</h2><table><thead><tr><th>Detalle</th><th class="monto">Monto</th></tr></thead><tbody>${filasGastos}</tbody><tfoot><tr><td><strong>TOTAL GASTOS</strong></td><td class="monto total">${dinero(totalComprasGastos)}</td></tr></tfoot></table></aside></main><section class="pie"><h2>CUADRE CONTRA VALE TOTAL DE VENTAS</h2><div class="resumen"><div class="item"><p class="etiqueta">Vale total ventas</p><p class="valor">${dinero(totalVentas)}</p></div><div class="item"><p class="etiqueta">Tarjetas</p><p class="valor">${dinero(tarjetas)}</p></div><div class="item"><p class="etiqueta">Gasto panaderos</p><p class="valor">${dinero(totalPanaderos)}</p></div><div class="item"><p class="etiqueta">Otros gastos</p><p class="valor">${dinero(totalComprasGastos)}</p></div><div class="item"><p class="etiqueta">Efectivo</p><p class="valor">${dinero(efectivo)}</p></div></div><p class="formula">Tarjetas ${dinero(tarjetas)} + Gastos ${dinero(totalGastos)} + Efectivo ${dinero(efectivo)} = <strong>${dinero(totalComprobado)}</strong> · Vale total: <strong>${dinero(totalVentas)}</strong> · <span class="${cuadrada ? 'ok' : 'error'}">${cuadrada ? 'CAJA CUADRADA' : `Diferencia ${dinero(diferencia)}`}</span></p></section><script>window.onload=()=>window.print()<\/script></body></html>`);
  if (boletasValidas.length) {
    ventana.document.body.insertAdjacentHTML(
      'beforeend',
      '<section style="margin-top:10px;border:1px solid #d5bfa1"><h2 style="margin:0;padding:7px;background:#7f1d1d;color:#fff;font-size:11px">BOLETAS NULAS</h2><table><thead><tr><th>Folio</th><th>Motivo</th><th class="monto">Monto</th></tr></thead><tbody>' + filasBoletasNulas + '</tbody><tfoot><tr><td colspan="2"><strong>TOTAL INFORMATIVO</strong></td><td class="monto total">' + dinero(totalBoletasNulas) + '</td></tr></tfoot></table><p style="margin:0;padding:6px 8px;background:#fff9ef;font-size:10px;font-weight:700">Informativas: no modifican el vale ni el cuadre.</p></section>'
    );
  }
  ventana.document.close();
}

type OpcionAnticipo = { seleccionado: boolean; bloqueado: boolean; detalle: string };

function EditorLineas({ titulo, fecha, lineas, onChange, onRemove, panaderos, posicionTurno = 0, qq = 0, esFestivo = false, onQq, configPago = CONFIG_PAGO_BASE, funcionariosPanaderos = [], conceptosBono = [], septimos = new Map<string, { monto: number }>(), septimosPrevios = new Set<string>(), onImprimirTurno, opcionesAnticipo, onAnticipo, ajusteDemasia, montosDescuento, onDescuento }: { titulo: string; fecha?: string; lineas: Linea[]; onChange: (lineas: Linea[]) => void; onRemove?: () => void; panaderos?: boolean; posicionTurno?: number; qq?: number; esFestivo?: boolean; onQq?: (valor: number) => void; configPago?: ConfigPago; funcionariosPanaderos?: Funcionario[]; conceptosBono?: ConceptoBono[]; septimos?: Map<string, { monto: number }>; septimosPrevios?: Set<string>; onImprimirTurno?: () => void; opcionesAnticipo?: Map<string, OpcionAnticipo>; onAnticipo?: (id: string, seleccionado: boolean) => void; ajusteDemasia?: AjusteDemasia; montosDescuento?: Map<string, number>; onDescuento?: (id: string) => void }) {
  const [qqTexto, setQqTexto] = useState(qq ? String(qq).replace('.', ',') : '');
  useEffect(() => { setQqTexto(qq ? String(qq).replace('.', ',') : ''); }, [qq]);
  const cantidad = lineas.filter((linea) => Boolean(nombreParaImprimir(linea)) && recibeDemasia(linea)).length;
  const demasiaTotal = qq * (esFestivo ? configPago.demasia_festivo_qq : configPago.demasia_normal_qq);
  const demasia = cantidad ? demasiaTotal / cantidad : 0;
  const calculadas = panaderos ? lineasCalculadas({id:'',nombre:titulo,qq,lineas},esFestivo,configPago,fecha||hoy,funcionariosPanaderos) : lineas;
  const dominicalTotal = calculadas.reduce((suma,linea)=>suma+numero(linea.dominical),0);
  const septimosLinea = panaderos ? septimosPorLinea(calculadas, septimos, septimosPrevios).montos : [];
  const totalSeptimosTurno = septimosLinea.reduce((suma, monto) => suma + monto, 0);
  const total = calculadas.reduce((suma,linea,indice)=>suma+(panaderos&&!nombreParaImprimir(linea)?0:panaderos?numero(linea.total_pago)+(septimosLinea[indice] || 0):numero(linea.monto)),0);
  return (
    <section className="rounded-xl border border-[#4B2818]/15 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-black text-[#2A1710]">{titulo}</h2>
        <div className="flex items-center gap-2">{panaderos && <><label className="flex items-center gap-2 text-xs font-black">QQ<input value={qqTexto} inputMode="decimal" onChange={(event) => { if (/^\d*(?:[.,]\d*)?$/.test(event.target.value)) setQqTexto(event.target.value); }} onBlur={() => onQq?.(Math.max(0, numeroDecimal(qqTexto)))} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} placeholder="Ej: 1,5" className="h-8 w-20 rounded border px-2 text-right" /></label><button type="button" onClick={onImprimirTurno} className="inline-flex h-8 items-center gap-1 rounded-md border border-[#A51F2B]/30 px-2 text-[10px] font-black uppercase text-[#A51F2B]" title={posicionTurno%2===1?'Imprime este turno desde la mitad inferior de la hoja':'Imprime este turno en la mitad superior de la hoja'}><Printer className="h-3.5 w-3.5" />Firmas</button></>}{!panaderos && <span className="rounded-full bg-[#FFF3DF] px-3 py-1 text-sm font-black text-[#A51F2B]">{dinero(total)}</span>}{onRemove && <button type="button" onClick={onRemove} className="grid h-8 w-8 place-items-center rounded-md text-red-700 hover:bg-red-50" aria-label={`Eliminar ${titulo}`}><Trash2 className="h-4 w-4" /></button>}</div>
      </div>
      <div className="mt-3 space-y-2">
        {panaderos && <div className={`grid gap-1.5 px-1 text-[9px] font-black uppercase text-[#4B2818]/55 ${ajusteDemasia?.qq ? "grid-cols-[minmax(110px,1fr)_68px_78px_82px_88px_92px_94px]" : "grid-cols-[minmax(110px,1fr)_68px_78px_82px_88px_92px_60px]"}`}><span>Panadero</span><span>Origen</span><span>Función</span><span>Demasía</span><span className="text-right">Base</span><span className="text-right">Total</span><span></span></div>}
        {lineas.map((linea, indice) => (
          <div key={linea.id} data-caja-fila={panaderos ? 'panaderos' : undefined} onKeyDownCapture={panaderos ? navegarGrillaCaja : undefined} className={`grid gap-1.5 ${panaderos ? ajusteDemasia?.qq ? 'grid-cols-[minmax(110px,1fr)_68px_78px_82px_88px_92px_94px]' : 'grid-cols-[minmax(110px,1fr)_68px_78px_82px_88px_92px_60px]' : 'grid-cols-[minmax(0,1fr)_130px_36px]'}`}>
            {panaderos ? <div className="min-w-0 space-y-2"><select data-caja-columna="0" value={linea.tipo_eventual ? `__${linea.tipo_eventual}__` : linea.funcionario_id || ''} onChange={(event) => { const valor=event.target.value; const funcionario=funcionariosPanaderos.find((item)=>item.id===valor); const funcion=funcionPanadero(funcionario); const eventual=valor==='__externo__'?'externo':valor==='__aprendiz__'?'aprendiz':undefined; onChange(lineas.map((item,posicion)=>posicion===indice?{...item,funcionario_id:eventual?undefined:valor,nombre:funcionario?.nombre_completo||'',tipo_eventual:eventual,origen:eventual==='externo'?'externo':'casa',participa_demasia:eventual==='aprendiz'?false:true,monto:eventual?0:item.monto,monto_manual:Boolean(eventual),monto_es_base:Boolean(eventual),...(funcion ? { funcion } : {})}:item)); }} className="h-10 w-full min-w-0 rounded-md border border-[#4B2818]/20 bg-white px-2 text-xs font-bold"><option value="">Seleccionar</option>{funcionariosPanaderos.map((item)=><option key={item.id} value={item.id}>{nombreBreve(item)}</option>)}<option value="__externo__">+ Externo por el día</option><option value="__aprendiz__">+ En aprendizaje</option></select>{linea.tipo_eventual&&<input data-caja-columna="0" value={linea.nombre} onChange={(event)=>onChange(lineas.map((item,posicion)=>posicion===indice?{...item,nombre:event.target.value}:item))} placeholder={linea.tipo_eventual==='externo'?'Nombre del externo':'Nombre del aprendiz'} className="h-9 w-full min-w-0 rounded-md border border-[#4B2818]/20 px-2 text-xs font-bold"/>}</div> : <input value={linea.nombre} onChange={(event) => onChange(lineas.map((item, posicion) => posicion === indice ? { ...item, nombre: event.target.value } : item))} placeholder="Detalle del gasto" className="h-10 min-w-0 rounded-md border border-[#4B2818]/20 px-3 text-sm font-bold" />}
            {panaderos && <><select data-caja-columna="1" value={trabajaEnSuDescanso(linea,fecha||hoy,funcionariosPanaderos)?'externo':linea.origen||'casa'} disabled={trabajaEnSuDescanso(linea,fecha||hoy,funcionariosPanaderos)} title={trabajaEnSuDescanso(linea,fecha||hoy,funcionariosPanaderos)?'Externo automatico: trabaja en su dia de descanso':'Origen del pago'} onChange={(event) => onChange(lineas.map((item, posicion) => posicion === indice ? { ...item, origen: event.target.value as Origen, monto_manual: item.tipo_eventual === 'aprendiz' } : item))} className="h-10 rounded-md border bg-white px-2 text-xs font-black disabled:border-amber-400 disabled:bg-amber-50 disabled:text-amber-900"><option value="casa">Casa</option><option value="externo">Externo</option></select><select data-caja-columna="2" value={linea.funcion || 'oficial'} onChange={(event) => onChange(lineas.map((item, posicion) => posicion === indice ? { ...item, funcion: event.target.value as Funcion, monto_manual: item.tipo_eventual === 'aprendiz' } : item))} className="h-10 rounded-md border bg-white px-2 text-xs font-black"><option value="batea">Batea</option><option value="cocedor">Cocedor</option><option value="oficial">Oficial</option></select></>}
            {panaderos&&<label className={`flex h-10 items-center justify-center gap-1 rounded-md border px-1 text-[9px] font-black uppercase ${recibeDemasia(linea)?'border-emerald-300 bg-emerald-50 text-emerald-800':'border-stone-300 bg-stone-50 text-stone-500'}`} title="Define si participa en la división de la demasía"><input data-caja-columna="3" type="checkbox" checked={recibeDemasia(linea)} onChange={(event)=>onChange(lineas.map((item,posicion)=>posicion===indice?{...item,participa_demasia:event.target.checked}:item))} className="h-4 w-4 shrink-0 accent-emerald-700"/>Demasía</label>}
            {panaderos ? <><SueldoInput columna={4} valor={linea.nombre.trim() || linea.tipo_eventual === 'externo' ? numero(calculadas[indice]?.monto) : 0} nombre={linea.nombre} manual={linea.monto_manual} permitirSinNombre={linea.tipo_eventual === 'externo'} onCommit={(monto) => onChange(lineas.map((item, posicion) => posicion === indice ? { ...item, monto, monto_manual: true, monto_es_base: true } : item))} /><div title={`Total: base + demasía + bonos + dominical + séptimo ${dinero(septimosLinea[indice] || 0)} − descuento ${dinero(numero(calculadas[indice]?.descuento_demasia_monto))}`} className="flex h-10 flex-col items-center justify-center rounded-md bg-[#2A1710] px-1 text-right text-xs font-black text-white"><span>{linea.nombre.trim() || linea.tipo_eventual === 'externo' ? dinero(numero(calculadas[indice]?.total_pago) + (septimosLinea[indice] || 0)) : dinero(0)}</span>{(septimosLinea[indice] || 0) > 0 ? <span className="text-[9px] font-bold text-amber-200">Incluye 7mo {dinero(septimosLinea[indice])}</span> : numero(calculadas[indice]?.descuento_demasia_monto) > 0 && <span className="text-[9px] font-bold text-amber-200">−{dinero(numero(calculadas[indice]?.descuento_demasia_monto))}</span>}</div></> : <input type="text" inputMode="numeric" value={linea.monto || ''} onChange={(event) => onChange(lineas.map((item, posicion) => posicion === indice ? { ...item, monto: Math.max(0, numero(event.target.value)) } : item))} placeholder="$0" className="h-10 rounded-md border border-[#4B2818]/20 px-3 text-right text-sm font-black" />}
            <div className="flex h-10 items-center justify-end gap-1">
              {panaderos && linea.funcionario_id && opcionesAnticipo?.has(linea.funcionario_id) && (() => {
                const id = linea.funcionario_id;
                const opcion = opcionesAnticipo.get(id)!;
                return <button type="button" aria-label={`Anticipar séptimo de ${linea.nombre}: ${opcion.detalle}`} aria-pressed={opcion.seleccionado} aria-disabled={opcion.bloqueado} title={`Anticipar séptimo · ${opcion.detalle}`} onClick={() => { if (opcion.bloqueado) { alert(opcion.detalle); return; } onAnticipo?.(id, !opcion.seleccionado); }} className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border text-xs font-black transition-colors ${opcion.seleccionado ? 'border-emerald-700 bg-emerald-700 text-white' : opcion.bloqueado ? 'border-stone-200 bg-stone-50 text-stone-400' : 'border-[#A51F2B]/30 text-[#A51F2B] hover:bg-[#FFF3DF]'}`}><span aria-hidden="true">7°</span></button>;
              })()}
              {panaderos && Boolean(ajusteDemasia?.qq) && Boolean(linea.nombre.trim()) && <button type="button" aria-label={`Descontar demasía de ${linea.nombre}`} aria-pressed={ajusteDemasia?.seleccionados.includes(idDescuento(linea)) || false} title={ajusteDemasia?.seleccionados.includes(idDescuento(linea)) ? `Descuento: ${dinero(montosDescuento?.get(idDescuento(linea)) || 0)}` : 'Seleccionar para descuento de demasía'} onClick={() => onDescuento?.(idDescuento(linea))} className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border text-[10px] font-black ${ajusteDemasia?.seleccionados.includes(idDescuento(linea)) ? 'border-amber-700 bg-amber-600 text-white' : 'border-amber-300 text-amber-800 hover:bg-amber-50'}`}>−QQ</button>}
              <button type="button" aria-label="Eliminar fila" onClick={() => onChange(lineas.filter((_, posicion) => posicion !== indice))} className="grid h-8 w-7 shrink-0 place-items-center rounded-md text-red-700 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
        ))}
      </div>
      {panaderos && lineas.some((linea) => linea.nombre.trim()) && <div className="mt-3 rounded-lg border border-[#E9D7BC] bg-[#FFF9EF] p-3"><p className="text-[10px] font-black uppercase tracking-wide text-[#4B2818]/60">Bonos pagados por Caja</p><div className="mt-2 space-y-2">{lineas.filter((linea) => linea.nombre.trim()).map((linea) => <div key={linea.id} className="grid items-center gap-2 sm:grid-cols-[120px_160px_1fr]"><span className="truncate text-xs font-black">{linea.nombre}</span><select value="" onChange={(event) => { const concepto=conceptosBono.find((item)=>item.id===event.target.value); if(!concepto || (linea.bonos||[]).some((bono)=>bono.concepto_id===concepto.id)) return; onChange(lineas.map((item)=>item.id===linea.id?{...item,bonos:[...(item.bonos||[]),{id:crypto.randomUUID(),concepto_id:concepto.id,nombre:concepto.nombre,monto:concepto.monto}]}:item)); }} className="h-8 rounded-md border bg-white px-2 text-xs font-bold"><option value="">+ Asignar bono</option>{conceptosBono.filter((concepto)=>concepto.activo).map((concepto)=><option key={concepto.id} value={concepto.id}>{concepto.nombre} · {dinero(concepto.monto)}</option>)}</select><div className="flex flex-wrap gap-1">{(linea.bonos||[]).map((bono)=><span key={bono.id} className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10px] font-black text-[#A51F2B]">{bono.nombre} {dinero(bono.monto)}<button type="button" onClick={()=>onChange(lineas.map((item)=>item.id===linea.id?{...item,bonos:(item.bonos||[]).filter((actual)=>actual.id!==bono.id)}:item))} aria-label={`Quitar ${bono.nombre}`}>×</button></span>)}</div></div>)}</div></div>}
      {panaderos && <div className="mt-3 ml-auto w-full max-w-xs overflow-hidden rounded-lg border border-[#E9D7BC]"><div className="flex items-center justify-between bg-[#FFF9EF] px-4 py-2 text-sm"><span className="font-black text-[#4B2818]/70">Demasía distribuida</span><span className="font-black text-[#A51F2B]">{dinero(cantidad ? demasiaTotal : 0)}</span></div>{calculadas.some((linea) => numero(linea.descuento_demasia_monto) > 0) && <div className="flex items-center justify-between border-t border-[#E9D7BC] bg-amber-50 px-4 py-2 text-sm"><span className="font-black text-[#4B2818]/70">Descuento demasía</span><span className="font-black text-[#A51F2B]">−{dinero(calculadas.reduce((suma, linea) => suma + numero(linea.descuento_demasia_monto), 0))}</span></div>}{dominicalTotal>0&&<div className="flex items-center justify-between border-t border-[#E9D7BC] bg-amber-50 px-4 py-2 text-sm"><span className="font-black text-[#4B2818]/70">Dominical</span><span className="font-black text-[#A51F2B]">{dinero(dominicalTotal)}</span></div>}{totalSeptimosTurno > 0 && <div className="flex items-center justify-between border-t border-[#E9D7BC] bg-amber-50 px-4 py-2 text-sm"><span className="font-black text-[#4B2818]/70">Séptimos incluidos</span><span className="font-black text-[#A51F2B]">{dinero(totalSeptimosTurno)}</span></div>}<div className="flex items-center justify-between border-t border-[#E9D7BC] bg-[#2A1710] px-4 py-3 text-white"><span className="font-black">Total</span><span className="text-lg font-black">{dinero(total)}</span></div></div>}
      <button type="button" onClick={() => onChange([...lineas, nuevaLinea(Boolean(panaderos))])} className="mt-3 inline-flex items-center gap-2 rounded-md border border-[#A51F2B]/30 px-3 py-2 text-xs font-black text-[#A51F2B]"><Plus className="h-4 w-4" />Agregar fila</button>
    </section>
  );
}

function EditorBoletasNulas({ boletas, onChange, disponible = true }: { boletas: BoletaNula[]; onChange: (boletas: BoletaNula[]) => void; disponible?: boolean }) {
  const total = boletas.reduce((suma, boleta) => suma + numero(boleta.monto), 0);

  return (
    <section className="rounded-xl border border-red-200 bg-red-50/45 p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-3">
          <ReceiptText className="mt-0.5 h-5 w-5 shrink-0 text-red-800" />
          <div>
            <h2 className="font-black text-[#2A1710]">Boletas nulas</h2>
            <p className="mt-1 text-xs font-bold text-[#4B2818]/70">
              Registra folio, monto y motivo. Son informativas: no modifican el vale ni el cuadre.
            </p>
          </div>
        </div>
        <span className="rounded-full bg-white px-3 py-1 text-sm font-black text-red-800">
          {boletas.filter((boleta) => boleta.folio.trim()).length} · {dinero(total)}
        </span>
      </div>

      {!disponible && <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-950">
        El registro de boletas nulas se activará cuando termine la actualización de Caja. Puedes guardar normalmente el resto de esta caja; no ingreses boletas aquí hasta que este aviso desaparezca.
      </div>}

      {disponible && boletas.length > 0 && (
        <div className="mt-4 space-y-2">
          <div className="grid grid-cols-[minmax(90px,.8fr)_minmax(0,1fr)_110px_36px] gap-2 px-1 text-[10px] font-black uppercase text-[#4B2818]/55">
            <span>Folio</span><span>Motivo</span><span className="text-right">Monto</span><span />
          </div>
          {boletas.map((boleta, indice) => (
            <div key={boleta.id} className="grid grid-cols-[minmax(90px,.8fr)_minmax(0,1fr)_110px_36px] gap-2">
              <input
                value={boleta.folio}
                inputMode="numeric"
                aria-label="Folio de boleta nula"
                onChange={(event) => onChange(boletas.map((item, posicion) => posicion === indice ? { ...item, folio: event.target.value } : item))}
                placeholder="Ej. 001234"
                className="h-10 min-w-0 rounded-md border border-red-200 bg-white px-3 text-sm font-black"
              />
              <input
                value={boleta.motivo}
                aria-label="Motivo de boleta nula"
                onChange={(event) => onChange(boletas.map((item, posicion) => posicion === indice ? { ...item, motivo: event.target.value } : item))}
                placeholder="Ej. Error de emisión"
                className="h-10 min-w-0 rounded-md border border-red-200 bg-white px-3 text-sm font-bold"
              />
              <input
                type="text"
                inputMode="numeric"
                value={boleta.monto || ''}
                aria-label="Monto de boleta nula"
                onChange={(event) => onChange(boletas.map((item, posicion) => posicion === indice ? { ...item, monto: Math.max(0, numero(event.target.value)) } : item))}
                placeholder="$0"
                className="h-10 rounded-md border border-red-200 bg-white px-3 text-right text-sm font-black"
              />
              <button
                type="button"
                aria-label="Eliminar boleta nula"
                onClick={() => onChange(boletas.filter((_, posicion) => posicion !== indice))}
                className="grid h-10 place-items-center rounded-md text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        disabled={!disponible}
        onClick={() => onChange([...boletas, nuevaBoletaNula()])}
        className="mt-4 inline-flex h-10 items-center gap-2 rounded-md border border-red-300 bg-white px-3 text-xs font-black text-red-800 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />Agregar boleta nula
      </button>
    </section>
  );
}

export default function CajaDiariaPage() {
  const { perfil, esAdmin } = useAdminSession();
  const [fecha, setFecha] = useState(hoy);
  const [cajeras, setCajeras] = useState<Funcionario[]>([]);
  const [funcionariosPanaderos, setFuncionariosPanaderos] = useState<Funcionario[]>([]);
  const [conceptosBono, setConceptosBono] = useState<ConceptoBono[]>([]);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [errorDotaciones, setErrorDotaciones] = useState('');
  const [dotacionId, setDotacionId] = useState('');
  const [cajeraId, setCajeraId] = useState('');
  const [turnos, setTurnos] = useState<Turno[]>([nuevoTurno(1), nuevoTurno(2)]);
  const [gastos, setGastos] = useState<Linea[]>([nuevaLinea()]);
  const [boletasNulas, setBoletasNulas] = useState<BoletaNula[]>([]);
  const [boletasNulasDisponibles, setBoletasNulasDisponibles] = useState<boolean | null>(null);
  const [totalVentas, setTotalVentas] = useState(0);
  const [efectivo, setEfectivo] = useState(0);
  const [tarjetas, setTarjetas] = useState(0);
  const [esFestivo, setEsFestivo] = useState(false);
  const [configPago, setConfigPago] = useState<ConfigPago>(CONFIG_PAGO_BASE);
  const [fechaConfigPago, setFechaConfigPago] = useState('');
  const [observacion, setObservacion] = useState('');
  const [cierre, setCierre] = useState<Cierre | null>(null);
  const [historial, setHistorial] = useState<Cierre[]>([]);
  const [historialSeptimos, setHistorialSeptimos] = useState<{ fecha: string; cierres: Cierre[]; error: string } | null>(null);
  const [septimosManuales, setSeptimosManuales] = useState<Record<string, number>>({});
  const [anticiposSeleccionados, setAnticiposSeleccionados] = useState<Record<string, string>>({});
  const [ajusteDemasia, setAjusteDemasia] = useState<AjusteDemasia>({ qq: 0, seleccionados: [] });
  const [cargando, setCargando] = useState(true);
  const [cargandoFecha, setCargandoFecha] = useState(false);
  const [errorCargaFecha, setErrorCargaFecha] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [reabriendo, setReabriendo] = useState(false);
  const [editandoCierre, setEditandoCierre] = useState(false);
  const [firmaGuardada, setFirmaGuardada] = useState<string | null>(null);

  useEffect(() => {
    const fechaSolicitada = new URLSearchParams(window.location.search).get('fecha');
    if (esFechaIsoValida(fechaSolicitada)) setFecha(fechaSolicitada);
  }, []);

  const firmaActual = useMemo(
    () => firmaCaja(fecha, cajeraId, dotacionId, turnos, gastos, boletasNulas, totalVentas, efectivo, tarjetas, esFestivo, observacion, septimosManuales, anticiposSeleccionados, ajusteDemasia),
    [fecha, cajeraId, dotacionId, turnos, gastos, boletasNulas, totalVentas, efectivo, tarjetas, esFestivo, observacion, septimosManuales, anticiposSeleccionados, ajusteDemasia]
  );
  const hayCambiosSinGuardar = firmaGuardada !== firmaActual;
  const historialSeptimosListo = historialSeptimos?.fecha === fecha && !historialSeptimos.error;
  const cierresParaSeptimos = historialSeptimosListo ? historialSeptimos.cierres : [];

  const idsPanaderosDeTurnos = useMemo(() => new Set(turnos.flatMap((turno) => turno.lineas.filter((linea) => linea.nombre.trim() && linea.funcionario_id).map((linea) => linea.funcionario_id as string))), [turnos]);
  const septimosRegistradosHoy = useMemo(() => new Set(cierre?.fecha === fecha ? lineasDeCierre(cierre).filter((linea) => linea.funcionario_id && numero(linea.septimo) > 0).map((linea) => linea.funcionario_id as string) : []), [cierre, fecha]);
  const anticiposYaPagados = useMemo(() => funcionariosPanaderos.flatMap((persona) => {
    if (!esDiaPagoSeptimo(persona, fecha)) return [];
    const anticipo = anticipoRegistrado(cierresParaSeptimos, persona.id, fecha);
    return anticipo ? [{ persona, ...anticipo }] : [];
  }), [fecha, funcionariosPanaderos, historialSeptimos]);

  const idsDescuentoDisponibles = new Set(turnos.flatMap((turno) => turno.lineas.filter((linea) => linea.nombre.trim()).map(idDescuento)));
  const idsDescuentoAusentes = ajusteDemasia.seleccionados.filter((id) => !idsDescuentoDisponibles.has(id));
  const tarifaDescuento = ajusteDemasia.tarifa ?? (esFestivo ? configPago.demasia_festivo_qq : configPago.demasia_normal_qq);
  const repartoDescuento = repartirDescuentoDemasia(ajusteDemasia.qq, tarifaDescuento, ajusteDemasia.seleccionados);
  const turnosConDescuento = aplicarDescuentosEnTurnos(turnos, repartoDescuento.montos);

  const septimos = useMemo(() => {
    const resultado = new Map<string,{ monto:number; calculado:number; suma:number; diasTrabajados:number; fechas:string[]; detalle:Array<{ fecha:string; monto:number }>; anticipadoPara?:string }>();
    if (!historialSeptimosListo) return resultado;
    const actuales = turnosConDescuento.flatMap((turno)=>lineasCalculadas(turno,esFestivo,configPago,fecha,funcionariosPanaderos));
    funcionariosPanaderos.filter((persona) => {
      return correspondeSeptimo({ enTurno: idsPanaderosDeTurnos.has(persona.id), habitualHoy: esDiaPagoSeptimo(persona, fecha), seleccionado: Boolean(anticiposSeleccionados[persona.id]), anticipoPrevio: Boolean(anticipoRegistrado(cierresParaSeptimos, persona.id, fecha)), registradoHoy: septimosRegistradosHoy.has(persona.id) });
    }).forEach((persona)=>{
      const detalle:Array<{ fecha:string; monto:number }>=[];
      for(let desplazamiento=-5;desplazamiento<=0;desplazamiento+=1){
        const dia=desplazarFecha(fecha,desplazamiento);
        const cierreDia = cierresParaSeptimos.find((item) => item.fecha === dia);
        const lineas=dia===fecha ? actuales : lineasDeCierre(cierreDia || { panaderos_primer_turno:[],panaderos_segundo_turno:[] } as Cierre);
        const montoDia=lineas.filter((linea)=>linea.funcionario_id===persona.id).reduce((total,linea)=>total+(dia===fecha ? Math.max(0,numero(linea.total_pago)-totalBonos(linea)-numero(linea.dominical)) : baseMasDemasiaGuardada(linea)),0);
        if(montoDia>0) detalle.push({fecha:dia,monto:montoDia});
      }
      const { suma, calculado, diasTrabajados, fechas } = resumirBaseSeptimo(detalle);
      if(suma>0){
        const monto=Object.prototype.hasOwnProperty.call(septimosManuales,persona.id)
          ? Math.max(0,numero(septimosManuales[persona.id]))
          : calculado;
        resultado.set(persona.id,{monto,calculado,suma,diasTrabajados,fechas,detalle,anticipadoPara:anticiposSeleccionados[persona.id]});
      }
    });
    return resultado;
  },[turnos,esFestivo,configPago,fecha,funcionariosPanaderos,historialSeptimos,septimosManuales,anticiposSeleccionados,idsPanaderosDeTurnos,septimosRegistradosHoy,ajusteDemasia]);
  const totalSeptimos = [...septimos.values()].reduce((suma,item)=>suma+item.monto,0);
  const totalesTurnos = turnosConDescuento.map((turno) => lineasCalculadas(turno, esFestivo, configPago, fecha, funcionariosPanaderos).reduce((suma, item) => suma + numero(item.total_pago ?? item.monto), 0));
  const totalPanaderos = totalesTurnos.reduce((suma, monto) => suma + monto, 0) + totalSeptimos;
  const totalComprasGastos = gastos.reduce((suma, item) => suma + numero(item.monto), 0);
  const totalGastos = totalPanaderos + totalComprasGastos;
  const totalComprobado = efectivo + tarjetas + totalGastos;
  const diferencia = totalVentas - totalComprobado;
  const cuadrada = Math.abs(diferencia) < 0.5;
  const bloqueada = cierre?.estado === 'cerrada' && !editandoCierre;
  const festivoObligatorio = esFeriadoChile(fecha);

  function quitarAnticipo(id: string) {
    setAnticiposSeleccionados((actual) => { const siguiente = { ...actual }; delete siguiente[id]; return siguiente; });
    setSeptimosManuales((actual) => { const siguiente = { ...actual }; delete siguiente[id]; return siguiente; });
  }

  const opcionesAnticipo = new Map<string, OpcionAnticipo>(funcionariosPanaderos.map((persona) => {
    const seleccionado = Boolean(anticiposSeleccionados[persona.id]);
    const objetivo = anticiposSeleccionados[persona.id] || proximoPagoSeptimo(fecha, persona.dia_descanso);
    const habitualHoy = esDiaPagoSeptimo(persona, fecha);
    const anticipoDeHoy = habitualHoy ? anticipoRegistrado(cierresParaSeptimos, persona.id, fecha) : null;
    const previo = objetivo ? anticipoRegistrado(cierresParaSeptimos, persona.id, objetivo) : null;
    const formato = (dia: string) => new Date(`${dia}T12:00:00`).toLocaleDateString('es-CL');
    const detalle = !historialSeptimosListo || cargandoFecha ? 'Verificando historial de pagos' : anticipoDeHoy ? `Pago de hoy anticipado el ${formato(anticipoDeHoy.fecha)}${anticipoDeHoy.estado === 'borrador' ? ' (borrador: revisar)' : ''}` : previo ? `Anticipo registrado el ${formato(previo.fecha)}${previo.estado === 'borrador' ? ' (borrador: revisar)' : ''}` : habitualHoy ? 'Pago habitual hoy' : objetivo ? `Pago habitual: ${formato(objetivo)}` : 'Configura el día de descanso';
    return [persona.id, { seleccionado, bloqueado: !seleccionado && (!historialSeptimosListo || cargandoFecha || habitualHoy || !objetivo || Boolean(previo)), detalle }];
  }));

  function cambiarAnticipo(id: string, seleccionado: boolean) {
    if (!seleccionado) { quitarAnticipo(id); return; }
    const persona = funcionariosPanaderos.find((item) => item.id === id);
    const opcion = opcionesAnticipo.get(id);
    if (!persona || !opcion || opcion.bloqueado) return;
    const objetivo = proximoPagoSeptimo(fecha, persona.dia_descanso);
    if (!objetivo) return;
    const ultimo = ultimoSeptimoRegistrado(cierresParaSeptimos, id);
    if (ultimo && !confirm(`${persona.nombre_completo} ya tiene un séptimo registrado el ${new Date(`${ultimo.fecha}T12:00:00`).toLocaleDateString('es-CL')} (${dinero(ultimo.monto)})${ultimo.estado === 'borrador' ? ', en una caja en borrador' : ''}. ¿Registrar además un anticipo para el pago habitual del ${new Date(`${objetivo}T12:00:00`).toLocaleDateString('es-CL')}?`)) return;
    setAnticiposSeleccionados((actual) => ({ ...actual, [id]: objetivo }));
  }

  function intentarImprimir(imprimir: () => void) {
    if (guardando || cargandoFecha) { alert('Espera a que termine la operación de caja antes de imprimir.'); return; }
    if (!historialSeptimosListo && (Object.keys(anticiposSeleccionados).length > 0 || funcionariosPanaderos.some((persona) => idsPanaderosDeTurnos.has(persona.id) && esDiaPagoSeptimo(persona, fecha)))) {
      alert('Espera a que se verifique el historial de séptimos antes de imprimir. Si la consulta falló, recarga la página.');
      return;
    }
    if (hayCambiosSinGuardar) {
      alert('Guarda la caja antes de imprimir. Usa “Guardar caja” o “Guardar y cerrar caja” para registrar los cambios.');
      return;
    }
    imprimir();
  }

  function aplicarDotacion(id: string) {
    setDotacionId(id);
    const plantilla = plantillas.find((item) => item.id === id);
    if (!plantilla) return;
    setTurnos(plantilla.turnos.map((turno) => ({ id: crypto.randomUUID(), nombre: turno.nombre, qq: 0, lineas: turno.panaderos.map((item) => ({ ...item, id: crypto.randomUUID(), monto: 0 })) })));
  }

  async function cargarBase() {
    if (!perfil) return;
    const [{ data: funcionarios }, { data: cierres }, respuestaDotaciones, { data: bonos }, respuestaBoletasNulas] = await Promise.all([
      supabase.from('funcionarios').select('id,nombre_completo,nombre_corto,dia_descanso,cargo,recibe_dominical,ciclo_dominical,funcionario_cargos(cargos_empresa(nombre))').eq('empresa_id', perfil.empresa_id).eq('activo', true).order('nombre_completo'),
      supabase.from('caja_cierres').select('*').eq('empresa_id', perfil.empresa_id).order('fecha', { ascending: false }).limit(31),
      supabase.from('caja_dotaciones_semanales').select('*').eq('empresa_id', perfil.empresa_id).order('created_at'),
      supabase.from('caja_conceptos_bono').select('id,nombre,monto,activo').eq('empresa_id', perfil.empresa_id).eq('activo', true).order('nombre'),
      supabase.from('caja_cierres').select('boletas_nulas').eq('empresa_id', perfil.empresa_id).limit(1),
    ]);
    const { data: dotaciones, error: errorDotacion } = respuestaDotaciones;
    const lista = (funcionarios || []) as unknown as Funcionario[];
    const listaCajeras = lista.filter(esFuncionarioCajera);
    setCajeras(listaCajeras);
    setFuncionariosPanaderos(lista.filter(esFuncionarioPanadero));
    setConceptosBono((bonos || []) as ConceptoBono[]);
    setBoletasNulasDisponibles(faltaColumnaBoletasNulas(respuestaBoletasNulas.error) ? false : true);
    setHistorial((cierres || []) as Cierre[]);
    setPlantillas(((dotaciones || []) as PlantillaDb[]).map(normalizarPlantilla));
    setErrorDotaciones(errorDotacion?.message || '');
    const predeterminada = listaCajeras.some((item) => item.id === perfil.funcionario_id) ? perfil.funcionario_id : listaCajeras[0]?.id || '';
    setCajeraId((actual) => actual || predeterminada);
    setCargando(false);
  }

  function cargarCierre(item: Cierre | null) {
    setCierre(item);
    setEditandoCierre(false);
    if (item && tieneMontoFueraDeRango(item)) {
      setErrorCargaFecha('Esta caja tiene un monto fuera de rango. No se mostrará como un cuadre válido: corrígela desde Editar caja y vuelve a guardarla.');
    }
    const septimosGuardados: Record<string, number> = {};
    const anticiposGuardados = item ? anticiposDeLineas(lineasDeCierre(item)) : {};
    if (item) {
      lineasDeCierre(item).forEach((linea) => {
        if (linea.funcionario_id && fijarMontoSeptimo(item.estado, Boolean(linea.septimo_anticipado_para), Boolean(linea.septimo_manual)) && linea.septimo !== undefined) {
          const montoGuardado = numero(linea.septimo);
          if (montoGuardado > 0 || !Object.prototype.hasOwnProperty.call(septimosGuardados, linea.funcionario_id)) septimosGuardados[linea.funcionario_id] = montoGuardado;
        }
      });
    }
    const turnosCargados = item?.turnos_panaderos?.length
      ? item.turnos_panaderos
      : [
          { id: crypto.randomUUID(), nombre: '1° turno', qq: 0, lineas: item?.panaderos_primer_turno?.length ? item.panaderos_primer_turno : [nuevaLinea(true)] },
          { id: crypto.randomUUID(), nombre: '2° turno', qq: 0, lineas: item?.panaderos_segundo_turno?.length ? item.panaderos_segundo_turno : [nuevaLinea(true)] },
        ];
    const ajusteCargado = turnosCargados[0]?.ajuste_demasia || { qq: 0, seleccionados: [] };
    const gastosCargados = item?.compras_gastos?.length ? item.compras_gastos : [nuevaLinea()];
    const boletasNulasCargadas = (item?.boletas_nulas || []).map((boleta) => ({
      id: boleta.id || crypto.randomUUID(),
      folio: String(boleta.folio || ''),
      monto: numero(boleta.monto),
      motivo: String(boleta.motivo || ''),
    }));
    const cajeraCargada = item?.cajera_id
      || (cajeras.some((cajera) => cajera.id === cajeraId) ? cajeraId : '')
      || (cajeras.some((cajera) => cajera.id === perfil?.funcionario_id) ? perfil?.funcionario_id || '' : cajeras[0]?.id || '');
    setSeptimosManuales(septimosGuardados);
    setAnticiposSeleccionados(anticiposGuardados);
    setAjusteDemasia(ajusteCargado);
    setTurnos(turnosCargados);
    setGastos(gastosCargados);
    setBoletasNulas(boletasNulasCargadas);
    setCajeraId(cajeraCargada);
    setTotalVentas(numero(item?.total_ventas));
    setEfectivo(numero(item?.efectivo));
    setTarjetas(numero(item?.tarjetas));
    setEsFestivo(Boolean(item?.es_festivo));
    setDotacionId(item?.dotacion_id || '');
    setObservacion(item?.observacion || '');
    setFirmaGuardada(item ? firmaCaja(fecha, cajeraCargada, item.dotacion_id || '', turnosCargados, gastosCargados, boletasNulasCargadas, numero(item.total_ventas), numero(item.efectivo), numero(item.tarjetas), Boolean(item.es_festivo), item.observacion || '', septimosGuardados, anticiposGuardados, ajusteCargado) : null);
  }

  useEffect(() => { void cargarBase(); }, [perfil]);
  useEffect(() => {
    if (!perfil?.empresa_id || !esFechaIsoValida(fecha)) return;
    let vigente = true;
    setHistorialSeptimos(null);
    void (async () => {
      try {
        const { data, error } = await supabase.from('caja_cierres').select('*')
          .eq('empresa_id', perfil.empresa_id).gte('fecha', desplazarFecha(fecha, -7)).lt('fecha', fecha);
        if (vigente) setHistorialSeptimos({ fecha, cierres: (data || []) as Cierre[], error: error?.message || '' });
      } catch {
        if (vigente) setHistorialSeptimos({ fecha, cierres: [], error: 'No se pudo consultar el historial.' });
      }
    })();
    return () => { vigente = false; };
  }, [perfil?.empresa_id, fecha]);
  useEffect(() => {
    if (!perfil) return;
    let vigente = true;
    setFechaConfigPago('');
    void (async () => {
      const { data, error } = await supabase.from('cargo_remuneraciones_especiales').select('configuracion').eq('empresa_id', perfil.empresa_id).lte('vigente_desde', fecha).order('vigente_desde', { ascending: false }).limit(1).maybeSingle();
      if (!vigente) return;
      setConfigPago((data?.configuracion as ConfigPago) || CONFIG_PAGO_BASE);
      if (!error) setFechaConfigPago(fecha);
    })();
    return () => { vigente = false; };
  }, [perfil, fecha]);
  useEffect(() => {
    if (cargando || !perfil) return;
    let vigente = true;
    setCargandoFecha(true);
    setErrorCargaFecha('');
    void (async () => {
      const { data, error } = await supabase
        .from('caja_cierres')
        .select('*')
        .eq('empresa_id', perfil.empresa_id)
        .eq('fecha', fecha)
        .maybeSingle();
      if (!vigente) return;
      setCargandoFecha(false);
      if (error) {
        setErrorCargaFecha(`No se pudo consultar la caja de esta fecha: ${error.message}`);
        return;
      }
      const cierreEncontrado = data as Cierre | null;
      if (cierreEncontrado) {
        setHistorial((actual) => [cierreEncontrado, ...actual.filter((item) => item.fecha !== fecha)].sort((a, b) => b.fecha.localeCompare(a.fecha)));
        cargarCierre(cierreEncontrado);
        return;
      }
      cargarCierre(null);
      setEsFestivo(esFeriadoChile(fecha));
      const sugerida = dotacionParaFecha(plantillas, fecha);
      if (sugerida) aplicarDotacion(sugerida.id);
    })();
    return () => { vigente = false; };
  }, [fecha, cargando, perfil, plantillas]);

  async function reabrirCaja() {
    if (!esAdmin || !cierre || cierre.estado !== 'cerrada' || cierre.fecha !== fecha || cargandoFecha || reabriendo) return;
    const fechaCaja = cierre.fecha;
    if (!confirm(`¿Reabrir la caja del ${new Date(`${fechaCaja}T12:00:00`).toLocaleDateString('es-CL')}? Volverá a borrador para que se pueda seguir trabajando en ella.`)) return;
    setReabriendo(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Tu sesión ha expirado. Vuelve a ingresar.');
      const respuesta = await fetch('/api/admin/caja/reabrir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ fecha: fechaCaja }),
      });
      const resultado = await respuesta.json();
      if (!respuesta.ok) throw new Error(resultado.error || 'No se pudo reabrir la caja.');
      const actualizar = (item: Cierre) => item.fecha === fechaCaja ? { ...item, id: resultado.caja.id, estado: 'borrador' as const } : item;
      setCierre((actual) => actual ? actualizar(actual) : actual);
      setHistorial((actual) => actual.map(actualizar));
      alert(resultado.auditoriaGuardada ? 'Caja reabierta. Ya se puede continuar trabajando y guardar los cambios.' : 'Caja reabierta. No se pudo registrar la reapertura en auditoría.');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'No se pudo reabrir la caja.');
    } finally {
      setReabriendo(false);
    }
  }

  async function guardar(estado: 'borrador' | 'cerrada') {
    if (!perfil || !cajeraId) return alert('Selecciona la cajera responsable.');
    if (guardando) return;
    if (ajusteDemasia.qq > 0 && !ajusteDemasia.seleccionados.length) return alert('Selecciona al menos un panadero para repartir el descuento o elimina el ajuste.');
    if (idsDescuentoAusentes.length) return alert('Hay panaderos seleccionados para el descuento que ya no están en los turnos. Corrige o elimina el ajuste.');
    for (const turno of turnosConDescuento) {
      const participantes = turno.lineas.filter((linea) => linea.nombre.trim() && recibeDemasia(linea)).length;
      const demasiaIndividual = participantes ? numeroDecimal(turno.qq) * (esFestivo ? configPago.demasia_festivo_qq : configPago.demasia_normal_qq) / participantes : 0;
      const insuficiente = turno.lineas.find((linea) => numero(linea.descuento_demasia_monto) > (recibeDemasia(linea) ? demasiaIndividual : 0) + 0.01);
      if (insuficiente) return alert(`La demasía de hoy no alcanza para descontar ${dinero(numero(insuficiente.descuento_demasia_monto))} a ${insuficiente.nombre} en este turno. Revisa la selección o el monto.`);
    }
    const descuentoExcesivo = turnosConDescuento.flatMap((turno) => lineasCalculadas(turno, esFestivo, configPago, fecha, funcionariosPanaderos)).find((linea) => numero(linea.total_pago) < 0);
    if (descuentoExcesivo) return alert(`El descuento supera el pago de ${descuentoExcesivo.nombre}. Revisa el monto o los panaderos seleccionados.`);
    const idsAnticipados = Object.keys(anticiposSeleccionados);
    if ((!historialSeptimosListo) && (idsAnticipados.length > 0 || funcionariosPanaderos.some((persona) => idsPanaderosDeTurnos.has(persona.id) && esDiaPagoSeptimo(persona, fecha)))) {
      return alert(historialSeptimos?.error ? 'No se pudo verificar el historial de séptimos. Recarga la página antes de guardar.' : 'Espera mientras se verifica el historial de séptimos.');
    }
    if (idsAnticipados.some((id) => !idsPanaderosDeTurnos.has(id))) return alert('Hay un anticipo seleccionado para un panadero que ya no está en los turnos. Quítalo de la selección antes de guardar.');
    if (idsAnticipados.some((id) => !septimos.has(id) || numero(septimos.get(id)?.monto) <= 0)) return alert('Cada anticipo seleccionado necesita un monto mayor que cero. Revisa sus días registrados o quítalo de la selección.');
    if (idsAnticipados.length || septimos.size) {
      setGuardando(true);
      let data: Cierre[] | null = null;
      let error: unknown = null;
      try {
        const respuesta = await supabase.from('caja_cierres').select('*')
          .eq('empresa_id', perfil.empresa_id).gte('fecha', desplazarFecha(fecha, -7)).lt('fecha', fecha);
        data = respuesta.data as Cierre[] | null;
        error = respuesta.error;
      } catch (fallo) { error = fallo; }
      setGuardando(false);
      if (error) return alert('No se pudo verificar si hay séptimos anticipados. Inténtalo nuevamente.');
      const cierresRecientes = (data || []) as Cierre[];
      for (const persona of funcionariosPanaderos) {
        const objetivo = anticiposSeleccionados[persona.id] || (numero(septimos.get(persona.id)?.monto) > 0 && esDiaPagoSeptimo(persona, fecha) ? fecha : '');
        if (!objetivo || !anticipoRegistrado(cierresRecientes, persona.id, objetivo)) continue;
        const montoGuardado = cierre?.fecha === fecha ? lineasDeCierre(cierre).filter((linea) => linea.funcionario_id === persona.id).reduce((suma, linea) => suma + numero(linea.septimo), 0) : 0;
        if (!conflictoYaGuardado(Boolean(anticiposSeleccionados[persona.id]), numero(septimos.get(persona.id)?.monto), montoGuardado)) return alert(`Ya existe un anticipo para ${nombreBreve(persona)}. Recarga la caja y revisa el pago antes de guardar.`);
        if (!confirm(`${nombreBreve(persona)} tiene un anticipo anterior y esta caja ya tiene otro séptimo guardado. Revisa si es un pago duplicado. ¿Deseas conservar el registro existente y continuar?`)) return;
      }
    }
    const boletasInformadas = boletasNulas.filter(
      (boleta) => boleta.folio.trim() || boleta.motivo.trim() || numero(boleta.monto)
    );
    if (boletasInformadas.some((boleta) => !boleta.folio.trim())) {
      return alert('Completa el folio de cada boleta nula antes de guardar.');
    }
    const foliosNulos = boletasInformadas.map((boleta) => boleta.folio.trim());
    if (new Set(foliosNulos).size !== foliosNulos.length) {
      return alert('No puedes registrar el mismo folio más de una vez como boleta nula.');
    }
    if (estado === 'cerrada' && !cuadrada && !observacion.trim()) return alert('Explica la diferencia antes de cerrar la caja.');
    const septimosIncompletos=[...septimos.entries()].filter(([,item])=>item.diasTrabajados<6);
    if(estado==='cerrada'&&septimosIncompletos.length){
      const detalle=septimosIncompletos.map(([id,item])=>`${nombreBreve(funcionariosPanaderos.find((persona)=>persona.id===id)!)}: ${item.diasTrabajados} de 6 dias`).join('\n');
      if(!confirm(`Hay pagos de 7mo con menos de 6 dias trabajados:\n\n${detalle}\n\nEl calculo igualmente se divide por 6. Confirmas el pago?`))return;
    }
    if (estado === 'cerrada' && !confirm(cuadrada ? '¿Cerrar y bloquear la caja del día?' : 'La caja tiene diferencia. ¿Cerrar igualmente con la observación ingresada?')) return;
    const cajera = cajeras.find((item) => item.id === cajeraId);
    setGuardando(true);
    const septimosAsignados=new Set<string>();
    const turnosCalculados=turnosConDescuento.map((turno, indice)=>({
      ...turno,
      ajuste_demasia: indice === 0 ? ajusteDemasia : undefined,
      lineas:lineasCalculadas(turno,esFestivo,configPago,fecha,funcionariosPanaderos).filter((item)=>item.nombre.trim()||item.monto).map((item)=>{
        const baseDemasia=Math.max(0,numero(item.total_pago)-totalBonos(item)-numero(item.dominical));
        const { septimo, anticipadoPara, primeraLinea } = asignarSeptimo(item.funcionario_id, item.funcionario_id ? numero(septimos.get(item.funcionario_id)?.monto) : 0, anticiposSeleccionados, septimosAsignados);
        return {...item,base_demasia:baseDemasia,septimo,septimo_manual:primeraLinea && fijarMontoSeptimo(estado, Boolean(anticipadoPara), Boolean(item.funcionario_id && Object.prototype.hasOwnProperty.call(septimosManuales,item.funcionario_id))),septimo_anticipado_para:anticipadoPara,total_pago:numero(item.total_pago)+septimo};
      }),
    }));
    const datosBase = {
      empresa_id: perfil.empresa_id,
      fecha,
      cajera_id: cajeraId,
      cajera_nombre: cajera?.nombre_completo || perfil.nombre_visible,
      turnos_panaderos: turnosCalculados,
      panaderos_primer_turno: turnosCalculados[0]?.lineas||[],
      panaderos_segundo_turno: turnosCalculados[1]?.lineas||[],
      compras_gastos: gastos.filter((item) => item.nombre.trim() || item.monto),
      total_ventas: totalVentas,
      efectivo,
      tarjetas,
      observacion: observacion.trim() || null,
      estado,
      es_festivo: esFestivo,
      dotacion_id: dotacionId || null,
      cerrado_en: estado === 'cerrada' ? new Date().toISOString() : null,
    };
    const boletasNormalizadas = boletasInformadas.map((boleta) => ({ ...boleta, folio: boleta.folio.trim(), motivo: boleta.motivo.trim(), monto: numero(boleta.monto) }));
    const datos = boletasNulasDisponibles === false ? datosBase : { ...datosBase, boletas_nulas: boletasNormalizadas };
    if (tieneMontoFueraDeRango(datos)) {
      setGuardando(false);
      return alert('No se puede guardar una caja con montos fuera de rango. Revisa los valores ingresados antes de continuar.');
    }
    let { error } = await supabase.from('caja_cierres').upsert(datos, { onConflict: 'empresa_id,fecha' });
    let boletasPendientesDeActualizar = false;
    if (error && faltaColumnaBoletasNulas(error)) {
      setBoletasNulasDisponibles(false);
      boletasPendientesDeActualizar = boletasNormalizadas.length > 0;
      ({ error } = await supabase.from('caja_cierres').upsert(datosBase, { onConflict: 'empresa_id,fecha' }));
    }
    setGuardando(false);
    if (error) return alert(error.message);
    const boletasGuardadas = boletasPendientesDeActualizar || boletasNulasDisponibles === false ? [] : boletasNormalizadas;
    if (boletasPendientesDeActualizar) setBoletasNulas([]);
    setCierre({ ...datosBase, boletas_nulas: boletasGuardadas, id: cierre?.id || '' });
    setEditandoCierre(false);
    setFirmaGuardada(
      boletasPendientesDeActualizar
        ? firmaCaja(fecha, cajeraId, dotacionId, turnos, gastos, [], totalVentas, efectivo, tarjetas, esFestivo, observacion, septimosManuales, anticiposSeleccionados, ajusteDemasia)
        : firmaActual
    );
    if(estado==='cerrada'&&septimosIncompletos.length){
      const token=(await supabase.auth.getSession()).data.session?.access_token;
      const aviso=await fetch('/api/admin/alerta-septimo',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({fecha,cajera:cajera?.nombre_completo||perfil.nombre_visible,trabajadores:septimosIncompletos.map(([id,item])=>({nombre:funcionariosPanaderos.find((persona)=>persona.id===id)?.nombre_completo||id,dias_trabajados:item.diasTrabajados,fechas:item.fechas,monto:item.monto}))})});
      if(!aviso.ok)alert('La caja se cerro, pero no fue posible enviar el correo de alerta del 7mo. Revisa el email de notificaciones del perfil.');
    }
    await cargarBase();
    if (boletasPendientesDeActualizar) {
      alert('Caja guardada, pero las boletas nulas no pudieron registrarse porque falta la actualización de la base de datos. No se alteró el vale ni el cuadre.');
      return;
    }
    alert(estado === 'cerrada' ? 'Caja cerrada.' : 'Caja guardada.');
  }

  if (cargando) return <div className="grid min-h-64 place-items-center"><Loader2 className="h-7 w-7 animate-spin text-[#A51F2B]" /></div>;

  return (
    <div className="space-y-5 pb-12">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div><p className="text-xs font-black uppercase tracking-widest text-[#A51F2B]">Comercial</p><h1 className="mt-1 text-3xl font-black text-[#2A1710]">Caja diaria</h1><p className="mt-2 text-sm font-bold text-[#4B2818]/65">Cuadre manual de ventas, pagos a panaderos y gastos del día.</p><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1"><Link href="/admin/caja/dotacion" className="inline-flex text-sm font-black text-[#A51F2B] underline">Configurar dotaciones</Link><Link href="/admin/informes/caja-panaderos" className="inline-flex text-sm font-black text-[#A51F2B] underline">Ver informe mensual</Link></div></div>
        <div className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-black ${cuadrada ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{cuadrada ? <CheckCircle2 className="h-4 w-4" /> : <WalletCards className="h-4 w-4" />}{cuadrada ? 'Caja cuadrada' : `Diferencia ${dinero(diferencia)}`}</div>
      </header>

      <section className="grid gap-3 rounded-xl border border-[#4B2818]/15 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-4">
        <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-[#4B2818]/60"><span className="flex items-center justify-between gap-2"><span>Fecha</span><strong className="text-[#A51F2B]">{nombreDiaSemana(fecha)}</strong></span><input type="date" value={fecha} disabled={guardando} onChange={(event) => setFecha(event.target.value)} className="h-11 w-full min-w-0 rounded-md border px-3 text-sm font-bold normal-case" /></label>
        <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-[#4B2818]/60">Cajera responsable<select value={cajeraId} disabled={bloqueada || guardando} onChange={(event) => setCajeraId(event.target.value)} className="h-11 w-full min-w-0 rounded-md border bg-white px-3 text-sm font-bold normal-case disabled:bg-stone-100"><option value="">Seleccionar</option>{cajeras.map((item) => <option key={item.id} value={item.id}>{item.nombre_completo}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-[#4B2818]/60">Dotación del día<select value={dotacionId} disabled={bloqueada || guardando} onChange={(event) => aplicarDotacion(event.target.value)} className="h-11 w-full min-w-0 rounded-md border bg-white px-3 text-sm font-bold normal-case disabled:bg-stone-100"><option value="">Seleccionar dotación</option>{plantillas.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select></label>
        <label className="flex h-11 items-center gap-3 self-end rounded-md border px-3 text-sm font-black"><input type="checkbox" checked={esFestivo} disabled={bloqueada || guardando || festivoObligatorio} onChange={(event) => setEsFestivo(event.target.checked)} className="h-4 w-4 accent-[#A51F2B]" />{festivoObligatorio ? 'Festivo automático' : 'Día festivo'}</label>
      </section>
      {errorDotaciones && <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-black text-red-800">No se pudieron cargar las dotaciones: {errorDotaciones}. Ejecuta la migración 20260803_dotaciones_por_nombre_feriados.sql.</div>}
      {errorCargaFecha && <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-black text-red-800">{errorCargaFecha}</div>}
      {historialSeptimos?.fecha === fecha && historialSeptimos.error && <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-black text-red-800">No se pudo verificar el historial de séptimos. Recarga la página antes de revisar o guardar esos pagos.</div>}

      <fieldset disabled={bloqueada || guardando} className="space-y-5 disabled:opacity-75">
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="space-y-5">
            {turnosConDescuento.map((turno, indiceTurno) => {
              const septimosPrevios = new Set(
                turnos
                  .slice(0, indiceTurno)
                  .flatMap((anterior) => anterior.lineas.filter((linea) => linea.nombre.trim()).map((linea) => linea.funcionario_id))
                  .filter((id): id is string => Boolean(id))
              );
              return <EditorLineas key={turno.id} titulo={`Panaderos · ${turno.nombre}`} fecha={fecha} lineas={turno.lineas} panaderos posicionTurno={indiceTurno} qq={turno.qq || 0} esFestivo={esFestivo} configPago={configPago} funcionariosPanaderos={funcionariosPanaderos} conceptosBono={conceptosBono} septimos={septimos} septimosPrevios={septimosPrevios} ajusteDemasia={ajusteDemasia} montosDescuento={repartoDescuento.montos} onDescuento={(id) => setAjusteDemasia((actual) => ({ ...actual, seleccionados: actual.seleccionados.includes(id) ? actual.seleccionados.filter((item) => item !== id) : [...actual.seleccionados, id] }))} opcionesAnticipo={opcionesAnticipo} onAnticipo={cambiarAnticipo} onImprimirTurno={() => intentarImprimir(() => imprimirHojaTurno(`Panaderos · ${turno.nombre}`, fecha, turno.qq || 0, turno.lineas, esFestivo, configPago, funcionariosPanaderos, septimos, septimosPrevios, indiceTurno))} onQq={(qq) => setTurnos((actuales) => actuales.map((item) => item.id === turno.id ? { ...item, qq } : item))} onChange={(lineas) => setTurnos((actuales) => actuales.map((item) => item.id === turno.id ? { ...item, lineas } : item))} onRemove={turnos.length > 1 ? () => setTurnos((actuales) => actuales.filter((item) => item.id !== turno.id)) : undefined} />;
            })}
            {ajusteDemasia.qq > 0 ? <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950"><span>Descontar 0,5 QQ · {ajusteDemasia.seleccionados.length} seleccionados · {dinero(Math.round(ajusteDemasia.qq * tarifaDescuento))}</span>{ajusteDemasia.fechaOrigen && <span>Pagado de más el {new Date(`${ajusteDemasia.fechaOrigen}T12:00:00`).toLocaleDateString('es-CL')}.</span>}<span>Tarifa aplicada: {dinero(tarifaDescuento)} por QQ. Marca −QQ junto a cada panadero.</span><button type="button" className="ml-auto underline" onClick={() => setAjusteDemasia({ qq: 0, seleccionados: [] })}>Quitar descuento</button>{idsDescuentoAusentes.length > 0 && <span className="w-full text-red-700">Un seleccionado ya no está en los turnos. Quita el descuento y vuelve a seleccionarlo.</span>}{ajusteDemasia.seleccionados.some((id) => Object.prototype.hasOwnProperty.call(septimosManuales, id)) && <span className="w-full text-red-700">Hay un séptimo editado manualmente; revisa su monto porque no se recalcula automáticamente.</span>}</div> : <button type="button" disabled={fechaConfigPago !== fecha} title={fechaConfigPago !== fecha ? "Espera la carga de la tarifa de demasía; si no termina, recarga la página." : undefined} onClick={() => setAjusteDemasia({ qq: 0.5, seleccionados: [], tarifa: esFestivo ? configPago.demasia_festivo_qq : configPago.demasia_normal_qq, fechaOrigen: desplazarFecha(fecha, -1) })} className="text-xs font-black text-[#A51F2B] underline disabled:cursor-not-allowed disabled:opacity-50">Descontar 0,5 QQ pagados de más ayer</button>}
            <button type="button" onClick={() => setTurnos((actuales) => [...actuales, nuevoTurno(actuales.length + 1)])} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[#A51F2B]/35 bg-white text-sm font-black text-[#A51F2B] hover:bg-[#FFF3DF]"><Plus className="h-4 w-4" />Agregar turno de panaderos</button>
          </div>
          <EditorLineas titulo="Compras y Gastos" lineas={gastos} onChange={setGastos} />
        </div>

        <EditorBoletasNulas boletas={boletasNulas} onChange={setBoletasNulas} disponible={boletasNulasDisponibles !== false} />

        {Object.keys(anticiposSeleccionados).filter((id) => !idsPanaderosDeTurnos.has(id) || !funcionariosPanaderos.some((persona) => persona.id === id)).map((id) => <p key={id} role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm font-bold text-red-700">Un panadero seleccionado para anticipo ya no está disponible en los turnos o en el listado. <button type="button" className="underline" onClick={() => quitarAnticipo(id)}>Quitar selección</button></p>)}

        {anticiposYaPagados.length > 0 && <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-4"><h2 className="font-black text-emerald-900">Séptimos registrados por anticipado</h2><p className="mt-1 text-xs font-bold text-emerald-900/70">No se vuelven a sugerir para hoy. Revisa la caja indicada si el registro está en borrador.</p><ul className="mt-2 space-y-1 text-sm font-bold text-emerald-900">{anticiposYaPagados.map(({ persona, fecha: fechaAnticipo, estado, monto }) => <li key={persona.id}>{persona.nombre_completo} · {dinero(monto)} · {new Date(`${fechaAnticipo}T12:00:00`).toLocaleDateString('es-CL')}{estado === 'borrador' ? ' · caja en borrador: revisar' : ' · pagado'}{septimosRegistradosHoy.has(persona.id) ? ' · Esta caja ya tiene otro séptimo registrado: revisa posible duplicado.' : ''}</li>)}</ul></section>}

        {septimos.size>0&&<section className="rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><div><h2 className="font-black text-[#2A1710]">Pago de 7mo</h2><p className="text-xs font-bold text-[#4B2818]/60">El cálculo es sugerido e incluye los días guardados, incluso si siguen como borrador. Puedes modificar el monto antes de cerrar la caja.</p></div><span className="rounded-full bg-[#2A1710] px-4 py-2 text-sm font-black text-white">{dinero(totalSeptimos)}</span></div><div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">{[...septimos.entries()].map(([id,item])=>{const persona=funcionariosPanaderos.find((funcionario)=>funcionario.id===id);return <div key={id} className={`rounded-lg border bg-white p-3 ${item.diasTrabajados<6?'border-red-300':'border-emerald-200'}`}><div className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate font-black">{persona?nombreBreve(persona):'Panadero'}</span><label className="grid gap-1 text-[10px] font-black uppercase text-[#4B2818]/60"><span>Monto 7mo</span><input type="text" inputMode="numeric" value={Math.round(item.monto)||''} onFocus={(event)=>event.currentTarget.select()} onChange={(event)=>setSeptimosManuales((actuales)=>({...actuales,[id]:Math.max(0,numero(event.target.value))}))} className="h-10 w-32 rounded-lg border-2 border-amber-300 px-3 text-right text-base font-black text-[#A51F2B] outline-none focus:border-[#A51F2B]"/></label></div><p className={`mt-2 text-xs font-black ${item.diasTrabajados<6?'text-red-700':'text-emerald-700'}`}>{item.diasTrabajados} de 6 dias trabajados{item.diasTrabajados<6?' · requiere confirmacion':''}</p><p className="mt-1 text-[10px] font-bold text-[#4B2818]/70">Base: {dinero(item.suma)} ÷ 6 = {dinero(item.calculado)}</p><p className="mt-1 text-[10px] leading-4 text-[#4B2818]/65">{item.detalle.map((dia)=>`${new Date(`${dia.fecha}T12:00:00`).toLocaleDateString('es-CL',{day:'2-digit',month:'2-digit'})}: ${dinero(dia.monto)}`).join(' · ')}</p></div>})}</div></section>}

        <section className="overflow-hidden rounded-xl border border-[#4B2818]/15 bg-white shadow-sm">
          <div className="border-b border-[#4B2818]/10 bg-[#2A1710] px-5 py-4 text-white"><h2 className="text-lg font-black">Cuadre del día</h2><p className="text-xs font-bold text-white/65">Efectivo + Tarjetas + Panaderos + Compras/Gastos</p></div>
          <div className="grid gap-4 p-5 lg:grid-cols-3">
            {[['Total ventas', totalVentas, setTotalVentas], ['Efectivo', efectivo, setEfectivo], ['Tarjetas', tarjetas, setTarjetas]].map(([etiqueta, valor, setter]) => <label key={String(etiqueta)} className="grid gap-1 text-xs font-black uppercase text-[#4B2818]/60">{String(etiqueta)}<input type="text" inputMode="numeric" value={Number(valor) || ''} onChange={(event) => (setter as (valor: number) => void)(Math.max(0, numero(event.target.value)))} className="h-14 rounded-lg border-2 border-[#D9C4A7] px-4 text-right text-xl font-black text-[#2A1710] outline-none focus:border-[#A51F2B]" /></label>)}
          </div>
          <div className="grid gap-3 border-t border-[#4B2818]/10 bg-[#FFF9EF] p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-[10px] font-black uppercase text-[#4B2818]/55">Panaderos · {turnos.length} turno(s)</p><p className="text-lg font-black">{dinero(totalPanaderos)}</p></div>
            <div><p className="text-[10px] font-black uppercase text-[#4B2818]/55">Compras/Gastos</p><p className="text-lg font-black">{dinero(totalComprasGastos)}</p></div>
            <div><p className="text-[10px] font-black uppercase text-[#4B2818]/55">Total comprobado</p><p className="text-lg font-black">{dinero(totalComprobado)}</p></div>
            <div className={`rounded-lg px-4 py-3 ${cuadrada ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}><p className="text-[10px] font-black uppercase">Diferencia</p><p className="text-xl font-black">{dinero(diferencia)}</p></div>
          </div>
        </section>

        <label className="grid gap-1 text-xs font-black uppercase text-[#4B2818]/60">Observación<textarea value={observacion} onChange={(event) => setObservacion(event.target.value)} placeholder={cuadrada ? 'Opcional' : 'Obligatoria si existe diferencia'} className="min-h-24 rounded-lg border border-[#4B2818]/20 p-3 text-sm font-bold normal-case" /></label>
      </fieldset>

      <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[#4B2818]/15 bg-white p-4 shadow-sm">
        <span className="mr-1 text-xs font-black uppercase tracking-wide text-[#4B2818]/60">Imprimir turnos</span>
        {turnosConDescuento.map((turno, indiceTurno) => {
          const septimosPrevios = new Set(
            turnos
              .slice(0, indiceTurno)
              .flatMap((anterior) => anterior.lineas.filter((linea) => linea.nombre.trim()).map((linea) => linea.funcionario_id))
              .filter((id): id is string => Boolean(id))
          );
          return (
            <button
              key={turno.id}
              type="button"
              onClick={() => intentarImprimir(() => imprimirHojaTurno(`Panaderos · ${turno.nombre}`, fecha, turno.qq || 0, turno.lineas, esFestivo, configPago, funcionariosPanaderos, septimos, septimosPrevios, indiceTurno))}
              className="inline-flex h-10 items-center gap-2 rounded-md border border-[#A51F2B]/30 bg-white px-3 text-xs font-black text-[#A51F2B] hover:bg-[#FFF3DF]"
            >
              <Printer className="h-4 w-4" />{turno.nombre}
            </button>
          );
        })}
        <button type="button" onClick={() => intentarImprimir(() => imprimirHojaDiaria(fecha, turnosConDescuento, esFestivo, configPago, funcionariosPanaderos, septimos))} className="inline-flex h-10 items-center gap-2 rounded-md border border-[#2A1710] bg-[#2A1710] px-3 text-xs font-black text-white hover:bg-[#4B2818]">
          <Printer className="h-4 w-4" />Todos los turnos
        </button>
        {bloqueada && <span className="text-xs font-bold text-[#4B2818]/60">Disponible también para cajas cerradas.</span>}
      </section>

      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => intentarImprimir(() => imprimirGastoDeCaja(fecha, turnosConDescuento, gastos, boletasNulas, totalVentas, tarjetas, efectivo, esFestivo, configPago, funcionariosPanaderos, septimos))} className="inline-flex h-11 items-center gap-2 rounded-md border border-[#2A1710] bg-white px-5 text-sm font-black text-[#2A1710] hover:bg-[#FFF3DF]"><Printer className="h-4 w-4" />Imprimir gasto de caja</button>
        {bloqueada && esAdmin && <button type="button" disabled={reabriendo || cargandoFecha || cierre?.fecha !== fecha} onClick={() => void reabrirCaja()} className="inline-flex h-11 items-center gap-2 rounded-md bg-[#A51F2B] px-5 text-sm font-black text-white disabled:opacity-50"><RotateCcw className="h-4 w-4" />{reabriendo ? 'Reabriendo...' : 'Reabrir caja'}</button>}
        {bloqueada && esAdmin && <button type="button" disabled={reabriendo || cargandoFecha} onClick={() => { setEditandoCierre(true); setFirmaGuardada(null); }} className="inline-flex h-11 items-center gap-2 rounded-md border border-[#A51F2B] bg-white px-5 text-sm font-black text-[#A51F2B] disabled:opacity-50"><Pencil className="h-4 w-4" />Editar caja</button>}
        {!bloqueada && <>{!editandoCierre && <button type="button" disabled={guardando || cargandoFecha} onClick={() => void guardar('borrador')} className="inline-flex h-11 items-center gap-2 rounded-md border border-[#A51F2B] bg-white px-5 text-sm font-black text-[#A51F2B]"><Save className="h-4 w-4" />Guardar caja</button>}<button type="button" disabled={guardando || cargandoFecha} onClick={() => void guardar('cerrada')} className="inline-flex h-11 items-center gap-2 rounded-md bg-[#A51F2B] px-6 text-sm font-black text-white"><CheckCircle2 className="h-4 w-4" />{editandoCierre ? 'Guardar cambios y cerrar caja' : 'Guardar y cerrar caja'}</button></>}
        {bloqueada && <span className="rounded-full bg-emerald-100 px-4 py-2 text-sm font-black text-emerald-800">Cierre bloqueado</span>}
      </div>

      <section className="rounded-xl border border-[#4B2818]/15 bg-white p-4 shadow-sm"><h2 className="font-black text-[#2A1710]">Últimos cierres</h2><p className="mt-1 text-xs font-bold text-[#4B2818]/60">Cuadre = efectivo + tarjetas + panaderos + compras/gastos. Haz clic en una fecha para cargarla.</p><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[880px] text-sm"><thead className="bg-[#FFF3DF]"><tr><th className="px-3 py-2 text-left">Fecha</th><th className="px-3 py-2 text-left">Cajera</th><th className="px-3 py-2 text-right">Vale</th><th className="px-3 py-2 text-right">Cuadre</th><th className="px-3 py-2 text-right">Diferencia</th><th className="px-3 py-2 text-right">Estado</th></tr></thead><tbody>{historial.map((item) => { const montoInvalido=tieneMontoFueraDeRango(item); const cuadreGuardado=montoInvalido?0:totalCuadreGuardado(item); const diferencia=montoInvalido?0:diferenciaGuardada(item); const diferenciaTexto=montoInvalido?'Monto inválido: revisar caja':Math.abs(diferencia) < 0.5 ? 'Cuadrada' : diferencia > 0 ? `Faltan ${dinero(diferencia)}` : `Sobran ${dinero(Math.abs(diferencia))}`; return <tr key={item.id} className="cursor-pointer border-b hover:bg-[#FFF9EF]" onClick={() => { if (!guardando) setFecha(item.fecha); }}><td className="px-3 py-2 font-black">{new Date(`${item.fecha}T12:00:00`).toLocaleDateString('es-CL')}</td><td className="px-3 py-2">{item.cajera_nombre}</td><td className="px-3 py-2 text-right font-black">{montoInvalido?'Revisar':dinero(item.total_ventas)}</td><td className="px-3 py-2 text-right font-black">{montoInvalido?'Revisar':dinero(cuadreGuardado)}</td><td className={`px-3 py-2 text-right font-black ${montoInvalido || Math.abs(diferencia) >= 0.5 ? 'text-red-700' : 'text-emerald-700'}`}>{diferenciaTexto}</td><td className="px-3 py-2 text-right"><span className={`rounded-full px-2 py-1 text-[10px] font-black uppercase ${item.estado === 'cerrada' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{item.estado}</span></td></tr>; })}</tbody></table></div></section>
    </div>
  );
}
