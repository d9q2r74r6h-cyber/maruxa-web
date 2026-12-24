'use client';

import { useEffect, useRef, useState } from 'react';
import { BellRing, Printer } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { obtenerEmpresaActual } from '@/lib/empresa';
import { describirRetiro, retiroCoincideConRecepcion } from '@/lib/retiro-pedidos';
import { esPedidoRetiro2447 } from '@/lib/canal-retiro';
import { nombreProducto2447 } from '@/lib/presentacion-pedido-2447';
import { resumirAvisosPedido, type EventoAvisoPedido } from '@/lib/estado-avisos-pedido';


type Pedido = {
  id: number;
  cliente: string;
  telefono: string;
  total: number;
  fecha_retiro: string | null;
  hora_retiro: string | null;
  observaciones: string | null;
  estado: string;
  origen?: string | null;
  datos_retiro_pendientes?: boolean;
  whatsapp_payload?: unknown;
  whatsapp_message_id?: string | null;
  productos: {
    nombre: string;
    cantidad: number;
    precio: number;
    imagen?: string | null;
    tamano?: string;
    codigo?: string | null;
  }[];
  created_at?: string;
};

export default function AdminPedidosPage() {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [avisosPorPedido, setAvisosPorPedido] = useState<Record<number, EventoAvisoPedido[]>>({});
  const [loading, setLoading] = useState(true);

  const [filtroEstado, setFiltroEstado] = useState('todos');
  const [guardandoRetiro, setGuardandoRetiro] = useState<number | null>(null);
  const [enviandoMensaje, setEnviandoMensaje] = useState<string | null>(null);
  const [reenviandoAviso, setReenviandoAviso] = useState<number | null>(null);
  const [generandoEnlace, setGenerandoEnlace] = useState<number | null>(null);
  const [enlacesRetiro, setEnlacesRetiro] = useState<Record<number, string>>({});
  const retirosGuardados = useRef<Record<number, { cliente: string; fecha: string; hora: string }>>({});

  async function generarEnlaceRetiro(pedido: Pedido) {
    const { data: sesion } = await supabase.auth.getSession();
    if (!sesion.session) { alert('Tu sesión expiró. Vuelve a iniciar sesión.'); return; }
    setGenerandoEnlace(pedido.id);
    try {
      const res = await fetch('/api/admin/pedidos/enlace-retiro', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sesion.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pedidoId: pedido.id }),
      });
      const datos = await res.json();
      if (!res.ok) { alert(datos.error || 'No se pudo generar el enlace.'); return; }
      setEnlacesRetiro((actuales) => ({ ...actuales, [pedido.id]: datos.enlace }));
      setPedidos((actuales) => actuales.map((actual) => actual.id === pedido.id
        ? { ...actual, datos_retiro_pendientes: true }
        : actual));
    } catch {
      alert('No se pudo generar el enlace. Revisa tu conexión.');
    } finally {
      setGenerandoEnlace(null);
    }
  }

  async function reenviarAvisoPasteleria(pedido: Pedido) {
    if (!window.confirm(`Se reenviará el pedido #${pedido.id} por WhatsApp a todos los trabajadores seleccionados. ¿Continuar?`)) return;
    const { data: sesion } = await supabase.auth.getSession();
    if (!sesion.session) {
      alert('Tu sesión expiró. Vuelve a iniciar sesión.');
      return;
    }
    setReenviandoAviso(pedido.id);
    const respuesta = await fetch('/api/admin/pedidos/reenviar-aviso-pasteleria', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sesion.session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pedidoId: pedido.id }),
    });
    const resultado = await respuesta.json().catch(() => ({}));
    setReenviandoAviso(null);
    if (!respuesta.ok || resultado.errores?.length) {
      alert(resultado.error || `Enviados: ${resultado.enviados || 0}. Errores: ${(resultado.errores || []).join(' | ')}`);
      return;
    }
    alert(`Pedido reenviado a ${resultado.enviados || 0} trabajadores.`);
  }

  function imprimirPedido(pedido: Pedido) {
    const ventana = window.open('', '_blank', 'width=760,height=900');
    if (!ventana) {
      alert('El navegador bloqueó la ventana de impresión. Permite ventanas emergentes para Maruxa.');
      return;
    }

    const escapar = (valor: unknown) =>
      String(valor ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    const productos = (pedido.productos || [])
      .map(
        (producto) =>
          `<tr><td>${escapar(producto.cantidad)}</td><td>${escapar(esPedidoRetiro2447(pedido) || pedido.origen === 'web' ? nombreProducto2447(producto) : producto.nombre)}</td><td>$${Number(producto.precio || 0).toLocaleString('es-CL')}</td></tr>`
      )
      .join('');

    ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pedido ${pedido.id}</title><style>@page{size:80mm auto;margin:5mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111;margin:0;font-size:12px}h1{font-size:20px;margin:0 0 4px}.encabezado{border-bottom:2px dashed #111;padding-bottom:8px;margin-bottom:10px}.dato{margin:3px 0}.numero{font-size:17px;font-weight:800}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{text-align:left;border-bottom:1px solid #aaa;padding:6px 3px}th:first-child,td:first-child{width:32px;text-align:center}.total{border-top:2px solid #111;padding-top:8px;text-align:right;font-size:17px;font-weight:800}.observaciones{margin-top:12px;border:2px solid #111;padding:8px;font-weight:700;white-space:pre-wrap}.pie{margin-top:18px;text-align:center;font-size:10px}</style></head><body><div class="encabezado"><h1>Panadería Maruxa</h1><div class="numero">COMANDA #${escapar(pedido.id)}</div><div class="dato">Cliente: ${escapar(pedido.datos_retiro_pendientes ? 'Por confirmar' : pedido.cliente)}</div><div class="dato">Teléfono: ${escapar(pedido.telefono)}</div><div class="dato">Retiro: ${escapar(pedido.datos_retiro_pendientes ? 'Fecha y hora por confirmar' : describirRetiro(pedido.fecha_retiro, pedido.hora_retiro))}</div></div><table><thead><tr><th>Cant.</th><th>Producto</th><th>Precio</th></tr></thead><tbody>${productos}</tbody></table><div class="total">TOTAL $${Number(pedido.total || 0).toLocaleString('es-CL')}</div>${pedido.observaciones ? `<div class="observaciones">OBSERVACIONES<br>${escapar(pedido.observaciones)}</div>` : ''}<div class="pie">Pedido recibido por ${escapar(pedido.origen || 'Maruxa')}<br>${new Date().toLocaleString('es-CL')}</div><script>window.onload=()=>window.print()<\/script></body></html>`);
    ventana.document.close();
  }
  async function cambiarEstado(id: number, estado: string) {
    const empresa = await obtenerEmpresaActual();
  
    if (!empresa) {
      alert('No se pudo identificar la empresa.');
      return;
    }
  
    const { error } = await supabase
      .from('pedidos')
      .update({ estado })
      .eq('id', id)
      .eq('empresa_id', empresa.id);
  
    if (error) {
      alert(error.message);
      return;
    }
  
    cargarPedidos();
  }

  async function actualizarRetiro(pedido: Pedido) {
    const empresa = await obtenerEmpresaActual();

    if (!empresa) {
      alert('No se pudo identificar la empresa.');
      return;
    }

    if (!pedido.cliente.trim()) {
      alert('Ingresa el nombre del cliente.');
      return;
    }

    setGuardandoRetiro(pedido.id);

    const { error } = await supabase
      .from('pedidos')
      .update({
        cliente: pedido.cliente.trim(),
        fecha_retiro: pedido.fecha_retiro || null,
        hora_retiro: pedido.hora_retiro || null,
        ...(pedido.datos_retiro_pendientes && pedido.fecha_retiro && pedido.hora_retiro
          ? { datos_retiro_pendientes: false }
          : {}),
      })
      .eq('id', pedido.id)
      .eq('empresa_id', empresa.id);

    setGuardandoRetiro(null);

    if (error) {
      alert(error.message);
      return;
    }

    cargarPedidos();
  }

  function actualizarPedidoLocal(
    id: number,
    campo: 'cliente' | 'fecha_retiro' | 'hora_retiro',
    valor: string
  ) {
    setPedidos((actuales) =>
      actuales.map((pedido) =>
        pedido.id === id ? { ...pedido, [campo]: valor } : pedido
      )
    );
  }

  async function enviarMensajePedido(
    pedido: Pedido,
    tipo: 'confirmacion' | 'listo'
  ) {
    if (tipo === 'confirmacion' && pedido.datos_retiro_pendientes) {
      alert('El nombre y el retiro están pendientes. Guarda los datos confirmados antes de enviar la confirmación.');
      return;
    }
    if (tipo === 'confirmacion' && (!pedido.fecha_retiro || !pedido.hora_retiro)) {
      alert('Ingresa y guarda la fecha y hora de retiro antes de confirmar con el cliente.');
      return;
    }
    const guardado = retirosGuardados.current[pedido.id];
    if (tipo === 'confirmacion' && (!guardado || guardado.cliente !== pedido.cliente || guardado.fecha !== (pedido.fecha_retiro || '') || guardado.hora !== (pedido.hora_retiro || ''))) {
      alert('Guarda los cambios del cliente y del retiro antes de confirmar.');
      return;
    }
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      alert('Tu sesión expiró. Vuelve a iniciar sesión.');
      return;
    }

    const mensaje =
      tipo === 'confirmacion'
        ? `Hola ${pedido.cliente}, confirmamos tu pedido #${pedido.id} en Panadería Maruxa. Retiro: ${pedido.fecha_retiro} a las ${pedido.hora_retiro}. Total: $${pedido.total.toLocaleString('es-CL')}. Gracias por preferirnos.`
        : `Hola ${pedido.cliente}, tu pedido #${pedido.id} de Panadería Maruxa ya está listo para retiro. Te esperamos.`;

    setEnviandoMensaje(`${pedido.id}-${tipo}`);

    const respuesta = await fetch('/api/whatsapp/enviar-mensaje', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        telefono: pedido.telefono,
        mensaje,
      }),
    });

    setEnviandoMensaje(null);

    if (!respuesta.ok) {
      const data = await respuesta.json().catch(() => ({}));
      alert(data.error || 'No se pudo enviar el mensaje.');
      return;
    }

    if (tipo === 'confirmacion') {
      await cambiarEstado(pedido.id, 'confirmado');
    }

    if (tipo === 'listo') {
      await cambiarEstado(pedido.id, 'listo');
    }
  }

  async function cargarPedidos() {
    setLoading(true);
  
    const empresa = await obtenerEmpresaActual();
  
    if (!empresa) {
      alert('No se pudo identificar la empresa.');
      setLoading(false);
      return;
    }
  
    const { data, error } = await supabase
      .from('pedidos')
      .select('*')
      .eq('empresa_id', empresa.id)
      .order('created_at', {
        ascending: false,
      });
  
    if (error) {
      alert(error.message);
      setLoading(false);
      return;
    }
  
    const pedidosCargados = (data as Pedido[]) || [];
    retirosGuardados.current = Object.fromEntries(pedidosCargados.map((pedido) => [pedido.id, {
      cliente: pedido.cliente || '', fecha: pedido.fecha_retiro || '', hora: pedido.hora_retiro || '',
    }]));
    setPedidos(pedidosCargados);
    setLoading(false);
    const { data: eventos, error: errorEventos } = await supabase.from('whatsapp_eventos')
      .select('id,pedido_id,estado,created_at,payload')
      .eq('empresa_id', empresa.id).eq('tipo', 'aviso_administrador')
      .order('created_at', { ascending: false }).limit(500);
    if (errorEventos) { setAvisosPorPedido({}); return; }
    const agrupados: Record<number, EventoAvisoPedido[]> = {};
    for (const evento of (eventos || []) as EventoAvisoPedido[]) {
      const id = Number(evento.pedido_id || evento.payload?.pedido_id);
      if (Number.isSafeInteger(id) && id > 0) (agrupados[id] ||= []).push(evento);
    }
    setAvisosPorPedido(agrupados);
  }

  useEffect(() => {
    cargarPedidos();
  }, []);

  

  const ventasTotales = pedidos.reduce(
    (acc, pedido) => acc + pedido.total,
    0
  );
  
  const pendientes = pedidos.filter(
    (p) => p.estado === 'pendiente'
  ).length;
  
  const listos = pedidos.filter(
    (p) => p.estado === 'listo'
  ).length;
  
  const entregados = pedidos.filter(
    (p) => p.estado === 'entregado'
  ).length;
  
  const hoy = new Date().toISOString().slice(0, 10);
  
  const ventasHoy = pedidos
    .filter((p) => p.created_at?.slice(0, 10) === hoy)
    .reduce((acc, pedido) => acc + pedido.total, 0);
  
  const mesActual = new Date().toISOString().slice(0, 7);
  
  const ventasMes = pedidos
    .filter((p) => p.created_at?.slice(0, 7) === mesActual)
    .reduce((acc, pedido) => acc + pedido.total, 0);
  
  const ticketPromedio =
    pedidos.length > 0
      ? ventasTotales / pedidos.length
      : 0;

      const pedidosFiltrados =
      filtroEstado === 'todos'
        ? pedidos
        : pedidos.filter(
            (pedido) =>
              pedido.estado === filtroEstado
          );   

  return (
    <main className="min-h-screen bg-maruxa-crema px-5 py-12">
      <div className="mx-auto max-w-6xl">
        <div className="mb-10">
          <p className="font-black uppercase tracking-[.24em] text-maruxa-rojo">
            Administración
          </p>

          <h1 className="mt-3 text-5xl font-black text-maruxa-chocolate">
            Pedidos Maruxa
          </h1>

          <p className="mt-3 font-bold text-maruxa-cafe/70">
            {pedidos.length} pedidos registrados
          </p>

          <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[28px] bg-white p-6 shadow-premium">
                <p className="text-xs font-black uppercase tracking-widest text-maruxa-cafe/60">
                Ventas Totales
                </p>

                <p className="mt-2 text-3xl font-black text-maruxa-vino">
                ${ventasTotales.toLocaleString('es-CL')}
                </p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-premium">
                <p className="text-xs font-black uppercase tracking-widest text-maruxa-cafe/60">
                Pedidos
                </p>

                <p className="mt-2 text-3xl font-black text-maruxa-chocolate">
                {pedidos.length}
                </p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-premium">
                <p className="text-xs font-black uppercase tracking-widest text-yellow-700">
                Pendientes
                </p>

                <p className="mt-2 text-3xl font-black text-yellow-700">
                {pendientes}
                </p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-premium">
                <p className="text-xs font-black uppercase tracking-widest text-green-700">
                Entregados
                </p>

                <p className="mt-2 text-3xl font-black text-green-700">
                {entregados}
                </p>
            </div>
            </div>

          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className="mt-5 rounded-2xl border border-maruxa-rojo/10 bg-white px-5 py-3 font-black text-maruxa-chocolate"
            >
            <option value="todos">Todos los pedidos</option>
            <option value="pendiente">Pendientes</option>
            <option value="confirmado">Confirmados</option>
            <option value="listo">Listos para retiro</option>
            <option value="entregado">Entregados</option>
            </select>
        </div>

        {loading && (
          <div className="rounded-[28px] bg-white p-6 font-black shadow-premium">
            Cargando pedidos...
          </div>
        )}

        <div className="grid gap-5">
        {pedidosFiltrados.map((pedido) => (
            <article
              key={pedido.id}
              className="rounded-[34px] bg-white p-6 shadow-premium"
            >
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div>
                <div className="flex items-center gap-3">
                        <p className="text-xs font-black uppercase tracking-widest text-maruxa-rojo">
                            Pedido #{pedido.id}
                        </p>

                        <span 
                            className={`rounded-full px-3 py-1 text-xs font-black ${
                                pedido.estado === 'pendiente'
                                ? 'bg-yellow-100 text-yellow-800'
                                : pedido.estado === 'confirmado'
                                ? 'bg-blue-100 text-blue-800'
                                : pedido.estado === 'listo'
                                ? 'bg-green-100 text-green-800'
                                : 'bg-gray-100 text-gray-800'
                            }`}
                        >
                            {pedido.estado}
                          </span>
                          {pedido.origen === 'whatsapp_carrito' && (
                            <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-black text-green-800">
                              WhatsApp
                            </span>
                          )}
                        </div>

                  <label className="mt-3 grid gap-1 text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">
                    Nombre del cliente
                    <input
                      value={pedido.cliente || ''}
                      onChange={(event) => actualizarPedidoLocal(pedido.id, 'cliente', event.target.value)}
                      maxLength={120}
                      className="rounded-xl border border-maruxa-rojo/10 bg-white px-3 py-2 text-base font-black normal-case text-maruxa-chocolate"
                    />
                  </label>

                  <div className="mt-4 space-y-2 text-sm font-bold text-maruxa-cafe/80">
                    <p>
                      Teléfono: {pedido.telefono}
                    </p>

                    <div className="grid gap-3 rounded-2xl bg-maruxa-crema/70 p-3 sm:grid-cols-[1fr_1fr_auto]">
                      <label className="grid gap-1">
                        <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">
                          Fecha retiro
                        </span>
                        <input
                          type="date"
                          value={pedido.fecha_retiro || ''}
                          onChange={(e) =>
                            actualizarPedidoLocal(
                              pedido.id,
                              'fecha_retiro',
                              e.target.value
                            )
                          }
                          className="rounded-xl border border-maruxa-rojo/10 bg-white px-3 py-2 font-black"
                        />
                      </label>

                      <label className="grid gap-1">
                        <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">
                          Hora retiro
                        </span>
                        <input
                          type="time"
                          value={pedido.hora_retiro || ''}
                          onChange={(e) =>
                            actualizarPedidoLocal(
                              pedido.id,
                              'hora_retiro',
                              e.target.value
                            )
                          }
                          className="rounded-xl border border-maruxa-rojo/10 bg-white px-3 py-2 font-black"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => actualizarRetiro(pedido)}
                        disabled={guardandoRetiro === pedido.id}
                        className="self-end rounded-xl bg-maruxa-chocolate px-4 py-2 text-sm font-black text-white disabled:opacity-50"
                      >
                        {guardandoRetiro === pedido.id ? 'Guardando...' : 'Guardar datos'}
                      </button>
                    </div>

                    {(!pedido.fecha_retiro || !pedido.hora_retiro) && (
                      <p className="text-amber-800">Retiro pendiente de confirmar con el cliente.</p>
                    )}
                    {pedido.datos_retiro_pendientes && (
                      <p className="text-amber-800">El nombre y el retiro están pendientes de completar por el cliente.</p>
                    )}
                    {esPedidoRetiro2447(pedido) && retiroCoincideConRecepcion(pedido) && (
                      <p className="text-amber-800">La fecha y hora coinciden con la recepción del pedido. Comprueba el retiro con el cliente.</p>
                    )}

                    {pedido.observaciones && (
                      <p>
                        Observaciones:{' '}
                        {pedido.observaciones}
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-[28px] bg-maruxa-crema p-6 min-w-[260px]">
  <p className="text-xs font-black uppercase tracking-widest text-maruxa-cafe/60">
    Total
  </p>

  <p className="mt-2 text-4xl font-black text-maruxa-vino">
    $
    {pedido.total.toLocaleString('es-CL')}
  </p>

  <select
  value={pedido.estado || 'pendiente'}
  onChange={(e) =>
    cambiarEstado(
      pedido.id,
      e.target.value
    )
  }
  className="mt-5 w-full rounded-2xl border border-maruxa-rojo/10 bg-white px-4 py-3 font-black"
>
  <option value="pendiente">
    Pendiente
  </option>

  <option value="confirmado">
    Confirmado
  </option>

  <option value="listo">
    Listo para retiro
  </option>

  <option value="entregado">
    Entregado
  </option>
</select>

  <a
    href={`https://wa.me/${pedido.telefono.replace(
      /\D/g,
      ''
    )}?text=${encodeURIComponent(
      `Hola ${pedido.cliente}, te contactamos desde Panadería Maruxa respecto a tu pedido #${pedido.id}.`
    )}`}
    target="_blank"
    rel="noreferrer"
    className="mt-3 block w-full rounded-2xl bg-green-600 px-4 py-3 text-center font-black text-white transition hover:opacity-90"
  >
    WhatsApp Cliente
  </a>

  {pedido.origen === 'whatsapp_carrito' && esPedidoRetiro2447(pedido) && !['entregado', 'cancelado', 'anulado'].includes(pedido.estado) && (
    <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
      <p className="text-xs font-bold text-amber-900">Solicita el nombre y retiro al cliente. Al generar otro enlace, el anterior deja de funcionar y los datos actuales quedan pendientes de confirmar.</p>
      <button type="button" onClick={() => void generarEnlaceRetiro(pedido)} disabled={generandoEnlace === pedido.id} className="mt-2 w-full rounded-xl border border-amber-500 bg-white px-3 py-2 text-sm font-black text-amber-900 disabled:opacity-50">
        {generandoEnlace === pedido.id ? 'Generando…' : 'Generar enlace de datos'}
      </button>
      {enlacesRetiro[pedido.id] && <div className="mt-2 grid gap-2">
        <input aria-label="Enlace para completar el pedido" readOnly value={enlacesRetiro[pedido.id]} className="w-full rounded-lg border bg-white p-2 text-xs" />
        <a href={`https://wa.me/${pedido.telefono.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola, completa tu nombre y fecha de retiro para el pedido #${pedido.id}: ${enlacesRetiro[pedido.id]}`)}`} target="_blank" rel="noreferrer" className="rounded-xl bg-green-700 px-3 py-2 text-center text-sm font-black text-white">Abrir WhatsApp con el enlace</a>
      </div>}
    </div>
  )}

  <button
    type="button"
    onClick={() => imprimirPedido(pedido)}
    className="mt-3 w-full rounded-2xl bg-[#A51F2B] px-4 py-3 text-center font-black text-white transition hover:bg-[#74151F]"
  >
    Imprimir para pastelería
  </button>

  <button
    type="button"
    onClick={() => enviarMensajePedido(pedido, 'confirmacion')}
    disabled={enviandoMensaje === `${pedido.id}-confirmacion`}
    className="mt-3 w-full rounded-2xl bg-blue-600 px-4 py-3 text-center font-black text-white transition hover:opacity-90 disabled:opacity-50"
  >
    {enviandoMensaje === `${pedido.id}-confirmacion`
      ? 'Enviando...'
      : 'Confirmar retiro'}
  </button>

  <button
    type="button"
    onClick={() => enviarMensajePedido(pedido, 'listo')}
    disabled={enviandoMensaje === `${pedido.id}-listo`}
    className="mt-3 w-full rounded-2xl bg-emerald-700 px-4 py-3 text-center font-black text-white transition hover:opacity-90 disabled:opacity-50"
  >
    {enviandoMensaje === `${pedido.id}-listo`
      ? 'Enviando...'
      : 'Avisar listo'}
  </button>

  <button
    type="button"
    onClick={() => reenviarAvisoPasteleria(pedido)}
    disabled={reenviandoAviso === pedido.id}
    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#A51F2B] px-4 py-3 font-black text-white transition hover:bg-[#74151F] disabled:opacity-50"
  >
    <BellRing className="h-4 w-4" />
    {reenviandoAviso === pedido.id ? 'Reenviando...' : 'Reenviar a pastelería'}
  </button>
  {(pedido.origen === 'web' || esPedidoRetiro2447(pedido)) && (() => {
    const resumen = resumirAvisosPedido(avisosPorPedido[pedido.id] || []);
    if (!resumen.total) return null;
    return <p className={`mt-2 text-xs font-bold ${resumen.fallidos ? 'text-red-700' : 'text-[#4B2818]/70'}`}>Avisos a trabajadores: {resumen.entregados} con entrega confirmada · {resumen.pendientes} sin confirmación · {resumen.fallidos} fallidos{resumen.manuales ? ` · ${resumen.manuales} por reenvío manual` : ''}.</p>;
  })()}
</div>
              </div>

              <div className="mt-8 rounded-[28px] bg-maruxa-crema p-5">
                <p className="text-xs font-black uppercase tracking-widest text-maruxa-rojo">
                  Productos
                </p>

                <div className="mt-4 space-y-3">
                  {pedido.productos?.map(
                    (producto, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between rounded-[20px] bg-white px-4 py-4"
                      >
                        <div className="flex items-center gap-4">
                        {producto.imagen && (
                            <img
                            src={producto.imagen}
                            alt={producto.nombre}
                            className="h-16 w-16 rounded-2xl object-cover"
                            />
                        )}

                        <div>
                            <p className="font-black text-maruxa-chocolate">
                            {esPedidoRetiro2447(pedido) || pedido.origen === 'web' ? nombreProducto2447(producto) : producto.nombre}
                            </p>

                            {producto.tamano && pedido.origen !== 'web' && !esPedidoRetiro2447(pedido) && (
                            <p className="text-sm font-bold text-maruxa-cafe/70">
                                {producto.tamano}
                            </p>
                            )}

                            <p className="text-sm font-bold text-maruxa-cafe/70">
                            Cantidad: {producto.cantidad}
                            </p>
                        </div>
                        </div>

                        <p className="font-black text-maruxa-vino">
                          $
                          {(
                            producto.precio *
                            producto.cantidad
                          ).toLocaleString(
                            'es-CL'
                          )}
                        </p>
                      </div>
                    )
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}
