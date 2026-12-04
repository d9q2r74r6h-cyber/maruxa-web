'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { obtenerEmpresaActual } from '@/lib/empresa';
import { formatearTelefonoChile } from '@/lib/telefonos';
import { configuracionPorGrupo, configuracionProductosPredeterminada, type ConfiguracionProducto } from '@/lib/configuracion-productos';
import {
  diagnosticarDatosProductos,
  type DiagnosticoDatosProductos,
} from '@/lib/calidad-datos-productos';

type EmpresaConfig = {
  id: string;
  nombre_fantasia: string;
  razon_social: string;
  rut: string;
  telefono: string | null;
  horario_atencion?: string | null;
  email: string | null;
  whatsapp: string | null;
  logo_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  iva_porcentaje: number;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  tiene_panaderia: boolean;
  tiene_pasteleria: boolean;
  tiene_reparto: boolean;
  tiene_meson: boolean;
  rinde_ideal: number;
  rinde_aceptable: number;
  licitaciones_palabras_clave: string[] | null;
};

type Turno = {
  id: string;
  nombre: string;
  orden: number;
  hora_inicio: string | null;
  hora_fin: string | null;
  activo: boolean;
};

type ImpuestoAdicional = {
  id: string;
  nombre: string;
  descripcion: string | null;
  porcentaje: number;
  activo: boolean;
};

type CuentaBancaria = {
  id: string;
  banco: string;
  tipo_cuenta: string;
  numero_cuenta: string;
  titular: string;
  rut_titular: string | null;
  email_notificacion: string | null;
  alias: string | null;
  es_principal: boolean;
  activo: boolean;
};

type PoliticaAlertaVehiculo = {
  id: string;
  codigo: string;
  nombre: string;
  dias_anticipacion: number;
  km_anticipacion: number;
  activo: boolean;
};

type ConceptoBonoCaja = { id: string; nombre: string; monto: number; activo: boolean };

type VigenciaDemasia = {
  id?: string;
  vigente_desde: string;
  ajuste_caja_a_planilla: number;
};

const DIAGNOSTICO_DATOS_VACIO: DiagnosticoDatosProductos = {
  sinUnidadBase: 0,
  tipoNoConfigurado: 0,
  cajaSinContenido: 0,
  codigosProveedorAmbiguos: 0,
};

function fechaHoy() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((parte) => parte.type === tipo)?.value || '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function numeroDecimal(valor: string) {
  const numero = Number(valor.trim().replace(',', '.'));
  return Number.isFinite(numero) ? numero : 0;
}

function normalizarDatoCuenta(valor: string | null | undefined) {
  return (valor || '').trim().toLocaleLowerCase('es-CL').replace(/\s+/g, ' ');
}

function bancosEquivalentes(a: string, b: string) {
  const bancoA = normalizarDatoCuenta(a);
  const bancoB = normalizarDatoCuenta(b);
  if (bancoA === bancoB) return true;
  if (Math.abs(bancoA.length - bancoB.length) > 1) return false;

  let indiceA = 0;
  let indiceB = 0;
  let diferencias = 0;
  while (indiceA < bancoA.length && indiceB < bancoB.length) {
    if (bancoA[indiceA] === bancoB[indiceB]) {
      indiceA += 1;
      indiceB += 1;
      continue;
    }
    diferencias += 1;
    if (diferencias > 1) return false;
    if (bancoA.length > bancoB.length) indiceA += 1;
    else if (bancoB.length > bancoA.length) indiceB += 1;
    else {
      indiceA += 1;
      indiceB += 1;
    }
  }
  return diferencias + (indiceA < bancoA.length || indiceB < bancoB.length ? 1 : 0) <= 1;
}

export default function ConfiguracionPage() {
  const [empresa, setEmpresa] = useState<EmpresaConfig | null>(null);
  const [horarioDisponible, setHorarioDisponible] = useState(false);
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [impuestos, setImpuestos] = useState<ImpuestoAdicional[]>([]);
  const [cuentasBancarias, setCuentasBancarias] = useState<CuentaBancaria[]>([]);
  const [politicasVehiculos, setPoliticasVehiculos] = useState<PoliticaAlertaVehiculo[]>([]);
  const [conceptosBonoCaja, setConceptosBonoCaja] = useState<ConceptoBonoCaja[]>([]);
  const [configuracionesProductos, setConfiguracionesProductos] = useState<ConfiguracionProducto[]>([]);
  const [vigenciasDemasia, setVigenciasDemasia] = useState<VigenciaDemasia[]>([]);
  const [vigenciasDemasiaDisponibles, setVigenciasDemasiaDisponibles] = useState(true);
  const [diagnosticoDatos, setDiagnosticoDatos] = useState<DiagnosticoDatosProductos>(DIAGNOSTICO_DATOS_VACIO);
  const [cuentaEditando, setCuentaEditando] = useState<CuentaBancaria | null>(null);
  const [loading, setLoading] = useState(true);
  const [subiendoLogo, setSubiendoLogo] = useState(false);

  const [nuevoTurno, setNuevoTurno] = useState({
    nombre: '',
    hora_inicio: '',
    hora_fin: '',
  });
  const [nuevoImpuesto, setNuevoImpuesto] = useState({
    nombre: '',
    descripcion: '',
    porcentaje: '',
  });
  const [nuevaCuenta, setNuevaCuenta] = useState({
    banco: '',
    tipo_cuenta: 'Cuenta corriente',
    numero_cuenta: '',
    titular: '',
    rut_titular: '',
    email_notificacion: '',
    alias: '',
    es_principal: false,
  });
  const [nuevaPoliticaVehiculo, setNuevaPoliticaVehiculo] = useState({
    nombre: '',
    dias_anticipacion: '30',
    km_anticipacion: '500',
  });
  const [nuevoConceptoBono, setNuevoConceptoBono] = useState({ nombre: '', monto: '' });
  const [nuevaUnidadProducto, setNuevaUnidadProducto] = useState({ codigo: '', nombre: '' });
  const [nuevaVigenciaDemasia, setNuevaVigenciaDemasia] = useState({
    vigente_desde: fechaHoy(),
    ajuste_caja_a_planilla: '0,25',
  });

  async function cargarDatos() {
    setLoading(true);

    const empresaActual = await obtenerEmpresaActual();

    if (!empresaActual) {
      alert('No se pudo identificar la empresa.');
      setLoading(false);
      return;
    }

    const { data: empresaData, error: empresaError } = await supabase
      .from('empresas')
      .select('*')
      .eq('id', empresaActual.id)
      .maybeSingle();

    if (empresaError) {
      alert(empresaError.message);
      setLoading(false);
      return;
    }

    if (!empresaData) {
      alert(
        'No tienes acceso a la configuración de esta empresa. Ejecuta la migración de corrección de acceso ERP.'
      );
      setLoading(false);
      return;
    }

    setEmpresa(empresaData as EmpresaConfig);
    setHorarioDisponible(Object.prototype.hasOwnProperty.call(empresaData, 'horario_atencion'));

    const { data: configuracionesData, error: configuracionesError } = await supabase
      .from('configuraciones_productos')
      .select('id,empresa_id,grupo,codigo,nombre,orden,activo')
      .eq('empresa_id', empresaActual.id)
      .order('grupo')
      .order('orden')
      .order('nombre');
    const configuracionesActuales = configuracionesError
      ? configuracionProductosPredeterminada
      : (configuracionesData as ConfiguracionProducto[]) || configuracionProductosPredeterminada;
    setConfiguracionesProductos(
      configuracionesActuales
    );

    const [vigenciasDemasiaData, productosData, codigosProveedorData] = await Promise.all([
      supabase
        .from('demasia_vigencias')
        .select('id,vigente_desde,ajuste_caja_a_planilla')
        .eq('empresa_id', empresaActual.id)
        .order('vigente_desde', { ascending: false }),
      supabase
        .from('productos')
        .select('id,tipo_producto,unidad_base,undxcaja,contenido_por_unidad,unidad_contenido')
        .eq('empresa_id', empresaActual.id),
      supabase
        .from('productos_proveedor')
        .select('proveedor_id,producto_id,codigo_proveedor')
        .eq('empresa_id', empresaActual.id),
    ]);

    if (vigenciasDemasiaData.error) {
      setVigenciasDemasiaDisponibles(false);
      setVigenciasDemasia([
        { vigente_desde: '2026-01-01', ajuste_caja_a_planilla: 0.25 },
      ]);
    } else {
      setVigenciasDemasiaDisponibles(true);
      setVigenciasDemasia((vigenciasDemasiaData.data as VigenciaDemasia[]) || []);
    }

    if (!productosData.error) {
      setDiagnosticoDatos(
        diagnosticarDatosProductos(
          productosData.data || [],
          codigosProveedorData.error ? [] : codigosProveedorData.data || [],
          configuracionPorGrupo(configuracionesActuales, 'tipo')
            .filter((tipo) => tipo.activo)
            .map((tipo) => tipo.codigo)
        )
      );
    } else {
      setDiagnosticoDatos(DIAGNOSTICO_DATOS_VACIO);
    }

    const { data: turnosData, error: turnosError } = await supabase
      .from('turnos')
      .select('*')
      .eq('empresa_id', empresaActual.id)
      .order('orden', { ascending: true });

    if (turnosError) {
      alert(turnosError.message);
      setLoading(false);
      return;
    }

    setTurnos((turnosData as Turno[]) || []);

    const { data: impuestosData, error: impuestosError } = await supabase
      .from('impuestos_adicionales')
      .select('id, nombre, descripcion, porcentaje, activo')
      .eq('empresa_id', empresaActual.id)
      .order('nombre', { ascending: true });

    if (!impuestosError) {
      setImpuestos((impuestosData as ImpuestoAdicional[]) || []);
    }

    const { data: cuentasData, error: cuentasError } = await supabase
      .from('cuentas_bancarias')
      .select(
        'id,banco,tipo_cuenta,numero_cuenta,titular,rut_titular,email_notificacion,alias,es_principal,activo'
      )
      .eq('empresa_id', empresaActual.id)
      .order('es_principal', { ascending: false })
      .order('banco', { ascending: true });

    if (!cuentasError) {
      setCuentasBancarias((cuentasData as CuentaBancaria[]) || []);
    }

    const { data: bonosData } = await supabase
      .from('caja_conceptos_bono')
      .select('id,nombre,monto,activo')
      .eq('empresa_id', empresaActual.id)
      .order('nombre');
    setConceptosBonoCaja((bonosData as ConceptoBonoCaja[]) || []);

    const { data: politicasData } = await supabase
      .from('vehiculo_alerta_politicas')
      .select('id,codigo,nombre,dias_anticipacion,km_anticipacion,activo')
      .eq('empresa_id', empresaActual.id)
      .order('nombre');
    setPoliticasVehiculos((politicasData as PoliticaAlertaVehiculo[]) || []);

    setLoading(false);
  }

  useEffect(() => {
    cargarDatos();
  }, []);

  async function guardarPoliticaVehiculo(politica: PoliticaAlertaVehiculo) {
    const { error } = await supabase
      .from('vehiculo_alerta_politicas')
      .update({
        dias_anticipacion: Number(politica.dias_anticipacion || 0),
        km_anticipacion: Number(politica.km_anticipacion || 0),
        activo: politica.activo,
      })
      .eq('id', politica.id);
    if (error) return alert(error.message);
    alert(`Política “${politica.nombre}” guardada.`);
  }

  async function crearPoliticaVehiculo() {
    if (!empresa || !nuevaPoliticaVehiculo.nombre.trim()) {
      alert('Ingresa el nombre de la alerta.');
      return;
    }
    const codigo = nuevaPoliticaVehiculo.nombre
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const { error } = await supabase.from('vehiculo_alerta_politicas').insert({
      empresa_id: empresa.id,
      codigo,
      nombre: nuevaPoliticaVehiculo.nombre.trim(),
      dias_anticipacion: Number(nuevaPoliticaVehiculo.dias_anticipacion || 0),
      km_anticipacion: Number(nuevaPoliticaVehiculo.km_anticipacion || 0),
      activo: true,
    });
    if (error) return alert(error.code === '23505' ? 'Ya existe una alerta con ese nombre.' : error.message);
    setNuevaPoliticaVehiculo({ nombre: '', dias_anticipacion: '30', km_anticipacion: '500' });
    await cargarDatos();
  }

  async function agregarConceptoBono() {
    if (!empresa || !nuevoConceptoBono.nombre.trim()) return alert('Escribe el nombre del bono.');
    const monto = Number(nuevoConceptoBono.monto.replace(/\./g, '').replace(',', '.')) || 0;
    const { error } = await supabase.from('caja_conceptos_bono').insert({ empresa_id: empresa.id, nombre: nuevoConceptoBono.nombre.trim(), monto, activo: true });
    if (error) return alert(error.code === '23505' ? 'Ya existe un bono con ese nombre.' : error.message);
    setNuevoConceptoBono({ nombre: '', monto: '' });
    await cargarDatos();
  }

  async function guardarConceptoBono(concepto: ConceptoBonoCaja) {
    const { error } = await supabase.from('caja_conceptos_bono').update({ nombre: concepto.nombre.trim(), monto: Number(concepto.monto) || 0, activo: concepto.activo }).eq('id', concepto.id);
    if (error) return alert(error.message);
    await cargarDatos();
  }

  async function guardarConfiguracionProducto(configuracion: ConfiguracionProducto) {
    if (!configuracion.id) return;
    const nombre = configuracion.nombre.trim();
    if (!nombre) return alert('Ingresa un nombre para esta configuración.');
    const { error } = await supabase
      .from('configuraciones_productos')
      .update({ nombre, activo: configuracion.activo })
      .eq('id', configuracion.id);
    if (error) return alert(error.message);
    await cargarDatos();
  }

  async function agregarUnidadProducto() {
    if (!empresa) return;
    const codigo = nuevaUnidadProducto.codigo.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    const nombre = nuevaUnidadProducto.nombre.trim();
    if (!codigo || !nombre) return alert('Ingresa código y nombre de la unidad.');
    const orden = configuracionPorGrupo(configuracionesProductos, 'unidad')
      .reduce((mayor, item) => Math.max(mayor, item.orden), 0) + 10;
    const { error } = await supabase.from('configuraciones_productos').insert({
      empresa_id: empresa.id,
      grupo: 'unidad',
      codigo,
      nombre,
      orden,
      activo: true,
    });
    if (error) return alert(error.code === '23505' ? 'Esta unidad ya está configurada.' : error.message);
    setNuevaUnidadProducto({ codigo: '', nombre: '' });
    await cargarDatos();
  }

  async function guardarVigenciaDemasia() {
    if (!empresa) return;
    if (!vigenciasDemasiaDisponibles) {
      alert('Primero aplica la migración de vigencias de demasía.');
      return;
    }

    const vigenteDesde = nuevaVigenciaDemasia.vigente_desde;
    const ajuste = numeroDecimal(nuevaVigenciaDemasia.ajuste_caja_a_planilla);
    if (!vigenteDesde || ajuste < 0) {
      alert('Ingresa una fecha y un ajuste de Caja válido.');
      return;
    }

    const { error } = await supabase.from('demasia_vigencias').upsert(
      {
        empresa_id: empresa.id,
        vigente_desde: vigenteDesde,
        ajuste_caja_a_planilla: ajuste,
      },
      { onConflict: 'empresa_id,vigente_desde' }
    );
    if (error) {
      alert(error.message);
      return;
    }

    await cargarDatos();
  }

  async function guardarEmpresa() {
    if (!empresa) return;

    const { error } = await supabase
      .from('empresas')
      .update({
        nombre_fantasia: empresa.nombre_fantasia,
        razon_social: empresa.razon_social,
        rut: empresa.rut,
        telefono: formatearTelefonoChile(empresa.telefono) || null,
        ...(horarioDisponible ? { horario_atencion: empresa.horario_atencion?.trim() || null } : {}),
        email: empresa.email,
        whatsapp: formatearTelefonoChile(empresa.whatsapp) || null,
        logo_url: empresa.logo_url,
        instagram_url: empresa.instagram_url,
        facebook_url: empresa.facebook_url,
        iva_porcentaje: Number(empresa.iva_porcentaje || 19),
        direccion: empresa.direccion,
        comuna: empresa.comuna,
        ciudad: empresa.ciudad,
        tiene_panaderia: empresa.tiene_panaderia,
        tiene_pasteleria: empresa.tiene_pasteleria,
        tiene_reparto: empresa.tiene_reparto,
        tiene_meson: empresa.tiene_meson,
        rinde_ideal: empresa.rinde_ideal,
        rinde_aceptable: empresa.rinde_aceptable,
        licitaciones_palabras_clave: (empresa.licitaciones_palabras_clave || []).map((palabra) => palabra.trim()).filter(Boolean),
      })
      .eq('id', empresa.id);

    if (error) {
      alert(error.message);
      return;
    }

    alert('Configuración guardada.');
  }

  async function subirLogo(file: File) {
    if (!empresa) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      alert('El logo debe ser PNG, JPG o WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      alert('El logo no puede pesar más de 2 MB.');
      return;
    }

    setSubiendoLogo(true);
    const urlTemporal = URL.createObjectURL(file);
    try {
      const imagen = await new Promise<HTMLImageElement>((resolve, reject) => {
        const elemento = new Image();
        elemento.onload = () => resolve(elemento);
        elemento.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        elemento.src = urlTemporal;
      });
      const diferencia = Math.abs(imagen.naturalWidth - imagen.naturalHeight);
      if (imagen.naturalWidth < 192 || imagen.naturalHeight < 192 || diferencia > Math.max(imagen.naturalWidth, imagen.naturalHeight) * 0.05) {
        alert('Usa una imagen cuadrada de al menos 192 × 192 píxeles.');
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      canvas.getContext('2d')?.drawImage(imagen, 0, 0, 512, 512);
      const archivo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.92));
      if (!archivo) throw new Error('No se pudo preparar el logo.');

      const ruta = `${empresa.id}/marca/logo-${Date.now()}.webp`;
      const { error } = await supabase.storage.from('productos').upload(ruta, archivo, {
        cacheControl: '3600',
        contentType: 'image/webp',
        upsert: false,
      });
      if (error) throw error;
      const { data } = supabase.storage.from('productos').getPublicUrl(ruta);
      setEmpresa({ ...empresa, logo_url: data.publicUrl });
    } catch (error) {
      alert(error instanceof Error ? error.message : 'No se pudo subir el logo.');
    } finally {
      URL.revokeObjectURL(urlTemporal);
      setSubiendoLogo(false);
    }
  }

  async function agregarTurno() {
    if (!empresa || !nuevoTurno.nombre) {
      alert('Ingresa el nombre del turno.');
      return;
    }

    const siguienteOrden =
      turnos.length > 0
        ? Math.max(...turnos.map((t) => t.orden)) + 1
        : 1;

    const { error } = await supabase.from('turnos').insert({
      empresa_id: empresa.id,
      nombre: nuevoTurno.nombre,
      orden: siguienteOrden,
      hora_inicio: nuevoTurno.hora_inicio || null,
      hora_fin: nuevoTurno.hora_fin || null,
      activo: true,
    });

    if (error) {
      alert(error.message);
      return;
    }

    setNuevoTurno({
      nombre: '',
      hora_inicio: '',
      hora_fin: '',
    });

    cargarDatos();
  }

  async function cambiarEstadoTurno(turno: Turno) {
    const { error } = await supabase
      .from('turnos')
      .update({
        activo: !turno.activo,
      })
      .eq('id', turno.id);

    if (error) {
      alert(error.message);
      return;
    }

    cargarDatos();
  }

  async function agregarImpuesto() {
    if (!empresa || !nuevoImpuesto.nombre.trim()) {
      alert('Ingresa el nombre del impuesto.');
      return;
    }

    const porcentaje = Number(String(nuevoImpuesto.porcentaje).replace(',', '.'));

    if (porcentaje <= 0) {
      alert('Ingresa un porcentaje mayor a cero.');
      return;
    }

    const { error } = await supabase.from('impuestos_adicionales').insert({
      empresa_id: empresa.id,
      nombre: nuevoImpuesto.nombre.trim(),
      descripcion: nuevoImpuesto.descripcion.trim() || null,
      porcentaje,
      activo: true,
    });

    if (error) {
      alert(error.message);
      return;
    }

    setNuevoImpuesto({ nombre: '', descripcion: '', porcentaje: '' });
    cargarDatos();
  }

  async function cambiarEstadoImpuesto(impuesto: ImpuestoAdicional) {
    const { error } = await supabase
      .from('impuestos_adicionales')
      .update({ activo: !impuesto.activo })
      .eq('id', impuesto.id);

    if (error) {
      alert(error.message);
      return;
    }

    cargarDatos();
  }

  async function agregarCuentaBancaria() {
    if (!empresa || !nuevaCuenta.banco.trim()) {
      alert('Ingresa el banco.');
      return;
    }

    if (!nuevaCuenta.numero_cuenta.trim()) {
      alert('Ingresa el número de cuenta.');
      return;
    }

    if (!nuevaCuenta.titular.trim()) {
      alert('Ingresa el titular de la cuenta.');
      return;
    }

    const cuentaExistente = cuentasBancarias.find(
      (cuenta) =>
        normalizarDatoCuenta(cuenta.banco) === normalizarDatoCuenta(nuevaCuenta.banco) &&
        normalizarDatoCuenta(cuenta.numero_cuenta) ===
          normalizarDatoCuenta(nuevaCuenta.numero_cuenta)
    );

    if (cuentaExistente) {
      setCuentaEditando({ ...cuentaExistente });
      alert('Esta cuenta ya existe. Se abrio el registro para que puedas modificarlo.');
      return;
    }

    const { error } = await supabase.from('cuentas_bancarias').insert({
      empresa_id: empresa.id,
      banco: nuevaCuenta.banco.trim(),
      tipo_cuenta: nuevaCuenta.tipo_cuenta,
      numero_cuenta: nuevaCuenta.numero_cuenta.trim(),
      titular: nuevaCuenta.titular.trim(),
      rut_titular: nuevaCuenta.rut_titular.trim() || null,
      email_notificacion: nuevaCuenta.email_notificacion.trim() || null,
      alias: nuevaCuenta.alias.trim() || null,
      es_principal: nuevaCuenta.es_principal,
      activo: true,
    });

    if (error) {
      alert(
        error.code === '23505'
          ? 'Esta cuenta bancaria ya esta registrada. Usa el boton Editar cuenta.'
          : error.message
      );
      return;
    }

    setNuevaCuenta({
      banco: '',
      tipo_cuenta: 'Cuenta corriente',
      numero_cuenta: '',
      titular: '',
      rut_titular: '',
      email_notificacion: '',
      alias: '',
      es_principal: false,
    });
    cargarDatos();
  }

  async function cambiarEstadoCuenta(cuenta: CuentaBancaria) {
    const { error } = await supabase
      .from('cuentas_bancarias')
      .update({ activo: !cuenta.activo })
      .eq('id', cuenta.id);

    if (error) {
      alert(error.message);
      return;
    }

    cargarDatos();
  }

  async function eliminarCuentaBancaria(cuenta: CuentaBancaria) {
    if (cuenta.es_principal) {
      alert('Selecciona otra cuenta principal antes de eliminar esta cuenta.');
      return;
    }

    const confirmar = window.confirm(
      `¿Eliminar la cuenta ${cuenta.banco} - ${cuenta.numero_cuenta}?`
    );
    if (!confirmar) return;

    const { error } = await supabase
      .from('cuentas_bancarias')
      .delete()
      .eq('id', cuenta.id);

    if (error) {
      alert(error.message);
      return;
    }

    if (cuentaEditando?.id === cuenta.id) setCuentaEditando(null);
    cargarDatos();
  }

  async function guardarCuentaEditada() {
    if (!empresa || !cuentaEditando) return;

    if (!cuentaEditando.banco.trim() || !cuentaEditando.numero_cuenta.trim()) {
      alert('Completa el banco y el numero de cuenta.');
      return;
    }

    if (!cuentaEditando.titular.trim()) {
      alert('Ingresa el titular de la cuenta.');
      return;
    }

    const cuentaOriginal = cuentasBancarias.find(
      (cuenta) => cuenta.id === cuentaEditando.id
    );
    const cambioBancoOCuenta =
      !cuentaOriginal ||
      normalizarDatoCuenta(cuentaOriginal.banco) !==
        normalizarDatoCuenta(cuentaEditando.banco) ||
      normalizarDatoCuenta(cuentaOriginal.numero_cuenta) !==
        normalizarDatoCuenta(cuentaEditando.numero_cuenta);
    const cuentaDuplicada = cuentasBancarias.find(
      (cuenta) =>
        cuenta.id !== cuentaEditando.id &&
        bancosEquivalentes(cuenta.banco, cuentaEditando.banco) &&
        normalizarDatoCuenta(cuenta.numero_cuenta) ===
          normalizarDatoCuenta(cuentaEditando.numero_cuenta)
    );
    const idCuentaDestino = cuentaDuplicada?.id || cuentaEditando.id;

    if (cuentaEditando.es_principal) {
      const { error: errorReset } = await supabase
        .from('cuentas_bancarias')
        .update({ es_principal: false })
        .eq('empresa_id', empresa.id)
        .neq('id', idCuentaDestino);

      if (errorReset) {
        alert(errorReset.message);
        return;
      }
    }

    const { error } = await supabase
      .from('cuentas_bancarias')
      .update({
        ...(cambioBancoOCuenta && !cuentaDuplicada
          ? {
              banco: cuentaEditando.banco.trim(),
              numero_cuenta: cuentaEditando.numero_cuenta.trim(),
            }
          : {}),
        tipo_cuenta: cuentaEditando.tipo_cuenta,
        titular: cuentaEditando.titular.trim(),
        rut_titular: cuentaEditando.rut_titular?.trim() || null,
        email_notificacion: cuentaEditando.email_notificacion?.trim() || null,
        alias: cuentaEditando.alias?.trim() || null,
        es_principal: cuentaEditando.es_principal,
        activo: cuentaEditando.activo,
      })
      .eq('id', idCuentaDestino);

    if (error) {
      alert(
        error.code === '23505'
          ? 'Ya existe otra cuenta con el mismo banco y numero de cuenta.'
          : error.message
      );
      return;
    }

    if (cuentaDuplicada) {
      const { error: errorEliminar } = await supabase
        .from('cuentas_bancarias')
        .delete()
        .eq('id', cuentaEditando.id);

      if (errorEliminar) {
        alert(`La cuenta se actualizo, pero no fue posible retirar el registro duplicado: ${errorEliminar.message}`);
        setCuentaEditando(null);
        cargarDatos();
        return;
      }
    }

    setCuentaEditando(null);
    cargarDatos();
  }

  async function marcarCuentaPrincipal(cuenta: CuentaBancaria) {
    if (!empresa) return;

    const { error: errorReset } = await supabase
      .from('cuentas_bancarias')
      .update({ es_principal: false })
      .eq('empresa_id', empresa.id);

    if (errorReset) {
      alert(errorReset.message);
      return;
    }

    const { error } = await supabase
      .from('cuentas_bancarias')
      .update({ es_principal: true, activo: true })
      .eq('id', cuenta.id);

    if (error) {
      alert(error.message);
      return;
    }

    cargarDatos();
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-maruxa-crema px-5 py-16">
        <div className="mx-auto max-w-5xl rounded-[34px] bg-white p-8 font-black shadow-premium">
          Cargando configuración...
        </div>
      </main>
    );
  }

  if (!empresa) {
    return null;
  }

  return (
    <main className="min-h-screen bg-maruxa-crema px-5 py-12">
      <div className="mx-auto max-w-6xl">
        <p className="font-black uppercase tracking-[.24em] text-maruxa-rojo">
          Maruxa ERP
        </p>

        <h1 className="mt-3 text-5xl font-black text-maruxa-chocolate">
          Configuración
        </h1>

        <section className="mt-10 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Datos de empresa
          </h2>

          <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-[#4B2818]/15 bg-[#FFF9EF] p-4 sm:flex-row sm:items-center">
            <div className="grid h-28 w-28 shrink-0 place-items-center overflow-hidden rounded-2xl border bg-white p-2">
              <img
                src={empresa.logo_url || '/logo-maruxa.png'}
                alt="Logo del negocio"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="flex-1">
              <p className="font-black text-maruxa-chocolate">Logo del negocio</p>
              <p className="mt-1 text-xs font-bold text-maruxa-cafe/65">
                Se utilizará en la pestaña del navegador y en el encabezado principal. Imagen cuadrada, mínimo 192 × 192 px, PNG, JPG o WebP, máximo 2 MB. La app la ajustará a 512 × 512 px.
              </p>
              <label className="mt-3 inline-flex h-10 cursor-pointer items-center rounded-xl bg-[#A51F2B] px-5 text-sm font-black text-white">
                {subiendoLogo ? 'Subiendo…' : 'Elegir logo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={subiendoLogo}
                  onChange={(event) => {
                    const archivo = event.target.files?.[0];
                    if (archivo) void subirLogo(archivo);
                    event.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
              <p className="mt-2 text-[11px] font-bold text-maruxa-cafe/55">Después de cargarlo, pulsa “Guardar configuración”.</p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <input
              value={empresa.nombre_fantasia || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, nombre_fantasia: e.target.value })
              }
              placeholder="Nombre fantasía"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.razon_social || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, razon_social: e.target.value })
              }
              placeholder="Razón social"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.rut || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, rut: e.target.value })
              }
              placeholder="RUT"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.telefono || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, telefono: e.target.value })
              }
              onBlur={(e) => setEmpresa({ ...empresa, telefono: formatearTelefonoChile(e.target.value) })}
              placeholder="Teléfono"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.email || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, email: e.target.value })
              }
              placeholder="Email"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.whatsapp || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, whatsapp: e.target.value })
              }
              onBlur={(e) => setEmpresa({ ...empresa, whatsapp: formatearTelefonoChile(e.target.value) })}
              placeholder="WhatsApp ej: +56 9 8623 2447"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.instagram_url || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, instagram_url: e.target.value })
              }
              placeholder="URL Instagram"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={empresa.facebook_url || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, facebook_url: e.target.value })
              }
              placeholder="URL Facebook"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <label className="space-y-2">
              <span className="block text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">
                IVA general %
              </span>
              <input
                type="number"
                value={empresa.iva_porcentaje ?? 19}
                onChange={(e) =>
                  setEmpresa({
                    ...empresa,
                    iva_porcentaje: Number(e.target.value || 19),
                  })
                }
                className="h-14 w-full rounded-2xl border px-5 font-bold"
              />
              <span className="block text-xs font-semibold text-maruxa-cafe/60">
                Se aplica por defecto a precios, documentos y productos.
              </span>
            </label>

            <input
              value={empresa.direccion || ''}
              onChange={(e) =>
                setEmpresa({ ...empresa, direccion: e.target.value })
              }
              placeholder="Dirección"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <label className="grid gap-2 md:col-span-2">
              <span className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/60">
                Horario de atención
              </span>
              <textarea
                value={empresa.horario_atencion || ''}
                onChange={(e) => setEmpresa({ ...empresa, horario_atencion: e.target.value })}
                disabled={!horarioDisponible}
                rows={4}
                placeholder={'Escribe los días y horarios de atención, incluyendo domingos o feriados si corresponde.'}
                className="w-full rounded-2xl border px-5 py-4 font-bold disabled:bg-gray-100"
              />
              <span className="text-xs font-semibold text-maruxa-cafe/60">
                {horarioDisponible
                  ? 'Este texto se usará en la respuesta rápida de WhatsApp. Guarda la configuración después de editarlo.'
                  : 'Para habilitar este campo, primero se debe aplicar la actualización de base de datos del horario.'}
              </span>
            </label>
          </div>
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Filtro de licitaciones
          </h2>
          <p className="mt-2 text-sm font-bold text-maruxa-cafe/65">
            Sólo se mostrarán oportunidades que contengan al menos una de estas palabras o frases. Escribe una por línea.
          </p>
          <textarea
            value={(empresa.licitaciones_palabras_clave || []).join('\n')}
            onChange={(e) =>
              setEmpresa({
                ...empresa,
                licitaciones_palabras_clave: e.target.value.split('\n'),
              })
            }
            rows={8}
            placeholder={"panadería\npastelería\nrepostería\nproductos de panadería"}
            className="mt-5 w-full rounded-2xl border px-5 py-4 font-bold"
          />
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Operación
          </h2>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {[
              ['tiene_panaderia', 'Tiene panadería'],
              ['tiene_pasteleria', 'Tiene pastelería'],
              ['tiene_reparto', 'Tiene reparto'],
              ['tiene_meson', 'Tiene venta en mesón'],
            ].map(([campo, label]) => (
              <label
                key={campo}
                className="flex items-center gap-3 rounded-2xl bg-maruxa-crema p-4 font-black"
              >
                <input
                  type="checkbox"
                  checked={Boolean(empresa[campo as keyof EmpresaConfig])}
                  onChange={(e) =>
                    setEmpresa({
                      ...empresa,
                      [campo]: e.target.checked,
                    })
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Parámetros de rinde
          </h2>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <input
              type="number"
              value={empresa.rinde_ideal}
              onChange={(e) =>
                setEmpresa({
                  ...empresa,
                  rinde_ideal: Number(e.target.value),
                })
              }
              placeholder="Rinde ideal"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              type="number"
              value={empresa.rinde_aceptable}
              onChange={(e) =>
                setEmpresa({
                  ...empresa,
                  rinde_aceptable: Number(e.target.value),
                })
              }
              placeholder="Rinde aceptable"
              className="rounded-2xl border px-5 py-4 font-bold"
            />
          </div>
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Alertas de vehículos
          </h2>
          <p className="mt-2 text-sm font-bold text-maruxa-cafe/65">
            Define con cuánta anticipación debe avisar la empresa antes de una fecha o kilometraje.
          </p>
          <div className="mt-5 grid min-w-0 gap-3 rounded-2xl border-2 border-red-100 bg-red-50/50 p-4 md:grid-cols-2 xl:grid-cols-[minmax(260px,1fr)_130px_130px_150px] xl:items-end">
            <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-maruxa-cafe/60">Nueva alerta
              <input value={nuevaPoliticaVehiculo.nombre} onChange={(e) => setNuevaPoliticaVehiculo({ ...nuevaPoliticaVehiculo, nombre: e.target.value })} placeholder="Ej: Cambio de neumáticos" className="h-11 w-full min-w-0 rounded-xl border bg-white px-3 text-sm font-bold normal-case" />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-maruxa-cafe/60">Días antes
              <input type="number" min="0" value={nuevaPoliticaVehiculo.dias_anticipacion} onChange={(e) => setNuevaPoliticaVehiculo({ ...nuevaPoliticaVehiculo, dias_anticipacion: e.target.value })} className="h-11 w-full min-w-0 rounded-xl border bg-white px-3 text-right text-sm font-bold normal-case" />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-maruxa-cafe/60">Km antes
              <input type="number" min="0" value={nuevaPoliticaVehiculo.km_anticipacion} onChange={(e) => setNuevaPoliticaVehiculo({ ...nuevaPoliticaVehiculo, km_anticipacion: e.target.value })} className="h-11 w-full min-w-0 rounded-xl border bg-white px-3 text-right text-sm font-bold normal-case" />
            </label>
            <button type="button" onClick={crearPoliticaVehiculo} className="h-11 w-full rounded-xl bg-red-700 px-4 font-black text-white shadow-lg">Crear alerta</button>
          </div>
          <div className="mt-6 grid gap-3">
            {politicasVehiculos.length === 0 && (
              <p className="rounded-2xl bg-maruxa-crema p-4 text-sm font-bold text-maruxa-cafe/65">
                Las políticas estarán disponibles después de ejecutar la migración del módulo Vehículos.
              </p>
            )}
            {politicasVehiculos.map((politica) => (
              <div key={politica.id} className="grid min-w-0 gap-3 rounded-2xl border border-[#4B2818]/10 bg-[#FFF8EC] p-4 md:grid-cols-2 xl:grid-cols-[minmax(260px,1fr)_130px_130px_110px] xl:items-end">
                <div className="min-w-0">
                  <p className="font-black text-maruxa-chocolate">{politica.nombre}</p>
                  <label className="mt-2 flex items-center gap-2 text-xs font-black uppercase text-maruxa-cafe/60">
                    <input type="checkbox" checked={politica.activo} onChange={(e) => setPoliticasVehiculos((actuales) => actuales.map((item) => item.id === politica.id ? { ...item, activo: e.target.checked } : item))} />
                    Política activa
                  </label>
                </div>
                <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-maruxa-cafe/60">Días antes
                  <input type="number" min="0" value={politica.dias_anticipacion} onChange={(e) => setPoliticasVehiculos((actuales) => actuales.map((item) => item.id === politica.id ? { ...item, dias_anticipacion: Number(e.target.value) } : item))} className="h-11 w-full min-w-0 rounded-xl border bg-white px-3 text-right text-sm font-bold normal-case" />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-black uppercase text-maruxa-cafe/60">Km antes
                  <input type="number" min="0" value={politica.km_anticipacion} onChange={(e) => setPoliticasVehiculos((actuales) => actuales.map((item) => item.id === politica.id ? { ...item, km_anticipacion: Number(e.target.value) } : item))} className="h-11 w-full min-w-0 rounded-xl border bg-white px-3 text-right text-sm font-bold normal-case" />
                </label>
                <button type="button" onClick={() => guardarPoliticaVehiculo(politica)} className="h-11 w-full rounded-xl bg-[#3b2116] px-4 font-black text-white">Guardar</button>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Impuestos adicionales
          </h2>

          <p className="mt-2 text-sm font-bold text-maruxa-cafe/70">
            Crea aqui los impuestos especiales que luego podras seleccionar en productos.
          </p>

          <div className="mt-6 grid gap-4 md:grid-cols-[1fr_1.4fr_180px_auto]">
            <input
              value={nuevoImpuesto.nombre}
              onChange={(e) =>
                setNuevoImpuesto({
                  ...nuevoImpuesto,
                  nombre: e.target.value,
                })
              }
              placeholder="Nombre del impuesto"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={nuevoImpuesto.descripcion}
              onChange={(e) =>
                setNuevoImpuesto({
                  ...nuevoImpuesto,
                  descripcion: e.target.value,
                })
              }
              placeholder="Descripcion"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              type="number"
              value={nuevoImpuesto.porcentaje}
              onChange={(e) =>
                setNuevoImpuesto({
                  ...nuevoImpuesto,
                  porcentaje: e.target.value,
                })
              }
              placeholder="%"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <button
              type="button"
              onClick={agregarImpuesto}
              className="rounded-full border-2 border-red-700 bg-red-700 px-8 py-4 font-black text-white shadow-lg transition hover:bg-red-800"
            >
              Agregar
            </button>
          </div>

          <div className="mt-6 grid gap-3">
            {impuestos.length === 0 ? (
              <p className="rounded-2xl bg-maruxa-crema p-4 text-sm font-bold text-maruxa-cafe/70">
                No hay impuestos adicionales configurados.
              </p>
            ) : (
              impuestos.map((impuesto) => (
                <div
                  key={impuesto.id}
                  className="flex items-center justify-between rounded-2xl bg-maruxa-crema p-4"
                >
                  <div>
                    <p className="font-black text-maruxa-chocolate">
                      {impuesto.nombre}
                    </p>
                    <p className="text-sm font-bold text-maruxa-cafe/70">
                      {Number(impuesto.porcentaje).toLocaleString('es-CL')}%
                    </p>
                    {impuesto.descripcion && (
                      <p className="mt-1 text-sm font-bold text-maruxa-cafe/60">
                        {impuesto.descripcion}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => cambiarEstadoImpuesto(impuesto)}
                    className="rounded-full bg-white px-5 py-3 text-sm font-black"
                  >
                    {impuesto.activo ? 'Desactivar' : 'Activar'}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-2xl font-black text-maruxa-chocolate">
                Cuentas bancarias
              </h2>
              <p className="mt-2 text-sm font-bold text-maruxa-cafe/70">
                Registra una o varias cuentas para pagos, documentos y datos comerciales.
              </p>
              <p className="mt-1 text-xs font-semibold text-maruxa-cafe/55">
                Para cambiar una cuenta existente, usa Editar cuenta en su registro.
              </p>
            </div>

            {cuentasBancarias.some((cuenta) => cuenta.es_principal) && (
              <span className="w-fit rounded-full bg-emerald-100 px-4 py-2 text-xs font-black uppercase tracking-wide text-emerald-700">
                Principal configurada
              </span>
            )}
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-4">
            <input
              value={nuevaCuenta.banco}
              onChange={(e) =>
                setNuevaCuenta({ ...nuevaCuenta, banco: e.target.value })
              }
              placeholder="Banco"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <select
              value={nuevaCuenta.tipo_cuenta}
              onChange={(e) =>
                setNuevaCuenta({
                  ...nuevaCuenta,
                  tipo_cuenta: e.target.value,
                })
              }
              className="rounded-2xl border px-5 py-4 font-bold"
            >
              <option>Cuenta corriente</option>
              <option>Cuenta vista</option>
              <option>Cuenta de ahorro</option>
              <option>Cuenta RUT</option>
            </select>

            <input
              value={nuevaCuenta.numero_cuenta}
              onChange={(e) =>
                setNuevaCuenta({
                  ...nuevaCuenta,
                  numero_cuenta: e.target.value,
                })
              }
              placeholder="Numero de cuenta"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={nuevaCuenta.titular}
              onChange={(e) =>
                setNuevaCuenta({ ...nuevaCuenta, titular: e.target.value })
              }
              placeholder="Titular"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={nuevaCuenta.rut_titular}
              onChange={(e) =>
                setNuevaCuenta({
                  ...nuevaCuenta,
                  rut_titular: e.target.value,
                })
              }
              placeholder="RUT titular"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={nuevaCuenta.email_notificacion}
              onChange={(e) =>
                setNuevaCuenta({
                  ...nuevaCuenta,
                  email_notificacion: e.target.value,
                })
              }
              placeholder="Email notificacion"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              value={nuevaCuenta.alias}
              onChange={(e) =>
                setNuevaCuenta({ ...nuevaCuenta, alias: e.target.value })
              }
              placeholder="Alias visible"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <label className="flex items-center gap-3 rounded-2xl bg-maruxa-crema px-5 py-4 font-black text-maruxa-chocolate">
              <input
                type="checkbox"
                checked={nuevaCuenta.es_principal}
                onChange={(e) =>
                  setNuevaCuenta({
                    ...nuevaCuenta,
                    es_principal: e.target.checked,
                  })
                }
              />
              Cuenta principal
            </label>
          </div>

          <button
            type="button"
            onClick={agregarCuentaBancaria}
            className="mt-5 rounded-full border-2 border-[#7A111B] bg-[#A51F2B] px-8 py-4 font-black text-white shadow-lg"
          >
            Agregar nueva cuenta
          </button>

          <div className="mt-6 grid gap-3">
            {cuentasBancarias.length === 0 ? (
              <p className="rounded-2xl bg-maruxa-crema p-4 text-sm font-bold text-maruxa-cafe/70">
                No hay cuentas bancarias configuradas.
              </p>
            ) : (
              cuentasBancarias.map((cuenta) => (
                <div
                  key={cuenta.id}
                  className={`rounded-2xl p-4 ${
                    cuenta.activo ? 'bg-maruxa-crema' : 'bg-zinc-100 opacity-70'
                  }`}
                >
                  {cuentaEditando?.id === cuenta.id ? (
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                      <input
                        value={cuentaEditando.banco}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, banco: e.target.value })
                        }
                        placeholder="Banco"
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      />
                      <select
                        value={cuentaEditando.tipo_cuenta}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, tipo_cuenta: e.target.value })
                        }
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      >
                        <option>Cuenta corriente</option>
                        <option>Cuenta vista</option>
                        <option>Cuenta de ahorro</option>
                        <option>Cuenta RUT</option>
                      </select>
                      <input
                        value={cuentaEditando.numero_cuenta}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, numero_cuenta: e.target.value })
                        }
                        placeholder="Numero de cuenta"
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      />
                      <input
                        value={cuentaEditando.titular}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, titular: e.target.value })
                        }
                        placeholder="Titular"
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      />
                      <input
                        value={cuentaEditando.rut_titular || ''}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, rut_titular: e.target.value })
                        }
                        placeholder="RUT titular"
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      />
                      <input
                        value={cuentaEditando.email_notificacion || ''}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, email_notificacion: e.target.value })
                        }
                        placeholder="Email notificacion"
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      />
                      <input
                        value={cuentaEditando.alias || ''}
                        onChange={(e) =>
                          setCuentaEditando({ ...cuentaEditando, alias: e.target.value })
                        }
                        placeholder="Alias visible"
                        className="min-w-0 rounded-xl border bg-white px-4 py-3 font-bold"
                      />
                      <label className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 font-black">
                        <input
                          type="checkbox"
                          checked={cuentaEditando.es_principal}
                          onChange={(e) =>
                            setCuentaEditando({ ...cuentaEditando, es_principal: e.target.checked })
                          }
                        />
                        Cuenta principal
                      </label>
                      <div className="flex flex-wrap gap-2 md:col-span-2 lg:col-span-4">
                        <button
                          type="button"
                          onClick={guardarCuentaEditada}
                          className="rounded-full border-2 border-[#7A111B] bg-[#A51F2B] px-5 py-3 text-sm font-black text-white shadow-lg"
                        >
                          Guardar cambios
                        </button>
                        <button
                          type="button"
                          onClick={() => setCuentaEditando(null)}
                          className="rounded-full bg-white px-5 py-3 text-sm font-black"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-black text-maruxa-chocolate">
                          {cuenta.alias || cuenta.banco}
                        </p>
                        {cuenta.es_principal && (
                          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-700">
                            Principal
                          </span>
                        )}
                        {!cuenta.activo && (
                          <span className="rounded-full bg-zinc-200 px-3 py-1 text-xs font-black text-zinc-600">
                            Inactiva
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-bold text-maruxa-cafe/70">
                        {cuenta.banco} - {cuenta.tipo_cuenta} - {cuenta.numero_cuenta}
                      </p>
                      <p className="mt-1 text-sm font-bold text-maruxa-cafe/70">
                        {cuenta.titular}
                        {cuenta.rut_titular ? ` - ${cuenta.rut_titular}` : ''}
                        {cuenta.email_notificacion
                          ? ` - ${cuenta.email_notificacion}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setCuentaEditando({ ...cuenta })}
                        className="rounded-full bg-white px-5 py-3 text-sm font-black"
                      >
                        Editar cuenta
                      </button>
                      {!cuenta.es_principal && (
                        <button
                          type="button"
                          onClick={() => marcarCuentaPrincipal(cuenta)}
                          className="rounded-full bg-white px-5 py-3 text-sm font-black"
                        >
                          Marcar principal
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => cambiarEstadoCuenta(cuenta)}
                        className="rounded-full bg-white px-5 py-3 text-sm font-black"
                      >
                        {cuenta.activo ? 'Desactivar' : 'Activar'}
                      </button>
                      {!cuenta.es_principal && (
                        <button
                          type="button"
                          onClick={() => eliminarCuentaBancaria(cuenta)}
                          className="rounded-full bg-red-50 px-5 py-3 text-sm font-black text-red-700"
                        >
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="mt-8 rounded-[34px] bg-white p-6 shadow-premium">
          <h2 className="text-2xl font-black text-maruxa-chocolate">
            Turnos
          </h2>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <input
              value={nuevoTurno.nombre}
              onChange={(e) =>
                setNuevoTurno({ ...nuevoTurno, nombre: e.target.value })
              }
              placeholder="Nombre del turno"
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              type="time"
              value={nuevoTurno.hora_inicio}
              onChange={(e) =>
                setNuevoTurno({ ...nuevoTurno, hora_inicio: e.target.value })
              }
              className="rounded-2xl border px-5 py-4 font-bold"
            />

            <input
              type="time"
              value={nuevoTurno.hora_fin}
              onChange={(e) =>
                setNuevoTurno({ ...nuevoTurno, hora_fin: e.target.value })
              }
              className="rounded-2xl border px-5 py-4 font-bold"
            />
          </div>

          <button
            type="button"
            onClick={agregarTurno}
            className="mt-5 rounded-full border-2 border-[#7A111B] bg-[#A51F2B] px-8 py-4 font-black text-white shadow-lg"
          >
            Agregar turno
          </button>

          <div className="mt-6 grid gap-3">
            {turnos.map((turno) => (
              <div
                key={turno.id}
                className="flex items-center justify-between rounded-2xl bg-maruxa-crema p-4"
              >
                <div>
                  <p className="font-black text-maruxa-chocolate">
                    {turno.orden}. {turno.nombre}
                  </p>
                  <p className="text-sm font-bold text-maruxa-cafe/70">
                    {turno.hora_inicio || '--:--'} → {turno.hora_fin || '--:--'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => cambiarEstadoTurno(turno)}
                  className="rounded-full bg-white px-5 py-3 text-sm font-black"
                >
                  {turno.activo ? 'Desactivar' : 'Activar'}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-8 rounded-[2rem] border border-[#4B2818]/15 bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-black text-maruxa-chocolate">Bonos pagados por Caja</h2>
          <p className="mt-1 text-sm font-bold text-maruxa-cafe/65">Estos conceptos pueden asignarse a un panadero específico en el cierre diario.</p>
          <div className="mt-5 grid gap-3 md:grid-cols-[1fr_180px_auto]">
            <input value={nuevoConceptoBono.nombre} onChange={(e) => setNuevoConceptoBono({ ...nuevoConceptoBono, nombre: e.target.value })} placeholder="Ej: Cocer noche" className="h-11 rounded-xl border px-4 font-bold" />
            <input value={nuevoConceptoBono.monto} onChange={(e) => setNuevoConceptoBono({ ...nuevoConceptoBono, monto: e.target.value })} inputMode="numeric" placeholder="$0" className="h-11 rounded-xl border px-4 text-right font-black" />
            <button type="button" onClick={() => void agregarConceptoBono()} className="h-11 rounded-xl bg-[#A51F2B] px-5 font-black text-white">Agregar bono</button>
          </div>
          <div className="mt-5 space-y-2">
            {conceptosBonoCaja.map((concepto) => <div key={concepto.id} className="grid gap-2 rounded-xl bg-[#FFF9EF] p-3 md:grid-cols-[1fr_180px_120px_auto]">
              <input value={concepto.nombre} onChange={(e) => setConceptosBonoCaja((lista) => lista.map((item) => item.id === concepto.id ? { ...item, nombre: e.target.value } : item))} className="h-10 rounded-lg border px-3 font-bold" />
              <input value={concepto.monto || ''} onChange={(e) => setConceptosBonoCaja((lista) => lista.map((item) => item.id === concepto.id ? { ...item, monto: Number(e.target.value.replace(/\D/g, '')) || 0 } : item))} inputMode="numeric" className="h-10 rounded-lg border px-3 text-right font-black" />
              <label className="flex h-10 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-black"><input type="checkbox" checked={concepto.activo} onChange={(e) => setConceptosBonoCaja((lista) => lista.map((item) => item.id === concepto.id ? { ...item, activo: e.target.checked } : item))} />Activo</label>
              <button type="button" onClick={() => void guardarConceptoBono(concepto)} className="h-10 rounded-lg border border-[#A51F2B] px-4 text-xs font-black text-[#A51F2B]">Guardar</button>
            </div>)}
          </div>
        </section>

        <section className="mt-8 rounded-[2rem] border border-[#4B2818]/15 bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-black text-maruxa-chocolate">Productos: tipos y unidades</h2>
          <p className="mt-1 text-sm font-bold text-maruxa-cafe/65">Define cómo se muestran los tipos y qué unidades pueden seleccionarse al crear productos o importar una factura.</p>
          <div className="mt-5 grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-black uppercase tracking-wide text-maruxa-cafe/70">Tipos de producto</h3>
              <div className="mt-3 space-y-2">
                {configuracionPorGrupo(configuracionesProductos, 'tipo').map((configuracion) => <div key={configuracion.codigo} className="grid gap-2 rounded-xl bg-[#FFF9EF] p-3 md:grid-cols-[120px_1fr_auto_auto]">
                  <span className="flex h-10 items-center rounded-lg border bg-white px-3 text-xs font-black text-maruxa-cafe/60">{configuracion.codigo}</span>
                  <input value={configuracion.nombre} onChange={(e) => setConfiguracionesProductos((lista) => lista.map((item) => item.id === configuracion.id || (!item.id && item.codigo === configuracion.codigo && item.grupo === 'tipo') ? { ...item, nombre: e.target.value } : item))} className="h-10 rounded-lg border px-3 font-bold" />
                  <label className="flex h-10 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-black"><input type="checkbox" checked={configuracion.activo} onChange={(e) => setConfiguracionesProductos((lista) => lista.map((item) => item.id === configuracion.id || (!item.id && item.codigo === configuracion.codigo && item.grupo === 'tipo') ? { ...item, activo: e.target.checked } : item))} />Activo</label>
                  <button type="button" disabled={!configuracion.id} onClick={() => void guardarConfiguracionProducto(configuracion)} className="h-10 rounded-lg border border-[#A51F2B] px-4 text-xs font-black text-[#A51F2B] disabled:opacity-50">Guardar</button>
                </div>)}
              </div>
            </div>
            <div>
              <h3 className="text-sm font-black uppercase tracking-wide text-maruxa-cafe/70">Unidades de medida</h3>
              <div className="mt-3 grid gap-2 md:grid-cols-[120px_1fr_auto]">
                <input value={nuevaUnidadProducto.codigo} onChange={(e) => setNuevaUnidadProducto({ ...nuevaUnidadProducto, codigo: e.target.value.toUpperCase() })} placeholder="Código: LT" maxLength={16} className="h-10 rounded-lg border px-3 font-bold uppercase" />
                <input value={nuevaUnidadProducto.nombre} onChange={(e) => setNuevaUnidadProducto({ ...nuevaUnidadProducto, nombre: e.target.value })} placeholder="Nombre: Litro" className="h-10 rounded-lg border px-3 font-bold" />
                <button type="button" onClick={() => void agregarUnidadProducto()} className="h-10 rounded-lg bg-[#A51F2B] px-4 text-xs font-black text-white">Agregar</button>
              </div>
              <div className="mt-3 space-y-2">
                {configuracionPorGrupo(configuracionesProductos, 'unidad').map((configuracion) => <div key={configuracion.codigo} className="grid gap-2 rounded-xl bg-[#FFF9EF] p-3 md:grid-cols-[120px_1fr_auto_auto]">
                  <span className="flex h-10 items-center rounded-lg border bg-white px-3 text-xs font-black text-maruxa-cafe/60">{configuracion.codigo}</span>
                  <input value={configuracion.nombre} onChange={(e) => setConfiguracionesProductos((lista) => lista.map((item) => item.id === configuracion.id || (!item.id && item.codigo === configuracion.codigo && item.grupo === 'unidad') ? { ...item, nombre: e.target.value } : item))} className="h-10 rounded-lg border px-3 font-bold" />
                  <label className="flex h-10 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-black"><input type="checkbox" checked={configuracion.activo} onChange={(e) => setConfiguracionesProductos((lista) => lista.map((item) => item.id === configuracion.id || (!item.id && item.codigo === configuracion.codigo && item.grupo === 'unidad') ? { ...item, activo: e.target.checked } : item))} />Activo</label>
                  <button type="button" disabled={!configuracion.id} onClick={() => void guardarConfiguracionProducto(configuracion)} className="h-10 rounded-lg border border-[#A51F2B] px-4 text-xs font-black text-[#A51F2B] disabled:opacity-50">Guardar</button>
                </div>)}
              </div>
            </div>
          </div>
        </section>

        <section className="mt-8 rounded-[2rem] border border-[#4B2818]/15 bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-black text-maruxa-chocolate">Vigencias de demasía</h2>
          <p className="mt-1 text-sm font-bold text-maruxa-cafe/65">
            Cada regla se aplica desde su fecha y conserva el cálculo de los días anteriores.
            El ajuste convierte la demasía de Caja a la escala de Planilla.
          </p>

          {!vigenciasDemasiaDisponibles && (
            <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950">
              Falta aplicar la migración <code>20261118_vigencias_demasia_y_calidad_maestra.sql</code>.
              Mientras tanto, Alertas mantiene el ajuste base de 0,25 QQ.
            </p>
          )}

          <div className="mt-5 grid gap-3 md:grid-cols-[1fr_220px_auto]">
            <label className="grid gap-1 text-xs font-black text-maruxa-cafe/70">
              Vigente desde
              <input
                type="date"
                value={nuevaVigenciaDemasia.vigente_desde}
                onChange={(event) => setNuevaVigenciaDemasia((actual) => ({ ...actual, vigente_desde: event.target.value }))}
                className="h-11 rounded-xl border px-3 font-bold"
              />
            </label>
            <label className="grid gap-1 text-xs font-black text-maruxa-cafe/70">
              Ajuste Caja → Planilla
              <input
                inputMode="decimal"
                value={nuevaVigenciaDemasia.ajuste_caja_a_planilla}
                onChange={(event) => setNuevaVigenciaDemasia((actual) => ({ ...actual, ajuste_caja_a_planilla: event.target.value }))}
                placeholder="0,25"
                className="h-11 rounded-xl border px-3 text-right font-black"
              />
            </label>
            <button
              type="button"
              disabled={!vigenciasDemasiaDisponibles}
              onClick={() => void guardarVigenciaDemasia()}
              className="mt-auto h-11 rounded-xl bg-[#A51F2B] px-5 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Guardar vigencia
            </button>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="border-b border-[#4B2818]/10 text-left text-xs uppercase text-maruxa-cafe/60">
                <tr>
                  <th className="px-3 py-2">Desde</th>
                  <th className="px-3 py-2 text-right">Ajuste Caja → Planilla</th>
                  <th className="px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#4B2818]/10">
                {vigenciasDemasia.map((vigencia, indice) => (
                  <tr key={vigencia.id || vigencia.vigente_desde}>
                    <td className="px-3 py-3 font-black">{new Date(`${vigencia.vigente_desde}T12:00:00`).toLocaleDateString('es-CL')}</td>
                    <td className="px-3 py-3 text-right font-black">−{Number(vigencia.ajuste_caja_a_planilla).toLocaleString('es-CL', { maximumFractionDigits: 2 })} QQ</td>
                    <td className="px-3 py-3 font-bold text-emerald-800">{indice === 0 ? 'Vigente actual' : 'Histórica'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-8 rounded-[2rem] border border-[#4B2818]/15 bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-black text-maruxa-chocolate">Control de datos maestros</h2>
          <p className="mt-1 text-sm font-bold text-maruxa-cafe/65">
            Revisa inconsistencias sin modificar productos, catálogo ni historial automáticamente.
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { nombre: 'Productos sin unidad base', cantidad: diagnosticoDatos.sinUnidadBase, revision: 'sin_unidad' },
              { nombre: 'Productos sin tipo o fuera de configuración', cantidad: diagnosticoDatos.tipoNoConfigurado, revision: 'tipo_no_configurado' },
              { nombre: 'Cajas sin contenido registrado', cantidad: diagnosticoDatos.cajaSinContenido, revision: 'caja_sin_contenido' },
              { nombre: 'Códigos de proveedor ambiguos', cantidad: diagnosticoDatos.codigosProveedorAmbiguos, revision: 'codigo_proveedor_ambiguo' },
            ].map(({ nombre, cantidad, revision }) => {
              const pendientes = cantidad > 0;
              return (
                <div key={String(nombre)} className={`rounded-xl border p-4 ${pendientes ? 'border-amber-300 bg-amber-50' : 'border-emerald-300 bg-emerald-50'}`}>
                  <p className="text-xs font-black uppercase tracking-wide text-maruxa-cafe/65">{nombre}</p>
                  <p className={`mt-2 text-3xl font-black ${pendientes ? 'text-amber-800' : 'text-emerald-800'}`}>{cantidad}</p>
                  {pendientes ? (
                    <Link
                      href={`/admin/productos?revision=${revision}`}
                      className="mt-3 inline-flex rounded-full bg-amber-800 px-3 py-1.5 text-xs font-black text-white transition hover:bg-amber-950"
                    >
                      Revisar productos
                    </Link>
                  ) : (
                    <p className="mt-1 text-xs font-bold text-emerald-900/75">Correcto</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <button
          type="button"
          onClick={guardarEmpresa}
          className="mt-8 w-full rounded-full border-2 border-[#7A111B] bg-[#A51F2B] px-8 py-5 text-xl font-black text-white shadow-premium transition hover:bg-[#7A111B]"
        >
          Guardar configuración
        </button>
      </div>
    </main>
  );
}
