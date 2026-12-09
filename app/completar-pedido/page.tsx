'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { CalendarioRetiro } from '@/components/CalendarioRetiro';

export default function CompletarPedido() {
  const [token, setToken] = useState('');
  const [estado, setEstado] = useState<'cargando' | 'pendiente' | 'completado' | 'error'>('cargando');
  const [numeroPedido, setNumeroPedido] = useState<number | null>(null);
  const [requiereAnticipacion, setRequiereAnticipacion] = useState(false);
  const [fecha, setFecha] = useState<Date>();
  const [cliente, setCliente] = useState('');
  const [hora, setHora] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [avisoNoEnviado, setAvisoNoEnviado] = useState(false);

  useEffect(() => {
    const codigo = window.location.hash.slice(1);
    setToken(codigo);
    let activo = true;
    async function consultar() {
      try {
        const res = await fetch('/api/pedidos/completar-retiro', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accion: 'consultar', token: codigo }),
        });
        const datos = await res.json();
        if (!activo) return;
        if (!res.ok) { setMensaje(datos.error || 'No pudimos abrir el enlace.'); setEstado('error'); return; }
        setNumeroPedido(datos.pedido);
        setRequiereAnticipacion(Boolean(datos.requiereAnticipacion));
        setEstado(datos.estado === 'completado' ? 'completado' : 'pendiente');
      } catch {
        if (activo) { setMensaje('No pudimos consultar el pedido. Revisa tu conexión e inténtalo nuevamente.'); setEstado('error'); }
      }
    }
    void consultar();
    return () => { activo = false; };
  }, []);

  async function guardar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fecha || !hora || !cliente.trim()) { setMensaje('Completa tu nombre, fecha y hora de retiro.'); return; }
    setMensaje('');
    setGuardando(true);
    try {
      const res = await fetch('/api/pedidos/completar-retiro', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'guardar', token, cliente, fecha_retiro: format(fecha, 'yyyy-MM-dd'), hora_retiro: hora }),
      });
      const datos = await res.json();
      if (!res.ok) { setMensaje(datos.error || 'No pudimos guardar los datos.'); return; }
      setNumeroPedido(datos.pedido);
      setAvisoNoEnviado(datos.avisoEnviado === false);
      setEstado('completado');
    } catch {
      setMensaje('No pudimos confirmar la respuesta. Revisa tu conexión y vuelve a abrir el enlace.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main className="min-h-screen bg-maruxa-crema px-4 py-12 text-maruxa-chocolate">
      <div className="mx-auto max-w-2xl rounded-[32px] bg-white p-6 shadow-premium sm:p-10">
        <p className="text-sm font-black uppercase tracking-wide text-maruxa-rojo">Panadería Maruxa</p>
        <h1 className="mt-3 text-3xl font-black">Completa tu pedido{numeroPedido ? ` #${numeroPedido}` : ''}</h1>
        {estado === 'cargando' && <p className="mt-5">Consultando tu pedido…</p>}
        {estado === 'error' && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 font-bold text-red-800">{mensaje}</p>}
        {estado === 'completado' && <div className="mt-5 rounded-xl bg-emerald-50 p-5 font-bold text-emerald-900">
          <p>Recibimos los datos de tu pedido. Revisaremos la disponibilidad y te confirmaremos el retiro.</p>
          {avisoNoEnviado && <p className="mt-2">Guardamos tus datos, pero no pudimos enviar el aviso. Escríbenos por WhatsApp indicando tu número de pedido.</p>}
        </div>}
        {estado === 'pendiente' && <form onSubmit={guardar} className="mt-6 space-y-5">
          <p className="text-sm font-bold text-maruxa-cafe/75">Indícanos tu nombre y cuándo deseas retirar. No necesitas elegir nuevamente los productos.</p>
          <label className="grid gap-2 text-sm font-black">Tu nombre
            <input required maxLength={120} autoComplete="name" value={cliente} onChange={(event) => setCliente(event.target.value)} className="w-full rounded-2xl border px-4 py-3 font-bold" />
          </label>
          <CalendarioRetiro fecha={fecha} setFecha={setFecha} requiereAnticipacion={requiereAnticipacion} />
          <label className="grid gap-2 text-sm font-black">Hora de retiro
            <input required type="time" value={hora} onChange={(event) => setHora(event.target.value)} className="w-full rounded-2xl border px-4 py-3 font-bold" />
          </label>
          {mensaje && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{mensaje}</p>}
          <button disabled={guardando} className="btn-rojo w-full disabled:opacity-50">{guardando ? 'Guardando…' : 'Enviar datos del retiro'}</button>
        </form>}
      </div>
    </main>
  );
}
