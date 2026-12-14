export type DatosTurno = {
  amasado: number;
  masaOcupa: number;
  masaQueda: number;
  panRacion: number;
  panSobrante?: number;
  panSobranteAnterior?: number;
  merma?: number;
  cacho?: number;
  centeno?: number;
  meson?: number;
  otroskg?: number;
  repartos?: number[];
};

export type DatosPlanillaRinde = {
  primera: DatosTurno;
  segunda: DatosTurno;
  panSobrante: number;
};

function n(valor: number | undefined) {
  const numero = Number(valor || 0);
  return Number.isFinite(numero) ? numero : 0;
}

/** Un cero guardado en el turno es un valor real, no un dato histórico faltante. */
export function completarDatosHistoricos<T extends object>(actual: T, historico: T): T {
  const resultado = { ...actual } as Record<string, unknown>;
  Object.entries(historico).forEach(([campo, valor]) => {
    if (campo !== 'pan_sobra' && typeof valor === 'number' && Number(resultado[campo] || 0) === 0 && valor !== 0) {
      resultado[campo] = valor;
    }
  });
  return resultado as T;
}

export function kilosConProductosIncluidos(
  turno: {
    kilos?: number | null;
    pan_racion?: number | null;
    reparto?: number | null;
    otroskg?: number | null;
    merma?: number | null;
    cacho?: number | null;
    pan_sobra?: number | null;
  },
  panSobranteAnterior = 0
) {
  const kilosGuardados = Number(turno.kilos || 0);
  const componentes = [turno.pan_racion, turno.reparto, turno.otroskg, turno.merma, turno.cacho, turno.pan_sobra, panSobranteAnterior];
  if (componentes.reduce<number>((total, valor) => total + Math.abs(Number(valor || 0)), 0) <= 0) return kilosGuardados;
  return Number((
    Number(turno.pan_racion || 0) + Number(turno.reparto || 0) + Number(turno.otroskg || 0) +
    Number(turno.merma || 0) + Number(turno.cacho || 0) + Number(turno.pan_sobra || 0) -
    Number(panSobranteAnterior || 0)
  ).toFixed(2));
}

export function ajusteDeMasa(masaOcupa: number, masaQueda: number) {
  return Number(
    ((((n(masaOcupa) - n(masaQueda)) / 100) / 3) * 2).toFixed(2)
  );
}

// EasyPan registra medio saco como .5 y lo convierte a dos amasadas.
export function calcularFactorAmasado(
  amasado: number,
  masaOcupa: number,
  masaQueda: number
) {
  const ajusteMasa = ajusteDeMasa(masaOcupa, masaQueda);
  const texto = String(n(amasado));

  if (texto.includes('.')) {
    const [entero, decimal] = texto.split('.');
    return (
      Number(entero || 0) +
      (Number(`0.${decimal || 0}`) + ajusteMasa) * 2
    );
  }

  return n(amasado) + ajusteMasa * 2;
}

function resultado(kilos: number, factorAmasado: number) {
  const rinde = factorAmasado > 0 ? kilos / factorAmasado : 0;

  return {
    kilos: Number(kilos.toFixed(2)),
    factorAmasado: Number(factorAmasado.toFixed(2)),
    rinde: Number(rinde.toFixed(2)),
    estadoRinde: clasificarRinde(rinde),
  };
}

/** El rinde del día usa los mismos kilos y sacos ajustados de cada turno. */
export function resumirRindePorTurnos(turnos: { kilos: number; factor: number }[]) {
  const kilos = turnos.reduce((total, turno) => total + n(turno.kilos), 0);
  const factor = turnos.reduce((total, turno) => total + n(turno.factor), 0);
  return resultado(kilos, factor);
}

export function calcularTurno(turno: DatosTurno) {
  const kilosRepartos =
    turno.repartos?.reduce((total, valor) => total + n(valor), 0) || 0;
  const kilos =
    n(turno.panRacion) +
    n(turno.otroskg) +
    kilosRepartos +
    n(turno.merma) +
    n(turno.cacho) +
    n(turno.panSobrante) -
    n(turno.panSobranteAnterior);

  return resultado(
    kilos,
    calcularFactorAmasado(turno.amasado, turno.masaOcupa, turno.masaQueda)
  );
}

export function calcularPlanillaRinde(datos: DatosPlanillaRinde) {
  const repartosPrimera =
    datos.primera.repartos?.reduce((total, valor) => total + n(valor), 0) || 0;
  const repartosSegunda =
    datos.segunda.repartos?.reduce((total, valor) => total + n(valor), 0) || 0;

  const kilosPrimera =
    n(datos.primera.panRacion) +
    n(datos.primera.otroskg) +
    repartosPrimera +
    n(datos.primera.merma) +
    n(datos.primera.cacho) +
    n(datos.panSobrante);
  const kilosSegunda =
    n(datos.segunda.panRacion) -
    n(datos.panSobrante) +
    n(datos.segunda.otroskg) +
    repartosSegunda +
    n(datos.segunda.merma) +
    n(datos.segunda.cacho) +
    n(datos.segunda.panSobrante);

  const primera = resultado(
    kilosPrimera,
    calcularFactorAmasado(
      datos.primera.amasado,
      datos.primera.masaOcupa,
      datos.primera.masaQueda
    )
  );
  const segunda = resultado(
    kilosSegunda,
    calcularFactorAmasado(
      datos.segunda.amasado,
      datos.segunda.masaOcupa,
      datos.segunda.masaQueda
    )
  );

  const total = resultado(
    kilosPrimera + kilosSegunda,
    calcularFactorAmasado(datos.primera.amasado, datos.primera.masaOcupa, datos.primera.masaQueda) +
      calcularFactorAmasado(datos.segunda.amasado, datos.segunda.masaOcupa, datos.segunda.masaQueda)
  );

  return { primera, segunda, total };
}

export function clasificarRinde(rinde: number) {
  if (rinde >= 64) return 'ideal';
  if (rinde >= 63) return 'aceptable';
  return 'bajo';
}
