export class HttpError extends Error {
  // code (opcional, v1.3.0): identificador estável para o frontend reagir a
  // um erro específico (ex.: 'terms' = falta aceitar os termos).
  constructor(status, message, code) { super(message); this.status = status; if (code) this.code = code; }
}
export const bad = (m) => new HttpError(400, m);
export const unauthorized = (m = 'Entre na sua conta para continuar.') => new HttpError(401, m);
export const forbidden = (m = 'Você não tem acesso a isso.') => new HttpError(403, m);
export const notFound = (m = 'Não encontrado.') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);

// Validação de entrada. `label` vai na mensagem de erro: "Preencha o nome."
export function str(v, label, { min = 1, max = 200 } = {}) {
  const s = v == null ? '' : String(v).trim();
  if (s.length < min) throw bad(min <= 1 ? `Preencha ${label}.` : `${cap(label)} precisa ter pelo menos ${min} caracteres.`);
  if (s.length > max) throw bad(`${cap(label)} pode ter no máximo ${max} caracteres.`);
  return s;
}
export function optStr(v, label, max = 200) { return v == null || v === '' ? '' : str(v, label, { min: 0, max }); }
export function num(v, label, { min = -Infinity, max = Infinity } = {}) {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw bad(`${cap(label)} inválido.`);
  return n;
}
export function int(v, label, opts) { const n = num(v, label, opts); if (!Number.isInteger(n)) throw bad(`${cap(label)} inválido.`); return n; }
export function id(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw bad('Identificador inválido.');
  return n;
}
export function email(v) {
  const s = str(v, 'o e-mail', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Digite um e-mail válido, como nome@empresa.com.br.');
  return s;
}
const cap = (s) => s.replace(/^(o|a|os|as|seu|sua) /, '').replace(/^./, (c) => c.toUpperCase());
