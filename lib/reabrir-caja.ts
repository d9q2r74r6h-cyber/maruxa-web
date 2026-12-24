export type PerfilReapertura = { empresa_id: string | null; funcionario_id: string | null; rol: string; activo: boolean };
export type CajaReabierta = { id: string; fecha: string; estado: 'borrador'; cerrado_en: null };

export type OperacionesReapertura = {
  usuario: () => Promise<{ id: string } | null>;
  perfil: (id: string) => Promise<PerfilReapertura | null>;
  reabrir: (empresaId: string, fecha: string) => Promise<CajaReabierta | null>;
  auditar: (usuarioId: string, perfil: PerfilReapertura, caja: CajaReabierta) => Promise<boolean>;
};

export async function ejecutarReapertura(fecha: unknown, operaciones: OperacionesReapertura) {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return { ok: false as const, status: 400, error: 'Fecha de caja inválida.' };
  }
  const fechaValidada = new Date(`${fecha}T00:00:00Z`);
  if (Number.isNaN(fechaValidada.getTime()) || fechaValidada.toISOString().slice(0, 10) !== fecha) {
    return { ok: false as const, status: 400, error: 'Fecha de caja inválida.' };
  }
  const usuario = await operaciones.usuario();
  if (!usuario) return { ok: false as const, status: 401, error: 'Tu sesión ha expirado. Vuelve a ingresar.' };
  const perfil = await operaciones.perfil(usuario.id);
  if (!perfil?.activo || !perfil.empresa_id || !['administrador', 'superadmin'].includes(perfil.rol)) {
    return { ok: false as const, status: 403, error: 'Solo un administrador puede reabrir la caja.' };
  }
  const caja = await operaciones.reabrir(perfil.empresa_id, fecha);
  if (!caja) return { ok: false as const, status: 409, error: 'La caja ya no está cerrada o no está disponible. Actualiza la página.' };
  let auditoriaGuardada = false;
  try { auditoriaGuardada = await operaciones.auditar(usuario.id, perfil, caja); } catch { /* La reapertura ya fue guardada. */ }
  return { ok: true as const, caja, auditoriaGuardada };
}
