'use client';

import { useEffect, useRef, useState } from 'react';
import { Link2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';

const META_APP_ID = '883388000861812';
const CONFIG_ID = '1436054218497998';

type EmbeddedSignupData = {
  waba_id?: string;
  phone_number_id?: string;
};

type EmbeddedSignupEvent = {
  type?: string;
  event?: 'FINISH' | 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' | 'CANCEL' | 'ERROR';
  data?: EmbeddedSignupData & {
    error_message?: string;
    current_step?: string;
  };
};

declare global {
  interface Window {
    FB?: {
      init: (opciones: Record<string, unknown>) => void;
      login: (
        callback: (respuesta: { authResponse?: { code?: string } }) => void,
        opciones: Record<string, unknown>
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

export default function WhatsappCoexistencia() {
  const [sdkListo, setSdkListo] = useState(false);
  const [conectando, setConectando] = useState(false);
  const [acceso, setAcceso] = useState<'cargando' | 'permitido' | 'denegado'>('cargando');
  const [resultado, setResultado] = useState<{
    phoneNumberId?: string | null;
    telefono?: string | null;
  } | null>(null);
  const [errorMeta, setErrorMeta] = useState<string | null>(null);
  const datosSignupRef = useRef<EmbeddedSignupData>({});
  const errorMetaRef = useRef<string | null>(null);

  useEffect(() => {
    let activo = true;
    async function consultarConexion() {
      const { data: sesion } = await supabase.auth.getSession();
      if (!sesion.session) {
        if (activo) setAcceso('denegado');
        return;
      }
      try {
        const respuesta = await fetch('/api/whatsapp/coexistencia', {
          headers: { Authorization: `Bearer ${sesion.session.access_token}` },
          cache: 'no-store',
        });
        const datos = await respuesta.json().catch(() => ({}));
        if (!respuesta.ok) throw new Error(datos.error || 'No se pudo consultar la conexión.');
        if (!activo) return;
        setAcceso('permitido');
      } catch (error) {
        if (activo) {
          setAcceso('denegado');
          setErrorMeta(error instanceof Error ? error.message : 'No se pudo comprobar el acceso.');
        }
      }
    }
    void consultarConexion();
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    function recibirMensaje(evento: MessageEvent) {
      if (!['https://www.facebook.com', 'https://web.facebook.com'].includes(evento.origin)) {
        return;
      }

      let datos: EmbeddedSignupEvent | string = evento.data;
      if (typeof datos === 'string') {
        try {
          datos = JSON.parse(datos);
        } catch {
          return;
        }
      }

      if (typeof datos === 'string' || datos?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (datos?.event === 'FINISH' || datos?.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
        datosSignupRef.current = datos.data || {};
      }
      if (datos?.event === 'ERROR') {
        const mensaje = datos?.data?.error_message || 'Meta no completo la conexion.';
        errorMetaRef.current = mensaje;
        setErrorMeta(mensaje);
        toast.error(mensaje);
      }
      if (datos?.event === 'CANCEL') {
        const paso = datos?.data?.current_step;
        const mensaje = paso
          ? `La conexion se cerro en el paso: ${paso}.`
          : 'La conexion con Meta fue cancelada.';
        errorMetaRef.current = mensaje;
        setErrorMeta(mensaje);
      }
    }

    window.addEventListener('message', recibirMensaje);
    window.fbAsyncInit = () => {
      window.FB?.init({
        appId: META_APP_ID,
        autoLogAppEvents: true,
        xfbml: true,
        version: 'v23.0',
      });
      setSdkListo(true);
    };

    if (window.FB) {
      window.fbAsyncInit();
    } else if (!document.getElementById('facebook-jssdk')) {
      const script = document.createElement('script');
      script.id = 'facebook-jssdk';
      script.async = true;
      script.defer = true;
      script.crossOrigin = 'anonymous';
      script.src = 'https://connect.facebook.net/es_LA/sdk.js';
      script.onerror = () => setErrorMeta('No se pudo cargar Meta. Revisa la conexión y vuelve a abrir esta sección.');
      document.body.appendChild(script);
    }

    return () => window.removeEventListener('message', recibirMensaje);
  }, []);

  async function intercambiarCodigo(code: string) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error('Tu sesion expiro. Vuelve a iniciar sesion.');

    const respuesta = await fetch('/api/whatsapp/coexistencia', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code,
        wabaId: datosSignupRef.current.waba_id,
        phoneNumberId: datosSignupRef.current.phone_number_id,
      }),
    });
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new Error(datos.error || 'No se pudo completar la conexion.');

    setResultado(datos);
    toast.success('Autorización recibida. Revisa los pasos pendientes antes de usar el canal.');
  }

  function conectar() {
    if (!window.FB || !sdkListo) {
      toast.error('Meta todavia se esta cargando. Intenta nuevamente.');
      return;
    }

    datosSignupRef.current = {};
    errorMetaRef.current = null;
    setErrorMeta(null);
    setConectando(true);
    window.FB.login(
      (respuesta) => {
        const code = respuesta.authResponse?.code;
        if (!code) {
          setConectando(false);
          if (!errorMetaRef.current) {
            const mensaje = 'La autorizacion fue cancelada o no entrego un codigo.';
            setErrorMeta(mensaje);
            toast.error(mensaje);
          }
          return;
        }

        const esperarDatos = async () => {
          for (let intento = 0; intento < 20 && !datosSignupRef.current.waba_id; intento++) {
            await new Promise((resolve) => window.setTimeout(resolve, 200));
          }
          if (!datosSignupRef.current.waba_id) {
            throw new Error('Meta no entregó la cuenta de WhatsApp. Revisa el estado de la conexión antes de volver a intentarlo.');
          }
          await intercambiarCodigo(code);
        };
        esperarDatos()
          .catch((error) => {
            setErrorMeta(error.message);
            toast.error(error.message);
          })
          .finally(() => setConectando(false));
      },
      {
        config_id: CONFIG_ID,
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          setup: {},
          version: 'v4',
          featureType: 'whatsapp_business_app_onboarding',
          sessionInfoVersion: '3',
        },
      }
    );
  }

  return (
    <div className="rounded-2xl border border-maruxa-rojo/15 bg-white p-4 shadow-premium">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-black text-maruxa-chocolate">Automatizar WhatsApp 5041</p>
          <p className="mt-1 text-xs font-bold text-maruxa-cafe/65">
            Inicia la conexión en Meta para obtener el QR y seguir usando WhatsApp Business en el teléfono.
          </p>
        </div>
        {acceso === 'cargando' ? (
          <span className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-slate-100 px-4 text-xs font-black text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" />
            Comprobando acceso…
          </span>
        ) : acceso === 'denegado' ? (
          <span className="text-xs font-bold text-amber-800">No se pudo verificar el acceso de administrador.</span>
        ) : (
          <button
            type="button"
            onClick={conectar}
            disabled={!sdkListo || conectando}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#A51F2B] px-4 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {conectando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            {conectando ? 'Abriendo Meta...' : 'Obtener QR para 5041'}
          </button>
        )}
      </div>
      {resultado && (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
          Meta recibió la autorización para {resultado.telefono || 'el número'}. La conexión y la configuración del canal aún deben verificarse antes de enviar mensajes.
        </p>
      )}
      {errorMeta && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
          <p>Meta informo: {errorMeta}</p>
          {/(already in use|ya est[aá] en uso)/i.test(errorMeta) && (
            <p className="mt-1">
              Elige la opcion para conectar la aplicacion WhatsApp Business existente y confirma
              desde el telefono. No elimines la cuenta ni desinstales WhatsApp Business.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
