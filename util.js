export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const diffD = (a, b) => Math.round((pd(a) - pd(b)) / 864e5);

// Dinheiro: dentro do sistema todo valor é guardado em centavos inteiros
// (ex.: 4500 = R$ 45,00). Na borda da API converte-se para reais.
// Nunca some ou compare valores em float: centavos são inteiros exatos.
export const toCents = (reais) => Math.round(Number(reais) * 100);
export const toReais = (cents) => (Number(cents) || 0) / 100;

// Fuso horário: não depender de process.env.TZ ter sido lido na inicialização
// do Node (o libuv pode ignorar mudanças feitas depois do boot). today(),
// nowMin() e localIso() leem o fuso via Intl a cada chamada.
// v1.3.1 (lote 1): cada estabelecimento tem o próprio fuso (tenants.timezone).
// As três funções aceitam o fuso como parâmetro; sem ele, valem o TZ do
// ambiente ou America/Sao_Paulo (tarefas da plataforma, testes).
// CORREÇÃO (07/12/2026): a Vercel define TZ=":UTC" no ambiente, e o Intl
// recusa esse formato ("Invalid time zone specified: :UTC"), derrubando o
// admin. Só vale um fuso IANA válido (Região/Cidade); senão, Brasília.
const tzOk = new Map();
const validTz = (z) => {
  if (!z) return false;
  if (!tzOk.has(z)) { let ok = false; try { new Intl.DateTimeFormat('en-CA', { timeZone: z }); ok = z.includes('/'); } catch { /* inválido */ } tzOk.set(z, ok); }
  return tzOk.get(z);
};
const tzName = (tz) => (validTz(tz) ? tz : validTz(process.env.TZ) ? process.env.TZ : 'America/Sao_Paulo');
const fmtCache = new Map();
const fmt = (tz, kind) => {
  const k = tz + '|' + kind;
  let f = fmtCache.get(k);
  if (!f) {
    f = kind === 'd'
      ? new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
      : new Intl.DateTimeFormat('en-CA', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    fmtCache.set(k, f);
  }
  return f;
};
const parts = (f, d) => Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
export const today = (tz) => fmt(tzName(tz), 'd').format(new Date());
export const nowMin = (tz) => { const p = parts(fmt(tzName(tz), 't'), new Date()); return Number(p.hour) * 60 + Number(p.minute); };
export const hm = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
// Data/hora local "ingênua" (sem fuso embutido) no formato 'YYYY-MM-DDTHH:MM',
// no fuso pedido. Serve para comparar lembretes com "agora" por ordem
// lexicográfica.
export const localIso = (d = new Date(), tz) => {
  const z = tzName(tz), dp = parts(fmt(z, 'd'), d), tp = parts(fmt(z, 't'), d);
  return `${dp.year}-${dp.month}-${dp.day}T${tp.hour}:${tp.minute}`;
};
export const isTimeZone = (tz) => { try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return typeof tz === 'string' && tz.includes('/'); } catch { return false; } };
// Fusos do Brasil oferecidos no painel (o servidor aceita qualquer fuso IANA válido).
export const BR_TIMEZONES = [
  ['America/Sao_Paulo', 'Brasília (SP, RJ, MG, Sul, GO, DF, BA, NE)'], ['America/Manaus', 'Amazonas (Manaus)'],
  ['America/Cuiaba', 'Mato Grosso (Cuiabá)'], ['America/Campo_Grande', 'Mato Grosso do Sul'], ['America/Porto_Velho', 'Rondônia'],
  ['America/Boa_Vista', 'Roraima'], ['America/Rio_Branco', 'Acre'], ['America/Belem', 'Pará (Belém)'], ['America/Noronha', 'Fernando de Noronha'],
];
// Soma minutos a um 'YYYY-MM-DDTHH:MM' tratando-o como data/hora ingênua
// (a conta é feita em UTC para não depender do fuso do processo; o Brasil
// não tem horário de verão desde 2019, então não há salto de 1h no meio).
export const shiftIso = (iso, mins) => {
  const [d, t] = String(iso).split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const u = new Date(Date.UTC(y, mo - 1, da, h, mi + mins));
  return `${u.getUTCFullYear()}-${pad(u.getUTCMonth() + 1)}-${pad(u.getUTCDate())}T${pad(u.getUTCHours())}:${pad(u.getUTCMinutes())}`;
};
export const digits = (s) => String(s || '').replace(/\D/g, '');
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(pd(s)) && ymd(pd(s)) === s;
export const slugify = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export const RESERVED_SLUGS = new Set(['www', 'app', 'admin', 'api', 'assets', 's', 'cadastro', 'entrar', 'mail', 'ftp']);

export const DEFAULT_HOURS = [null, [540, 1140], [540, 1140], [540, 1140], [540, 1140], [540, 1140], [480, 1020]];

export const SUGGESTED_SERVICES = [
  { name: 'Corte', dur: 30, price: 45, desc: 'Tesoura ou máquina, com acabamento na navalha.' },
  { name: 'Barba', dur: 20, price: 35, desc: 'Toalha quente, navalha e balm.' },
  { name: 'Corte + Barba', dur: 45, price: 70, desc: 'O combo mais pedido.' },
  { name: 'Sobrancelha', dur: 15, price: 20, desc: 'Na navalha ou na pinça.' },
];
