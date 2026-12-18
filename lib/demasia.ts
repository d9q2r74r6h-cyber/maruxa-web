/**
 * Reglas únicas para comparar la demasía entre Caja y Planilla.
 *
 * Los QQ enteros coinciden entre Caja y Planilla. Para valores fraccionarios,
 * se aplica el ajuste vigente (0,25 QQ por defecto).
 * Esta equivalencia se usa sólo para cruces y alertas; no modifica los valores
 * históricos que cada módulo guarda.
 */
export const AJUSTE_QQ_CAJA_A_PLANILLA = 0.25;

export type ReglaDemasia = {
  ajusteCajaAPlanilla: number;
};

export const REGLA_DEMASIA_PREDETERMINADA: ReglaDemasia = {
  ajusteCajaAPlanilla: AJUSTE_QQ_CAJA_A_PLANILLA,
};

function numeroSeguro(valor: unknown) {
  const numero = Number(valor ?? 0);
  return Number.isFinite(numero) ? numero : 0;
}

function redondearQq(valor: number) {
  return Number(valor.toFixed(2));
}

export function calcularDemasiaPlanilla(amasado: unknown, panaderos: unknown) {
  return redondearQq(numeroSeguro(amasado) - numeroSeguro(panaderos) * 2);
}

function ajusteSeguro(regla?: Partial<ReglaDemasia>) {
  if (regla?.ajusteCajaAPlanilla === undefined || regla.ajusteCajaAPlanilla === null) {
    return AJUSTE_QQ_CAJA_A_PLANILLA;
  }
  const ajuste = numeroSeguro(regla?.ajusteCajaAPlanilla);
  return ajuste >= 0 ? ajuste : AJUSTE_QQ_CAJA_A_PLANILLA;
}

export function demasiaCajaAPlanilla(
  demasiaCaja: unknown,
  regla: Partial<ReglaDemasia> = REGLA_DEMASIA_PREDETERMINADA
) {
  const valorCaja = Math.max(0, numeroSeguro(demasiaCaja));
  if (Number.isInteger(valorCaja)) return valorCaja;
  return redondearQq(Math.max(0, valorCaja - ajusteSeguro(regla)));
}

export function compararDemasia(
  amasado: unknown,
  panaderos: unknown,
  demasiaCaja: unknown,
  regla: Partial<ReglaDemasia> = REGLA_DEMASIA_PREDETERMINADA
) {
  const esperadaPlanilla = calcularDemasiaPlanilla(amasado, panaderos);
  const cajaEnPlanilla = demasiaCajaAPlanilla(demasiaCaja, regla);

  return {
    esperadaPlanilla,
    cajaEnPlanilla,
    diferencia: redondearQq(cajaEnPlanilla - esperadaPlanilla),
  };
}
