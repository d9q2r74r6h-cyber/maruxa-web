'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, RefreshCw } from 'lucide-react';
import { useAdminSession } from '@/components/AdminSession';
import { supabase } from '@/lib/supabase';
import { totalGastosCaja, totalPanaderosCaja, type CierreCajaResumen } from '@/lib/resumen-caja-mensual';
import { centros, crecimiento, desplazarMes, limitesMes, resumirCompras, resumirGastos, ventasDelMes, type Centro, type CompraAnalisis, type ImportacionVenta } from '@/lib/analisis-costos';

type Asignacion = { compra_id: string; centro: Centro };
type AsignacionGasto = { caja_id: string; gasto_id: string; centro: Centro };
type Caja = Omit<CierreCajaResumen, 'compras_gastos'> & { compras_gastos?: Array<{ id?: string; nombre?: string; monto?: number | string | null }> | null };
type Cargas = { ventas: ImportacionVenta[]; compras: CompraAnalisis[]; cajas: Caja[]; asignaciones: Asignacion[]; asignacionesGastos: AsignacionGasto[] };
const vacio: Cargas = { ventas: [], compras: [], cajas: [], asignaciones: [], asignacionesGastos: [] };
const dinero = (valor: number) => `$${Math.round(valor).toLocaleString('es-CL')}`;
const nombreMes = (mes: string) => new Date(`${mes}-01T12:00:00`).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
const hoy = () => { const f = new Date(); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`; };
const fecha = (valor: string) => new Date(`${valor}T12:00:00`).toLocaleDateString('es-CL');

async function todas<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 500) {
    const resultado = await consulta(desde, desde + 499);
    if (resultado.error) throw new Error(resultado.error.message);
    const pagina = resultado.data || [];
    filas.push(...pagina);
    if (pagina.length < 500) return filas;
  }
}

function porcentaje(valor: number | null) {
  if (valor === null) return 'Sin comparación disponible';
  return `${valor > 0 ? '+' : ''}${valor.toLocaleString('es-CL', { maximumFractionDigits: 1 })}% vs. mes anterior`;
}

export default function AnalisisCostosPage() {
  const { perfil, esAdmin, cargando: cargandoSesion } = useAdminSession();
  const [mes, setMes] = useState(hoy);
  const [datos, setDatos] = useState<Cargas>(vacio);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState('');
  const [errorGuardar, setErrorGuardar] = useState('');
  const [buscar, setBuscar] = useState('');
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!perfil?.empresa_id || !esAdmin || !mes) return;
    let vigente = true;
    const empresa = perfil.empresa_id;
    const { inicio, fin } = limitesMes(mes);
    const desdeVentas = limitesMes(desplazarMes(mes, -5)).inicio;
    setCargando(true); setErrores({}); setErrorGuardar('');
    void (async () => {
      const resultados = await Promise.allSettled([
        todas<ImportacionVenta>((a, b) => supabase.from('ventas_fepan_importaciones').select('id,fecha_desde,fecha_hasta,detalle').eq('empresa_id', empresa).lte('fecha_desde', fin).gte('fecha_hasta', desdeVentas).order('fecha_desde').order('id').range(a, b)),
        todas<CompraAnalisis>((a, b) => supabase.from('compras').select('id,fecha,proveedor,numero_factura,total').eq('empresa_id', empresa).gte('fecha', inicio).lte('fecha', fin).order('fecha', { ascending: false }).order('id').range(a, b)),
        todas<Caja>((a, b) => supabase.from('caja_cierres').select('id,fecha,estado,total_ventas,compras_gastos,turnos_panaderos,panaderos_primer_turno,panaderos_segundo_turno').eq('empresa_id', empresa).gte('fecha', inicio).lte('fecha', fin).order('fecha').order('id').range(a, b)),
        todas<Asignacion>((a, b) => supabase.from('analisis_centro_compras').select('compra_id,centro').eq('empresa_id', empresa).order('compra_id').range(a, b)),
        todas<AsignacionGasto>((a, b) => supabase.from('analisis_centro_gastos_caja').select('caja_id,gasto_id,centro').eq('empresa_id', empresa).order('caja_id').order('gasto_id').range(a, b)),
      ]);
      if (!vigente) return;
      const fallos: Record<string, string> = {};
      const claves = ['ventas', 'compras', 'cajas', 'asignaciones', 'asignacionesGastos'];
      resultados.forEach((resultado, indice) => { if (resultado.status === 'rejected') fallos[claves[indice]] = resultado.reason instanceof Error ? resultado.reason.message : 'Error desconocido'; });
      setErrores(fallos);
      setDatos({
        ventas: resultados[0].status === 'fulfilled' ? resultados[0].value : [],
        compras: resultados[1].status === 'fulfilled' ? resultados[1].value : [],
        cajas: resultados[2].status === 'fulfilled' ? resultados[2].value : [],
        asignaciones: resultados[3].status === 'fulfilled' ? resultados[3].value : [],
        asignacionesGastos: resultados[4].status === 'fulfilled' ? resultados[4].value : [],
      });
      setCargando(false);
    })();
    return () => { vigente = false; };
  }, [perfil?.empresa_id, esAdmin, mes, version]);

  const asignaciones = useMemo(() => Object.fromEntries(datos.asignaciones.map(x => [String(x.compra_id), x.centro])) as Record<string, Centro>, [datos.asignaciones]);
  const compras = useMemo(() => resumirCompras(datos.compras, asignaciones), [datos.compras, asignaciones]);
  const ventas = useMemo(() => ventasDelMes(datos.ventas, mes), [datos.ventas, mes]);
  const anterior = useMemo(() => ventasDelMes(datos.ventas, desplazarMes(mes, -1)), [datos.ventas, mes]);
  const meses = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const actual = desplazarMes(mes, i - 5); return { mes: actual, ...ventasDelMes(datos.ventas, actual) };
  }), [datos.ventas, mes]);
  const cajas = datos.cajas.filter(caja => caja.estado === 'cerrada');
  const borradores = datos.cajas.length - cajas.length;
  const panaderos = cajas.reduce((suma, caja) => suma + totalPanaderosCaja(caja), 0);
  const gastos = cajas.reduce((suma, caja) => suma + totalGastosCaja(caja), 0);
  const asignacionesGastos = Object.fromEntries(datos.asignacionesGastos.map(x => [`${x.caja_id}:${x.gasto_id}`, x.centro])) as Record<string, Centro>;
  const lineasGastos = cajas.flatMap(caja => (caja.compras_gastos || []).map(gasto => ({ ...gasto, cajaId: caja.id, fecha: caja.fecha })));
  const resumenGastos = resumirGastos(lineasGastos, asignacionesGastos);
  const totalVentas = ventas.ventas.Pan + ventas.ventas.Cecinas + ventas.ventas.Pastelería;
  const totalAnterior = anterior.ventas.Pan + anterior.ventas.Cecinas + anterior.ventas.Pastelería;
  const comparable = ventas.coberturaCompleta && anterior.coberturaCompleta && mes < hoy();
  const lista = datos.compras.filter(compra => (!soloPendientes || !asignaciones[String(compra.id)]) && `${compra.proveedor || ''} ${compra.numero_factura || ''}`.toLocaleLowerCase('es-CL').includes(buscar.toLocaleLowerCase('es-CL')));

  async function asignar(compraId: string, centro: string) {
    if (!perfil?.empresa_id || !esAdmin || guardando || errores.asignaciones) return;
    setGuardando(compraId); setErrorGuardar('');
    const resultado = centro
      ? await supabase.from('analisis_centro_compras').upsert({ empresa_id: perfil.empresa_id, compra_id: compraId, centro, actualizado_por: perfil.id, actualizado_en: new Date().toISOString() }, { onConflict: 'empresa_id,compra_id' })
      : await supabase.from('analisis_centro_compras').delete().eq('empresa_id', perfil.empresa_id).eq('compra_id', compraId);
    if (resultado.error) setErrorGuardar(`No se pudo guardar la asignación: ${resultado.error.message}`);
    else setDatos(previo => ({ ...previo, asignaciones: [...previo.asignaciones.filter(x => x.compra_id !== compraId), ...(centro ? [{ compra_id: compraId, centro: centro as Centro }] : [])] }));
    setGuardando('');
  }

  async function asignarGasto(cajaId: string, gastoId: string, centro: string) {
    if (!perfil?.empresa_id || !esAdmin || guardando || errores.asignacionesGastos) return;
    setGuardando(`${cajaId}:${gastoId}`); setErrorGuardar('');
    const resultado = centro
      ? await supabase.from('analisis_centro_gastos_caja').upsert({ empresa_id: perfil.empresa_id, caja_id: cajaId, gasto_id: gastoId, centro, actualizado_por: perfil.id, actualizado_en: new Date().toISOString() }, { onConflict: 'empresa_id,caja_id,gasto_id' })
      : await supabase.from('analisis_centro_gastos_caja').delete().eq('empresa_id', perfil.empresa_id).eq('caja_id', cajaId).eq('gasto_id', gastoId);
    if (resultado.error) setErrorGuardar(`No se pudo guardar la asignación: ${resultado.error.message}`);
    else setDatos(previo => ({ ...previo, asignacionesGastos: [...previo.asignacionesGastos.filter(x => x.caja_id !== cajaId || x.gasto_id !== gastoId), ...(centro ? [{ caja_id: cajaId, gasto_id: gastoId, centro: centro as Centro }] : [])] }));
    setGuardando('');
  }

  if (cargandoSesion) return <p>Cargando...</p>;
  if (!esAdmin) return <p role="alert" className="rounded-xl bg-red-50 p-6 font-bold text-red-800">Este análisis está disponible para administradores.</p>;
  return <div className="space-y-5 pb-12 text-[#2A1710]">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-xs font-black uppercase tracking-wider text-[#A51F2B]">Informes</p><h1 className="mt-1 text-3xl font-black">Costos y crecimiento</h1><p className="mt-2 max-w-3xl text-sm font-semibold text-[#725b4e]">Ventas, compras y pagos registrados, organizados por período y centro de costo.</p></div>
      <div className="flex items-end gap-2"><label className="grid gap-1 text-xs font-black">MES<input type="month" value={mes} onChange={e => { if (e.target.value) setMes(e.target.value); }} className="h-11 rounded-lg border border-[#cbb8a4] bg-white px-3 text-sm" /></label><button type="button" onClick={() => setVersion(v => v + 1)} disabled={cargando} className="flex h-11 items-center gap-2 rounded-lg border border-[#4b2818] bg-white px-4 text-sm font-black disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button></div>
    </header>
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><strong>Cómo leer este informe:</strong> las ventas FEPAN abarcan solo Pan, Cecinas y Pastelería. Las facturas son compras del período con IVA; los pagos de Caja se muestran aparte. Una compra puede pagarse desde Caja, por lo que no se suman entre sí. Esto no calcula utilidad ni costo de lo vendido.</div>
    {cargando ? <p className="rounded-xl bg-white p-8 text-center font-bold">Cargando información...</p> : <>
      {Object.entries(errores).map(([origen, error]) => <div key={origen} role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><strong>{origen.startsWith('asignaciones') && /schema cache|does not exist|could not find/i.test(error) ? 'La asignación de centros necesita instalarse en la base de datos.' : `No se pudo cargar ${origen}.`}</strong> {error}</div>)}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Ventas FEPAN · 3 categorías', valor: errores.ventas || ventas.duplicados || !ventas.informes ? '—' : dinero(totalVentas), nota: errores.ventas ? 'Fuente no disponible' : ventas.duplicados ? 'Revisa informes superpuestos' : `${ventas.diasCubiertos} de ${ventas.diasMes} días cubiertos` },
          { label: 'Compras facturadas · con IVA', valor: errores.compras ? '—' : dinero(compras.total), nota: errores.compras ? 'Fuente no disponible' : `${datos.compras.length} documentos` },
          { label: 'Pagos a panaderos en caja', valor: errores.cajas ? '—' : dinero(panaderos), nota: errores.cajas ? 'Fuente no disponible' : `${cajas.length} cajas cerradas` },
          { label: 'Compras y gastos de caja', valor: errores.cajas ? '—' : dinero(gastos), nota: errores.cajas ? 'Fuente no disponible' : `${borradores} borradores excluidos` },
        ].map(item => <article key={item.label} className="rounded-xl border border-[#eadbc9] bg-white p-4 shadow-sm"><p className="text-xs font-black uppercase text-[#806a5d]">{item.label}</p><p className="mt-2 text-2xl font-black">{item.valor}</p><p className="mt-1 text-xs font-bold text-[#806a5d]">{item.nota}</p></article>)}
      </section>
      <section className="rounded-xl border border-[#eadbc9] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">Ventas y crecimiento</h2><p className="mt-1 text-sm text-[#725b4e]">Se compara solo cuando ambos meses tienen cobertura completa. <Link className="font-bold text-[#a51f2b] underline" href="/admin/informes/ventas-fepan">Ir a importaciones FEPAN</Link></p></div><BarChart3 className="h-6 w-6 text-[#a51f2b]" /></div>
        {!errores.ventas && (ventas.cruzaMes || ventas.duplicados) && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mr-1 inline h-4 w-4" />{ventas.duplicados ? 'Hay informes superpuestos; no se suman hasta resolverlos.' : 'Hay un informe que cruza meses y no puede repartirse por fecha automáticamente.'}</p>}
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[570px] text-left text-sm"><thead className="border-b text-xs uppercase text-[#806a5d]"><tr><th className="py-3">Categoría</th><th className="text-right">{nombreMes(mes)}</th><th className="text-right">{nombreMes(desplazarMes(mes, -1))}</th><th className="text-right">Crecimiento</th></tr></thead><tbody>{(['Pan', 'Cecinas', 'Pastelería'] as const).map(grupo => <tr key={grupo} className="border-b border-[#f1e8df]"><th className="py-3">{grupo}</th><td className="text-right">{!errores.ventas && ventas.informes && !ventas.duplicados ? dinero(ventas.ventas[grupo]) : '—'}</td><td className="text-right">{!errores.ventas && anterior.informes && !anterior.duplicados ? dinero(anterior.ventas[grupo]) : '—'}</td><td className="text-right font-bold">{porcentaje(crecimiento(ventas.ventas[grupo], anterior.ventas[grupo], comparable && !errores.ventas))}</td></tr>)}<tr className="font-black"><th className="py-3">Total de estas categorías</th><td className="text-right">{!errores.ventas && ventas.informes && !ventas.duplicados ? dinero(totalVentas) : '—'}</td><td className="text-right">{!errores.ventas && anterior.informes && !anterior.duplicados ? dinero(totalAnterior) : '—'}</td><td className="text-right">{porcentaje(crecimiento(totalVentas, totalAnterior, comparable && !errores.ventas))}</td></tr></tbody></table></div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{meses.map(item => <div key={item.mes} className="rounded-lg bg-[#fff7eb] p-3"><p className="text-xs font-bold capitalize">{nombreMes(item.mes)}</p><p className="mt-1 font-black">{!errores.ventas && item.informes && !item.duplicados ? dinero(Object.values(item.ventas).reduce((a, b) => a + b, 0)) : '—'}</p><p className="mt-1 text-xs text-[#806a5d]">{item.duplicados ? 'Superpuestos' : item.coberturaCompleta ? 'Mes completo' : item.cruzaMes ? 'Informe cruza meses' : `${item.diasCubiertos}/${item.diasMes} días`}</p></div>)}</div>
      </section>
      <section className="rounded-xl border border-[#eadbc9] bg-white p-5 shadow-sm"><h2 className="text-xl font-black">Análisis por centro de costo</h2><p className="mt-1 text-sm text-[#725b4e]">Facturas asignadas por su importe total con IVA. Una factura puede incluir productos de varias áreas: asígnala completa solo cuando corresponda.</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b text-xs uppercase text-[#806a5d]"><tr><th className="py-3">Centro</th><th className="text-right">Ventas FEPAN</th><th className="text-right">Compras asignadas</th><th className="text-right">Gastos de caja</th><th className="text-right">Pagos a panaderos</th></tr></thead><tbody>{centros.map(([id, nombre]) => { const grupo = id === 'panaderia' ? 'Pan' : id === 'cecinas' ? 'Cecinas' : id === 'pasteleria' ? 'Pastelería' : null; return <tr key={id} className="border-b border-[#f1e8df]"><th className="py-3">{nombre}</th><td className="text-right">{grupo && !errores.ventas && ventas.informes && !ventas.duplicados ? dinero(ventas.ventas[grupo]) : '—'}</td><td className="text-right">{!errores.compras && !errores.asignaciones ? dinero(compras.porCentro[id]) : '—'}</td><td className="text-right">{!errores.cajas && !errores.asignacionesGastos ? dinero(resumenGastos.porCentro[id]) : '—'}</td><td className="text-right">{id === 'panaderia' && !errores.cajas ? dinero(panaderos) : '—'}</td></tr>; })}<tr className="font-black"><th className="py-3">Sin asignar</th><td className="text-right">—</td><td className="text-right">{!errores.compras && !errores.asignaciones ? dinero(compras.sinAsignar) : '—'}</td><td className="text-right">{!errores.cajas && !errores.asignacionesGastos ? dinero(resumenGastos.sinAsignar) : '—'}</td><td className="text-right">—</td></tr></tbody></table></div>
        <p className="mt-3 text-xs text-[#806a5d]">Los pagos a panaderos registrados en Caja se muestran en Panadería. Las ventas por categoría no representan necesariamente todas las ventas de cada centro.</p>
      </section>
      <section className="rounded-xl border border-[#eadbc9] bg-white p-5 shadow-sm"><h2 className="text-xl font-black">Asignar gastos de Caja</h2><p className="mt-1 text-sm text-[#725b4e]">Cada pago se clasifica por separado y se conserva en su caja original. Se incluyen solo cajas cerradas.</p>
        {errorGuardar && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{errorGuardar}</p>}
        {errores.cajas ? <p className="mt-4 text-sm">No fue posible cargar los gastos de Caja.</p> : lineasGastos.length === 0 ? <p className="mt-4 text-sm text-[#806a5d]">No hay gastos de cajas cerradas para este mes.</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead className="border-b text-xs uppercase text-[#806a5d]"><tr><th className="py-3">Fecha</th><th>Gasto</th><th className="text-right">Monto</th><th className="pl-4">Centro</th></tr></thead><tbody>{lineasGastos.map((gasto, indice) => <tr key={`${gasto.cajaId}:${gasto.id || indice}`} className="border-b border-[#f1e8df]"><td className="py-3">{fecha(gasto.fecha)}</td><td>{gasto.nombre || 'Sin descripción'}</td><td className="text-right font-bold">{dinero(Number(gasto.monto) || 0)}</td><td className="pl-4">{gasto.id ? <select aria-label={`Centro de gasto ${gasto.nombre || gasto.id}`} disabled={!!errores.asignacionesGastos || !!guardando} value={asignacionesGastos[`${gasto.cajaId}:${gasto.id}`] || ''} onChange={e => void asignarGasto(gasto.cajaId, gasto.id!, e.target.value)} className="my-2 w-full min-w-[160px] rounded-lg border border-[#cbb8a4] bg-white p-2 disabled:opacity-50"><option value="">Sin asignar</option>{centros.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}</select> : <span className="text-xs text-[#806a5d]">Registro antiguo sin identificador</span>}</td></tr>)}</tbody></table></div>}
      </section>
      <section className="rounded-xl border border-[#eadbc9] bg-white p-5 shadow-sm"><div className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-black">Asignar facturas</h2><p className="mt-1 text-sm text-[#725b4e]">{errores.asignaciones ? 'Instala la tabla de asignaciones para comenzar.' : `${compras.pendientes} de ${datos.compras.length} facturas sin asignar.`}</p></div><div className="flex flex-wrap items-center gap-3"><label className="flex gap-2 text-sm font-bold"><input type="checkbox" checked={soloPendientes} onChange={e => setSoloPendientes(e.target.checked)} />Solo pendientes</label><input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Proveedor o folio" aria-label="Buscar proveedor o folio" className="h-10 rounded-lg border border-[#cbb8a4] px-3 text-sm" /></div></div>
        {errorGuardar && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{errorGuardar}</p>}
        {errores.compras ? <p className="mt-4 text-sm">No fue posible cargar las facturas.</p> : lista.length === 0 ? <p className="mt-4 text-sm text-[#806a5d]">No hay facturas para mostrar con estos filtros.</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b text-xs uppercase text-[#806a5d]"><tr><th className="py-3">Fecha</th><th>Proveedor</th><th>Folio</th><th className="text-right">Total con IVA</th><th className="pl-4">Centro</th></tr></thead><tbody>{lista.map(compra => <tr key={String(compra.id)} className="border-b border-[#f1e8df]"><td className="py-3">{fecha(compra.fecha)}</td><td>{compra.proveedor || 'Sin proveedor'}</td><td>{compra.numero_factura || '—'}</td><td className="text-right font-bold">{dinero(Number(compra.total) || 0)}</td><td className="pl-4"><select aria-label={`Centro de factura ${compra.numero_factura || compra.id}`} disabled={!!errores.asignaciones || !!guardando} value={asignaciones[String(compra.id)] || ''} onChange={e => void asignar(String(compra.id), e.target.value)} className="my-2 w-full min-w-[160px] rounded-lg border border-[#cbb8a4] bg-white p-2 disabled:opacity-50"><option value="">Sin asignar</option>{centros.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}</select></td></tr>)}</tbody></table></div>}
      </section>
    </>}
  </div>;
}
