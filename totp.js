// v1.3.5 (lote 5): verificação em duas etapas (TOTP, RFC 6238).
// Funciona com Google Authenticator, Microsoft Authenticator, 1Password,
// Authy etc.: código de 6 dígitos que muda a cada 30 segundos.
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function hotp(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const off = h[h.length - 1] & 15;
  const code = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(code % 1e6).padStart(6, '0');
}

export const totpStep = (ms = Date.now()) => Math.floor(ms / 30000);
export const totp = (secret, ms = Date.now()) => hotp(secret, totpStep(ms));

// Confere o código aceitando um passo antes e um depois (relógio do celular
// um pouco adiantado ou atrasado). Devolve o passo usado, para o servidor
// recusar o mesmo código duas vezes (proteção contra reaproveitamento), ou
// null se não confere.
export function verifyTotp(secret, code, { lastStep = -1, ms = Date.now() } = {}) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6 || !secret) return null;
  const now = totpStep(ms);
  for (const s of [now - 1, now, now + 1]) {
    if (s <= lastStep) continue;
    const exp = hotp(secret, s);
    if (crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(c))) return s;
  }
  return null;
}

export const otpauthUri = (secret, account, issuer) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

// Códigos de recuperação: 8 códigos de uso único, mostrados uma vez só. No
// banco fica só o hash.
export const newRecoveryCodes = () => Array.from({ length: 8 }, () => {
  const s = base32Encode(crypto.randomBytes(5)).slice(0, 8).toLowerCase();
  return s.slice(0, 4) + '-' + s.slice(4);
});
export const hashRecovery = (code) => crypto.createHash('sha256').update(String(code).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');
