import { createHash, randomBytes } from 'node:crypto';

export function crearEnlaceRetiro(ahora = new Date()) {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    hash: hashEnlaceRetiro(token),
    expira: new Date(ahora.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  };
}

export function hashEnlaceRetiro(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return '';
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function urlEnlaceRetiro(token: string) {
  if (!hashEnlaceRetiro(token)) throw new Error('Enlace de retiro inválido.');
  return `https://www.panaderiamaruxa.cl/completar-pedido#${token}`;
}
