import crypto from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [, s, h] = String(stored).split('$');
    const expected = Buffer.from(h, 'base64');
    const got = crypto.scryptSync(String(password), Buffer.from(s, 'base64'), expected.length, SCRYPT);
    return crypto.timingSafeEqual(expected, got);
  } catch {
    return false;
  }
}

// "Versão da senha": muda quando a senha muda, e derruba sessões antigas.
export const passwordVersion = (hash) => crypto.createHash('sha256').update(hash).digest('base64url').slice(0, 10);

export function signToken(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readToken(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignora cookie malformado */ }
    }
  }
  return out;
}

export const randomPassword = () => crypto.randomBytes(9).toString('base64url');

// CORREÇÃO (04/12/2026, C4): token de recuperação de senha. O token em claro só
// existe na mão de quem pediu (ou no canal de entrega configurado); no banco
// fica só o hash SHA-256, como senha, vazar o banco não vaza o reset.
export const generateResetToken = () => crypto.randomBytes(32).toString('base64url');
export const hashResetToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
export function verifyResetToken(token, storedHash) {
  try {
    const got = Buffer.from(hashResetToken(token), 'utf8');
    const expected = Buffer.from(String(storedHash), 'utf8');
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  } catch { return false; }
}
