export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const diffD = (a, b) => Math.round((pd(a) - pd(b)) / 864e5);
export const today = () => ymd(new Date());
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
export const hm = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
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
