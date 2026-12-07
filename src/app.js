/* agendaí, frontend da página inicial, vitrine pública, painel e admin. Sem dependências. */
'use strict';

/* ============ utilidades ============ */
const BOOT = (() => { try { return JSON.parse(document.querySelector('meta[name="boot"]').content); } catch { return { mode: 'notfound' }; } })();
const MODE = BOOT.mode;
const DOW = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DOWS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESC = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const brl = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlk = (n) => n >= 1000 ? 'R$ ' + (n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: n >= 10000 ? 0 : 1 }) + ' mil' : 'R$ ' + Math.round(n);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffD = (a, b) => Math.round((pd(a) - pd(b)) / 864e5);
const hm = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const mh = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
const today = () => ymd(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const fdur = (m) => m >= 60 ? Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'min' : '') : m + ' min';
const fd = (s) => { const d = pd(s); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
const fdl = (s) => { const d = pd(s); return DOW[d.getDay()].toLowerCase() + ', ' + d.getDate() + ' de ' + MES[d.getMonth()]; };
const capF = (s) => s.replace(/^./, (c) => c.toUpperCase());
const ini = (n) => String(n).split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const monthKey = (s) => s.slice(0, 7);
// CORREÇÃO (06/12/2026, P2/M16): largura das barras (.prog, .hbar, .bar)
// em passos de 5%, o CSP não permite mais atributo style inline, então a
// largura vira classe (w0, w5, …, w100) em vez de width em % no atributo.
// CORREÇÃO (06/12/2026, v1.2.9/D1): o helper já devolve a classe completa
// ('w25'), mas os templates prefixavam outro 'w' ("ww25", classe
// inexistente), todas as barras ficavam em 100% do trilho. Os templates
// agora usam só ${w5(...)}.
const w5 = (p) => 'w' + Math.max(0, Math.min(100, Math.round(p / 5) * 5));
// CORREÇÃO (06/12/2026, P2/M22): singular/plural, "1 lançamento", não
// "1 lançamentos".
const plu = (n, one, many) => (n === 1 ? one : many);

/* ============ marca & ícones ============ */
function brandMarkSvg(size = 26) {
  return `<svg class="ag-mark" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <rect width="64" height="64" rx="15" fill="#0047FF"/>
    <path d="M 43.45 36.18 A 13.5 13.5 0 1 1 28.82 21.55" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" fill="none"/>
    <path d="M 32 33 L 45.5 19.5" stroke="#FFD02F" stroke-width="7" stroke-linecap="round"/>
  </svg>`;
}
function brandWordSvg() {
  return `<svg class="ag-word" viewBox="-2 0 318 96" fill="none" aria-label="agendaí">
    <g stroke="currentColor" stroke-width="9" fill="none">
      <circle cx="20.25" cy="52" r="16"/><line x1="36.25" y1="32" x2="36.25" y2="72"/>
      <g transform="translate(49,0)"><circle cx="20.25" cy="52" r="16"/><path d="M 36.25 32 L 36.25 73 A 16 16 0 0 1 20.25 89 A 16 16 0 0 1 6.5 81"/></g>
      <g transform="translate(98,0)"><line x1="4.4" y1="50" x2="36.1" y2="50" stroke-width="8.5"/><path d="M 36.25 52 A 16 16 0 1 0 31.36 63.51"/></g>
      <g transform="translate(147,0)"><line x1="4.25" y1="32" x2="4.25" y2="72"/><path d="M 4.25 49.75 A 14 14 0 0 1 32.25 49.75 L 32.25 72"/></g>
      <g transform="translate(192,0)"><circle cx="20.25" cy="52" r="16"/><line x1="36.25" y1="12" x2="36.25" y2="72"/></g>
      <g transform="translate(241,0)"><circle cx="20.25" cy="52" r="16"/><line x1="36.25" y1="32" x2="36.25" y2="72"/></g>
      <g transform="translate(291,0)"><line x1="4.25" y1="32" x2="4.25" y2="72"/></g>
    </g>
    <path d="M 292.5 24.5 L 302.5 11.5 L 310.5 11.5 L 298.5 24.5 Z" fill="var(--accent)"/>
  </svg>`;
}
function brandLogo(name) {
  const n = name || 'agendaí';
  if (n.toLowerCase() === 'agendaí' || n.toLowerCase() === 'agendai') return brandMarkSvg() + brandWordSvg();
  return brandMarkSvg() + `<span>${esc(n)}</span>`;
}
const NAV_IC = {
  inicio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  agenda: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  clientes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  servicos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
  equipe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>',
  integracoes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>',
  suporte: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>',
  indicacoes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12v10H4V12"/><path d="M2 7h20v5H2z"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>',
  conversas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  caixa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="13" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><circle cx="12" cy="13.5" r="2.5"/></svg>',
  financeiro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
  lembretes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
  espera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  relatorios: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>',
  site: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  geral: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
  contas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  planos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
  auditoria: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  config: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
};

async function api(method, url, body) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
  let r;
  try { r = await fetch(url, opts); } catch { throw Object.assign(new Error('Sem conexão com o servidor. Confira a internet e tente de novo.'), { status: 0 }); }
  let data = null;
  try { data = await r.json(); } catch { /* resposta sem JSON */ }
  if (!r.ok) throw Object.assign(new Error((data && data.error) || 'Algo deu errado. Tente de novo.'), { status: r.status, code: data && data.code });
  return data;
}

/* ============ estado ============ */
let S = null, IDX = null;
const ui = {
  loading: true, logged: false, mustChange: false, fatal: null, pane: 'inicio', apane: 'geral', confirm: null, modal: null, bk: null, toast: null, err: null, focus: null, busy: false,
  agMonth: today().slice(0, 7), agDay: today(), agStaff: 'all', fin: 'atual', cliQ: '', cliF: 'todos', accF: 'todos',
  remRules: null, remWebhook: false, remUpcoming: null, remLog: null, remReqs: null, wlList: null, wlF: 'aguardando', repData: null, repPeriod: '90', wlPrefill: null, wlManual: {},
  // CORREÇÃO (06/12/2026, v1.2.9/D4): erro do último carregamento de cada
  // painel de dados (null = sem erro). Sem isso, a falha de rede virava
  // "Carregando…" para sempre.
  remErr: null, wlErr: null, repErr: null,
  remLogPage: 1, remLogTotal: 0, remReqsPage: 1, remReqsTotal: 0, wlPage: 1, wlTotal: 0,
  // v1.3.0: aceite dos termos, avaliação pelo link e auditoria do admin.
  needTerms: false, totpTicket: null, tfaForce: false, tfa: null, sx: null, sxErr: null, refs: null, intg: null, intgErr: null, newKey: null, newWhSecret: null, whLogId: null, whLog: null, sup: null, supId: null, supMsgs: null, supTicket: null, supNew: false, asup: null, asupId: null, asupF: '', arefs: null, convs: null, convMsgs: null, convKey: null, convErr: null, convUnread: 0, convChannel: null, wa: null, waErr: null, waProv: null, rv: null, mg: null, repRet: null, repOrg: null, cliTag: '', impText: '', impResult: null, cpkgs: null, quotes: null, pkgCatalog: null, qv: null, cash: null, cashErr: null, cashDate: null, pay: null, team: null, teamErr: null, audList: null, audErr: null, audPage: 1, audTotal: 0, audTenant: '',
};
const reindex = () => { IDX = null; };
function idx() { if (!IDX) { IDX = {}; for (const a of S.appts || []) (IDX[a.date] || (IDX[a.date] = [])).push(a); } return IDX; }
const on = (date) => idx()[date] || [];
const svc = (id) => S.services.find((x) => x.id === id);
const stf = (id) => S.staff.find((x) => x.id === id);
const cli = (id) => S.clients.find((x) => x.id === id);
const svcNames = (a) => a.serviceIds.map((i) => (svc(i) || {}).name || 'Serviço removido').join(' + ');
const hoursOf = (date) => S.shop.hours[pd(date).getDay()];
const activeStaff = () => S.staff.filter((s) => s.active);
const live = (a) => a.status !== 'cancelado';
const upsert = (list, obj) => { const i = list.findIndex((x) => x.id === obj.id); if (i >= 0) list[i] = obj; else list.push(obj); };

/* ============ regras de agenda ============ */
function busy(date, staffId, start, dur, ignore) {
  return on(date).some((a) => a.id !== ignore && a.staffId === staffId && live(a) && a.start < start + dur && start < a.start + a.dur)
    || S.blocks.some((b) => b.date === date && (!b.staffId || b.staffId === staffId) && b.from < start + dur && start < b.to);
}
function freeSlots(date, dur) {
  const h = hoursOf(date), T = today(); if (!h || date < T) return 0;
  let n = 0;
  for (let t = h[0]; t + dur <= h[1]; t += 30) {
    if (date === T && t < nowMin() + 10) continue;
    if (activeStaff().some((s) => !busy(date, s.id, t, dur))) n++;
  }
  return n;
}
function openStatus() {
  const d = new Date(), h = S.shop.hours[d.getDay()], n = nowMin();
  if (h && n >= h[0] && n < h[1]) return { open: true, txt: 'Aberto agora, fecha às ' + hm(h[1]) };
  for (let i = 0; i < 8; i++) {
    const dd = new Date(d); dd.setDate(d.getDate() + i); const hh = S.shop.hours[dd.getDay()];
    if (hh && (i > 0 || n < hh[0])) return { open: false, txt: 'Fechado, abre ' + (i === 0 ? 'hoje' : i === 1 ? 'amanhã' : DOW[dd.getDay()].toLowerCase()) + ' às ' + hm(hh[0]) };
  }
  return { open: false, txt: 'Fechado' };
}

/* ============ métricas ============ */
function range(p) {
  const T = today(), d = pd(T);
  if (p === 'anterior') return [ymd(new Date(d.getFullYear(), d.getMonth() - 1, 1)), ymd(new Date(d.getFullYear(), d.getMonth(), 0)), 'mês passado'];
  if (p === '3m') return [ymd(new Date(d.getFullYear(), d.getMonth() - 2, 1)), T, 'últimos 3 meses'];
  return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), T, 'este mês'];
}
function apptsIn(from, to) { const out = []; for (const k in idx()) if (k >= from && k <= to) out.push(...idx()[k]); return out; }
function fin(from, to) {
  const ap = apptsIn(from, to), done = ap.filter((a) => a.status === 'concluido');
  const revenue = done.reduce((s, a) => s + a.price, 0);
  // v1.3.2: comissão congelada no atendimento (commissionPct); atendimentos
  // antigos, sem o valor congelado, usam o percentual atual.
  const byStaff = S.staff.map((s) => { const mine = done.filter((a) => a.staffId === s.id), rev = mine.reduce((x, a) => x + a.price, 0); return { s, count: mine.length, rev, com: mine.reduce((x, a) => x + a.price * (a.commissionPct ?? s.commission ?? 0) / 100, 0) }; });
  const commissions = byStaff.reduce((x, b) => x + b.com, 0);
  const exps = S.expenses.filter((e) => e.date >= from && e.date <= to), expenses = exps.reduce((x, e) => x + e.amount, 0);
  const bySvc = {};
  done.forEach((a) => a.serviceIds.forEach((id) => { const sv = svc(id); const k = sv ? sv.name : 'Removido'; bySvc[k] = (bySvc[k] || 0) + (sv ? sv.price : 0); }));
  return { revenue, commissions, expenses, exps, net: revenue - commissions - expenses, count: done.length, ticket: done.length ? revenue / done.length : 0, byStaff, bySvc, miss: ap.filter((a) => a.status === 'faltou').length };
}
function clientStats() {
  const st = {}; S.clients.forEach((c) => { st[c.id] = { visits: 0, spent: 0, miss: 0, last: null, next: null }; });
  const T = today();
  for (const a of S.appts) {
    const x = st[a.clientId]; if (!x) continue;
    if (a.status === 'concluido') { x.visits++; x.spent += a.price; if (!x.last || a.date > x.last) x.last = a.date; }
    if (a.status === 'faltou') x.miss++;
    if (a.status === 'confirmado' && a.date >= T && (!x.next || a.date < x.next)) { x.next = a.date; x.nextConfirmed = !!a.confirmedAt; }
  }
  return st;
}
const isLapsed = (x) => x.last && !x.next && diffD(today(), x.last) >= 45;
// v1.3.3 (lote 3): etapa do funil, calculada pela agenda.
function stageOf(x) {
  if (!x) return 'novo';
  if (x.next) return x.nextConfirmed ? 'confirmado' : 'agendado';
  if (!x.last) return 'novo';
  return diffD(today(), x.last) >= 45 ? 'sumido' : 'atendido';
}
const STAGES_CLI = [['novo', 'Novos'], ['agendado', 'Agendados'], ['confirmado', 'Confirmaram'], ['atendido', 'Atendidos'], ['sumido', 'Sumidos']];
// CORREÇÃO (06/12/2026, P2): "Faltam muito" era só miss >= 2, com ~40
// clientes e 1.752 agendamentos na janela de 90 dias, 29 de 40 clientes
// tinham 2+ faltas e o filtro não dizia nada. Agora exige também taxa:
// faltar em pelo menos 15% das visitas do período. Medido na demo:
// 29 clientes com 2+ faltas → 4 com taxa >= 15%.
const faltamMuito = (x) => x.miss >= 2 && x.miss / (x.visits + x.miss) >= 0.15;

// v1.3.7: ramos de atividade (o servidor tem a mesma lista, com os serviços sugeridos).
const NICHE_LIST = [['barbearia', 'Barbearia'], ['salao', 'Salão de beleza'], ['estetica', 'Estética e depilação'], ['unhas', 'Manicure e pedicure'], ['sobrancelha', 'Sobrancelha e cílios'], ['massoterapia', 'Massoterapia'], ['tatuagem', 'Tatuagem e piercing'], ['pet', 'Banho e tosa (pet)'], ['aulas', 'Aulas e personal'], ['terapias', 'Terapias e consultório'], ['outro', 'Outro ramo']];
const nicheLabel = (v) => (NICHE_LIST.find((n) => n[0] === v) || [, ''])[1];

/* ============ fotos (v1.3.8) ============ */
// Foto do profissional, ou as iniciais quando não tem foto.
const avatar = (p, cls = 'ph-av') => p && p.photoUrl ? `<img class="${cls} is-img" src="${esc(p.photoUrl)}" alt="">` : `<div class="${cls}">${ini((p && p.name) || '?')}</div>`;
// Reduz e recorta a foto no navegador antes de enviar (WebP ou JPEG).
const MEDIA_SPEC = { logo: [512, 512, 280000], cover: [1800, 600, 850000], staff: [400, 400, 230000] };
async function shrinkImage(file, kind) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Escolha uma foto JPG, PNG ou WebP.');
  if (file.size > 20e6) throw new Error('Foto grande demais (máximo 20 MB).');
  if (typeof createImageBitmap !== 'function') throw new Error('Seu navegador não consegue preparar a foto. Atualize o navegador e tente de novo.');
  const [W, H, max] = MEDIA_SPEC[kind];
  const bmp = await createImageBitmap(file);
  const want = W / H, have = bmp.width / bmp.height;
  let sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
  if (have > want) { sw = bmp.height * want; sx = (bmp.width - sw) / 2; } else { sh = bmp.width / want; sy = (bmp.height - sh) / 2; }
  const outW = Math.round(Math.min(W, sw)), outH = Math.round(outW / want);
  const c = document.createElement('canvas'); c.width = outW; c.height = outH;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, sx, sy, sw, sh, 0, 0, outW, outH);
  if (bmp.close) bmp.close();
  for (const q of [0.86, 0.75, 0.62, 0.5]) {
    let d = c.toDataURL('image/webp', q);
    if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/jpeg', q);
    if (d.length * 0.75 <= max) return d;
  }
  throw new Error('Não consegui deixar a foto leve o bastante. Tente outra imagem.');
}
async function uploadMedia(file, kind, staffId) {
  ui.mediaBusy = kind + (staffId || ''); render();
  try {
    const data = await shrinkImage(file, kind);
    const r = await api('POST', '/api/app/media', { kind, data, staffId });
    if (kind === 'logo') S.shop.logoUrl = r.url;
    else if (kind === 'cover') S.shop.coverUrl = r.url;
    else { const st = S.staff.find((x) => x.id === staffId); if (st) st.photoUrl = r.url; }
    toast(kind === 'cover' ? 'Banner atualizado.' : 'Foto atualizada.');
  } catch (e) { toast(e.message); }
  ui.mediaBusy = null; render();
}
const fileBtn = (label, kind, staffId = '') => `<label class="btn sm ${ui.mediaBusy === kind + staffId ? 'is-busy' : ''}">${ui.mediaBusy === kind + staffId ? 'Enviando…' : label}<input type="file" class="u-file" accept="image/jpeg,image/png,image/webp" data-chg="media-file" data-kind="${kind}" data-staff="${staffId}"></label>`;
function photosCard() {
  const sh = S.shop;
  return `<div class="card u-col"><h2>Fotos da página</h2>
    <p class="mut u-m0 u-f13">A foto de perfil aparece no topo da sua página, no link que o cliente recebe e no painel. O banner fica no alto da página de agendamento. Use fotos suas ou com autorização de quem aparece nelas.</p>
    <div class="media-grid">
      <div class="media-item"><div class="media-logo">${sh.logoUrl ? `<img src="${esc(sh.logoUrl)}" alt="Foto de perfil atual">` : `<span>${ini(sh.name)}</span>`}</div>
        <div class="u-col6"><b>Foto de perfil</b><small class="mut">Quadrada, de preferência 500 × 500. Se não for, cortamos no centro.</small><div class="row u-wrap">${fileBtn(sh.logoUrl ? 'Trocar foto' : 'Enviar foto', 'logo')}${sh.logoUrl ? confBtn('media-del', 'Remover', 'Remover foto', 'btn sm danger', 'logo') : ''}</div></div></div>
      <div class="media-item media-wide"><div class="media-cover">${sh.coverUrl ? `<img src="${esc(sh.coverUrl)}" alt="Banner atual">` : '<span>Sem banner</span>'}</div>
        <div class="u-col6"><b>Banner</b><small class="mut">Foto horizontal, de preferência 1800 × 600 (o ambiente, a fachada, um trabalho seu).</small><div class="row u-wrap">${fileBtn(sh.coverUrl ? 'Trocar banner' : 'Enviar banner', 'cover')}${sh.coverUrl ? confBtn('media-del', 'Remover', 'Remover banner', 'btn sm danger', 'cover') : ''}</div></div></div>
    </div></div>`;
}

/* ============ gráficos ============ */
// v1.3.7: escala mínima de R$ 100 (com tudo zerado, o eixo mostrava R$ 1, R$ 1, R$ 0…).
function niceMax(max) { const m = Math.max(100, max); const step = Math.pow(10, Math.floor(Math.log10(m))); return Math.ceil(m / step) * step; }
function barChart(groups, series, colors) {
  if (!groups.some((g) => g.vals.some((v) => v > 0))) return '<div class="empty chart-empty">Sem movimento nos últimos meses. As barras aparecem conforme você registra atendimentos e despesas.</div>';
  const W = 640, H = 210, pl = 56, pb = 26, pt = 10, pr = 8, nice = niceMax(Math.max(1, ...groups.flatMap((g) => g.vals)));
  const gw = (W - pl - pr) / groups.length, bw = Math.min(28, (gw - 14) / series.length);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.join(' e '))} por mês">`;
  for (let i = 0; i <= 4; i++) { const v = nice * i / 4, y = pt + (H - pt - pb) * (1 - i / 4); s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${pl - 8}" y="${y + 4}" text-anchor="end">${brlk(v)}</text>`; }
  groups.forEach((g, gi) => {
    const x0 = pl + gi * gw + (gw - bw * series.length - 4 * (series.length - 1)) / 2;
    g.vals.forEach((v, vi) => { const h = (H - pt - pb) * v / nice; s += `<rect x="${x0 + vi * (bw + 4)}" y="${H - pb - h}" width="${bw}" height="${Math.max(0, h)}" rx="3" fill="${colors[vi]}"><title>${esc(g.label)}, ${esc(series[vi])}: ${brl(v)}</title></rect>`; });
    s += `<text x="${pl + gi * gw + gw / 2}" y="${H - 8}" text-anchor="middle">${esc(g.label)}</text>`;
  });
  return s + '</svg>';
}
function areaChart(points) {
  const W = 640, H = 200, pl = 56, pb = 26, pt = 12, pr = 12, nice = niceMax(Math.max(1, ...points.map((p) => p.v)));
  const X = (i) => pl + (W - pl - pr) * i / (points.length - 1), Y = (v) => pt + (H - pt - pb) * (1 - v / nice);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="MRR nos últimos 12 meses">`;
  for (let i = 0; i <= 4; i++) { const v = nice * i / 4, y = Y(v); s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${pl - 8}" y="${y + 4}" text-anchor="end">${brlk(v)}</text>`; }
  const line = points.map((p, i) => (i ? 'L' : 'M') + X(i) + ' ' + Y(p.v)).join(' ');
  s += `<path d="${line} L${X(points.length - 1)} ${H - pb} L${X(0)} ${H - pb} Z" fill="var(--accent)" opacity=".12"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`;
  points.forEach((p, i) => { s += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${esc(p.l)}</text>`; });
  const L = points.length - 1; s += `<circle cx="${X(L)}" cy="${Y(points[L].v)}" r="5" fill="var(--accent)"/>`;
  return s + '</svg>';
}

/* ============ render ============ */
function render() {
  const app = document.getElementById('app');
  let body;
  if (ui.fatal) body = `<div class="maint"><div><h2>${esc(ui.fatal.title)}</h2><p class="mut">${esc(ui.fatal.text)}</p></div></div>`;
  else if (ui.loading) body = '<div class="loading">Carregando…</div>';
  else if (MODE === 'site') body = siteView();
  else if (MODE === 'painel') body = ui.logged ? topBar() + shell(painelNav(), painelPane()) : topBar() + loginView('painel');
  else if (MODE === 'admin') body = ui.logged ? topBar() + shell(adminNav(), adminPane()) : topBar() + loginView('admin');
  else if (MODE === 'home') body = homeView();
  else if (MODE === 'cadastro') body = topBar() + signupView();
  else if (MODE === 'avaliar') body = topBar() + reviewView();
  else if (MODE === 'gerenciar') body = topBar() + manageView();
  else if (MODE === 'orcamento') body = topBar() + quoteView();
  else if (MODE === 'termos' || MODE === 'privacidade') body = topBar() + legalView(MODE);
  else if (MODE === 'tv') body = tvView();
  else body = `<div class="maint"><div><h2>Página não encontrada</h2><p><a class="btn u-mt12" href="/">Voltar para o início</a></p></div></div>`;
  app.innerHTML = body + modalView() + toastView();
  if (ui.focus) { const el = document.getElementById(ui.focus); if (el) { el.focus(); const v = el.value; try { if (el.setSelectionRange && el.type !== 'number') el.setSelectionRange(v.length, v.length); } catch { /* campo sem seleção */ } } ui.focus = null; }
  if (MODE === 'painel' && ui.logged && ui.pane === 'site') drawQR();
}
function topBar() {
  const name = S && S.brand ? S.brand.name : 'agendaí';
  let right = '';
  if (MODE === 'painel' && ui.logged) right = `<a class="btn" href="${esc(S.siteUrl)}" target="_blank" rel="noopener">Ver página</a>${confBtn('logout', 'Sair', 'Sair mesmo?', 'btn danger')}`;
  else if (MODE === 'admin' && ui.logged) right = `<span class="mut u-f12 tb-mail">${esc(S.admin.email)}</span>${confBtn('logout', 'Sair', 'Sair mesmo?', 'btn danger')}`;
  else if (MODE === 'cadastro') right = '<a class="btn" href="/app">Já tenho conta</a>';
  // v1.3.6: no painel e no admin a marca fica alinhada à esquerda, com a barra lateral.
  const wide = (MODE === 'painel' || MODE === 'admin') && ui.logged;
  return `<header class="topbar"><div class="topbar-in ${wide ? 'wide' : ''}">${wide ? `<button class="hamb" data-act="nav-toggle" aria-label="${ui.navOpen ? 'Fechar menu' : 'Abrir menu'}" aria-controls="side-nav" aria-expanded="${ui.navOpen ? 'true' : 'false'}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${ui.navOpen ? '<path d="M6 6l12 12M18 6L6 18"/>' : '<path d="M4 7h16M4 12h16M4 17h16"/>'}</svg></button>` : ''}<a class="ag-logo" href="/">${brandLogo(name)}</a>${MODE === 'admin' && ui.logged ? '<span class="chip acc">Admin</span>' : ''}<span class="sp"></span>${right}</div></header>`;
}
// v1.3.6: no celular a barra lateral vira gaveta, aberta pelo botão de menu do topo.
function shell(nav, main) { return `<div class="shell ${ui.navOpen ? 'nav-open' : ''}"><div class="nav-scrim" data-act="nav-close"></div><aside class="side" id="side-nav" aria-label="Menu">${nav}</aside><main class="main">${main}</main></div>`; }
// CORREÇÃO (06/12/2026, v1.2.9/D5): a confirmação destrutiva nomeia a ação
// no segundo toque (armedLabel) e, quando há consequência, mostra o texto
// curto dela ANTES do ato (hint), antes era "Confirmar?" genérico e a
// consequência (ex.: a anonimização LGPD do cliente) só aparecia no toast,
// depois do ato. O hint só aparece no estado armado.
function confBtn(key, label, armedLabel, cls = 'btn sm danger', id = '', hint = '') {
  const armedNow = ui.confirm === key + (id || '');
  const btn = `<button class="${cls} ${armedNow ? 'danger arm' : ''}" data-act="${key}" data-id="${esc(id)}">${armedNow ? armedLabel : label}</button>`;
  return armedNow && hint ? `<span class="confwrap">${btn}<span class="conf-note">${esc(hint)}</span></span>` : btn;
}
function toastView() {
  if (!ui.toast) return '';
  return `<div class="toast" role="status">${esc(ui.toast.msg)}${ui.toast.copy ? `<textarea readonly rows="3">${esc(ui.toast.copy)}</textarea>` : ''}</div>`;
}
let toastT;
function toast(msg, copyText) { ui.toast = { msg, copy: copyText }; render(); clearTimeout(toastT); toastT = setTimeout(() => { ui.toast = null; render(); }, copyText ? 12000 : 3000); }
function copy(text, ok) {
  const fail = () => toast('Não consegui copiar sozinho. Selecione e copie o texto abaixo.', text);
  try { navigator.clipboard.writeText(text).then(() => toast(ok), fail); } catch { fail(); }
}

/* ============ PÁGINA INICIAL E CADASTRO ============ */
function homeView() {
  const b = S.brand;
  // CORREÇÃO (06/12/2026, P1/M2): o mock da home mentia, chip "Hoje aberto"
  // e horários fixos (09:30/10:30/14:00/16:15) mesmo no domingo, quando a
  // barbearia de exemplo está fechada. Agora o status e os horários saem do
  // horário real do dia (o mesmo DEFAULT_HOURS do seed de demonstração:
  // seg–sex 09:00–19:00, sáb 08:00–17:00, dom fechado).
  const DEMO_HOURS = [null, [540, 1140], [540, 1140], [540, 1140], [540, 1140], [540, 1140], [480, 1020]];
  const dow = new Date().getDay(), h = DEMO_HOURS[dow];
  const mockSlots = h ? [30, 90, 300, 435].map((off) => h[0] + off).filter((m) => m + 30 <= h[1]).map(hm) : [];
  const nextOpen = () => { for (let i = 1; i <= 7; i++) { const d = (dow + i) % 7; if (DEMO_HOURS[d]) return { day: DOW[d].toLowerCase(), open: hm(DEMO_HOURS[d][0]) }; } return null; };
  const no = nextOpen();
  return `${topBarHome()}
  <main>
    <section class="home-hero">
      <div>
        <div class="home-kicker">Para negócios de serviço com hora marcada</div>
        <h1>Sua <mark class="hl">agenda cheia</mark>, sem perder tempo no WhatsApp</h1>
        <p class="lead">Página própria para seus clientes agendarem sozinhos a qualquer hora, controle de faltas, comissão da equipe e financeiro no mesmo lugar. Teste ${b.trialDays} dias grátis, sem cartão.</p>
        <div class="row">
          <a class="btn pri big" href="/cadastro">Criar minha conta grátis</a>
          <a class="btn big" href="/app">Já tenho conta</a>
        </div>
      </div>
      <div class="hero-mock" aria-hidden="true">
        <div class="hero-mock-hd">
          <div><b class="u-fh u-f15">Barbearia Ponto Certo</b><div class="mut u-f12">Atendimento, 45 min, R$ 70</div></div>
          ${h ? `<span class="chip ok">Aberto hoje, ${hm(h[0])} às ${hm(h[1])}</span>` : '<span class="chip warn">Fechado hoje</span>'}
        </div>
        ${h ? `<div class="u-f12 u-fw6">Escolha o horário (${DOW[dow]})</div>
        <div class="hero-mock-slots">
          ${mockSlots.map((s, i) => `<span class="hero-mock-slot${i === 1 ? ' sel' : ''}">${s}</span>`).join('')}
        </div>` : `<div class="u-f12 u-fw6">Sem atendimento hoje (${DOW[dow]})</div>
        <div class="mut u-f12">${no ? `A agenda reabre ${no.day} às ${no.open}.` : 'A agenda está fechada.'}</div>`}
        <div class="u-flex u-jsb u-aic u-pt6 u-bt u-f12">
          <span class="mut">Confirmação automática</span>
          <span class="btn sm pri u-pe-none">Agendar agora</span>
        </div>
      </div>
    </section>

    <section class="home-sec home-band" id="como">
      <h2 class="home-h2">Como funciona</h2>
      <p class="home-sub">Em poucos minutos sua agenda está no ar, com link próprio para mandar aos clientes.</p>
      <ol class="how-steps">
        <li><small>Passo 1</small><b>Cadastre serviços, equipe e horários</b><span>Preço, duração, quem faz cada serviço, expediente de cada profissional, intervalo entre atendimentos e antecedência mínima.</span></li>
        <li><small>Passo 2</small><b>Divulgue seu link</b><span>Coloque na bio do Instagram e no WhatsApp. O cliente escolhe profissional, serviço e horário, e só vê vagas livres de verdade.</span></li>
        <li><small>Passo 3</small><b>Atenda, receba e acompanhe</b><span>Confirmação e lembretes saem sozinhos, a recepção registra a chegada e o pagamento, e o financeiro calcula a comissão de cada um.</span></li>
      </ol>
    </section>

    <section class="home-sec" id="recursos">
      <h2 class="home-h2">Tudo o que o seu negócio usa no dia a dia</h2>
      <p class="home-sub">Escolha uma área e veja como fica na prática.</p>
      ${homeFeatures()}
    </section>

    <section class="home-sec home-band" id="para-quem">
      <h2 class="home-h2">Para quem atende com hora marcada</h2>
      <div class="segs">${['Barbearias', 'Salões de beleza', 'Estética e depilação', 'Manicure e pedicure', 'Sobrancelha e cílios', 'Massoterapia', 'Tatuagem e piercing', 'Banho e tosa', 'Aulas e personal', 'Estúdios e consultorias'].map((x) => `<span class="seg-chip">${x}</span>`).join('')}</div>
    </section>

    <section class="home-sec" id="planos">
      <h2 class="home-h2">Planos simples, sem taxa por agendamento</h2>
      <p class="home-sub">Teste ${b.trialDays} dias grátis, sem cartão. Todos os planos têm página de agendamento, caixa e cadastro de clientes.</p>
      <div class="plans">${S.plans.map((p) => `<div class="card plan ${p.highlight ? 'hl' : ''}">
        <div class="row"><h2 class="u-m0">${esc(p.name)}</h2><span class="sp"></span>${p.highlight ? '<span class="chip acc">Mais escolhido</span>' : ''}</div>
        <div class="pr">${brl(p.price)}<small> /mês</small></div>
        <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <a class="btn ${p.highlight ? 'pri' : ''} u-mta" href="/cadastro">Testar ${b.trialDays} dias grátis</a>
      </div>`).join('')}</div>
    </section>

    <section class="home-sec home-band" id="duvidas">
      <h2 class="home-h2">Perguntas frequentes</h2>
      <div class="faq">
        ${[
          ['Preciso instalar alguma coisa?', 'Não. Funciona no navegador do celular e do computador. Seus clientes também não precisam baixar nada: agendam pelo seu link.'],
          ['Vocês cobram por agendamento?', 'Não. Você paga só a mensalidade do plano, quantos agendamentos tiver.'],
          ['Como funcionam os lembretes no WhatsApp?', 'Você liga o WhatsApp do seu negócio no painel, pela API oficial da Meta ou por um conector. A partir daí, confirmação e lembretes saem sozinhos, e as respostas dos clientes aparecem em Conversas.'],
          ['O cliente pode remarcar ou cancelar sozinho?', 'Pode, pelo link que recebe ao agendar, até o prazo que você definir (por exemplo, 2 horas antes). Depois disso, só falando com você.'],
          ['Consigo cobrar sinal para garantir o horário?', 'Sim. Você cadastra sua chave Pix e escolhe o valor do sinal. O cliente recebe o QR Code ao agendar e você confirma o pagamento no caixa.'],
          ['E os dados dos meus clientes?', 'São seus. Ficam guardados com segurança, você exporta quando quiser e, se encerrar a conta, eles são apagados no prazo informado nos termos.'],
        ].map(([q, a]) => `<details class="faq-item"><summary>${q}</summary><p>${a}</p></details>`).join('')}
      </div>
    </section>

    <section class="home-sec">
      <div class="home-cta"><div><h2 class="home-h2 u-m0">Comece hoje e mande seu link ainda esta semana</h2><p class="home-sub u-m0">${b.trialDays} dias grátis, sem cartão. Você configura tudo em minutos.</p></div><a class="btn pri big" href="/cadastro">Criar minha conta grátis</a></div>
    </section>
  </main>
  <footer class="home-foot"><div class="home-foot-in"><span class="ag-logo">${brandLogo(b.name)}</span><span class="sp"></span><a href="/termos">Termos de uso</a><a href="/privacidade">Aviso de privacidade</a><span>© ${new Date().getFullYear()} ${esc(b.name)}, Agendamento para serviços</span></div></footer>`;
}
function topBarHome() {
  return `<header class="topbar"><div class="topbar-in home">
    <a class="ag-logo" href="/">${brandLogo(S.brand.name)}</a>
    <nav class="topbar-nav" aria-label="Navegação"><a href="#como">Como funciona</a><a href="#recursos">Recursos</a><a href="#planos">Planos</a><a href="#duvidas">Dúvidas</a></nav>
    <span class="sp"></span>
    <a class="btn sm" href="/app">Entrar</a>
    <a class="btn sm pri" href="/cadastro">Criar conta</a>
  </div></header>`;
}
// v1.3.7: recursos da página do produto, interativos (área à esquerda,
// explicação e uma prévia da tela à direita). Sem rotação automática: a
// pessoa escolhe no próprio ritmo.
const HOME_FEATS = [
  { id: 'agenda', tab: 'Agenda e página', sub: 'Seu link de agendamento', title: 'O cliente agenda sozinho, a qualquer hora',
    text: 'Sua página mostra serviços, equipe, avaliações e endereço. O cliente escolhe o que quer e vê só os horários livres de verdade.',
    items: ['Funciona no celular, sem baixar aplicativo', 'Perguntas antes do horário, como alergias ou referência', 'Sua cor, sua apresentação e seu Instagram', 'Endereço próprio, com o seu domínio se quiser'] },
  { id: 'faltas', tab: 'Contra faltas', sub: 'Menos cadeira vazia', title: 'Lembrete no WhatsApp e resposta em um toque',
    text: 'Confirmação na hora do agendamento, lembrete na véspera e duas horas antes. O cliente responde 1 para confirmar ou 2 para remarcar.',
    items: ['Sinal por Pix para segurar o horário', 'Link para o cliente remarcar ou cancelar sozinho', 'Lista de espera avisa quando abre uma vaga', 'Conversas do WhatsApp dentro do painel'] },
  { id: 'caixa', tab: 'Caixa e recepção', sub: 'O dia organizado', title: 'Chegada, chamada e pagamento no mesmo lugar',
    text: 'A recepção marca quem chegou, chama o cliente pela TV e registra o pagamento. No fim do dia, o caixa fecha por forma de pagamento.',
    items: ['Pix com QR Code na hora, dinheiro e cartão', 'TV da recepção chamando pelo nome', 'Pacotes de sessões com saldo', 'Orçamento que o cliente aprova pelo link'] },
  { id: 'clientes', tab: 'Clientes', sub: 'Relacionamento que traz de volta', title: 'Saiba quem sumiu e chame de volta',
    text: 'Cada cliente tem histórico de visitas, gastos e faltas. O sistema mostra quem passou do tempo de voltar, com a mensagem pronta.',
    items: ['Etiquetas e origem (Instagram, indicação, Google)', 'Importação da sua planilha de clientes', 'Pedido de avaliação depois do atendimento', 'Quem costuma faltar aparece separado'] },
  { id: 'equipe', tab: 'Equipe e financeiro', sub: 'Cada um no seu papel', title: 'Comissão calculada, resultado do mês claro',
    text: 'Recepção e profissionais têm acesso próprio. O financeiro soma receita, comissões e despesas e mostra quanto sobrou.',
    items: ['Profissional vê só a própria agenda', 'Comissão por atendimento, sem planilha', 'Contas fixas e despesas do mês', 'Relatórios de faltas, retorno e origem'] },
  { id: 'seguranca', tab: 'Segurança e integrações', sub: 'Feito para crescer', title: 'Seus dados protegidos e conectados',
    text: 'Verificação em duas etapas no login, registro de quem fez o quê e exportação dos seus dados quando quiser.',
    items: ['API e webhooks para site e automações', 'Funciona com n8n, Make e Zapier', 'Cada ação fica registrada na auditoria', 'Suporte direto pelo painel'] },
];
function featMock(id) {
  if (id === 'agenda') return `<div class="mk mk-book"><div class="mk-hd"><b>Studio Bela</b><span class="mk-chip ok">Aberto agora</span></div>
    <div class="mk-lbl">Serviço</div><div class="mk-row"><span class="mk-pill on">Escova</span><span class="mk-pill">Corte</span><span class="mk-pill">Hidratação</span></div>
    <div class="mk-lbl">Terça, 15 de dezembro</div><div class="mk-slots">${['09:00', '10:30', '11:15', '14:30', '15:15', '16:00'].map((t) => `<span class="${t === '14:30' ? 'on' : ''}">${t}</span>`).join('')}</div>
    <div class="mk-btn">Confirmar agendamento</div></div>`;
  if (id === 'faltas') return `<div class="mk mk-chat"><div class="mk-hd"><b>WhatsApp</b><span class="mut">Studio Bela</span></div>
    <div class="mk-msg out">Oi, Ana! Lembrete: amanhã às 14:30, Escova com Júlia. Responda 1 para confirmar ou 2 para remarcar.</div>
    <div class="mk-msg in">1</div><div class="mk-msg out">Presença confirmada. Até amanhã!</div>
    <div class="mk-foot"><span class="mk-chip ok">Confirmado</span><span class="mut">agenda atualizada sozinha</span></div></div>`;
  if (id === 'caixa') return `<div class="mk mk-cash"><div class="mk-hd"><b>Caixa de hoje</b><span class="mut">terça</span></div>
    ${[['Ana Souza', 'Escova', 'Pix', 'R$ 60,00'], ['Carla Lima', 'Corte', 'Cartão', 'R$ 80,00'], ['Rita Alves', 'Hidratação', 'Dinheiro', 'R$ 70,00']].map(([n, sv, m, v]) => `<div class="mk-line"><div><b>${n}</b><span class="mut">${sv}</span></div><span class="mk-chip">${m}</span><b class="mk-val">${v}</b></div>`).join('')}
    <div class="mk-tot"><span>Total do dia</span><b>R$ 210,00</b></div></div>`;
  if (id === 'clientes') return `<div class="mk mk-cli"><div class="mk-hd"><b>Precisam voltar</b><span class="mut">3 clientes</span></div>
    ${[['Marina Costa', '45 dias sem vir', '12 visitas'], ['Paula Reis', '38 dias sem vir', '7 visitas'], ['Lúcia Prado', '31 dias sem vir', '4 visitas']].map(([n, d, v]) => `<div class="mk-line"><div><b>${n}</b><span class="mut">${d}, ${v}</span></div><span class="mk-act">Chamar no WhatsApp</span></div>`).join('')}</div>`;
  if (id === 'equipe') return `<div class="mk mk-fin"><div class="mk-hd"><b>Dezembro</b><span class="mut">até hoje</span></div>
    <div class="mk-kpis"><div><span class="mut">Receita</span><b>R$ 8.420</b></div><div><span class="mut">Comissões</span><b>R$ 3.110</b></div><div class="hl"><span>Sobrou</span><b>R$ 4.010</b></div></div>
    ${[['Júlia', '40%', 'R$ 1.380'], ['Renata', '35%', 'R$ 1.020'], ['Bruno', '35%', 'R$ 710']].map(([n, p, v]) => `<div class="mk-line"><div><b>${n}</b><span class="mut">comissão de ${p}</span></div><b class="mk-val">${v}</b></div>`).join('')}</div>`;
  return `<div class="mk mk-sec"><div class="mk-hd"><b>Entrar no painel</b><span class="mk-chip ok">Protegido</span></div>
    <div class="mk-lbl">Código do app autenticador</div><div class="mk-code">${['4', '8', '2', '1', '9', '6'].map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="mk-line"><div><b>Webhook</b><span class="mut">agendamento criado</span></div><span class="mk-chip ok">Entregue</span></div>
    <div class="mk-line"><div><b>Chave de API</b><span class="mut">agk_7Hq2••••</span></div><span class="mk-chip">Leitura</span></div></div>`;
}
function homeFeatures() {
  const cur = HOME_FEATS.find((f) => f.id === ui.homeFeat) || HOME_FEATS[0];
  return `<div class="fx">
    <div class="fx-tabs" role="tablist" aria-label="Áreas do sistema">${HOME_FEATS.map((f) => `<button role="tab" id="fx-${f.id}" aria-controls="fx-panel" aria-selected="${f.id === cur.id}" class="${f.id === cur.id ? 'on' : ''}" data-act="home-feat" data-id="${f.id}"><b>${f.tab}</b><span>${f.sub}</span></button>`).join('')}</div>
    <div class="fx-panel" id="fx-panel" role="tabpanel" aria-labelledby="fx-${cur.id}">
      <div class="fx-copy"><h3>${cur.title}</h3><p>${cur.text}</p><ul>${cur.items.map((x) => `<li>${x}</li>`).join('')}</ul><a class="btn pri" href="/cadastro">Testar grátis</a></div>
      <div class="fx-mock" aria-hidden="true">${featMock(cur.id)}</div>
    </div></div>`;
}
function signupView() {
  return `<div class="signup"><form class="card" data-form="signup">
    <div><h1 class="u-f22">Crie sua conta no ${esc(S.brand.name)}</h1><p class="mut u-m400">Você configura tudo em minutos.</p></div>
    <label class="fld"><span>Nome do estabelecimento</span><input name="business" id="su-business" required minlength="2" maxlength="60" autocomplete="organization" placeholder="Ex.: Studio Silva, Clínica Bem-Estar"></label>
    <label class="fld"><span>Ramo do negócio</span><select name="niche" id="su-niche" required><option value="">Escolha o ramo</option>${(S.niches && S.niches.length ? S.niches.map((n) => [n.id, n.label]) : NICHE_LIST).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select><small class="mut u-f12">Sua conta já vem com serviços sugeridos desse ramo. Você ajusta preços e durações depois.</small></label>
    <label class="fld"><span>Seu nome</span><input name="ownerName" id="su-owner" required minlength="2" maxlength="60" autocomplete="name"></label>
    <label class="fld"><span>E-mail</span><input name="email" id="su-email" type="email" required autocomplete="email"></label>
    <label class="fld"><span>Senha</span><input name="password" id="su-pass" type="password" required minlength="10" autocomplete="new-password"><small class="mut u-f12">Pelo menos 10 caracteres.</small></label>
    <label class="check"><input type="checkbox" name="acceptTerms" id="su-terms" required><span>Li e aceito os <a href="/termos" target="_blank" rel="noopener">Termos de uso</a> e o <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>.</span></label>
    ${ui.err ? `<p class="err">${esc(ui.err)}</p>` : ''}
    <button class="btn pri big" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Criando…' : 'Criar conta'}</button>
  </form></div>`;
}

/* ============ SITE PÚBLICO ============ */
function siteView() {
  // v1.3.0/P0-5: avaliações (clientes, pelo link do atendimento) e
  // depoimentos (cadastrados pelo estabelecimento) ficam separados; a nota
  // média usa só as avaliações de clientes.
  const sh = S.shop, st = openStatus(), revs = S.reviews || [], tests = S.testimonials || [], rating = S.rating || { count: 0, avg: null };
  if (S.maintenance) return `<div class="maint"><div><h2>Voltamos já</h2><p class="mut">A página de ${esc(sh.name)} está em manutenção.${sh.phone ? ' Para marcar, chame no WhatsApp ' + esc(sh.phone) + '.' : ''}</p></div></div>`;
  const dToday = new Date().getDay();
  const hoursRows = [1, 2, 3, 4, 5, 6, 0].map((i) => { const h = sh.hours[i]; return `<tr class="${i === dToday ? 'now' : ''}"><td>${DOW[i]}${i === dToday ? ' (hoje)' : ''}</td><td>${h ? hm(h[0]) + ' às ' + hm(h[1]) : 'Fechado'}</td></tr>`; }).join('');
  // v1.3.5 (lote 5): personalização da página.
  const SITE = sh.site || { color: 'azul', showPrices: true, showTeam: true, showReviews: true, showMap: true };
  const showRevs = SITE.showReviews !== false;
  const bookBtn = (cls = 'btn pri', id = '') => S.bookingOpen ? `<button class="${cls}" data-act="bk-open" ${id ? `data-id="${id}"` : ''}>${esc(SITE.bookLabel || 'Agendar horário')}</button>` : '';
  const sec = [['servicos', 'Serviços'], SITE.about ? ['sobre', 'Sobre'] : null, SITE.showTeam !== false ? ['equipe', 'Equipe'] : null, showRevs && revs.length ? ['avaliacoes', 'Avaliações'] : null, showRevs && tests.length ? ['depoimentos', 'Depoimentos'] : null, ['onde', 'Horários e local']].filter(Boolean);
  const mesAno = (d) => MES[pd(d).getMonth()] + ' de ' + pd(d).getFullYear();
  return `<div class="site theme-${esc(SITE.color)} ${SITE.hero === 'escuro' ? 'hero-dark' : ''} ${S.bookingOpen ? 'has-sticky' : ''}">
  <header class="s-top"><div class="s-wrap"><div class="s-name">${sh.logoUrl ? `<img class="s-logo-sm" src="${esc(sh.logoUrl)}" alt="">` : ''}<span>${esc(sh.name)}</span></div><span class="sp"></span>
    <nav class="s-nav" aria-label="Seções">${sec.map(([i, l]) => `<button data-act="scroll" data-id="s-${i}">${l}</button>`).join('')}</nav>${bookBtn('btn sm pri')}</div></header>

  <section class="s-hero ${sh.coverUrl ? 'has-cover' : ''}">${sh.coverUrl ? `<div class="s-cover"><img src="${esc(sh.coverUrl)}" alt=""></div>` : ''}<div class="s-wrap">
    <div>${sh.logoUrl ? `<img class="s-logo" src="${esc(sh.logoUrl)}" alt="${esc(sh.name)}">` : ''}<div class="s-status ${st.open ? 'open' : ''}">${st.txt}</div>
      <h1>${esc(sh.name)}</h1>
      <p class="tag">${esc(sh.tagline || 'Escolha o serviço e garanta seu horário sem fila.')}</p>
      <div class="row">${bookBtn('btn big pri')}${sh.phone ? `<button class="btn big" data-act="copy-phone">WhatsApp ${esc(sh.phone)}</button>` : ''}</div>
      ${S.bookingOpen ? '' : `<p class="mut u-mt14">O agendamento online está pausado no momento.${sh.phone ? ' Chame no WhatsApp para marcar.' : ''}</p>`}</div>
    <div class="s-facts">${rating.count ? `<div><small>Avaliação de clientes</small><b>★ ${Number(rating.avg).toFixed(1).replace('.', ',')} (${rating.count} ${plu(rating.count, 'avaliação', 'avaliações')})</b></div>` : ''}
      ${sh.address ? `<div><small>Endereço</small><b>${esc(sh.address)}</b><span class="mut u-f13">${esc(sh.city)}</span></div>` : ''}
      <div><small>Hoje</small><b>${sh.hours[dToday] ? hm(sh.hours[dToday][0]) + ' às ' + hm(sh.hours[dToday][1]) : 'Fechado hoje'}</b></div></div>
  </div></section>

  <section class="s-sec" id="s-servicos"><div class="s-wrap"><h2>Serviços</h2><p class="lead">${S.bookingOpen ? 'Toque em um serviço para ver os horários livres.' : 'Valores e duração de cada atendimento.'}</p>
    <div class="menu">${S.services.map((s) => `<div class="mi" ${S.bookingOpen ? `role="button" tabindex="0" data-act="bk-open" data-id="${s.id}"` : ''}><span class="n">${esc(s.name)}</span><span class="p">${SITE.showPrices !== false ? brl(s.price) : ''}</span><span class="d">${fdur(s.dur)}${s.desc ? ', ' + esc(s.desc) : ''}</span>${S.bookingOpen ? `<button data-act="bk-open" data-id="${s.id}">Agendar</button>` : ''}</div>`).join('') || '<p class="lead">Os serviços ainda não foram cadastrados.</p>'}</div></div></section>

  ${SITE.about ? `<section class="s-sec u-pt0" id="s-sobre"><div class="s-wrap"><h2>Sobre</h2><p class="lead s-about">${esc(SITE.about)}</p></div></section>` : ''}
  ${SITE.showTeam === false ? '' : `<section class="s-sec u-pt0" id="s-equipe"><div class="s-wrap"><h2>Equipe</h2><p class="lead">Escolha com quem quer agendar, ou deixe com quem estiver livre.</p>
    <div class="team">${S.staff.map((s) => `<div class="tm">${avatar(s)}<div><b>${esc(s.name)}</b><span>${esc(s.role)}</span></div></div>`).join('')}</div></div></section>`}

  ${showRevs && revs.length ? `<section class="s-sec u-pt0" id="s-avaliacoes"><div class="s-wrap"><h2>Avaliações</h2><p class="lead">Enviadas pelos próprios clientes, pelo link que recebem depois do atendimento.</p>
    <div class="revs">${revs.map((v) => `<div class="rv"><span class="st" aria-label="${v.stars} estrelas">${'★'.repeat(v.stars)}${'☆'.repeat(5 - v.stars)}</span><p>${esc(v.text)}</p><small>${esc(v.name)}, cliente atendido em ${mesAno(v.date)}</small></div>`).join('')}</div></div></section>` : ''}
  ${showRevs && tests.length ? `<section class="s-sec u-pt0" id="s-depoimentos"><div class="s-wrap"><h2>Depoimentos</h2><p class="lead">Cadastrados pelo estabelecimento.</p>
    <div class="revs">${tests.map((v) => `<div class="rv"><p>${esc(v.text)}</p><small>${esc(v.name)}, depoimento cadastrado pelo estabelecimento</small></div>`).join('')}</div></div></section>` : ''}

  <section class="s-sec u-pt0" id="s-onde"><div class="s-wrap s-info">
    <div><h2>Onde fica</h2><p class="lead u-mb10">${esc(sh.address)}${sh.city ? '<br>' + esc(sh.city) : ''}</p>${sh.phone ? `<p class="u-m0014">Telefone e WhatsApp: <b>${esc(sh.phone)}</b></p>` : ''}
      ${SITE.instagram ? `<p class="u-m0014">Instagram: <a href="https://instagram.com/${encodeURIComponent(SITE.instagram)}" target="_blank" rel="noopener">@${esc(SITE.instagram)}</a></p>` : ''}
      ${sh.address && SITE.showMap !== false ? `<a class="btn" href="https://www.google.com/maps/search/${encodeURIComponent(sh.address + ' ' + sh.city)}" target="_blank" rel="noopener">Abrir no mapa</a>` : ''}</div>
    <div><h2 class="u-mb12">Horários de atendimento</h2><table class="htab"><tbody>${hoursRows}</tbody></table></div></div></section>

  <footer class="s-foot"><div class="s-wrap"><span>© ${new Date().getFullYear()} ${esc(sh.name)}</span><a class="u-f13" href="/privacidade">Privacidade</a><a class="u-f13" href="/termos">Termos</a><span class="sp"></span><a class="ag-logo u-f13" href="/">${brandMarkSvg(18)}<span>Agendamento por <b>${esc(S.brand.name)}</b></span></a></div></footer>
  ${S.bookingOpen ? `<div class="s-sticky-cta"><button class="btn pri" data-act="bk-open">${esc(SITE.bookLabel || 'Agendar horário')}</button>${sh.phone ? `<button class="btn u-f00" data-act="copy-phone">WhatsApp</button>` : ''}</div>` : ''}
  </div>`;
}

/* avaliação pelo link do atendimento (v1.3.0/P0-5) */
function reviewView() {
  const R = S.review, f = ui.rv || (ui.rv = { stars: 5, name: R.suggestedName || '', text: '', err: null, done: null });
  const head = `<div class="u-col10"><h1 class="u-f22 u-m0">Como foi seu atendimento?</h1><p class="mut u-m0">${esc(R.shop.name)}, ${fd(R.date)}${R.services.length ? ', ' + esc(R.services.join(' + ')) : ''}</p></div>`;
  const google = (url) => url ? `<p class="u-m0">Se quiser, deixe sua avaliação também no Google:</p><a class="btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Avaliar no Google</a>` : '';
  let body;
  if (f.done) body = `<div class="ok-big"><div class="ic">✓</div><h3>Obrigado pela avaliação!</h3><p class="u-m0">Ela já aparece na página de ${esc(R.shop.name)}.</p></div>${google(f.done.googleReviewUrl)}`;
  else if (R.answered) body = `<p class="u-m0">Este atendimento já foi avaliado. Obrigado!</p>${google(R.googleReviewUrl)}`;
  else if (R.expired) body = '<p class="u-m0">Este link de avaliação expirou.</p>';
  else if (!R.open) body = '<p class="u-m0">Este atendimento não pode ser avaliado no momento.</p>';
  else body = `<form class="u-col10" data-form="review-send">
    <label class="fld"><span>Sua nota</span><select name="stars" id="rv-stars">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${f.stars === n ? 'selected' : ''}>${'★'.repeat(n)}${'☆'.repeat(5 - n)} (${n} ${plu(n, 'estrela', 'estrelas')})</option>`).join('')}</select></label>
    <label class="fld"><span>Comentário</span><textarea name="text" id="rv-text" required minlength="2" maxlength="500" placeholder="Conte como foi">${esc(f.text)}</textarea></label>
    <label class="fld"><span>Nome que aparece na página</span><input name="name" id="rv-name" required minlength="2" maxlength="60" value="${esc(f.name)}"></label>
    <p class="mut u-f12 u-m0">Sua avaliação será publicada na página de ${esc(R.shop.name)} com o nome acima. Veja o <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>.</p>
    ${f.err ? `<p class="err">${esc(f.err)}</p>` : ''}
    <div><button class="btn pri" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Enviando…' : 'Enviar avaliação'}</button></div></form>`;
  return `<div class="login"><div class="card u-col14">${head}${body}</div></div>`;
}

/* orçamento: /o/<token> (v1.3.3, lote 3) */
function quoteView() {
  const Q = S.quote, f = ui.qv || (ui.qv = { err: null, refuse: false });
  const stc = { enviado: '<span class="chip acc">Aguardando sua resposta</span>', aprovado: '<span class="chip ok">Aprovado</span>', recusado: '<span class="chip bad">Recusado</span>', cancelado: '<span class="chip">Cancelado</span>', expirado: '<span class="chip">Vencido</span>' };
  let body = `<div class="tw"><table class="tbl"><thead><tr><th>Item</th><th class="r">Qtd.</th><th class="r">Valor</th></tr></thead><tbody>${Q.items.map((i) => `<tr><td>${esc(i.desc)}</td><td class="r">${i.qty}</td><td class="r">${brl(i.qty * i.price)}</td></tr>`).join('')}<tr><td><b>Total</b></td><td></td><td class="r"><b>${brl(Q.total)}</b></td></tr></tbody></table></div>
    ${Q.notes ? `<p class="mut u-m0">${esc(Q.notes)}</p>` : ''}<p class="mut u-f12 u-m0">Válido até ${fd(Q.validUntil)}.</p>`;
  if (Q.status === 'enviado') body += f.refuse
    ? `<form class="u-col10" data-form="quote-refuse"><label class="fld"><span>Quer dizer o motivo? (opcional)</span><input name="reason" maxlength="200"></label><div class="row"><button type="button" class="btn" data-act="qv-back">Voltar</button><button class="btn danger">Recusar orçamento</button></div></form>`
    : `<div class="row"><button class="btn pri" data-act="qv-approve">Aprovar orçamento</button><button class="btn" data-act="qv-refuse">Recusar</button></div>`;
  if (Q.status === 'aprovado') body += `<p class="ok-line">Orçamento aprovado. ${esc(Q.shop.name)} vai entrar em contato para agendar.</p>${Q.pix ? `<b>Se quiser, já pague pelo Pix:</b>${pixBox(Q.pix, 'O estabelecimento confere o Pix e dá baixa.')}` : ''}`;
  if (f.err) body += `<p class="err">${esc(f.err)}</p>`;
  return `<div class="login"><div class="card u-col14 qcard"><div class="u-col10"><h1 class="u-f22 u-m0">Orçamento${Q.client ? ' para ' + esc(Q.client) : ''}</h1><div class="row u-g6"><span class="mut">${esc(Q.shop.name)}</span>${stc[Q.status] || ''}</div></div>${body}</div></div>`;
}

/* autoatendimento do cliente: /a/<token> (v1.3.1, lote 1) */
function manageView() {
  const M = S.manage, a = M.appt, g = ui.mg || (ui.mg = { mode: null, date: null, slots: null, time: null, slotStaff: null, err: null, msg: null });
  const chip = a.status === 'cancelado' ? '<span class="chip">Cancelado</span>' : a.status === 'concluido' ? '<span class="chip ok">Atendido</span>' : a.status === 'faltou' ? '<span class="chip bad">Falta</span>' : a.confirmed ? '<span class="chip ok">Presença confirmada</span>' : '<span class="chip acc">Agendado</span>';
  let body = `<div class="sum"><div><span><small>Quando</small>${capF(fdl(a.date))}, ${hm(a.start)}</span></div>
    <div><span><small>Serviços</small>${esc(a.services.join(' + '))}<br><span class="mut">${fdur(a.dur)}, ${brl(a.price)}</span></span></div>
    <div><span><small>Com</small>${esc(a.staffName)}</span></div>
    ${M.shop.address ? `<div><span><small>Onde</small>${esc(M.shop.address)}${M.shop.city ? ', ' + esc(M.shop.city) : ''}</span></div>` : ''}</div>`;
  if (M.deposit) body += M.deposit.status === 'pago' ? `<p class="ok-line">Sinal de ${brl(M.deposit.amount)} pago.</p>` : M.deposit.pix ? `<div class="u-col10"><b>Sinal pendente: ${brl(M.deposit.amount)}</b>${pixBox(M.deposit.pix, M.deposit.policy || 'Depois que o estabelecimento conferir o Pix, o sinal aparece como pago aqui.')}</div>` : '';
  if (g.msg) body += `<p class="ok-line">${esc(g.msg)}</p>`;
  if (g.err) body += `<p class="err">${esc(g.err)}</p>`;
  if (a.status === 'confirmado') {
    if (g.mode === 'move') {
      const days = [...Array(14)].map((_, i) => addD(today(), i)).filter((d) => diffD(d, today()) <= M.maxDays);
      body += `<h2 class="u-f16 u-m0">Escolha o novo horário</h2><div class="days">${days.map((d) => { const x = pd(d); return `<button class="day ${d === g.date ? 'on' : ''}" data-act="mg-day" data-id="${d}"><small>${d === today() ? 'HOJE' : DOWS[x.getDay()]}</small><b>${x.getDate()}</b></button>`; }).join('')}</div>
      ${g.date ? (g.slots === null ? '<p class="mut">Buscando horários livres…</p>' : g.slots.length ? `<div class="slots">${g.slots.map((x) => `<button class="slot ${g.time === x.t ? 'on' : ''}" data-act="mg-time" data-id="${x.t}|${x.staffId}">${hm(x.t)}</button>`).join('')}</div>` : '<p class="mut">Sem horários livres nesse dia.</p>') : ''}
      <div class="row"><button class="btn" data-act="mg-mode" data-id="">Voltar</button><span class="sp"></span><button class="btn pri" data-act="mg-move" ${g.time == null || ui.busy ? 'disabled' : ''}>Remarcar para ${g.time != null ? hm(g.time) : '…'}</button></div>`;
    } else if (M.canChange) {
      // v1.3.5: botões em grade (principal em cima, ocupando a linha; cancelar por último).
      body += `<div class="mg-acts">${a.confirmed ? '' : '<button class="btn pri full" data-act="mg-confirm">Confirmar presença</button>'}${M.bookingOpen ? '<button class="btn" data-act="mg-mode" data-id="move">Remarcar</button>' : ''}<a class="btn" href="/api/public/appt/${encodeURIComponent(BOOT.token)}/ics">Adicionar ao calendário</a><div class="full">${confBtn('mg-cancel', 'Cancelar agendamento', 'Sim, cancelar o agendamento', 'btn danger ghost-danger', '', 'O horário fica livre para outra pessoa.')}</div></div>
      <p class="mut u-f12 u-m0">Dá para cancelar ou remarcar por aqui até ${M.cancelHours}h antes do horário.</p>`;
    } else {
      body += `<div class="mg-acts">${a.confirmed ? '' : '<button class="btn pri full" data-act="mg-confirm">Confirmar presença</button>'}<a class="btn full" href="/api/public/appt/${encodeURIComponent(BOOT.token)}/ics">Adicionar ao calendário</a></div>
      <p class="mut u-f12 u-m0">Faltam menos de ${M.cancelHours}h para o horário: para cancelar ou remarcar, fale com o estabelecimento${M.shop.phone ? ' no ' + esc(M.shop.phone) : ''}.</p>`;
    }
  } else if (a.status === 'cancelado') body += `<p class="u-m0">Este agendamento foi cancelado.${M.bookingOpen ? ` <a href="/s/${esc(M.shop.slug)}">Agendar outro horário</a>.` : ''}</p>`;
  return `<div class="login"><div class="card u-col14"><div class="row u-g14 u-ais">${M.shop.logoUrl ? `<img class="mg-logo" src="${esc(M.shop.logoUrl)}" alt="">` : ''}<div class="u-col10"><h1 class="u-f22 u-m0">Seu agendamento</h1><div class="row u-g6"><span class="mut">${esc(M.shop.name)}</span>${chip}</div></div></div>${body}
    <p class="mut u-f12 u-m0"><a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a></p></div></div>`;
}
async function mgLoadSlots() {
  const g = ui.mg, a = S.manage.appt; g.slots = null; g.time = null; render();
  try { const r = await api('GET', `/api/public/${encodeURIComponent(S.manage.shop.slug)}/slots?date=${g.date}&services=${a.serviceIds.join(',')}&staff=any`); if (ui.mg === g) { g.slots = r.slots; render(); } }
  catch (e) { g.slots = []; g.err = e.message; render(); }
}

/* agendamento do cliente */
function bkOpen(svcId) {
  const T = today(); let first = T;
  for (let i = 0; i < 14; i++) if (hoursOf(addD(T, i))) { first = addD(T, i); break; }
  // v1.2.4: o fluxo abre no primeiro dia com vaga de verdade (loadSlots avança
  // sozinho enquanto o dia estiver esgotado), nunca mais no "Sem horários livres".
  ui.bk = { step: 1, staffId: null, serviceIds: svcId ? [svcId] : [], week: 0, date: first, time: null, slotStaff: null, name: '', phone: '', err: null, done: null, slots: null, slotsKey: '', selKey: '', emptyDays: [], auto: true };
  ui.modal = { type: 'bk' }; render();
}
async function loadSlots() {
  const b = ui.bk, key = [b.date, b.serviceIds.join(','), b.staffId].join('|');
  const selKey = [b.serviceIds.join(','), b.staffId].join('|');
  if (b.selKey !== selKey) { b.selKey = selKey; b.emptyDays = []; }
  if (b.slotsKey === key && b.slots) return;
  b.slotsKey = key; b.slots = null; b.err = null; render();
  try {
    const r = await api('GET', `/api/public/${encodeURIComponent(BOOT.slug)}/slots?date=${b.date}&services=${b.serviceIds.join(',')}&staff=${b.staffId}`);
    if (ui.bk === b && b.slotsKey === key) {
      b.slots = r.slots;
      // Dia esgotado na abertura do passo 3 (ainda sem horário escolhido):
      // marca o dia e avança para o próximo com vaga, até 14 dias à frente.
      if (!b.slots.length && b.auto && b.time == null && diffD(b.date, today()) < 13) {
        b.emptyDays.push(b.date);
        b.date = addD(b.date, 1);
        b.week = Math.max(0, Math.floor(diffD(b.date, today()) / 7));
        b.slotsKey = '';
        loadSlots();
        return;
      }
      render();
    }
  } catch (e) { if (ui.bk === b) { b.slots = []; b.err = e.message; render(); } }
}
function remLabel(x) {
  if (x.kind === 'confirmacao') return 'Confirmação imediata (agora mesmo)';
  const [d, t] = String(x.scheduledFor).split('T');
  return (x.kind === 'vespera' ? 'Lembrete na véspera, ' : 'Lembrete 2h antes, ') + fd(d) + ' às ' + t;
}
// Onda 1: quando o dia está sem horários livres, o cliente pode entrar na
// lista de espera direto do fluxo de agendamento.
function wlForm(b) {
  const w = b.wl || (b.wl = { name: '', phone: '', err: null, done: null });
  if (w.done) return `<div class="ok-big u-p14"><div class="ic">✓</div><h3 class="u-f16">Você entrou na lista de espera!</h3><p class="u-m0">${esc(w.done)}</p></div>`;
  return `<div class="wl-box"><b>Sem horários livres nesse dia.</b><p class="mut u-m4010">Entre na lista de espera: se alguém cancelar, avisamos você no WhatsApp.</p>
  <form class="u-col10" data-form="wl-join">
    <label>Seu nome<input name="name" required autocomplete="name" value="${esc(w.name)}" placeholder="Como devemos te chamar"></label>
    <label>WhatsApp<input name="phone" required inputmode="tel" autocomplete="tel" value="${esc(w.phone)}" placeholder="(27) 99999-9999"></label>
    <p class="mut u-f12 u-m0">Usamos seu nome e WhatsApp só para avisar se abrir vaga nesse dia. Veja o <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>.</p>
    ${w.err ? `<p class="bk-err">${esc(w.err)}</p>` : ''}
    <div><button class="bk-btn" ${ui.busy ? 'disabled' : ''}>Entrar na lista de espera</button></div>
  </form></div>`;
}
function bkView() {
  const b = ui.bk, labels = ['Profissional', 'Serviços', 'Horário', 'Dados'];
  const sv = b.serviceIds.map(svc).filter(Boolean), dur = sv.reduce((a, x) => a + x.dur, 0), price = sv.reduce((a, x) => a + x.price, 0);
  const titles = ['', 'Com quem?', 'Quais serviços?', 'Quando?', 'Confirme'];
  let body = '', foot = '';
  if (b.done) {
    const a = b.done;
    body = `<div class="ok-big"><div class="ic">✓</div><h3>Horário confirmado!</h3><p class="u-m0">${esc(a.services.join(' + '))} com <b>${esc(a.staffName)}</b><br><b>${capF(fdl(a.date))} às ${hm(a.start)}</b></p><p class="mut u-f13 u-m0">Para confirmar presença, cancelar ou remarcar, use o link do seu agendamento (ele também vai nos lembretes).</p>
    ${a.deposit ? `<div class="u-tl u-col10"><b>Pague o sinal de ${brl(a.deposit.amount)} pelo Pix</b>${pixBox(a.deposit.pix, a.deposit.policy || 'O estabelecimento confere o Pix e confirma o sinal. O link do agendamento mostra quando ficar pago.')}</div>` : ''}
    <div class="row u-jc"><a class="btn" href="${esc(a.manageUrl)}" target="_blank" rel="noopener">Ver meu agendamento</a><a class="btn" href="${esc(a.icsUrl)}">Adicionar ao calendário</a></div>
    ${a.reminders && a.reminders.length ? `<div class="cal-hl u-tl"><b class="u-f13">Lembretes agendados</b><div class="mut u-f13">${a.reminders.map((x) => esc(remLabel(x))).join('<br>')}</div><p class="mut u-f12 u-m600">Os lembretes chegam no WhatsApp informado, nos horários acima.</p></div>` : ''}</div>`;
    foot = `<span class="mut u-f12">Agendado com <b>${esc(S.brand.name)}</b></span><button class="bk-btn" data-act="modal-close">Fechar</button>`;
    return bkShell('Tudo certo', labels, 5, body, foot);
  }
  if (b.step === 1) {
    body = `<button class="opt ${b.staffId === 'any' ? 'on' : ''}" data-act="bk-staff" data-id="any"><div class="ph-av"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.3c2.1.6 3.5 2.6 3.5 5.7"/></svg></div><div class="grow"><b>Sem preferência</b><small>Quem estiver livre no horário</small></div></button>` +
      S.staff.map((s) => `<button class="opt ${b.staffId === s.id ? 'on' : ''}" data-act="bk-staff" data-id="${s.id}">${avatar(s)}<div class="grow"><b>${esc(s.name)}</b><small>${esc(s.role)}</small></div></button>`).join('');
    foot = `<span></span><button class="bk-btn" data-act="bk-next" ${b.staffId ? '' : 'disabled'}>Continuar</button>`;
  } else if (b.step === 2) {
    const who = b.staffId === 'any' ? 'sem preferência' : esc((stf(b.staffId) || {}).name);
    // v1.3.1: só os serviços que o profissional escolhido faz.
    const sel = b.staffId === 'any' ? null : stf(b.staffId);
    const can = (s) => !sel || !sel.serviceIds || !sel.serviceIds.length || sel.serviceIds.includes(s.id);
    body = `<p class="mut u-m0">Com <b>${who}</b>. Selecione um ou mais serviços.</p>` +
      S.services.filter(can).map((s) => `<button class="opt ${b.serviceIds.includes(s.id) ? 'on' : ''}" data-act="bk-svc" data-id="${s.id}"><span class="bx">${b.serviceIds.includes(s.id) ? '✓' : ''}</span><div class="grow"><b>${esc(s.name)}</b><small>${fdur(s.dur)}</small></div><span class="pr">${brl(s.price)}</span></button>`).join('');
    foot = `<button class="bk-back" data-act="bk-back">Voltar</button><button class="bk-btn" data-act="bk-next" ${b.serviceIds.length ? '' : 'disabled'}>${b.serviceIds.length ? 'Continuar, ' + fdur(dur) + ', ' + brl(price) : 'Escolha um serviço'}</button>`;
  } else if (b.step === 3) {
    const start = addD(today(), b.week * 7), days = [...Array(7)].map((_, i) => addD(start, i));
    const groups = [['Manhã', 0, 720], ['Tarde', 720, 1080], ['Noite', 1080, 1440]];
    let slotsHtml;
    if (b.slots === null) slotsHtml = '<p class="mut">Buscando horários livres…</p>';
    else if (b.err) slotsHtml = `<p class="bk-err">${esc(b.err)}</p>`;
    else if (!b.slots.length) slotsHtml = hoursOf(b.date) ? wlForm(b) : '<p class="mut">Fechado nesse dia.</p>';
    else slotsHtml = groups.map(([l, a, z]) => { const g = b.slots.filter((s) => s.t >= a && s.t < z); return g.length ? `<div><b class="u-f13">${l}</b> <small class="mut">${g.length} horários</small><div class="slots u-mt6">${g.map((s) => `<button class="slot ${b.time === s.t ? 'on' : ''}" data-act="bk-time" data-id="${s.t}|${s.staffId}">${hm(s.t)}</button>`).join('')}</div></div>` : ''; }).join('');
    const first = b.slots && b.slots.length && b.time == null ? b.slots[0] : null;
    body = `<p class="mut u-m0 u-f13">${esc(sv.map((x) => x.name).join(' + '))}, ${fdur(dur)}, ${b.staffId === 'any' ? 'sem preferência' : esc((stf(b.staffId) || {}).name)}</p>
      ${first ? `<div class="first-free"><div class="grow"><small>Primeiro horário livre</small><b>${capF(fdl(b.date))}, ${hm(first.t)}</b><span>com ${esc((stf(first.staffId) || {}).name || 'quem estiver livre')}, ${fdur(dur)}, ${brl(price)}</span></div><button class="bk-btn" data-act="bk-first" data-id="${first.t}|${first.staffId}">Quero esse</button></div>` : ''}
      <div class="days">${days.map((d) => { const x = pd(d); const empty = (b.emptyDays || []).includes(d); return `<button class="day ${d === b.date ? 'on' : ''}" data-act="bk-day" data-id="${d}" ${hoursOf(d) ? '' : 'disabled'}><small>${d === today() ? 'HOJE' : DOWS[x.getDay()]}</small><b>${x.getDate()}</b>${empty ? '<small class="esg">Esgotado</small>' : ''}</button>`; }).join('')}</div>
      <div class="row u-jsb"><button class="lnk" data-act="bk-week" data-id="-1" ${b.week ? '' : 'disabled'}>Semana anterior</button><button class="lnk" data-act="bk-week" data-id="1" ${(b.week + 1) * 7 > ((S.shop.rules || {}).maxDays || 60) ? 'disabled' : ''}>Próxima semana</button></div>${slotsHtml}`;
    foot = `<button class="bk-back" data-act="bk-back">Voltar</button><button class="bk-btn" data-act="bk-next" ${b.time != null ? '' : 'disabled'}>${b.time != null ? 'Continuar' : 'Escolha um horário'}</button>`;
  } else {
    body = `<div class="sum"><div><span><small>Profissional</small>${esc((stf(b.slotStaff) || {}).name || '')}${b.staffId === 'any' ? ' <span class="mut">(livre no horário)</span>' : ''}</span><button class="lnk" data-act="bk-go" data-id="1">Alterar</button></div>
      <div><span><small>Serviços</small>${esc(sv.map((x) => x.name).join(' + '))}<br><span class="mut">${fdur(dur)}, ${brl(price)}</span></span><button class="lnk" data-act="bk-go" data-id="2">Alterar</button></div>
      <div><span><small>Horário</small>${fdl(b.date)}, ${hm(b.time)}</span><button class="lnk" data-act="bk-go" data-id="3">Alterar</button></div></div>
      <form class="u-col10" data-form="bk-confirm" id="bkf">
      <label>Seu nome<input name="name" id="bk-name" required autocomplete="name" value="${esc(b.name)}" placeholder="Como devemos te chamar"></label>
      <label>WhatsApp<input name="phone" id="bk-phone" required inputmode="tel" autocomplete="tel" value="${esc(b.phone)}" placeholder="(27) 99999-9999"></label>
      ${(S.shop.questions || []).map((q) => `<label>${esc(q.label)}${q.required ? ' *' : ''}${q.type === 'texto' ? `<input name="ans_${q.id}" maxlength="300" ${q.required ? 'required' : ''} value="${esc((b.answers || {})[q.id] || '')}">` : `<select name="ans_${q.id}" ${q.required ? 'required' : ''}><option value="">Escolha</option>${(q.type === 'sim_nao' ? ['sim', 'não'] : q.options).map((o) => `<option ${((b.answers || {})[q.id] || '') === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`}</label>`).join('')}
      ${S.shop.deposit ? `<p class="banner info u-m0">Este estabelecimento pede um sinal de ${S.shop.deposit.mode === 'percentual' ? S.shop.deposit.value + '% do valor (' + brl(price * S.shop.deposit.value / 100) + ')' : brl(Math.min(S.shop.deposit.value, price))} pelo Pix, logo depois de confirmar.${S.shop.deposit.policy ? ' ' + esc(S.shop.deposit.policy) : ''}</p>` : ''}
      <p class="mut u-f12 u-m0">Seu nome e WhatsApp são usados por ${esc(S.shop.name)} para registrar o agendamento e enviar a confirmação e os lembretes do horário. Veja o <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>.</p>
      ${b.err ? `<p class="bk-err">${esc(b.err)}</p>` : ''}</form>`;
    foot = `<button class="bk-back" data-act="bk-back">Voltar</button><button class="bk-btn" type="submit" form="bkf" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Confirmando…' : 'Confirmar horário'}</button>`;
  }
  return bkShell(titles[b.step], labels, b.step, body, foot);
}
function bkShell(title, labels, step, body, foot) {
  return `<div class="ov" data-act="ov"><div class="bk" role="dialog" aria-modal="true" aria-label="Agendar horário">
    <div class="bk-h"><div class="row"><h3>${title}</h3><button class="x" data-act="modal-close" aria-label="Fechar">×</button></div>
    <div class="steps">${labels.map((l, i) => `<span class="${i + 1 === step ? 'on' : i + 1 < step ? 'ok' : ''}">${i + 1}. ${l}</span>`).join('')}</div></div>
    <div class="bk-b">${body}</div><div class="bk-f">${foot}</div></div></div>`;
}

/* ============ TEXTOS LEGAIS E ACEITE (v1.3.0/P0-6) ============ */
// MODELO: revise com um advogado antes de publicar. A identificação de quem
// opera a plataforma vem do .env (LEGAL_NAME, LEGAL_DOC, LEGAL_EMAIL,
// LEGAL_ADDRESS); enquanto faltar, o campo aparece como pendente.
function legalId() {
  const L = (S && S.legal) || {}, b = (S && S.brand && S.brand.name) || 'agendaí';
  const pend = (x, what) => x ? esc(x) : `<mark>[${what} não configurado]</mark>`;
  return { b: esc(b), name: pend(L.name, 'razão social'), doc: pend(L.doc, 'CNPJ'), email: pend(L.email, 'e-mail de privacidade'), address: pend(L.address, 'endereço'), version: esc(L.termsVersion || '') };
}
function legalView(kind) {
  const x = legalId(), ver = x.version ? `<p class="mut u-f13">Versão ${fd(x.version)}/${x.version.slice(0, 4)}.</p>` : '';
  const nav = `<p class="u-f13"><a href="/termos">Termos de uso</a><span class="u-sep"></span><a href="/privacidade">Aviso de privacidade</a></p>`;
  if (kind === 'termos') return `<main class="legal"><article class="card">
    <h1>Termos de uso do ${x.b}</h1>${ver}${nav}
    <h2>1. Quem somos e o que é o serviço</h2>
    <p>O ${x.b} é uma plataforma de agendamento online operada por ${x.name}, ${x.doc}, ${x.address} (“nós”). Ela oferece a estabelecimentos que prestam serviços com hora marcada (“Estabelecimento”) uma página de agendamento, agenda, cadastro de clientes, lembretes, lista de espera, relatórios e controle financeiro básico.</p>
    <h2>2. Conta e acesso</h2>
    <p>Para usar o painel, o responsável pelo Estabelecimento cria uma conta com e-mail e senha. Ele é responsável por manter a senha em sigilo e pelas ações feitas com ela. Avise-nos em ${x.email} se suspeitar de acesso indevido.</p>
    <h2>3. Teste grátis, planos e pagamento</h2>
    <p>A conta começa com um período de teste grátis, informado na página de planos. Depois dele, o uso depende de um plano contratado. Os recursos de cada plano são os descritos na página de planos no momento da contratação. Sem plano ativo, o agendamento online da página é pausado; o painel e os dados continuam acessíveis.</p>
    <h2>4. Responsabilidades do Estabelecimento</h2>
    <ul>
      <li>Usar a plataforma de forma lícita e manter corretas as informações da sua página (serviços, preços, horários, endereço).</li>
      <li>Em relação aos dados dos seus clientes, o Estabelecimento é o <b>controlador</b> nos termos da LGPD (Lei 13.709/2018): decide para que usa os dados e responde perante os seus clientes. Nós atuamos como <b>operador</b>, tratando esses dados só para prestar o serviço.</li>
      <li>Enviar mensagens (lembretes, ofertas de vaga, pedidos de avaliação) apenas a quem é seu cliente e pelos canais que o cliente informou, respeitando pedidos para parar de receber.</li>
      <li>Publicar como depoimento apenas falas reais de clientes, com autorização deles. Avaliações enviadas pelos próprios clientes pelo link do atendimento são identificadas como tal na página.</li>
    </ul>
    <h2>5. Integrações</h2>
    <p>Lembretes e avisos são entregues por uma integração configurada pelo Estabelecimento ou por nós (por exemplo, um fluxo de automação ou um provedor de WhatsApp). Sem integração configurada, nenhuma mensagem é enviada, e o painel informa isso. Serviços de terceiros têm termos próprios.</p>
    <h2>6. Disponibilidade</h2>
    <p>Trabalhamos para manter a plataforma disponível e com cópias de segurança diárias, mas podem ocorrer interrupções para manutenção ou por falhas de terceiros. Quando possível, avisamos com antecedência.</p>
    <h2>7. Cancelamento, exportação e exclusão dos dados</h2>
    <p>O Estabelecimento pode exportar todos os seus dados a qualquer momento pelo painel (Minha página, Seus dados). Após o cancelamento, os dados ficam guardados por 30 dias para reativação ou exportação e, depois disso, podem ser apagados definitivamente. Registros necessários ao cumprimento de obrigações legais, como o registro de auditoria, são mantidos pelo prazo exigido.</p>
    <h2>8. Alterações destes termos</h2>
    <p>Podemos atualizar estes termos. Quando a mudança for relevante, o painel pedirá um novo aceite antes de continuar.</p>
    <h2>9. Contato e foro</h2>
    <p>Dúvidas: ${x.email}. Estes termos seguem a lei brasileira. Fica eleito o foro do domicílio do Estabelecimento, quando aplicável a legislação de defesa do consumidor, ou o foro da sede de ${x.name}, nos demais casos.</p>
  </article></main>`;
  return `<main class="legal"><article class="card">
    <h1>Aviso de privacidade do ${x.b}</h1>${ver}${nav}
    <p>Este aviso explica como os dados pessoais são tratados na plataforma ${x.b}, operada por ${x.name}, ${x.doc}, ${x.address}. Contato para assuntos de privacidade e com o encarregado: ${x.email}.</p>
    <h2>1. Se você agendou um horário ou entrou na lista de espera</h2>
    <p>O estabelecimento em que você agendou é o <b>controlador</b> dos seus dados; nós somos o <b>operador</b> que guarda e processa os dados em nome dele.</p>
    <ul>
      <li><b>Dados:</b> nome, WhatsApp, data, horário e serviços agendados, histórico de atendimentos, e a avaliação que você decidir enviar.</li>
      <li><b>Para quê:</b> registrar e gerenciar o agendamento, enviar confirmação e lembretes do horário, avisar se abrir vaga (lista de espera) e pedir sua avaliação depois do atendimento.</li>
      <li><b>Base legal:</b> execução do serviço que você pediu (art. 7º, V, da LGPD) e legítimo interesse do estabelecimento em lembrar o horário e reduzir faltas (art. 7º, IX). A publicação da sua avaliação depende da sua ação de enviá-la, com o nome que você escolher.</li>
      <li><b>Com quem compartilhamos:</b> com o próprio estabelecimento; com o provedor de hospedagem da plataforma; e, para mensagens, com o serviço de integração ou de WhatsApp usado pelo estabelecimento.</li>
      <li><b>Por quanto tempo:</b> enquanto o estabelecimento usar a plataforma e pelo prazo que ele precisar guardar o histórico de atendimentos. Se o estabelecimento excluir seu cadastro, nome e telefone são apagados; atendimentos passados continuam no histórico sem identificar você.</li>
    </ul>
    <p>Para acessar, corrigir ou excluir seus dados, ou para parar de receber mensagens, fale primeiro com o estabelecimento. Se não conseguir, escreva para ${x.email} que encaminhamos o pedido.</p>
    <h2>2. Se você é responsável por um estabelecimento</h2>
    <ul>
      <li><b>Dados:</b> nome, e-mail, senha (guardada só como resumo criptográfico, nunca em texto), dados do estabelecimento e registros de acesso (data, IP e ações sensíveis no painel).</li>
      <li><b>Para quê:</b> criar e manter a conta, prestar o serviço, cobrar o plano, dar suporte, proteger a conta contra acesso indevido e cumprir obrigações legais.</li>
      <li><b>Base legal:</b> execução do contrato (art. 7º, V), cumprimento de obrigação legal (art. 7º, II) e legítimo interesse na segurança da plataforma (art. 7º, IX).</li>
      <li><b>Por quanto tempo:</b> enquanto a conta existir e por até 30 dias após o cancelamento; registros de acesso pelo prazo legal (no mínimo 6 meses, Marco Civil da Internet).</li>
    </ul>
    <h2>3. Seus direitos</h2>
    <p>Você pode pedir confirmação de tratamento, acesso, correção, anonimização ou eliminação de dados desnecessários, portabilidade, informação sobre compartilhamento e revisão de consentimento (art. 18 da LGPD). Também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>
    <h2>4. Segurança e cookies</h2>
    <p>Usamos conexão criptografada (HTTPS), senhas com resumo criptográfico, limite de tentativas de acesso e cópias de segurança. Usamos um único cookie, necessário para manter o login no painel; não usamos cookies de publicidade nem de rastreamento.</p>
    <h2>5. Alterações</h2>
    <p>Este aviso pode ser atualizado. A versão vigente fica sempre nesta página, com a data no topo.</p>
  </article></main>`;
}
function termsAcceptView() {
  return `<div class="login"><form class="card" data-form="accept-terms">
    <div><h1 class="u-f22">Termos de uso e privacidade</h1><p class="mut u-m400">Para continuar usando o painel, leia e aceite a versão vigente dos <a href="/termos" target="_blank" rel="noopener">Termos de uso</a> e do <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>.</p></div>
    <label class="check"><input type="checkbox" name="accept" id="ta-accept" required> Li e aceito os Termos de uso e o Aviso de privacidade.</label>
    ${ui.err && ui.err.startsWith('TA:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <button class="btn pri big" ${ui.busy ? 'disabled' : ''}>Aceitar e continuar</button>
  </form></div>`;
}

/* ============ LOGIN ============ */
function loginView(kind) {
  if (ui.needTerms && kind === 'painel') return termsAcceptView();
  // CORREÇÃO (05/12/2026, P0/M5): quem entra com senha provisória cai aqui
  //, o servidor bloqueia o painel (403) até a troca.
  if (ui.mustChange) return `<div class="login"><form class="card" data-form="password">
    <div><h1 class="u-f22">Troque sua senha provisória</h1><p class="mut u-m400">Sua senha foi gerada pelo administrador. Crie uma senha só sua para continuar.</p></div>
    <label class="fld"><span>Senha atual (provisória)</span><input name="current" type="password" required autocomplete="current-password"></label>
    <label class="fld"><span>Nova senha</span><input name="next" type="password" required minlength="10" autocomplete="new-password"></label>
    ${ui.err ? `<p class="err">${esc(ui.err.replace(/^PW:/, ''))}</p>` : ''}
    <button class="btn pri big" ${ui.busy ? 'disabled' : ''}>Trocar senha e entrar</button>
  </form></div>`;
  if (ui.tfaForce) return `<div class="login"><div class="card u-col14"><div><h1 class="u-f22">Ligue a verificação em duas etapas</h1><p class="mut u-m400">Este servidor exige a verificação em duas etapas para o admin. Configure agora no seu app autenticador.</p></div>${tfaCard(true)}</div></div>`;
  if (ui.totpTicket) return `<div class="login"><form class="card" data-form="totp-login">
    <div><h1 class="u-f22">Verificação em duas etapas</h1><p class="mut u-m400">Digite o código de 6 dígitos do seu app autenticador. Sem o celular? Use um dos códigos de recuperação.</p></div>
    <label class="fld"><span>Código</span><input name="code" id="tf-code" required autocomplete="one-time-code" inputmode="text" maxlength="12" placeholder="123456"></label>
    ${ui.err ? `<p class="err">${esc(ui.err)}</p>` : ''}
    <button class="btn pri big" ${ui.busy ? 'disabled' : ''}>Entrar</button>
    <button type="button" class="btn" data-act="totp-back">Voltar</button></form></div>`;
  const title = kind === 'admin' ? 'Admin da plataforma' : 'Entrar no painel';
  return `<div class="login"><form class="card" data-form="login">
    <div><h1 class="u-f22">${title}</h1><p class="mut u-m400">${kind === 'admin' ? 'Acesso administrativo do ' + esc(S.brand.name) + '.' : 'Gerencie sua agenda, clientes e caixa.'}</p></div>
    <label class="fld"><span>E-mail</span><input name="email" id="lg-email" type="email" required autocomplete="email"></label>
    <label class="fld"><span>Senha</span><input name="password" id="lg-pass" type="password" required autocomplete="current-password"></label>
    ${ui.err ? `<p class="err">${esc(ui.err)}</p>` : ''}
    <button class="btn pri big" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Entrando…' : 'Entrar'}</button>
    ${kind === 'painel' ? '<p class="mut u-f13 u-m0 u-tc">Ainda não tem conta? <a href="/cadastro">Criar conta</a></p>' : ''}
  </form></div>`;
}

/* ============ PAINEL ============ */
// v1.3.2 (lote 2): o que cada papel vê no painel (o servidor confere de novo).
const ROLE_PANES = {
  owner: ['inicio', 'agenda', 'caixa', 'clientes', 'conversas', 'lembretes', 'espera', 'relatorios', 'servicos', 'equipe', 'financeiro', 'site', 'integracoes', 'suporte'],
  recepcao: ['caixa', 'agenda', 'clientes', 'conversas', 'lembretes', 'espera'],
  profissional: ['agenda'],
};
const myRole = () => (S && S.me && S.me.role) || 'owner';
const isOwner = () => myRole() === 'owner';
const canPane = (id) => (ROLE_PANES[myRole()] || ROLE_PANES.owner).includes(id);
const homePane = () => (ROLE_PANES[myRole()] || ROLE_PANES.owner)[0];
const ROLE_LABEL = { owner: 'Responsável', recepcao: 'Recepção', profissional: 'Profissional' };
// QR em SVG (gerador local, sem CDN), para o Pix copia e cola.
function qrSvg(text) { try { if (typeof qrcode === 'undefined') return ''; const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag(4, 2); } catch { return ''; } }
const pixBox = (payload, note) => `<div class="pixbox"><div class="qr">${qrSvg(payload)}</div><div class="u-col10"><b class="u-f13">Pix copia e cola</b><textarea class="inp u-f12" readonly rows="3" id="pix-code">${esc(payload)}</textarea><button class="btn sm" type="button" data-act="copy-pix" data-id="${esc(payload)}">Copiar código</button>${note ? `<p class="mut u-f12 u-m0">${esc(note)}</p>` : ''}</div></div>`;
function painelNav() {
  const pend = on(today()).filter((a) => a.status === 'confirmado').length;
  const n = (id, l, badge) => `<button class="nav ${ui.pane === id ? 'on' : ''}" data-act="pane" data-id="${id}">${NAV_IC[id] || ''}<span>${l}</span>${badge ? `<b>${badge}</b>` : ''}</button>`;
  const grp = (title, items) => { const html = items.filter(([id]) => canPane(id)).map(([id, l, b]) => n(id, l, b)).join(''); return html ? `<div class="grp"><h6>${title}</h6>${html}</div>` : ''; };
  return `<div class="who">${S.shop.logoUrl ? `<img class="who-logo" src="${esc(S.shop.logoUrl)}" alt="">` : ''}${esc(S.shop.name)}<small>${esc(S.me ? S.me.email : S.owner.email)}${!isOwner() ? ', ' + ROLE_LABEL[myRole()] : ''}</small></div>
  ${grp('Dia a dia', [['inicio', 'Início'], ['agenda', 'Agenda', pend], ['caixa', 'Caixa e recepção'], ['clientes', 'Clientes']])}
  ${grp('Contra faltas', [['conversas', 'Conversas', ui.convUnread || 0], ['lembretes', 'Lembretes'], ['espera', 'Lista de espera'], ['relatorios', 'Relatórios']])}
  ${grp('Negócio', [['servicos', 'Serviços'], ['equipe', 'Equipe'], ['financeiro', 'Financeiro']])}
  ${grp('Divulgação', [['site', 'Minha página']])}
  ${grp('Conta', [['integracoes', 'Integrações'], ['suporte', 'Suporte', (ui.sup && ui.sup.unread) || 0]])}`;
}
function painelPane() {
  if (!canPane(ui.pane)) ui.pane = homePane();
  const t = S.tenant;
  let banner = '';
  if (t.status === 'trial') banner = `<div class="banner info">Teste grátis: ${t.trialLeft} dia${t.trialLeft === 1 ? '' : 's'} restante${t.trialLeft === 1 ? '' : 's'}.${t.planName ? ' Plano: ' + esc(t.planName) + ' (' + brl(t.planPrice) + '/mês).' : ''}</div>`;
  if (t.status === 'vencido' || t.status === 'cancelado') banner = `<div class="banner bad">${t.status === 'vencido' ? 'Seu período de teste ou assinatura venceu.' : 'Sua assinatura foi cancelada.'} O agendamento online está pausado. Fale com o suporte para reativar.</div>`;
  const pane = ({ inicio: pInicio, agenda: pAgenda, caixa: pCaixa, clientes: pClientes, conversas: pConversas, integracoes: pIntegracoes, suporte: pSuporte, lembretes: pLembretes, espera: pEspera, relatorios: pRelatorios, servicos: pServicos, equipe: pEquipe, financeiro: pFinanceiro, site: pSite }[ui.pane] || pInicio)();
  return banner + pane;
}
function apptRow(a, cs) {
  const c = cli(a.clientId), s = stf(a.staffId);
  const chip = { confirmado: '<span class="chip acc">Confirmado</span>', concluido: '<span class="chip ok">Concluído</span>', faltou: '<span class="chip bad">Faltou</span>', cancelado: '<span class="chip">Cancelado</span>' }[a.status];
  const miss = cs && cs[a.clientId] ? cs[a.clientId].miss : 0;
  // CORREÇÃO (04/12/2026, C2): "Desfazer" vale para cancelado (sempre) e para
  // concluído/faltou só dentro de 15 min da mudança de status (statusAt),
  // é o tempo de corrigir um clique errado. Depois disso o encerramento é
  // definitivo. Encaixe (overbook) ganha selo próprio na linha.
  const canUndo = a.status === 'cancelado' || ((a.status === 'concluido' || a.status === 'faltou') && a.statusAt && (Date.now() - new Date(a.statusAt).getTime() <= 15 * 60 * 1000));
  // v1.3.5 (ajuste): na linha ficam só a ação do momento e "Concluir"; o
  // resto vai para "Mais", para a lista não virar uma parede de botões.
  const isToday = a.date === today() && myRole() !== 'profissional';
  const lead = a.status === 'confirmado' && isToday ? (a.checkedInAt ? `<button class="btn sm pri" data-act="ap-call" data-id="${a.id}">${a.calledAt ? 'Chamar de novo' : 'Chamar na TV'}</button>` : `<button class="btn sm" data-act="ap-arrive" data-id="${a.id}|1">Chegou</button>`) : '';
  const moreOpen = ui.confirm === 'ap-cancel' + a.id ? 'open' : '';
  const acts = a.status === 'confirmado'
    ? `${lead}<button class="btn sm" data-act="ap-done" data-id="${a.id}">Concluir</button><details class="more" ${moreOpen}><summary class="btn sm" aria-label="Mais ações">Mais</summary><div class="more-menu">${isToday && a.checkedInAt ? `<button class="btn sm" data-act="ap-arrive" data-id="${a.id}|0">Desfazer chegada</button>` : ''}<button class="btn sm" data-act="ap-miss" data-id="${a.id}">Faltou</button><button class="btn sm" data-act="ap-move" data-id="${a.id}">Remarcar</button>${confBtn('ap-cancel', 'Cancelar', 'Confirmar cancelamento', 'btn sm danger', a.id, 'O horário fica livre e quem está na lista de espera é avisado.')}</div></details>`
    : canUndo
      ? `<button class="btn sm" data-act="ap-undo" data-id="${a.id}">Desfazer</button>`
      : '';
  return `<div class="li ${a.status === 'cancelado' ? 'dim' : ''}"><span class="t">${hm(a.start)}</span>
    <div class="u-mw0"><div class="row u-g6"><span class="nm">${esc(c ? c.name : 'Cliente')}</span>${chip}${a.overbook ? '<span class="chip warn">Encaixe</span>' : ''}${a.confirmedAt && a.status === 'confirmado' ? '<span class="chip ok">Cliente confirmou</span>' : ''}${a.checkedInAt && a.status === 'confirmado' ? '<span class="chip acc">Na sala de espera</span>' : ''}${a.depositStatus === 'pendente' && a.status === 'confirmado' ? `<span class="chip warn">Sinal pendente ${brl(a.deposit)}</span>` : a.depositStatus === 'pago' ? '<span class="chip ok">Sinal pago</span>' : ''}${a.source === 'site' ? '<span class="chip warn">Pela página</span>' : ''}${a.clientPackageId ? '<span class="chip acc">Pacote</span>' : ''}${a.bookedName ? `<span class="chip warn" title="O nome digitado no site é diferente do cadastro. O cadastro não foi alterado: confira e, se for o caso, edite o cliente.">Agendou como “${esc(a.bookedName)}”</span>` : ''}${miss && a.status === 'confirmado' ? `<span class="chip bad">faltou ${miss}×</span>` : ''}</div>
    <div class="meta">${esc(svcNames(a))}, ${fdur(a.dur)}, ${esc(s ? s.name : 'serviço removido')}, ${brl(a.price)}${c && c.phone ? ', ' + esc(c.phone) : ''}</div>${a.answers && a.answers.length ? `<div class="meta">${a.answers.map((x) => `<b>${esc(x.label)}</b> ${esc(x.value)}`).join(', ')}</div>` : ''}</div>
    <div class="acts">${acts}</div></div>`;
}
function pInicio() {
  const T = today(), d = new Date(), h = d.getHours(), greet = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const [mf] = range('atual'), m = fin(mf, T);
  const wk = fin(addD(T, -((d.getDay() + 6) % 7)), T), td = fin(T, T);
  const todayAll = on(T).filter(live).sort((a, b) => a.start - b.start);
  const prev = todayAll.reduce((s, a) => s + (a.status !== 'faltou' ? a.price : 0), 0);
  const lm = range('anterior'), lmf = fin(lm[0], addD(lm[0], pd(T).getDate() - 1));
  const pct = lmf.revenue ? Math.round((m.revenue - lmf.revenue) / lmf.revenue * 100) : 0;
  const miss30 = apptsIn(addD(T, -30), T).filter((a) => a.status === 'faltou').length;
  const cs = clientStats(), lapsed = S.clients.filter((c) => isLapsed(cs[c.id]));
  const tm = addD(T, 1), free = freeSlots(tm, 30);
  const checks = [
    ['Horário de funcionamento', S.shop.hours.some(Boolean), 'site'],
    [S.shop.starterServices ? 'Revise os serviços sugeridos (preço e duração)' : 'Serviços com preço e duração', !S.shop.starterServices && S.services.filter((s) => s.active).length >= 1, 'servicos'],
    ['Equipe cadastrada com comissão', S.staff.length > 0 && S.staff.every((s) => s.commission > 0), 'equipe'],
    ['Endereço e WhatsApp na página', !!(S.shop.phone && S.shop.address), 'site'],
    ['Contas fixas do mês', S.expenses.some((e) => e.fixed && monthKey(e.date) === monthKey(T)), 'financeiro'],
    ['Link divulgado na bio e no WhatsApp', S.flags.linkCopied, 'site'],
    ['Primeiro agendamento pela página', S.appts.some((a) => a.source === 'site'), 'site']];
  const ok = checks.filter((c) => c[1]).length;
  const tk = m.ticket || 50;
  const first = (S.owner.name || S.owner.email.split('@')[0]).split(' ')[0];
  // v1.2.4: "R$ 1.145,00 de R$ 1.145,00 previstos" é redundante quando tudo já
  // foi feito, nesse caso o subtítulo diz isso, em vez de repetir o número.
  const hojeSub = prev === 0 ? 'sem agendamentos hoje' : td.revenue >= prev ? 'tudo que estava marcado, feito' : `de ${brl(prev)} previstos`;
  return `<div class="ph"><div><h1>${greet}, ${esc(first)}</h1><p>${capF(fdl(T))}</p></div><span class="sp"></span>
    <button class="btn pri" data-act="new-appt">Novo agendamento</button><button class="btn" data-act="new-block">Bloquear horário</button></div>
  ${S.owner.emailVerified === false ? `<div class="banner warn"><span>Seu e-mail <b>${esc(S.owner.email)}</b> ainda não foi confirmado. O código foi enviado para o canal configurado no servidor. Cole abaixo para confirmar.</span></div>
  <form class="card u-col" data-form="verify-email"><h2>Confirmar e-mail</h2>
    <p class="mut u-m0 u-f13">O envio por e-mail direto ainda não está ativo: falta escolher o provedor de SMTP. Enquanto isso, o código chega pelo canal configurado (webhook).</p>
    <div class="form-grid"><label class="fld"><span>Código de confirmação</span><input name="token" required minlength="10" maxlength="200" placeholder="Cole o código recebido" autocomplete="one-time-code"></label></div>
    ${ui.err && ui.err.startsWith('VE:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <div class="row"><button class="btn pri">Confirmar e-mail</button><button type="button" class="btn" data-act="resend-verify">Reenviar código</button></div></form>` : ''}
  ${!S.appts.length ? `<div class="card u-col"><h2>Primeiros passos: ${Math.round(ok / checks.length * 100)}% pronto</h2><p class="mut u-m0 u-f13">Complete os itens abaixo para sua página começar a receber agendamentos. Leva poucos minutos.</p><div class="prog u-mb8"><i class="${w5(ok / checks.length * 100)}"></i></div>
      ${checks.map(([l, done, p]) => `<div class="chk ${done ? 'done' : ''}"><span class="bx">${done ? '✓' : ''}</span><span class="sp">${l}</span>${done ? '' : `<button class="btn sm pri" data-act="pane" data-id="${p}">Fazer agora</button>`}</div>`).join('')}</div>` : `
  <div class="kpis">
    <div class="kpi hero"><div class="lbl">Receita do mês</div><div class="val">${brl(m.revenue)}</div><div class="sub">${lmf.revenue ? (pct >= 0 ? '+' : '−') + Math.abs(pct) + '% vs. mês passado' : m.count + ' atendimentos concluídos'}</div></div>
    <div class="kpi"><div class="lbl">Hoje</div><div class="val">${brl(td.revenue)}</div><div class="sub">${hojeSub}</div></div>
    <div class="kpi"><div class="lbl">Semana</div><div class="val">${brl(wk.revenue)}</div><div class="sub">${wk.count} ${plu(wk.count, 'atendimento', 'atendimentos')}</div></div>
    <div class="kpi"><div class="lbl">Ticket médio</div><div class="val">${brl(m.ticket)}</div><div class="sub">por atendimento no mês</div></div>
  </div>
  <section><h2 class="u-f16 u-mb10">Ações da semana</h2><div class="acts-wk">
    <div class="aw"><span class="v">${brl(miss30 * tk)}</span><b>Lembrar quem costuma faltar</b><p>${miss30} falta${miss30 === 1 ? '' : 's'} nos últimos 30 dias × ticket médio de ${brl(tk)}.</p><button class="btn sm u-asfs" data-act="cli-go" data-id="faltas">Ver quem falta</button></div>
    <div class="aw"><span class="v">${brl(lapsed.length * tk)}</span><b>Chamar ${lapsed.length} cliente${lapsed.length === 1 ? '' : 's'} sumido${lapsed.length === 1 ? '' : 's'}</b><p>Não aparecem há mais de 45 dias e não têm horário marcado.</p><button class="btn sm u-asfs" data-act="cli-go" data-id="sumidos">Ver a lista</button></div>
    <div class="aw"><span class="v">${free} horário${free === 1 ? '' : 's'}</span><b>Livres amanhã</b><p>${hoursOf(tm) ? 'Compartilhe seu link no WhatsApp para preencher a agenda.' : 'Amanhã o estabelecimento está fechado.'}</p><button class="btn sm u-asfs" data-act="copy-link">Copiar meu link</button></div>
  </div></section>`}
  ${!S.appts.length ? '' : `<div class="cols-21">
    <div class="card"><h2>Hoje <small>${todayAll.length} agendamento${todayAll.length === 1 ? '' : 's'}</small></h2>
      ${todayAll.length ? `<div class="list">${todayAll.map((a) => apptRow(a, cs)).join('')}</div>` : `<div class="empty">Nenhum horário hoje. ${hoursOf(T) ? 'Que tal divulgar seu link?' : 'Fechado hoje.'}</div>`}</div>
    <div class="card"><h2>Configuração ${Math.round(ok / checks.length * 100)}% pronta</h2><div class="prog u-mb8"><i class="${w5(ok / checks.length * 100)}"></i></div>
      ${checks.map(([l, done, p]) => `<div class="chk ${done ? 'done' : ''}"><span class="bx">${done ? '✓' : ''}</span><span class="sp">${l}</span>${done ? '' : `<button class="btn link" data-act="pane" data-id="${p}">Fazer</button>`}</div>`).join('')}</div>
  </div>`}`;
}
function pAgenda() {
  const T = today(), [y, mo] = ui.agMonth.split('-').map(Number), first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
  const fs = (a) => ui.agStaff === 'all' || a.staffId === ui.agStaff;
  let cells = DOWS.map((d) => `<div class="hd">${d}</div>`).join('') + '<div class="cd out"></div>'.repeat(first.getDay());
  for (let i = 1; i <= days; i++) {
    const d = ymd(new Date(y, mo - 1, i)), n = on(d).filter((a) => live(a) && fs(a)).length, blk = S.blocks.some((b) => b.date === d);
    cells += `<button class="cd ${hoursOf(d) ? '' : 'closed'} ${d === T ? 'today' : ''} ${d === ui.agDay ? 'sel' : ''} ${blk ? 'has-blk' : ''}" data-act="ag-day" data-id="${d}"><span class="d">${i}</span>${blk ? '<span class="blk">bloqueio</span>' : ''}<span class="n">${hoursOf(d) ? (n || '') : 'fechado'}</span></button>`;
  }
  const list = on(ui.agDay).filter(fs).sort((a, b) => a.start - b.start), cs = clientStats();
  const blocks = S.blocks.filter((b) => b.date === ui.agDay && (ui.agStaff === 'all' || !b.staffId || b.staffId === ui.agStaff));
  const miss30 = apptsIn(addD(T, -30), T).filter((a) => a.status === 'faltou').length;
  const dayRev = list.filter((a) => a.status === 'concluido').reduce((s, a) => s + a.price, 0);
  if (!S.staff.length) return `<div class="ph"><div><h1>Agenda</h1></div></div><div class="empty">Cadastre pelo menos um profissional em Equipe para começar a usar a agenda. <button class="btn sm pri" data-act="pane" data-id="equipe">Ir para Equipe</button></div>`;
  return `<div class="ph"><div><h1>Agenda</h1><p>Gerencie os horários, remarcações e folgas da equipe.</p></div><span class="sp"></span>
    <button class="btn pri" data-act="new-appt">Novo agendamento</button><button class="btn" data-act="new-block">Bloquear horário</button></div>
  <div class="row"><div class="seg" role="group" aria-label="Filtrar por profissional"><button class="${ui.agStaff === 'all' ? 'on' : ''}" data-act="ag-staff" data-id="all">Todos</button>${S.staff.map((s) => `<button class="${ui.agStaff === s.id ? 'on' : ''}" data-act="ag-staff" data-id="${s.id}">${esc(s.name.split(' ')[0])}</button>`).join('')}</div>
    <span class="sp"></span><span class="chip ${miss30 > 10 ? 'bad' : 'warn'}">${miss30} falta${miss30 === 1 ? '' : 's'} em 30 dias</span></div>
  <div class="cols-21">
    <div class="card"><div class="row u-mb10"><button class="btn sm" data-act="ag-month" data-id="-1" aria-label="Mês anterior"><svg class="ic" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button><h2 class="u-m0 u-f1 u-tc">${capF(MES[mo - 1])} ${y}</h2><button class="btn sm" data-act="ag-month" data-id="1" aria-label="Próximo mês"><svg class="ic" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg></button></div>
      <div class="cal">${cells}</div></div>
    <div class="card"><h2 class="u-mb2">${capF(fdl(ui.agDay))}</h2><p class="mut u-m008 u-f13">${list.filter(live).length} ${plu(list.filter(live).length, 'agendamento', 'agendamentos')}${dayRev ? ', ' + brl(dayRev) + ' concluídos' : ''}</p>
      ${blocks.map((b) => `<div class="li"><span class="t">${hm(b.from)}</span><div><div class="row u-g6"><span class="nm">${esc(b.reason || 'Bloqueio')}</span><span class="chip warn">Bloqueado</span></div><div class="meta">até ${hm(b.to)}, ${b.staffId ? esc((stf(b.staffId) || {}).name) : 'Toda a equipe'}</div></div><div class="acts"><button class="btn sm" data-act="block-del" data-id="${b.id}">Remover</button></div></div>`).join('')}
      ${list.length ? `<div class="list">${list.map((a) => apptRow(a, cs)).join('')}</div>` : (!blocks.length ? `<div class="empty">${hoursOf(ui.agDay) ? 'Nenhum horário nesse dia.' : 'Fechado nesse dia.'}</div>` : '')}</div>
  </div>`;
}
function pClientes() {
  const cs = clientStats(), q = ui.cliQ.toLowerCase();
  let rows = S.clients.map((c) => ({ c, x: cs[c.id] }));
  if (ui.cliF === 'sumidos') rows = rows.filter((r) => isLapsed(r.x));
  if (ui.cliF === 'faltas') rows = rows.filter((r) => faltamMuito(r.x));
  if (ui.cliF.startsWith('st:')) rows = rows.filter((r) => stageOf(r.x) === ui.cliF.slice(3));
  if (ui.cliTag) rows = rows.filter((r) => (r.c.tags || []).some((t) => t.toLowerCase() === ui.cliTag.toLowerCase()));
  const allTags = [...new Set(S.clients.flatMap((c) => c.tags || []))].sort((a, b) => a.localeCompare(b));
  if (q) rows = rows.filter((r) => r.c.name.toLowerCase().includes(q) || r.c.phone.includes(q));
  rows.sort((a, b) => b.x.spent - a.x.spent);
  const all = S.clients.map((c) => cs[c.id]);
  const total = S.clientsTotal || S.clients.length;
  const f = (id, l, n) => `<button class="${ui.cliF === id ? 'on' : ''}" data-act="cli-f" data-id="${id}">${l} (${n})</button>`;
  const funnel = STAGES_CLI.map(([k, l]) => { const n = all.filter((x) => stageOf(x) === k).length; return `<button class="fs ${ui.cliF === 'st:' + k ? 'on' : ''}" data-act="cli-f" data-id="st:${k}"><span class="v">${n}</span><span class="l">${l}</span></button>`; }).join('');
  return `<div class="ph"><div><h1>Clientes</h1><p>Histórico automático de visitas, gastos e faltas.</p></div><span class="sp"></span>${isOwner() ? '<button class="btn" data-act="cli-import">Importar planilha</button>' : ''}<button class="btn" data-act="quote-list">Orçamentos</button></div>
  ${S.histErr ? errBox(S.histErr, 'hist-retry') : ''}
  <div class="funnel-cli" role="group" aria-label="Funil de clientes">${funnel}</div>
  ${allTags.length ? `<div class="row u-wrap u-g6"><span class="mut u-f12">Etiquetas:</span>${allTags.map((t) => `<button class="chip ${ui.cliTag === t ? 'acc' : ''}" data-act="cli-tag" data-id="${esc(t)}">${esc(t)}</button>`).join('')}${ui.cliTag ? `<button class="btn sm" data-act="cli-list-msg">Copiar contatos da lista (${rows.length})</button>` : ''}</div>` : ''}
  <div class="row"><div class="seg">${f('todos', 'Todos', total)}${f('sumidos', 'Sumidos', all.filter(isLapsed).length)}${f('faltas', 'Faltam muito', all.filter(faltamMuito).length)}</div><span class="sp"></span>
    <input class="inp u-mw260" id="cli-q" data-live="cliQ" placeholder="Buscar por nome ou telefone" value="${esc(ui.cliQ)}" aria-label="Buscar cliente"></div>
  <div class="card"><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th>WhatsApp</th><th class="r">Visitas</th><th class="r">Gasto total</th><th class="r">Faltas</th><th>Última visita</th><th></th></tr></thead><tbody>
  ${rows.map(({ c, x }) => `<tr><td class="td-main"><div class="row u-g8-nw"><span class="av">${ini(c.name)}</span><div><b>${esc(c.name)}</b>${(c.tags || []).length || c.waOptOut ? `<div class="row u-g4 u-wrap">${c.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}${c.waOptOut ? '<span class="chip warn" title="Respondeu SAIR no WhatsApp">Sem mensagens</span>' : ''}</div>` : ''}</div></div></td>
    <td data-lbl="WhatsApp">${esc(c.phone) || 'não informado'}</td><td class="r" data-lbl="Visitas">${x.visits}</td><td class="r" data-lbl="Gasto total">${brl(x.spent)}</td>
    <td class="r" data-lbl="Faltas">${x.miss ? `<span class="chip ${x.miss >= 2 ? 'bad' : 'warn'}">${x.miss}</span>` : '0'}</td>
    <td data-lbl="Última visita">${x.last ? fd(x.last) + ` <span class="mut">(${diffD(today(), x.last)}d)</span>` : 'sem visitas'}${x.next ? ` <span class="chip acc">volta ${fd(x.next)}</span>` : ''}</td>
    <td class="r"><div class="cli-acts">${isLapsed(x) ? `<button class="btn sm" data-act="cli-msg" data-id="${c.id}">Copiar convite</button>` : faltamMuito(x) && x.next ? `<button class="btn sm" data-act="cli-remind" data-id="${c.id}">Copiar lembrete</button>` : ''}<button class="btn sm" data-act="cli-edit" data-id="${c.id}">Editar</button><details class="more" ${ui.confirm === 'cli-del' + c.id ? 'open' : ''}><summary class="btn sm" aria-label="Mais ações">Mais</summary><div class="more-menu"><button class="btn sm" data-act="cli-pkg" data-id="${c.id}">Pacotes</button><button class="btn sm" data-act="quote-new" data-id="${c.id}">Orçamento</button>${isOwner() ? confBtn('cli-del', 'Excluir', 'Excluir cliente', 'btn sm danger', c.id, 'Nome e telefone são apagados (LGPD). Se o cliente tiver agendamentos, o histórico fica, sem identificar quem é.') : ''}</div></details></div></td></tr>`).join('') || '<tr><td colspan="7" class="td-empty"><div class="empty">Nenhum cliente encontrado.</div></td></tr>'}
  </tbody></table></div></div>
  ${total > S.clients.length ? `<div class="row u-jc u-mt12"><button class="btn" data-act="cli-more">Carregar mais clientes (${S.clients.length} de ${total})</button></div>` : ''}`;
}
/* ============ ONDA 1: lembretes, lista de espera e relatórios ============ */
async function loadReminders() {
  try {
    const [rules, up, log, reqs] = await Promise.all([
      api('GET', '/api/app/reminders/rules'),
      api('GET', '/api/app/reminders/upcoming'),
      api('GET', '/api/app/reminders/log'),
      api('GET', '/api/app/review-requests'),
    ]);
    ui.remRules = rules.rules; ui.remWebhook = rules.webhookConfigured;
    ui.remUpcoming = up.upcoming; ui.remLog = log.log; ui.remReqs = reqs.requests;
    ui.remLogPage = log.page; ui.remLogTotal = log.total; ui.remReqsPage = reqs.page; ui.remReqsTotal = reqs.total;
    ui.remErr = null;
    render();
  } catch (e) { ui.remErr = e.message; render(); }
}
async function loadWaitlist() {
  try {
    const r = await api('GET', '/api/app/waitlist?status=' + ui.wlF);
    ui.wlList = r.waitlist; ui.wlPage = r.page; ui.wlTotal = r.total; ui.wlErr = null; render();
  } catch (e) { ui.wlErr = e.message; render(); }
}
async function loadReport() {
  const days = +ui.repPeriod;
  try {
    const [r, ret, org] = await Promise.all([api('GET', `/api/app/reports/noshow?from=${addD(today(), -days)}&to=${today()}`), api('GET', '/api/app/reports/return'), api('GET', `/api/app/reports/origins?from=${addD(today(), -days)}`)]);
    ui.repData = r; ui.repRet = ret; ui.repOrg = org; ui.repErr = null; render();
  } catch (e) { ui.repErr = e.message; render(); }
}
// CORREÇÃO (06/12/2026, v1.2.9/D4): estado de erro dos painéis de dados,
// mensagem + botão de tentar de novo, em vez de "Carregando…" para sempre.
const errBox = (msg, act) => `<div class="errbox" role="alert"><b>Não consegui carregar.</b><span>${esc(msg)}</span><button class="btn sm" data-act="${act}">Tentar de novo</button></div>`;
function pLembretes() {
  const r = ui.remRules;
  if (!r) return `<div class="ph"><div><h1>Lembretes</h1><p>Confirmação e lembretes automáticos no WhatsApp.</p></div></div>${ui.remErr ? errBox(ui.remErr, 'rem-retry') : '<div class="empty">Carregando…</div>'}`;
  const rule = (key, title, desc) => `<div class="rule"><div class="body"><div class="row u-g6"><span class="nm">${title}</span></div><div class="meta">${desc}</div></div><div class="acts"><button class="switch ${r[key] ? 'on' : ''}" data-act="rem-rule" data-id="${key}" role="switch" aria-checked="${r[key]}" aria-label="${title}"><i></i></button></div></div>`;
  const chip = (s) => ({ agendado: '<span class="chip acc">Agendado</span>', enviado: '<span class="chip ok">Enviado</span>', falhou: '<span class="chip bad">Falhou</span>', 'sem_canal': '<span class="chip warn">Sem canal</span>', cancelado: '<span class="chip">Cancelado</span>' }[s] || `<span class="chip">${esc(s)}</span>`);
  const when = (iso) => { const [d, t] = String(iso).split('T'); return fd(d) + ' às ' + t; };
  const reqChip = (s) => ({ pendente: '<span class="chip acc">Pendente</span>', enviado: '<span class="chip ok">Enviado</span>', sem_canal: '<span class="chip warn">Sem canal</span>', respondido: '<span class="chip ok">Respondido</span>', falhou: '<span class="chip bad">Falhou</span>' }[s] || `<span class="chip">${esc(s)}</span>`);
  return `<div class="ph"><div><h1>Lembretes</h1><p>Confirmação e lembretes automáticos no WhatsApp, a partir dos agendamentos.</p></div></div>
  ${ui.remErr ? errBox(ui.remErr, 'rem-retry') : ''}
  ${ui.remWebhook ? '' : `<div class="banner warn">Nenhum canal de envio conectado: os lembretes ficam agendados, mas nada é enviado de verdade.${isOwner() ? ' Ligue o WhatsApp no cartão "Canal do WhatsApp" abaixo.' : ' Peça ao responsável para ligar o WhatsApp.'}</div>`}
  ${isOwner() ? waCard() : ''}
  <div class="cols-21">
    <div class="card"><h2>Régua automática</h2>
      ${rule('confirmNow', 'Confirmação imediata', 'Assim que o horário é marcado, o cliente recebe a confirmação.')}
      ${rule('dayBefore', 'Lembrete na véspera', 'Dia anterior às 18:00, pedindo para confirmar o horário.')}
      ${rule('twoHours', 'Lembrete 2h antes', 'Duas horas antes do atendimento, com o horário e o profissional.')}
      ${rule('reviewRequest', 'Pedido de avaliação', 'Depois que o atendimento é concluído, manda o link único para o cliente avaliar.')}
      <p class="mut u-f12 u-m1000">Desligar uma regra apaga os envios pendentes dela; ligar agenda os que faltam nos próximos 60 dias. Envios de agendamentos cancelados não saem.</p></div>
    <div class="card"><h2>Próximos envios <small>${(ui.remUpcoming || []).length}</small></h2>
      ${ui.remUpcoming && ui.remUpcoming.length ? `<div class="list">${ui.remUpcoming.map((x) => `<div class="rule"><div class="body"><div class="row u-g6"><span class="nm">${esc(x.clientName || '')}</span>${chip(x.status)}</div><div class="meta">${esc(x.kindLabel)}, ${when(x.scheduledFor)}, ${esc(x.services || '')}${x.staffName ? ', ' + esc(x.staffName) : ''}</div></div></div>`).join('')}</div>` : '<div class="empty">Nenhum lembrete agendado para os próximos dias.</div>'}</div>
  </div>
  <div class="card"><h2>Pedidos de avaliação <small>${ui.remReqsTotal || (ui.remReqs || []).length}</small></h2>
    ${ui.remReqs && ui.remReqs.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th>Atendimento</th><th>Status</th><th>Enviado em</th><th></th></tr></thead><tbody>
    ${ui.remReqs.map((x) => `<tr><td class="td-main"><b>${esc(x.clientName || '')}</b></td><td data-lbl="Atendimento">${x.date ? fd(x.date) + ' às ' + hm(x.start) : 'sem data'}</td><td data-lbl="Status">${reqChip(x.status)}${x.error ? `<div class="mut u-f11 u-mw220">${esc(x.error)}</div>` : ''}</td><td data-lbl="Enviado em">${x.sentAt ? fd(x.sentAt.slice(0, 10)) : 'não enviado'}</td><td class="r">${x.status === 'falhou' || x.status === 'sem_canal' ? `<button class="btn sm" data-act="req-resend" data-id="${x.id}">Reenviar</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>${(ui.remReqsTotal || 0) > ui.remReqs.length ? `<div class="row u-jc u-mt12"><button class="btn" data-act="req-more">Carregar mais pedidos (${ui.remReqs.length} de ${ui.remReqsTotal})</button></div>` : ''}<p class="mut u-f12 u-m1000">O pedido leva o link único de avaliação do atendimento e vira "Respondido" quando o cliente avalia por ele. Um pedido falhado tenta de novo sozinho (15min, 30min, 1h, 2h) e depois fica "Falhou" para reenviar à mão.</p>` : '<div class="empty">Nenhum pedido de avaliação ainda. Conclua um atendimento para o primeiro pedido sair.</div>'}</div>
  <div class="card"><h2>Registro de envios</h2>
    ${ui.remLog && ui.remLog.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th>Tipo</th><th>Quando</th><th>Status</th><th></th></tr></thead><tbody>
    ${ui.remLog.map((x) => `<tr><td class="td-main"><b>${esc(x.clientName || '')}</b><div class="mut u-f12">${esc(x.services || '')}</div></td><td data-lbl="Tipo">${esc(x.kindLabel)}</td><td data-lbl="Quando">${when(x.scheduledFor)}</td><td data-lbl="Status">${chip(x.status)}${x.error ? `<div class="mut u-f11 u-mw220">${esc(x.error)}</div>` : ''}</td><td class="r">${x.status === 'falhou' || x.status === 'sem_canal' ? `<button class="btn sm" data-act="rem-resend" data-id="${x.id}">Reenviar</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>${(ui.remLogTotal || 0) > ui.remLog.length ? `<div class="row u-jc u-mt12"><button class="btn" data-act="log-more">Carregar mais envios (${ui.remLog.length} de ${ui.remLogTotal})</button></div>` : ''}` : '<div class="empty">Nenhum envio registrado ainda.</div>'}</div>`;
}
// v1.3.4 (lote 4): canal do WhatsApp da conta.
async function loadWa() { try { ui.wa = await api('GET', '/api/app/whatsapp'); ui.waProv = ui.waProv || ui.wa.provider; ui.waErr = null; } catch (e) { ui.waErr = e.message; } render(); }
const KIND_LABEL = { confirmacao: 'Confirmação do agendamento', vespera: 'Lembrete na véspera', duas_horas: 'Lembrete 2h antes', avaliacao: 'Pedido de avaliação', lista_espera: 'Vaga da lista de espera' };
function waCard() {
  const W = ui.wa;
  if (!W) return `<div class="card"><h2>Canal do WhatsApp</h2>${ui.waErr ? errBox(ui.waErr, 'wa-retry') : '<div class="empty">Carregando…</div>'}</div>`;
  const P = ui.waProv || W.provider;
  const opt = (v, l) => `<option value="${v}" ${P === v ? 'selected' : ''}>${l}</option>`;
  const status = W.lastError ? `<p class="err u-m0">Último erro: ${esc(W.lastError)}</p>` : W.lastOkAt ? `<p class="ok-line u-f13">Último envio com sucesso: ${new Date(W.lastOkAt).toLocaleString('pt-BR')}</p>` : '';
  return `<form class="card u-col" data-form="wa-save"><h2>Canal do WhatsApp</h2>
    <p class="mut u-m0 u-f13">Por onde saem confirmações, lembretes, ofertas da lista de espera e pedidos de avaliação. Os clientes respondem 1 (confirmar), 2 (remarcar) ou SAIR (parar as mensagens automáticas).</p>
    <label class="fld"><span>Conector</span><select name="provider" id="wa-prov" data-chg="wa-prov">${opt('desligado', 'Desligado')}${W.serverWebhook ? opt('webhook', 'Webhook do servidor (n8n, Make…)') : ''}${opt('meta', 'API oficial do WhatsApp (Meta)')}${opt('evolution', 'Evolution API (não oficial)')}${opt('zapi', 'Z-API (não oficial)')}</select></label>
    ${P === 'evolution' || P === 'zapi' ? '<p class="banner warn u-m0">Conexões não oficiais podem ter o número bloqueado pelo WhatsApp. Use um número só do negócio e mande mensagens apenas para quem é seu cliente.</p>' : ''}
    ${P === 'meta' ? '<p class="mut u-m0 u-f13">A Meta cobra por conversa e exige modelos aprovados para mensagens automáticas. Cadastre os modelos no Gerenciador do WhatsApp com as variáveis na ordem indicada e escreva o nome de cada um abaixo.</p>' : ''}
    ${P === 'evolution' ? `<div class="form-grid"><label class="fld"><span>Endereço da Evolution (https)</span><input name="e_baseUrl" value="${esc(W.evolution.baseUrl)}" placeholder="https://evolution.seudominio.com.br"></label><label class="fld"><span>Instância</span><input name="e_instance" value="${esc(W.evolution.instance)}"></label><label class="fld"><span>Chave (apikey)</span><input name="e_apiKey" value="${esc(W.evolution.apiKey)}" autocomplete="off"></label></div>` : ''}
    ${P === 'zapi' ? `<div class="form-grid"><label class="fld"><span>ID da instância</span><input name="z_instanceId" value="${esc(W.zapi.instanceId)}"></label><label class="fld"><span>Token da instância</span><input name="z_token" value="${esc(W.zapi.token)}" autocomplete="off"></label><label class="fld"><span>Client-Token (segurança da conta)</span><input name="z_clientToken" value="${esc(W.zapi.clientToken)}" autocomplete="off"></label></div>` : ''}
    ${P === 'meta' ? `<div class="form-grid"><label class="fld"><span>ID do número de telefone</span><input name="m_phoneNumberId" value="${esc(W.meta.phoneNumberId)}"></label><label class="fld"><span>Token de acesso permanente</span><input name="m_accessToken" value="${esc(W.meta.accessToken)}" autocomplete="off"></label><label class="fld"><span>Idioma dos modelos</span><input name="m_language" value="${esc(W.meta.language)}" placeholder="pt_BR"></label></div>
      <div class="form-grid">${Object.keys(KIND_LABEL).map((k) => `<label class="fld"><span>Modelo: ${KIND_LABEL[k]}</span><input name="mt_${k}" value="${esc(W.meta.templates[k] || '')}" placeholder="nome_do_modelo"></label>`).join('')}</div>
      <p class="mut u-f12 u-m0">Ordem das variáveis: confirmação {{1}} nome, {{2}} estabelecimento, {{3}} data, {{4}} hora, {{5}} link; véspera nome, data, hora, estabelecimento; 2h antes nome, estabelecimento, hora; avaliação nome, link; lista de espera nome, estabelecimento, data, link.</p>` : ''}
    ${['evolution', 'zapi'].includes(P) ? `<details><summary class="u-f13 u-fw6">Textos das mensagens</summary><div class="u-col10 u-mt10"><p class="mut u-f12 u-m0">Variáveis: {nome}, {estabelecimento}, {data}, {hora}, {servicos}, {profissional}, {link}.</p>${Object.keys(KIND_LABEL).map((k) => `<label class="fld"><span>${KIND_LABEL[k]}</span><textarea name="t_${k}" rows="3" maxlength="1000">${esc(W.templates[k])}</textarea></label>`).join('')}</div></details>` : ''}
    ${W.inboundUrl && ['meta', 'evolution', 'zapi'].includes(P) ? `<div class="u-col10"><b class="u-f13">Endereço para receber as respostas</b><div class="linkbox"><span class="sp">${esc(W.inboundUrl)}</span><button type="button" class="btn sm" data-act="copy-text" data-id="${esc(W.inboundUrl)}">Copiar</button></div><p class="mut u-f12 u-m0">Cadastre este endereço como webhook de mensagens recebidas no provedor.${P === 'meta' && W.meta.verifyToken ? ` Token de verificação: <b>${esc(W.meta.verifyToken)}</b>.` : ''}</p></div>` : ''}
    ${status}${ui.err && ui.err.startsWith('WA:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <div class="row u-wrap"><button class="btn pri">Salvar canal</button>${W.channel ? `<input class="inp u-wa" name="testPhone" placeholder="WhatsApp para teste" maxlength="30"><button type="button" class="btn" data-act="wa-test">Enviar teste</button>` : ''}</div></form>`;
}
function pEspera() {
  const head = `<div class="ph"><div><h1>Lista de espera</h1><p>Quem quer uma vaga quando alguém cancelar. Ofereça a vaga e agende em um toque. A oferta expira em 24h sem resposta.</p></div></div>`;
  if (ui.wlList === null) return head + (ui.wlErr ? errBox(ui.wlErr, 'wl-retry') : '<div class="empty">Carregando…</div>');
  const list = ui.wlList;
  const f = (id, l) => `<button class="${ui.wlF === id ? 'on' : ''}" data-act="wl-f" data-id="${id}">${l}</button>`;
  const chip = (s) => ({ aguardando: '<span class="chip acc">Aguardando</span>', oferecido: '<span class="chip warn">Vaga oferecida</span>', agendado: '<span class="chip ok">Agendado</span>', cancelado: '<span class="chip">Cancelado</span>' }[s] || `<span class="chip">${esc(s)}</span>`);
  return head + (ui.wlErr ? errBox(ui.wlErr, 'wl-retry') : '') + `
  <div class="seg">${f('aguardando', 'Aguardando')}${f('oferecido', 'Vaga oferecida')}${f('agendado', 'Agendados')}${f('cancelado', 'Cancelados')}${f('todos', 'Todos')}</div>
  <div class="card"><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th>Data</th><th>Serviço</th><th>Profissional</th><th>Status</th><th></th></tr></thead><tbody>
  ${list.map((w) => `<tr><td class="td-main"><b>${esc(w.name)}</b><div class="mut u-f12">${esc(w.phone)}</div></td>
    <td data-lbl="Data">${capF(fdl(w.date))}</td><td data-lbl="Serviço">${esc(w.serviceName || 'Qualquer')}</td><td data-lbl="Profissional">${esc(w.staffName || 'Qualquer')}</td><td data-lbl="Status">${chip(w.status)}</td>
    <td class="r"><div class="row u-jfe-nw">
      ${w.status === 'aguardando' ? `<button class="btn sm" data-act="wl-offer" data-id="${w.id}">${ui.wlManual[w.id] ? 'Confirmar envio manual' : 'Oferecer vaga'}</button>` : ''}
      ${w.status === 'aguardando' || w.status === 'oferecido' ? `<button class="btn sm pri" data-act="wl-book" data-id="${w.id}">Agendar</button>` : ''}
      ${w.status === 'aguardando' || w.status === 'oferecido' ? confBtn('wl-cancel', 'Cancelar', 'Sair da lista', 'btn sm danger', w.id, 'A pessoa não é mais avisada quando abrir uma vaga nesse dia.') : ''}
    </div></td></tr>`).join('') || '<tr><td colspan="6" class="td-empty"><div class="empty">Ninguém nesta lista por enquanto.</div></td></tr>'}
  </tbody></table></div></div>
  ${(ui.wlTotal || 0) > list.length ? `<div class="row u-jc u-mt12"><button class="btn" data-act="wl-more">Carregar mais (${list.length} de ${ui.wlTotal})</button></div>` : ''}
  <form class="card u-col" data-form="wl-add"><h2>Adicionar alguém manualmente</h2><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" required minlength="2" maxlength="80" placeholder="Nome de quem espera"></label>
    <label class="fld"><span>WhatsApp</span><input name="phone" required maxlength="30" placeholder="(27) 99999-9999"></label>
    <label class="fld"><span>Data</span><input type="date" name="date" required value="${today()}"></label>
    <label class="fld"><span>Serviço</span><select name="serviceId"><option value="">Qualquer serviço</option>${S.services.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label class="fld"><span>Profissional</span><select name="staffId"><option value="">Qualquer profissional</option>${S.staff.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label></div>
    <div><button class="btn pri">Adicionar à lista</button></div></form>`;
}
function pRelatorios() {
  const d = ui.repData;
  const seg = (id, l) => `<button class="${ui.repPeriod === id ? 'on' : ''}" data-act="rep-period" data-id="${id}">${l}</button>`;
  if (!d) return `<div class="ph"><div><h1>Relatórios</h1><p>No-show e retenção: quem falta, quem volta e onde concentrar a ação.</p></div></div>${ui.repErr ? errBox(ui.repErr, 'rep-retry') : '<div class="empty">Carregando…</div>'}`;
  return `<div class="ph"><div><h1>Relatórios</h1><p>No-show e retenção: quem falta, quem volta e onde concentrar a ação.</p></div></div>
  ${ui.repErr ? errBox(ui.repErr, 'rep-retry') : ''}
  <div class="seg">${seg('30', 'Últimos 30 dias')}${seg('90', 'Últimos 90 dias')}${seg('180', 'Últimos 180 dias')}</div>
  <p class="mut u-f12 u-m0">Período: ${fd(d.from)} a ${fd(d.to)}. Taxa de falta = faltas ÷ (concluídos + faltas). Cancelar a tempo libera a vaga e não entra na taxa.</p>
  <div class="kpis">
    <div class="kpi hero"><div class="lbl">Taxa de faltas</div><div class="val">${String(d.taxaFalta).replace('.', ',')}%</div><div class="sub">${d.faltas} ${plu(d.faltas, 'falta', 'faltas')} de ${d.concluidos + d.faltas} ${plu(d.concluidos + d.faltas, 'atendimento', 'atendimentos')}</div></div>
    <div class="kpi"><div class="lbl">Concluídos</div><div class="val">${d.concluidos}</div><div class="sub">${d.cancelados} ${plu(d.cancelados, 'cancelado', 'cancelados')} no período</div></div>
    <div class="kpi"><div class="lbl">Voltaram</div><div class="val">${d.retornaram}</div><div class="sub">clientes com 2+ visitas no período</div></div>
    <div class="kpi"><div class="lbl">Ativos</div><div class="val">${d.ativos}</div><div class="sub">clientes com 1+ visita no período</div></div>
    <div class="kpi"><div class="lbl">Sumidos</div><div class="val">${d.sumidos.count}</div><div class="sub">sem visita há 45+ dias</div></div>
  </div>
  ${retCard()}
  ${ui.repOrg && ui.repOrg.origins.length ? `<div class="card"><h2>De onde vêm os clientes novos <small>desde ${fd(ui.repOrg.from)}</small></h2><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Origem</th><th>Campanha / fonte</th><th class="r">Clientes novos</th><th class="r">Já atendidos</th></tr></thead><tbody>${ui.repOrg.origins.map((o) => `<tr><td class="td-main"><b>${esc({ site: 'Página de agendamento', painel: 'Painel', balcao: 'Balcão', importacao: 'Importação' }[o.source] || o.source)}</b></td><td data-lbl="Fonte">${esc(o.utmSource || '-')}</td><td class="r" data-lbl="Novos">${o.clients}</td><td class="r" data-lbl="Atendidos">${o.served}</td></tr>`).join('')}</tbody></table></div><p class="mut u-f12 u-m0">Para medir campanhas, divulgue o link com <b>?utm_source=instagram</b> (ou google, indicacao…) no final.</p></div>` : ''}
  <div class="cols-21">
    <div class="card"><h2>Faltas por profissional</h2>${d.byStaff.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Profissional</th><th class="r">Atendimentos</th><th class="r">Faltas</th><th class="r">Taxa</th></tr></thead><tbody>
    ${d.byStaff.map((x) => `<tr><td class="td-main"><b>${esc(x.label)}</b></td><td class="r" data-lbl="Atendimentos">${x.total}</td><td class="r" data-lbl="Faltas">${x.faltas}</td><td class="r" data-lbl="Taxa"><b>${String(x.taxa).replace('.', ',')}%</b></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Sem atendimentos no período.</div>'}</div>
    <div class="card"><h2>Faltas por serviço</h2>${d.byService.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Serviço</th><th class="r">Atendimentos</th><th class="r">Faltas</th><th class="r">Taxa</th></tr></thead><tbody>
    ${d.byService.map((x) => `<tr><td class="td-main"><b>${esc(x.label)}</b></td><td class="r" data-lbl="Atendimentos">${x.total}</td><td class="r" data-lbl="Faltas">${x.faltas}</td><td class="r" data-lbl="Taxa"><b>${String(x.taxa).replace('.', ',')}%</b></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Sem atendimentos no período.</div>'}</div>
  </div>
  <div class="card"><h2>Quem mais falta</h2>${d.quemMaisFalta.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th class="r">Faltas</th><th class="r">Compareceu</th><th class="r">Ticket médio</th><th></th></tr></thead><tbody>
    ${d.quemMaisFalta.map((x) => `<tr><td class="td-main"><b>${esc(x.name)}</b><div class="mut u-f12">${esc(x.phone)}</div></td><td class="r" data-lbl="Faltas"><span class="chip ${x.faltas >= 3 ? 'bad' : 'warn'}">${x.faltas}</span></td><td class="r" data-lbl="Compareceu">${x.concluidos}</td><td class="r" data-lbl="Ticket médio">${brl(x.ticket)}</td><td class="r">${x.phone ? `<button class="btn sm" data-act="rep-msg" data-id="${x.clientId}">Copiar lembrete</button>` : ''}</td></tr>`).join('')}
  </tbody></table></div>` : '<div class="empty">Ninguém faltou no período. Bom sinal.</div>'}</div>
  ${d.sumidos.list.length ? `<div class="card"><h2>Sumidos <small>${d.sumidos.count} sem visita há 45+ dias</small></h2><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th>Última visita</th><th></th></tr></thead><tbody>
    ${d.sumidos.list.map((x) => `<tr><td class="td-main"><b>${esc(x.name)}</b><div class="mut u-f12">${esc(x.phone)}</div></td><td data-lbl="Última visita">${fd(x.lastVisit)} <span class="mut">(${x.daysAgo}d)</span></td><td class="r">${x.phone ? `<button class="btn sm" data-act="rep-msg" data-id="${x.clientId}">Copiar convite</button>` : ''}</td></tr>`).join('')}
  </tbody></table></div></div>` : ''}`;
}
// v1.3.1 (lote 1): radar de retorno pelo ciclo de cada serviço.
function retCard() {
  const r = ui.repRet;
  if (!r) return '';
  if (!r.configured) return `<div class="card"><h2>Radar de retorno</h2><p class="mut u-m0">Defina o "retorno previsto" dos serviços (ex.: corte a cada 30 dias) em <button class="btn link" data-act="pane" data-id="servicos">Serviços</button> para ver aqui quem já devia ter voltado.</p></div>`;
  return `<div class="card"><h2>Radar de retorno <small>${r.total} ${plu(r.total, 'cliente', 'clientes')} para chamar</small></h2>${r.list.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Cliente</th><th>Serviço</th><th>Última vez</th><th>Retorno previsto</th><th></th></tr></thead><tbody>
    ${r.list.map((x) => `<tr><td class="td-main"><b>${esc(x.name)}</b><div class="mut u-f12">${esc(x.phone)}</div></td><td data-lbl="Serviço">${esc(x.service)}</td><td data-lbl="Última vez">${fd(x.lastVisit)}</td><td data-lbl="Previsto">${fd(x.due)} ${x.daysLate > 0 ? `<span class="chip bad">${x.daysLate}d atrasado</span>` : x.daysLate === 0 ? '<span class="chip warn">hoje</span>' : `<span class="chip acc">em ${-x.daysLate}d</span>`}</td><td class="r"><button class="btn sm" data-act="ret-msg" data-id="${x.clientId}|${esc(x.service)}">Copiar convite</button></td></tr>`).join('')}
  </tbody></table></div>` : '<div class="empty">Ninguém com retorno vencido. Ótimo sinal.</div>'}</div>`;
}
/* ============ LOTE 5 (v1.3.5): plataforma ============ */
const fdt = (iso) => { if (!iso) return ''; const d = new Date(iso); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
// Verificação em duas etapas (painel e admin).
async function loadTfa() { try { const st = await api('GET', '/api/auth/2fa'); ui.tfa = { ...(ui.tfa || {}), status: st, loading: false }; } catch (e) { ui.tfa = { ...(ui.tfa || {}), loading: false, err: e.message }; } render(); }
function tfaCard(bare) {
  if (!ui.tfa) { ui.tfa = { loading: true }; loadTfa(); }
  const F = ui.tfa, st = F.status;
  const wrap = (inner) => bare ? inner : `<div class="card u-col"><h2>Verificação em duas etapas</h2>${inner}</div>`;
  if (!st) return wrap(F.err ? `<p class="err">${esc(F.err)}</p>` : '<div class="empty">Carregando…</div>');
  const err = F.err ? `<p class="err">${esc(F.err)}</p>` : '';
  if (F.codes) return wrap(`<p class="ok-line u-m0">Pronto, a verificação em duas etapas está ligada.</p>
    <p class="u-m0 u-f13"><b>Guarde estes códigos de recuperação</b> (papel, cofre de senhas). Cada um entra uma vez, se você perder o celular. Eles não aparecem de novo.</p>
    <div class="codes">${F.codes.map((c) => `<code>${esc(c)}</code>`).join('')}</div>
    <div class="row"><button class="btn" data-act="copy-text" data-id="${esc(F.codes.join('\n'))}">Copiar códigos</button><button class="btn pri" data-act="tfa-done">Já guardei</button></div>`);
  if (st.enabled) return wrap(`<p class="ok-line u-m0">Ligada desde ${fdt(st.enabledAt)}. Restam ${st.recoveryLeft} ${plu(st.recoveryLeft, 'código', 'códigos')} de recuperação.</p>
    ${st.required ? '<p class="mut u-f13 u-m0">Obrigatória para o admin neste servidor.</p>' : `<form class="u-col10" data-form="tfa-disable"><p class="mut u-f13 u-m0">Para desligar, confirme a senha e um código do app.</p><div class="form-grid"><label class="fld"><span>Senha atual</span><input type="password" name="password" required autocomplete="current-password"></label><label class="fld"><span>Código</span><input name="code" required maxlength="12" autocomplete="one-time-code"></label></div>${err}<div><button class="btn danger">Desligar</button></div></form>`}`);
  if (F.setup) return wrap(`<p class="u-m0 u-f13">1. No app autenticador (Google Authenticator, Microsoft Authenticator, 1Password…), leia o QR Code ou digite a chave.</p>
    <div class="row u-ais u-wrap"><div class="qr qr-sm">${qrSvg(F.setup.uri)}</div><div class="u-col10"><small class="mut">Chave</small><code class="u-f13">${esc(F.setup.secret.replace(/(.{4})/g, '$1 ').trim())}</code></div></div>
    <form class="u-col10" data-form="tfa-enable"><label class="fld"><span>2. Digite o código de 6 dígitos que aparece no app</span><input name="code" required inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456"></label>${err}<div class="row"><button class="btn pri">Ligar</button><button type="button" class="btn" data-act="tfa-cancel">Cancelar</button></div></form>`);
  return wrap(`<p class="mut u-m0 u-f13">Além da senha, o login pede um código do app autenticador do seu celular. Se alguém descobrir sua senha, ainda não entra.</p>
    <form class="row u-wrap" data-form="tfa-setup"><input class="inp u-wa" type="password" name="password" required placeholder="Senha atual" autocomplete="current-password"><button class="btn pri">Configurar</button></form>${err}`);
}

// Minha página: aparência, domínio, TV e indicações.
async function loadSiteExtra() {
  try { const [sx, rf] = await Promise.all([api('GET', '/api/app/site-extra'), api('GET', '/api/app/referrals')]); ui.sx = sx; ui.refs = rf; ui.sxErr = null; }
  catch (e) { ui.sxErr = e.message; }
  render();
}
const COLOR_LABEL = { azul: 'Azul', verde: 'Verde', roxo: 'Roxo', rosa: 'Rosa', laranja: 'Laranja', vermelho: 'Vermelho', grafite: 'Grafite', dourado: 'Dourado' };
function siteExtraParts() {
  if (!isOwner()) return { style: '', dom: '', tv: '', ref: '' };
  const st = (S.shop && S.shop.site) || {};
  const chk = (n, l) => `<label class="check"><input type="checkbox" name="${n}" ${st[n] !== false ? 'checked' : ''}> ${l}</label>`;
  const style = `<form class="card u-col" data-form="style-save"><h2>Aparência da página</h2>
    <div class="form-grid"><label class="fld"><span>Cor principal</span><select name="color">${Object.entries(COLOR_LABEL).map(([v, l]) => `<option value="${v}" ${st.color === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="fld"><span>Topo da página</span><select name="hero"><option value="claro" ${st.hero !== 'escuro' ? 'selected' : ''}>Claro</option><option value="escuro" ${st.hero === 'escuro' ? 'selected' : ''}>Escuro</option></select></label>
    <label class="fld"><span>Instagram</span><input name="instagram" maxlength="60" value="${esc(st.instagram || '')}" placeholder="@seuperfil"></label>
    <label class="fld"><span>Texto do botão</span><input name="bookLabel" maxlength="30" value="${esc(st.bookLabel || '')}" placeholder="Agendar horário"></label></div>
    <label class="fld"><span>Sobre o estabelecimento</span><textarea name="about" maxlength="600" placeholder="Conte a história, o diferencial, o que o cliente encontra aí.">${esc(st.about || '')}</textarea></label>
    <div class="row u-wrap u-g14">${chk('showPrices', 'Mostrar preços')}${chk('showTeam', 'Mostrar equipe')}${chk('showReviews', 'Mostrar avaliações')}${chk('showMap', 'Mostrar botão do mapa')}</div>
    ${ui.err && ui.err.startsWith('STY:') ? `<p class="err">${esc(ui.err.slice(4))}</p>` : ''}
    <div class="row"><button class="btn pri">Salvar aparência</button><a class="btn" href="${esc(S.siteUrl)}" target="_blank" rel="noopener">Ver a página</a></div></form>`;
  if (!ui.sx) { const w = ui.sxErr ? `<div class="card">${errBox(ui.sxErr, 'sx-retry')}</div>` : '<div class="card"><div class="empty">Carregando…</div></div>'; return { style, dom: w, tv: '', ref: w }; }
  const D = ui.sx.domain, R = ui.refs;
  const dom = `<form class="card u-col" data-form="domain-save"><h2>Domínio próprio</h2>
    <p class="mut u-m0 u-f13">Use um endereço seu, como <b>agenda.seusite.com.br</b>. O certificado HTTPS é emitido sozinho depois da verificação.${D.subdomain ? ` Seu endereço na plataforma continua valendo: <b>${esc(D.subdomain)}</b>.` : ''}</p>
    <div class="row u-wrap"><input class="inp u-f1" name="domain" maxlength="253" value="${esc(D.value)}" placeholder="agenda.seusite.com.br"><button class="btn">Salvar</button>${D.value ? confBtn('dom-del', 'Remover', 'Remover domínio', 'btn sm danger') : ''}</div>
    ${D.value ? (D.verified ? `<p class="ok-line u-m0">Verificado. Sua página abre em <a href="https://${esc(D.value)}" target="_blank" rel="noopener">https://${esc(D.value)}</a>.</p>`
      : `<div class="banner warn u-col10"><span>No painel do seu provedor de domínio (Registro.br, GoDaddy, Hostinger…), crie um registro <b>CNAME</b>:</span><span>Nome: <b>${esc(D.value.split('.')[0])}</b> &nbsp; Aponta para: <b>${esc(D.target || 'o endereço do app')}</b></span><span class="u-f12">A mudança pode levar algumas horas para valer. Depois, clique em verificar.</span><div><button type="button" class="btn sm pri" data-act="dom-verify">Verificar agora</button></div></div>`) : ''}
    ${ui.err && ui.err.startsWith('DOM:') ? `<p class="err">${esc(ui.err.slice(4))}</p>` : ''}</form>`;
  const tv = `<div class="card u-col"><h2>TV da recepção</h2>
    <p class="mut u-m0 u-f13">Abra o link numa TV ou tablet da recepção. Quando a equipe toca em "Chamar na TV" (na agenda ou no caixa), o nome do cliente aparece em destaque. Na tela aparece só o primeiro nome e a inicial do sobrenome.</p>
    ${ui.sx.tvUrl ? `<div class="linkbox"><span class="sp">${esc(ui.sx.tvUrl)}</span><button class="btn sm" data-act="copy-text" data-id="${esc(ui.sx.tvUrl)}">Copiar</button></div><div class="row"><a class="btn" href="${esc(ui.sx.tvUrl)}" target="_blank" rel="noopener">Abrir a TV</a><button class="btn" data-act="tv-on">Gerar outro link</button>${confBtn('tv-off', 'Desligar', 'Desligar a TV', 'btn sm danger')}</div>` : '<div><button class="btn pri" data-act="tv-on">Gerar link da TV</button></div>'}</div>`;
  const ref = R ? `<div class="card u-col"><h2>Indique e ganhe</h2>
    <p class="mut u-m0 u-f13">Mande seu link para outros profissionais. Quem criar a conta por ele fica ligado a você.${R.reward ? ` <b>${esc(R.reward)}</b>` : ''}</p>
    <div class="linkbox"><span class="sp">${esc(R.link)}</span><button class="btn sm" data-act="copy-text" data-id="${esc(R.link)}">Copiar</button></div>
    ${R.referred.length ? `<table class="tbl"><thead><tr><th>Conta</th><th>Desde</th><th>Situação</th></tr></thead><tbody>${R.referred.map((r) => `<tr><td>${esc(r.name)}</td><td>${fd(r.since)}</td><td>${r.paying ? '<span class="chip ok">assinante</span>' : `<span class="chip">${esc(r.status)}</span>`}</td></tr>`).join('')}</tbody></table>` : '<p class="mut u-f13 u-m0">Ninguém entrou pelo seu link ainda.</p>'}</div>` : '';
  return { style, dom, tv, ref };
}

// TV de chamada (/tv/<token>).
let tvLastCall = null;
async function refreshTv() {
  try { S.tv = await api('GET', '/api/public/tv/' + encodeURIComponent(BOOT.token)); S.tvErr = null; } catch (e) { S.tvErr = e.message; }
  render();
}
function tvView() {
  const V = S.tv, c = V.calling[0];
  const flash = c && c.id + c.at !== tvLastCall; if (c) tvLastCall = c.id + c.at;
  return `<div class="tv theme-${esc(V.shop.color)}"><header class="tv-top"><b>${esc(V.shop.name)}</b><span class="sp"></span><span class="tv-clock">${esc(V.now)}</span></header>
    <main class="tv-main"><section class="tv-call ${flash ? 'flash' : ''}">${c ? `<small>Chamando agora</small><h1>${esc(c.name)}</h1><p>com ${esc(c.staff)}</p>` : '<small>Bem-vindo</small><h1>Aguarde ser chamado</h1><p>Seu nome aparece aqui na hora do atendimento.</p>'}</section>
    <aside class="tv-side">${V.calling.length > 1 ? `<h2>Chamados há pouco</h2>${V.calling.slice(1).map((x) => `<div class="tv-row"><b>${esc(x.name)}</b><span>${esc(x.staff)}</span></div>`).join('')}` : ''}
      <h2>Próximos</h2>${V.queue.length ? V.queue.map((x) => `<div class="tv-row"><span class="tv-h">${esc(x.start)}</span><b>${esc(x.name)}</b>${x.arrived ? '<span class="chip ok">chegou</span>' : ''}<span class="sp"></span><span>${esc(x.staff)}</span></div>`).join('') : '<p class="tv-empty">Sem mais atendimentos hoje.</p>'}</aside></main>
    ${S.tvErr ? `<p class="tv-err">Sem conexão: ${esc(S.tvErr)}</p>` : ''}</div>`;
}

// Integrações: chaves de API e webhooks.
async function loadIntg() { try { ui.intg = await api('GET', '/api/app/integrations'); ui.intgErr = null; } catch (e) { ui.intgErr = e.message; } render(); }
function pIntegracoes() {
  const head = `<div class="ph"><div><h1>Integrações</h1><p>Conecte o ${esc(S.brand.name)} ao seu site, planilhas, automações (n8n, Make, Zapier) e outros sistemas.</p></div></div>`;
  if (!ui.intg) return head + (ui.intgErr ? errBox(ui.intgErr, 'intg-retry') : '<div class="empty">Carregando…</div>');
  const I = ui.intg;
  const once = ui.newKey || ui.newWhSecret ? `<div class="banner ok u-col10"><b>${ui.newKey ? 'Sua nova chave' : 'Segredo de assinatura do webhook'} (aparece só agora, guarde num lugar seguro):</b><div class="linkbox"><span class="sp mono">${esc(ui.newKey || ui.newWhSecret)}</span><button class="btn sm" data-act="copy-text" data-id="${esc(ui.newKey || ui.newWhSecret)}">Copiar</button></div><div><button class="btn sm" data-act="key-hide">Já guardei</button></div></div>` : '';
  const keys = `<div class="card u-col"><h2>Chaves de API</h2>
    <p class="mut u-m0 u-f13">Base: <code>${esc(I.apiBase)}</code>. Envie a chave no cabeçalho <code>Authorization: Bearer agk_…</code>. Leitura consulta conta, serviços, profissionais, horários livres, agendamentos, clientes e pagamentos; escrita também cria, remarca e cancela agendamentos, com as mesmas regras do painel.</p>
    ${I.keys.length ? `<table class="tbl"><thead><tr><th>Nome</th><th>Chave</th><th>Acesso</th><th>Último uso</th><th></th></tr></thead><tbody>${I.keys.map((k) => `<tr class="${k.revokedAt ? 'mut' : ''}"><td>${esc(k.name)}</td><td><code>${esc(k.prefix)}…</code></td><td>${k.scope === 'escrita' ? 'leitura e escrita' : 'leitura'}</td><td>${k.revokedAt ? 'revogada' : k.lastUsedAt ? fdt(k.lastUsedAt) : 'nunca'}</td><td class="r">${k.revokedAt ? '' : confBtn('key-del', 'Revogar', 'Revogar chave', 'btn sm danger', k.id, 'Sistemas que usam esta chave param na hora.')}</td></tr>`).join('')}</tbody></table>` : ''}
    <form class="row u-wrap" data-form="key-new"><input class="inp u-f1" name="name" required minlength="2" maxlength="60" placeholder="Nome (ex.: Site, Planilha)"><select class="inp u-wa" name="scope"><option value="leitura">Só leitura</option><option value="escrita">Leitura e escrita</option></select><button class="btn pri">Criar chave</button></form>
    ${ui.err && ui.err.startsWith('KEY:') ? `<p class="err">${esc(ui.err.slice(4))}</p>` : ''}
    <details><summary class="u-f13 u-fw6">Exemplos</summary><pre class="code">curl -H "Authorization: Bearer agk_..." ${esc(I.apiBase)}/agendamentos?de=2026-12-01&amp;ate=2026-12-31

curl -H "Authorization: Bearer agk_..." "${esc(I.apiBase)}/horarios?data=2026-12-10&amp;servicos=ID_DO_SERVICO"

curl -X POST -H "Authorization: Bearer agk_..." -H "Content-Type: application/json" \\
  -d '{"servicos":["ID"],"profissional":"ID","data":"2026-12-10","inicio":"14:30","cliente":{"nome":"Ana","telefone":"27999999999"}}' \\
  ${esc(I.apiBase)}/agendamentos

curl -X PATCH -H "Authorization: Bearer agk_..." -H "Content-Type: application/json" \\
  -d '{"status":"cancelado"}' ${esc(I.apiBase)}/agendamentos/ID</pre></details></div>`;
  const evs = Object.entries(I.events);
  const hooksCard = `<div class="card u-col"><h2>Webhooks</h2>
    <p class="mut u-m0 u-f13">A cada evento, enviamos um POST em JSON para o seu endereço. Confira a assinatura: <code>X-Agendai-Signature = sha256=HMAC(segredo, X-Agendai-Timestamp + "." + corpo)</code>. Se o endereço falhar, tentamos de novo em 1 min, 5 min, 30 min, 2 h e 6 h; depois de 20 falhas seguidas o webhook é pausado.</p>
    ${I.webhooks.map((h) => `<div class="wh ${h.active ? '' : 'off'}"><div class="row u-wrap"><code class="u-f1 wh-url">${esc(h.url)}</code>${h.active ? '<span class="chip ok">ativo</span>' : '<span class="chip">pausado</span>'}</div>
      <div class="row u-wrap u-g4">${h.events.includes('*') ? '<span class="chip">todos os eventos</span>' : h.events.map((e) => `<span class="chip">${esc(e)}</span>`).join('')}</div>
      <div class="mut u-f12">${h.lastAt ? 'Último envio ' + fdt(h.lastAt) + ': ' + (h.lastStatus === 'ok' ? 'entregue' : esc(h.lastStatus)) : 'Nenhum envio ainda.'}</div>
      <div class="row u-wrap"><button class="btn sm" data-act="wh-test" data-id="${h.id}">Enviar teste</button><button class="btn sm" data-act="wh-log" data-id="${h.id}">${ui.whLogId === h.id ? 'Esconder entregas' : 'Entregas'}</button><button class="btn sm" data-act="wh-toggle" data-id="${h.id}|${h.active ? 0 : 1}">${h.active ? 'Pausar' : 'Ativar'}</button>${confBtn('wh-del', 'Remover', 'Remover webhook', 'btn sm danger', h.id)}</div>
      ${ui.whLogId === h.id ? `<table class="tbl"><thead><tr><th>Evento</th><th>Quando</th><th>Situação</th><th></th></tr></thead><tbody>${(ui.whLog || []).map((d) => `<tr><td>${esc(d.event)}</td><td>${fdt(d.createdAt)}</td><td>${d.status === 'enviado' ? '<span class="chip ok">entregue</span>' : `<span class="chip ${d.status === 'falhou' ? 'warn' : ''}">${esc(d.status)}</span> <span class="mut u-f12">${esc(d.error || '')}</span>`}</td><td class="r">${d.status === 'falhou' || d.status === 'pendente' ? `<button class="btn sm" data-act="wh-resend" data-id="${d.id}">Reenviar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">Nenhuma entrega ainda.</td></tr>'}</tbody></table>` : ''}</div>`).join('')}
    <form class="u-col10" data-form="wh-new"><h3 class="u-f15 u-m0">Novo webhook</h3><input class="inp" name="url" type="url" required maxlength="300" placeholder="https://seu-sistema.com.br/webhook">
      <details><summary class="u-f13">Escolher eventos (padrão: todos)</summary><div class="ev-grid">${evs.map(([k, l]) => `<label class="check"><input type="checkbox" name="ev_${k}"> ${esc(l)}</label>`).join('')}</div></details>
      ${ui.err && ui.err.startsWith('WH:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}<div><button class="btn pri">Criar webhook</button></div></form></div>`;
  return head + once + keys + hooksCard;
}

// Suporte (conta).
async function loadSupport() { try { ui.sup = await api('GET', '/api/app/support'); ui.supErr = null; } catch (e) { ui.supErr = e.message; } render(); }
async function openTicket(id) { try { const r = await api('GET', '/api/app/support/' + id); ui.supId = id; ui.supNew = false; ui.supMsgs = r.messages; ui.supTicket = r.ticket; const t = ui.sup && ui.sup.tickets.find((x) => x.id === id); if (t && t.unread) { t.unread = false; ui.sup.unread = Math.max(0, ui.sup.unread - 1); } } catch (e) { toast(e.message); } render(); }
const SUP_ST = { aberto: 'aguardando resposta', respondido: 'respondido', fechado: 'fechado' };
function supportThread(msgs, mine) { return `<div class="msgs">${msgs.map((m) => `<div class="msg ${m.author === mine ? 'out' : 'in'}"><div>${esc(m.body)}</div><small>${m.author === 'suporte' ? 'Suporte' : 'Conta'} · ${fdt(m.at)}</small></div>`).join('')}</div>`; }
function pSuporte() {
  const head = `<div class="ph"><div><h1>Suporte</h1><p>Fale com a equipe do ${esc(S.brand.name)}. A resposta aparece aqui.</p></div><span class="sp"></span><button class="btn pri" data-act="sup-new-open">Novo chamado</button></div>`;
  if (!ui.sup) return head + (ui.supErr ? `<p class="err">${esc(ui.supErr)}</p>` : '<div class="empty">Carregando…</div>');
  const list = ui.sup.tickets.length ? ui.sup.tickets.map((t) => `<button class="conv-item ${t.id === ui.supId ? 'on' : ''}" data-act="sup-open" data-id="${t.id}"><div class="row u-g6"><b>${esc(t.subject)}</b>${t.unread ? '<span class="chip acc">nova resposta</span>' : ''}<span class="sp"></span></div><div class="mut u-f12">${SUP_ST[t.status]} · ${fdt(t.updatedAt)}</div></button>`).join('') : '<div class="empty">Nenhum chamado ainda.</div>';
  let right;
  if (ui.supNew || !ui.sup.tickets.length) right = `<form class="u-col10" data-form="sup-new"><h2 class="u-m0">Novo chamado</h2><label class="fld"><span>Assunto</span><input name="subject" required minlength="3" maxlength="120"></label><label class="fld"><span>Mensagem</span><textarea name="body" rows="6" required minlength="5" maxlength="4000" placeholder="Conte o que aconteceu, em qual tela e o que esperava."></textarea></label><p class="mut u-f12 u-m0">Não mande senhas nem dados de clientes que não sejam necessários.</p><div><button class="btn pri">Enviar</button></div></form>`;
  else if (ui.supId && ui.supTicket) right = `<div class="row"><h2 class="u-m0">${esc(ui.supTicket.subject)}</h2><span class="sp"></span><span class="chip">${SUP_ST[ui.supTicket.status]}</span></div>${supportThread(ui.supMsgs || [], 'conta')}
    <form class="row" data-form="sup-msg"><textarea class="inp u-f1" name="body" rows="2" required maxlength="4000" placeholder="Escreva"></textarea><button class="btn pri">Enviar</button></form>${ui.supTicket.status !== 'fechado' ? '<div><button class="btn sm" data-act="sup-close">Resolvido, fechar chamado</button></div>' : ''}`;
  else right = '<div class="empty">Escolha um chamado.</div>';
  return head + `<div class="conv"><div class="card conv-list">${list}</div><div class="card conv-thread">${right}</div></div>`;
}

// Admin: suporte e indicações.
async function loadAdminSupport() { try { ui.asup = await api('GET', '/api/admin/support' + (ui.asupF ? '?status=' + ui.asupF : '')); } catch (e) { ui.asup = { tickets: [], unread: 0, err: e.message }; } render(); }
async function openAdminTicket(id) { try { const r = await api('GET', '/api/admin/support/' + id); ui.asupId = id; ui.asupMsgs = r.messages; ui.asupTicket = r.ticket; const t = ui.asup && ui.asup.tickets.find((x) => x.id === id); if (t && t.unreadAdmin) { t.unreadAdmin = false; ui.asup.unread = Math.max(0, ui.asup.unread - 1); } } catch (e) { toast(e.message); } render(); }
function aSuporte() {
  const head = `<div class="ph"><div><h1>Suporte</h1><p>Chamados abertos pelas contas.</p></div><span class="sp"></span><div class="seg">${[['', 'Todos'], ['aberto', 'Aguardando'], ['respondido', 'Respondidos'], ['fechado', 'Fechados']].map(([v, l]) => `<button class="${(ui.asupF || '') === v ? 'on' : ''}" data-act="asup-f" data-id="${v}">${l}</button>`).join('')}</div></div>`;
  if (!ui.asup) { ui.asup = { tickets: [], unread: 0, loading: true }; loadAdminSupport(); }
  const A = ui.asup;
  const list = A.tickets.length ? A.tickets.map((t) => `<button class="conv-item ${t.id === ui.asupId ? 'on' : ''}" data-act="asup-open" data-id="${t.id}"><div class="row u-g6"><b>${esc(t.subject)}</b>${t.unreadAdmin ? '<span class="chip acc">novo</span>' : ''}</div><div class="mut u-f12">${esc(t.tenantName)} · ${SUP_ST[t.status]} · ${fdt(t.updatedAt)}</div></button>`).join('') : `<div class="empty">${A.loading ? 'Carregando…' : 'Nenhum chamado.'}</div>`;
  const right = ui.asupId && ui.asupTicket ? `<div class="row"><h2 class="u-m0">${esc(ui.asupTicket.subject)}</h2><span class="sp"></span><span class="mut u-f12">${esc(ui.asupTicket.tenantName)} (${esc(ui.asupTicket.tenantSlug)})</span></div>${supportThread(ui.asupMsgs || [], 'suporte')}
    <form class="u-col10" data-form="asup-msg"><textarea class="inp" name="body" rows="3" maxlength="4000" placeholder="Resposta"></textarea><div class="row"><label class="check"><input type="checkbox" name="close"> Fechar o chamado</label><span class="sp"></span><button class="btn pri">Enviar</button></div></form>` : '<div class="empty">Escolha um chamado.</div>';
  return head + `<div class="conv"><div class="card conv-list">${list}</div><div class="card conv-thread">${right}</div></div>`;
}
async function loadAdminRefs() { try { ui.arefs = await api('GET', '/api/admin/referrals'); } catch (e) { ui.arefs = { referrers: [], reward: '', err: e.message }; } render(); }
function aIndicacoes() {
  if (!ui.arefs) { ui.arefs = { referrers: [], reward: '', loading: true }; loadAdminRefs(); }
  const R = ui.arefs;
  return `<div class="ph"><div><h1>Indicações</h1><p>Contas que trouxeram outras pelo link "Indique e ganhe".</p></div></div>
  <form class="card u-col" data-form="ref-reward"><h2>Recompensa anunciada</h2><p class="mut u-m0 u-f13">Aparece para as contas junto do link. A concessão é manual: dê o desconto ou o mês grátis no plano de quem indicou.</p><div class="row u-wrap"><input class="inp u-f1" name="reward" maxlength="200" value="${esc(R.reward)}" placeholder="Ex.: 1 mês grátis para cada indicação que virar assinante"><button class="btn pri">Salvar</button></div></form>
  <div class="card"><h2>Quem indicou</h2>${R.referrers.length ? `<table class="tbl"><thead><tr><th>Conta</th><th>Indicações</th><th>Viraram assinantes</th></tr></thead><tbody>${R.referrers.map((r) => `<tr><td>${esc(r.name)} <span class="mut u-f12">${esc(r.slug)}</span></td><td>${r.total}</td><td>${r.paying}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">${R.loading ? 'Carregando…' : 'Nenhuma indicação ainda.'}</div>`}</div>`;
}

/* ============ CONVERSAS (v1.3.4, lote 4) ============ */
async function loadConversations() {
  try { const r = await api('GET', '/api/app/conversations'); ui.convs = r.conversations; ui.convChannel = r.channel; ui.convUnread = r.conversations.reduce((a, c) => a + c.unread, 0); ui.convErr = null; if (ui.convKey) await loadThread(ui.convKey, true); }
  catch (e) { ui.convErr = e.message; }
  render();
}
async function loadThread(key, silent) {
  try { ui.convMsgs = (await api('GET', '/api/app/conversations/' + key)).messages; ui.convKey = key; const c = (ui.convs || []).find((x) => x.key === key); if (c) { ui.convUnread = Math.max(0, (ui.convUnread || 0) - c.unread); c.unread = 0; } }
  catch (e) { ui.convErr = e.message; }
  if (!silent) render();
}
function pConversas() {
  const head = `<div class="ph"><div><h1>Conversas</h1><p>Mensagens do WhatsApp da conta: o que os clientes responderam e o que saiu.</p></div><span class="sp"></span><button class="btn" data-act="conv-refresh">Atualizar</button></div>`;
  if (!ui.convs) return head + (ui.convErr ? errBox(ui.convErr, 'conv-refresh') : '<div class="empty">Carregando…</div>');
  const ch = ui.convChannel;
  const banner = ['meta', 'evolution', 'zapi'].includes(ch) ? '' : `<div class="banner warn">Nenhum conector de WhatsApp ligado: as conversas só aparecem com a API oficial da Meta, Evolution ou Z-API.${isOwner() ? ' Configure em Lembretes, Canal do WhatsApp.' : ''}</div>`;
  const cur = (ui.convs || []).find((c) => c.key === ui.convKey);
  return head + banner + `<div class="conv">
    <div class="card conv-list">${ui.convs.length ? ui.convs.map((c) => `<button class="conv-item ${c.key === ui.convKey ? 'on' : ''}" data-act="conv-open" data-id="${c.key}"><div class="row u-g6"><b>${esc(c.name || '+' + c.phone)}</b>${c.unread ? `<span class="chip acc">${c.unread}</span>` : ''}${c.optOut ? '<span class="chip">SAIR</span>' : ''}<span class="sp"></span><small class="mut">${fdt(c.last.at)}</small></div><div class="mut u-f12 conv-prev">${c.last.direction === 'out' ? 'Você: ' : ''}${esc(c.last.body)}</div></button>`).join('') : '<div class="empty">Nenhuma conversa ainda.</div>'}</div>
    <div class="card conv-thread">${cur ? `<div class="row"><h2 class="u-m0">${esc(cur.name || '+' + cur.phone)}</h2><span class="sp"></span><span class="mut u-f12">+${esc(cur.phone)}</span></div>${cur.optOut ? '<p class="banner warn u-m0">Este cliente respondeu SAIR: não recebe mensagens automáticas. Responda só se ele escrever.</p>' : ''}
      <div class="msgs" id="conv-msgs">${(ui.convMsgs || []).map((m) => `<div class="msg ${m.direction}"><div>${esc(m.body)}</div><small>${fdt(m.at)}${m.direction === 'out' ? ', ' + (m.status === 'falhou' ? 'falhou' + (m.error ? ': ' + esc(m.error) : '') : m.kind !== 'texto' ? 'automática' : 'enviada') : ''}</small></div>`).join('')}</div>
      <form class="row" data-form="conv-send"><textarea class="inp u-f1" name="text" id="conv-text" rows="2" maxlength="2000" required placeholder="Escreva a resposta"></textarea><button class="btn pri">Enviar</button></form>
      ${ch === 'meta' ? '<p class="mut u-f12 u-m0">Na API oficial, mensagem livre só até 24h depois da última mensagem do cliente.</p>' : ''}` : '<div class="empty">Escolha uma conversa.</div>'}</div></div>`;
}

/* ============ CAIXA E RECEPÇÃO (v1.3.2, lote 2) ============ */
async function loadCash() {
  try { ui.cash = await api('GET', '/api/app/cash?date=' + (ui.cashDate || today())); ui.cashErr = null; }
  catch (e) { ui.cashErr = e.message; }
  render();
}
const METHOD_LABEL = { pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito', outro: 'Outro' };
function pCaixa() {
  const head = `<div class="ph"><div><h1>Caixa e recepção</h1><p>Fila do dia, chegada dos clientes e recebimentos por forma de pagamento.</p></div><span class="sp"></span><input class="inp u-wa" type="date" data-chg="cash-date" id="cash-date" value="${esc(ui.cashDate || today())}" aria-label="Dia do caixa"><button class="btn pri" data-act="pay-new" data-id="">Recebimento avulso</button></div>`;
  const C = ui.cash;
  if (!C) return head + (ui.cashErr ? errBox(ui.cashErr, 'cash-retry') : '<div class="empty">Carregando…</div>');
  const q = C.queue.slice().sort((x, y) => x.start - y.start);
  const waiting = q.filter((a) => a.checkedInAt && a.status === 'confirmado');
  const row = (a) => { const c = cli(a.clientId), st = stf(a.staffId); const chips = (a.status === 'concluido' ? '<span class="chip ok">Atendido</span>' : a.status === 'faltou' ? '<span class="chip bad">Faltou</span>' : a.checkedInAt ? '<span class="chip acc">Chegou</span>' : '<span class="chip">Aguardando</span>') + (a.depositStatus === 'pendente' ? ` <span class="chip warn">Sinal ${brl(a.deposit)} pendente</span>` : '');
    return `<tr><td data-lbl="Hora">${hm(a.start)}</td><td class="td-main"><b>${esc(c ? c.name : 'Cliente')}</b><div class="mut u-f12">${esc(svcNames(a))}, ${esc(st ? st.name : '')}</div></td><td data-lbl="Situação">${chips}</td><td class="r" data-lbl="Valor">${brl(a.price)}</td><td class="r" data-lbl="Pago">${brl(a.paid)}</td><td class="r" data-lbl="Falta"><b>${brl(a.balance)}</b></td>
    <td class="r"><div class="row u-jfe-nw">${a.status === 'confirmado' ? (a.checkedInAt ? `<button class="btn sm" data-act="ap-call" data-id="${a.id}">${a.calledAt ? 'Chamar de novo' : 'Chamar'}</button>` : `<button class="btn sm" data-act="ap-arrive" data-id="${a.id}|1">Chegou</button>`) : ''}${a.balance > 0 ? `<button class="btn sm pri" data-act="pay-new" data-id="${a.id}">Receber</button>` : '<span class="chip ok">Quitado</span>'}</div></td></tr>`; };
  const tot = C.totals;
  return head + (ui.cashErr ? errBox(ui.cashErr, 'cash-retry') : '') + `
  <div class="kpis">
    <div class="kpi hero"><div class="lbl">Caixa de ${(ui.cashDate || today()) === today() ? 'hoje' : fd(ui.cashDate)}</div><div class="val">${brl(C.total)}</div><div class="sub">${C.payments.filter((p) => !p.voidedAt).length} ${plu(C.payments.filter((p) => !p.voidedAt).length, 'recebimento', 'recebimentos')}</div></div>
    <div class="kpi"><div class="lbl">Dinheiro na gaveta</div><div class="val">${brl(tot.dinheiro)}</div><div class="sub">confira no fim do dia</div></div>
    <div class="kpi"><div class="lbl">Pix</div><div class="val">${brl(tot.pix)}</div><div class="sub">confira no extrato</div></div>
    <div class="kpi"><div class="lbl">Cartão</div><div class="val">${brl(tot.debito + tot.credito)}</div><div class="sub">débito ${brl(tot.debito)}, crédito ${brl(tot.credito)}</div></div>
    <div class="kpi"><div class="lbl">Na sala de espera</div><div class="val">${waiting.length}</div><div class="sub">${waiting.map((a) => esc((cli(a.clientId) || {}).name || '').split(' ')[0]).slice(0, 3).join(', ') || 'ninguém agora'}</div></div>
  </div>
  ${C.pixReady ? '' : `<div class="banner warn">Sem chave Pix cadastrada: o QR do Pix não é gerado.${isOwner() ? ' Cadastre em Minha página, Recebimento.' : ' Peça ao responsável para cadastrar.'}</div>`}
  <div class="card"><h2>Fila do dia <small>${q.length} ${plu(q.length, 'agendamento', 'agendamentos')}</small></h2>${q.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Hora</th><th>Cliente</th><th>Situação</th><th class="r">Valor</th><th class="r">Pago</th><th class="r">Falta</th><th></th></tr></thead><tbody>${q.map(row).join('')}</tbody></table></div>` : '<div class="empty">Nenhum agendamento nesse dia.</div>'}</div>
  <div class="card"><h2>Recebimentos</h2>${C.payments.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Hora</th><th>Cliente</th><th>Forma</th><th>Tipo</th><th class="r">Valor</th><th></th></tr></thead><tbody>
    ${C.payments.slice().reverse().map((p) => { const c = cli(p.clientId); return `<tr class="${p.voidedAt ? 'dim' : ''}"><td data-lbl="Hora">${new Date(p.receivedAt).toTimeString().slice(0, 5)}</td><td class="td-main">${esc(c ? c.name : p.note || 'Avulso')}${p.voidedAt ? `<div class="mut u-f12">Estornado: ${esc(p.voidReason || '')}</div>` : ''}</td><td data-lbl="Forma">${METHOD_LABEL[p.method]}${p.change ? `<div class="mut u-f12">troco ${brl(p.change)}</div>` : ''}</td><td data-lbl="Tipo">${p.kind === 'sinal' ? 'Sinal' : p.kind === 'avulso' ? 'Avulso' : 'Atendimento'}</td><td class="r" data-lbl="Valor"><b>${brl(p.amount)}</b></td><td class="r">${p.voidedAt ? '<span class="chip">Estornado</span>' : `<button class="btn sm danger" data-act="pay-void" data-id="${p.id}">Estornar</button>`}</td></tr>`; }).join('')}
  </tbody></table></div>` : '<div class="empty">Nenhum recebimento nesse dia.</div>'}</div>`;
}
function payModal(m) {
  const C = ui.cash || { queue: [] }, a = m.id ? C.queue.find((x) => x.id === m.id) : null, P = ui.pay || (ui.pay = { method: 'pix', amount: a ? (a.depositStatus === 'pendente' ? a.deposit : a.balance) : '', given: '', pix: null, kind: a && a.depositStatus === 'pendente' ? 'sinal' : 'atendimento' });
  const amt = Number(P.amount) || 0, given = Number(P.given) || 0;
  return `<form class="u-col" data-form="pay-save">
    ${a ? `<p class="mut u-m0"><b>${esc((cli(a.clientId) || {}).name || 'Cliente')}</b>, ${esc(svcNames(a))}. Valor ${brl(a.price)}, pago ${brl(a.paid)}, falta <b>${brl(a.balance)}</b>.</p>` : P.clientPackageId ? '<p class="mut u-m0">Pagamento do pacote vendido.</p>' : P.quoteId ? '<p class="mut u-m0">Pagamento do orçamento aprovado.</p>' : '<p class="mut u-m0">Recebimento sem agendamento (produto, gorjeta, outro).</p>'}
    <div class="seg" role="group" aria-label="Forma de pagamento">${['pix', 'dinheiro', 'debito', 'credito'].map((k) => `<button type="button" class="${P.method === k ? 'on' : ''}" data-act="pay-method" data-id="${k}">${METHOD_LABEL[k]}</button>`).join('')}</div>
    <div class="form-grid"><label class="fld"><span>Valor (R$)</span><input type="number" name="amount" id="pay-amount" required min="0.01" step="0.01" value="${esc(P.amount)}" data-live-pay="amount"></label>
    ${P.method === 'dinheiro' ? `<label class="fld"><span>Valor entregue (R$)</span><input type="number" name="cashGiven" id="pay-given" min="0" step="0.01" value="${esc(P.given)}" data-live-pay="given"></label>` : ''}
    ${!a && !P.clientPackageId && !P.quoteId ? '<label class="fld"><span>Descrição</span><input name="note" id="pay-note" maxlength="120" placeholder="Ex.: pomada, gorjeta"></label>' : ''}</div>
    ${P.method === 'dinheiro' && given ? `<p class="u-m0 ${given >= amt ? 'ok-line' : 'err'}">${given >= amt ? 'Troco: ' + brl(given - amt) : 'Faltam ' + brl(amt - given)}</p>` : ''}
    ${a && a.depositStatus === 'pendente' ? `<label class="check"><input type="checkbox" name="isDeposit" id="pay-dep" ${P.kind === 'sinal' ? 'checked' : ''} data-act="pay-kind"> É o sinal do agendamento (${brl(a.deposit)})</label>` : ''}
    ${P.method === 'pix' ? (P.pix ? pixBox(P.pix, 'Mostre o QR ao cliente. Quando o Pix cair no extrato, confirme abaixo.') : `<div><button type="button" class="btn" data-act="pay-pix" data-id="${a ? a.id : ''}" ${amt > 0 ? '' : 'disabled'}>Gerar QR do Pix de ${brl(amt)}</button></div>`) : ''}
    ${ui.err ? `<p class="err">${esc(ui.err)}</p>` : ''}
    <div class="row"><span class="sp"></span><button type="button" class="btn" data-act="modal-close">Cancelar</button><button class="btn pri" ${ui.busy ? 'disabled' : ''}>${P.method === 'pix' ? 'Pix caiu, confirmar' : 'Confirmar recebimento'}</button></div>
    <input type="hidden" name="appointmentId" value="${a ? a.id : ''}"></form>`;
}
function pkgCard() {
  const P = ui.pkgCatalog;
  return `<div class="card"><div class="row"><h2 class="u-m0">Pacotes</h2><span class="sp"></span><button class="btn sm pri" data-act="pkg-edit" data-id="">Novo pacote</button></div><p class="mut u-f13 u-m0">Ex.: 4 cortes por R$ 160. Venda em Clientes, botão Pacotes, e use a sessão ao agendar.</p>
    ${!P ? '<div class="empty">Carregando…</div>' : P.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Pacote</th><th>Serviço</th><th class="r">Sessões</th><th class="r">Preço</th><th class="r">Validade</th><th></th></tr></thead><tbody>${P.map((p) => `<tr class="${p.active ? '' : 'dim'}"><td class="td-main"><b>${esc(p.name)}</b></td><td data-lbl="Serviço">${esc((svc(p.serviceId) || {}).name || '')}</td><td class="r" data-lbl="Sessões">${p.sessions}</td><td class="r" data-lbl="Preço">${brl(p.price)}</td><td class="r" data-lbl="Validade">${p.validDays} dias</td><td class="r"><div class="row u-jfe-nw"><button class="btn sm" data-act="pkg-edit" data-id="${p.id}">Editar</button><button class="btn sm" data-act="pkg-toggle" data-id="${p.id}">${p.active ? 'Pausar' : 'Ativar'}</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum pacote ainda.</div>'}</div>`;
}
async function loadPkgCatalog() { try { ui.pkgCatalog = (await api('GET', '/api/app/packages')).packages; } catch { ui.pkgCatalog = []; } render(); }
function pServicos() {
  const [a, b] = range('3m'), cnt = {};
  apptsIn(a, b).filter((x) => x.status === 'concluido').forEach((x) => x.serviceIds.forEach((id) => { cnt[id] = (cnt[id] || 0) + 1; }));
  if (!S.services.length) return `<div class="ph"><div><h1>Serviços</h1><p>O que aparece na sua página pública, com preço e duração.</p></div></div>
    <div class="empty">Nenhum serviço ainda. Comece com uma lista sugerida e ajuste depois.<div class="row u-jc u-mt12"><button class="btn pri" data-act="svc-suggest">Adicionar serviços sugeridos</button><button class="btn" data-act="svc-edit">Cadastrar do zero</button></div></div>`;
  return `<div class="ph"><div><h1>Serviços</h1><p>O que aparece na sua página, com preço e duração. Serviços pausados somem do agendamento.</p></div><span class="sp"></span><button class="btn pri" data-act="svc-edit">Novo serviço</button></div>
  ${S.shop.starterServices ? `<div class="banner warn u-col10"><span>Estes são <b>serviços sugeridos</b> para ${esc((S.shop.nicheLabel || 'o seu ramo').toLowerCase())}. Ajuste nomes, preços e durações ao seu jeito, pause o que você não faz e cadastre o que faltar.</span><div><button class="btn sm" data-act="svc-reviewed">Já revisei, está tudo certo</button></div></div>` : ''}
  <div class="card"><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Serviço</th><th class="r">Duração</th><th class="r">Preço</th><th class="r">Feitos (3 meses)</th><th>Status</th><th></th></tr></thead><tbody>
  ${S.services.map((s) => `<tr><td class="td-main"><b>${esc(s.name)}</b><div class="mut u-f12">${esc(s.desc || '')}</div></td>
    <td class="r" data-lbl="Duração">${fdur(s.dur)}</td><td class="r" data-lbl="Preço">${brl(s.price)}</td><td class="r" data-lbl="Feitos (3m)">${cnt[s.id] || 0}</td>
    <td data-lbl="Na página"><button class="btn sm" data-act="svc-toggle" data-id="${s.id}" aria-label="${s.active ? 'Pausar' : 'Ativar'} ${esc(s.name)}">${s.active ? '<span class="chip ok">Ativo</span>' : '<span class="chip">Pausado</span>'}</button></td>
    <td class="r"><div class="row u-jfe-nw"><button class="btn sm" data-act="svc-edit" data-id="${s.id}">Editar</button>${confBtn('svc-del', 'Excluir', 'Excluir serviço', 'btn sm danger', s.id, 'Não dá para desfazer. Se já foi usado em atendimentos, a exclusão é recusada, pause o serviço.')}</div></td></tr>`).join('')}
  </tbody></table></div></div>
  ${pkgCard()}`;
}
function pEquipe() {
  const [a, b] = range('atual'), f = fin(a, b);
  return `<div class="ph"><div><h1>Equipe</h1><p>Profissionais, especialidade e comissão calculada no financeiro.</p></div><span class="sp"></span><button class="btn pri" data-act="stf-edit">Novo profissional</button></div>
  ${S.staff.length ? `<div class="card"><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Profissional</th><th class="r">Comissão</th><th class="r">Atendimentos</th><th class="r">Receita</th><th class="r">A pagar</th><th>Status</th><th></th></tr></thead><tbody>
  ${f.byStaff.map(({ s, count, rev, com }) => `<tr><td class="td-main"><div class="row u-g8-nw">${s.photoUrl ? `<img class="av is-img" src="${esc(s.photoUrl)}" alt="">` : `<span class="av">${ini(s.name)}</span>`}<div><b>${esc(s.name)}</b><div class="mut u-f12">${esc(s.role)}</div></div></div></td>
    <td class="r" data-lbl="Comissão">${s.commission}%</td><td class="r" data-lbl="Atendimentos">${count}</td><td class="r" data-lbl="Receita">${brl(rev)}</td><td class="r" data-lbl="A pagar"><b>${brl(com)}</b></td>
    <td data-lbl="Status">${s.active ? '<span class="chip ok">Atendendo</span>' : '<span class="chip">Afastado</span>'}</td>
    <td class="r"><div class="row u-jfe-nw"><button class="btn sm" data-act="stf-edit" data-id="${s.id}">Editar</button>${confBtn('stf-del', 'Excluir', 'Excluir profissional', 'btn sm danger', s.id, 'Não dá para desfazer. Com atendimentos no histórico, a exclusão é recusada, marque como afastado.')}</div></td></tr>`).join('')}
  </tbody></table></div></div>` : '<div class="empty">Cadastre quem atende, incluindo você. Sem profissionais, a página não mostra horários.</div>'}
  ${teamCard()}`;
}
// v1.3.2 (lote 2): acessos da equipe ao painel.
async function loadTeam() { try { ui.team = (await api('GET', '/api/app/team')).team; ui.teamErr = null; } catch (e) { ui.teamErr = e.message; } render(); }
function teamCard() {
  const T = ui.team;
  return `<div class="card"><div class="row"><h2 class="u-m0">Acessos ao painel</h2><span class="sp"></span><button class="btn sm pri" data-act="member-new">Novo acesso</button></div>
    <p class="mut u-f13 u-m0">Recepção cuida de agenda, clientes, lista de espera, lembretes e caixa, sem ver financeiro nem comissões. Profissional vê só a própria agenda.</p>
    ${ui.teamErr ? errBox(ui.teamErr, 'team-retry') : !T ? '<div class="empty">Carregando…</div>' : `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Pessoa</th><th>Acesso</th><th>Situação</th><th></th></tr></thead><tbody>
    ${T.map((u) => `<tr class="${u.active ? '' : 'dim'}"><td class="td-main"><b>${esc(u.name || u.email)}</b><div class="mut u-f12">${esc(u.email)}</div></td><td data-lbl="Acesso">${ROLE_LABEL[u.role] || esc(u.role)}${u.staffId ? ', ' + esc((stf(u.staffId) || {}).name || '') : ''}</td>
      <td data-lbl="Situação">${!u.active ? '<span class="chip">Desativado</span>' : u.mustChange ? '<span class="chip warn">Senha provisória</span>' : '<span class="chip ok">Ativo</span>'}</td>
      <td class="r">${u.role === 'owner' ? '' : `<div class="row u-jfe-nw"><button class="btn sm" data-act="member-reset" data-id="${u.id}">Nova senha</button><button class="btn sm ${u.active ? 'danger' : ''}" data-act="member-toggle" data-id="${u.id}">${u.active ? 'Desativar' : 'Reativar'}</button></div>`}</td></tr>`).join('')}
    </tbody></table></div>`}</div>`;
}
function pFinanceiro() {
  const [a, b, lbl] = range(ui.fin), f = fin(a, b), T = today();
  const months = [...Array(6)].map((_, i) => { const d = new Date(pd(T).getFullYear(), pd(T).getMonth() - 5 + i, 1), s = ymd(d), e = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)), x = fin(s, e > T ? T : e); return { label: MESC[d.getMonth()], vals: [x.revenue, x.expenses + x.commissions] }; });
  const svcs = Object.entries(f.bySvc).sort((x, y) => y[1] - x[1]), smax = svcs[0] ? svcs[0][1] : 1;
  const seg = (id, l) => `<button class="${ui.fin === id ? 'on' : ''}" data-act="fin" data-id="${id}">${l}</button>`;
  return `<div class="ph"><div><h1>Financeiro</h1><p>Entradas, despesas e comissão por profissional.</p></div><span class="sp"></span>
    <button class="btn pri" data-act="exp-new">Lançar despesa</button><button class="btn" data-act="copy-csv">Copiar extrato (CSV)</button></div>
  ${S.histErr ? errBox(S.histErr, 'hist-retry') : ''}
  <div class="seg">${seg('atual', 'Este mês')}${seg('anterior', 'Mês passado')}${seg('3m', 'Últimos 3 meses')}</div>
  <div class="kpis">
    <div class="kpi hero"><div class="lbl">Sobrou (${lbl})</div><div class="val">${brl(f.net)}</div><div class="sub">receita − comissões − despesas</div></div>
    <div class="kpi"><div class="lbl">Receita</div><div class="val">${brl(f.revenue)}</div><div class="sub">${f.count} ${plu(f.count, 'atendimento', 'atendimentos')}</div></div>
    <div class="kpi"><div class="lbl">Comissões</div><div class="val">${brl(f.commissions)}</div><div class="sub">calculadas por profissional</div></div>
    <div class="kpi"><div class="lbl">Despesas</div><div class="val">${brl(f.expenses)}</div><div class="sub">${f.exps.length} ${plu(f.exps.length, 'lançamento', 'lançamentos')}</div></div>
    <div class="kpi"><div class="lbl">Ticket médio</div><div class="val">${brl(f.ticket)}</div><div class="sub">${f.miss} ${plu(f.miss, 'falta', 'faltas')} no período</div></div>
    ${(() => { const ps = (S.payments || []).filter((p) => !p.voidedAt && p.date >= a && p.date <= b); const by = (m) => ps.filter((p) => p.method === m).reduce((x, p) => x + p.amount, 0); const tot = ps.reduce((x, p) => x + p.amount, 0); return `<div class="kpi"><div class="lbl">Recebido no caixa</div><div class="val">${brl(tot)}</div><div class="sub">Pix ${brl(by('pix'))}, dinheiro ${brl(by('dinheiro'))}, cartão ${brl(by('debito') + by('credito'))}</div></div>`; })()}
  </div>
  <div class="cols-21">
    <div class="card"><h2>Receita × saídas <small>últimos 6 meses</small></h2><div class="legend"><span><i class="u-bg-acc"></i>Receita</span><span><i class="u-bg-c2"></i>Despesas + comissões</span></div><div class="chart">${barChart(months, ['Receita', 'Despesas + comissões'], ['var(--accent)', 'var(--chart-2)'])}</div></div>
    <div class="card"><h2>Receita por serviço</h2>${svcs.length ? svcs.map(([n, v]) => `<div class="hbar"><span class="lb">${esc(n)}</span><span class="b"><i class="${w5(v / smax * 100)}"></i></span><span class="num">${brl(v)}</span></div>`).join('') : '<div class="empty">Sem atendimentos concluídos no período.</div>'}</div>
  </div>
  <div class="card"><h2>Comissão por profissional <small>${lbl}</small></h2><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Profissional</th><th class="r">Atendimentos</th><th class="r">Receita</th><th class="r">%</th><th class="r">Comissão</th><th class="r">Fica na casa</th><th class="r">Participação</th></tr></thead><tbody>
    ${f.byStaff.map((x) => `<tr><td class="td-main"><b>${esc(x.s.name)}</b></td><td class="r" data-lbl="Atendimentos">${x.count}</td><td class="r" data-lbl="Receita">${brl(x.rev)}</td><td class="r" data-lbl="%">${x.s.commission}%</td><td class="r" data-lbl="Comissão"><b>${brl(x.com)}</b></td><td class="r" data-lbl="Fica na casa">${brl(x.rev - x.com)}</td><td class="r" data-lbl="Participação">${f.revenue ? Math.round(x.rev / f.revenue * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="7" class="td-empty"><div class="empty">Cadastre a equipe para ver as comissões.</div></td></tr>'}
  </tbody></table></div></div>
  <div class="card"><h2>Despesas <small>${lbl}</small></h2>${f.exps.length ? `<div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Tipo</th><th class="r">Valor</th><th></th></tr></thead><tbody>
    ${f.exps.slice().sort((x, y) => y.date.localeCompare(x.date)).map((e) => `<tr><td data-lbl="Data">${fd(e.date)}</td><td class="td-main"><b>${esc(e.desc)}</b></td><td data-lbl="Categoria">${esc(e.cat)}</td><td data-lbl="Tipo">${e.fixed ? '<span class="chip acc">Fixa</span>' : '<span class="chip">Variável</span>'}</td><td class="r" data-lbl="Valor">${brl(e.amount)}</td><td class="r">${confBtn('exp-del', 'Excluir', 'Excluir despesa', 'btn sm danger', e.id, 'Não dá para desfazer.')}</td></tr>`).join('')}
  </tbody></table></div>` : '<div class="empty">Nenhuma despesa lançada nesse período. Lance aluguel, água e luz para ver quanto sobra de verdade.</div>'}</div>`;
}
const BR_TZ = [['America/Sao_Paulo', 'Brasília (SP, RJ, MG, Sul, GO, DF, BA, NE)'], ['America/Manaus', 'Amazonas (Manaus)'], ['America/Cuiaba', 'Mato Grosso (Cuiabá)'], ['America/Campo_Grande', 'Mato Grosso do Sul'], ['America/Porto_Velho', 'Rondônia'], ['America/Boa_Vista', 'Roraima'], ['America/Rio_Branco', 'Acre'], ['America/Belem', 'Pará (Belém)'], ['America/Noronha', 'Fernando de Noronha']];
function pSite() {
  const sh = S.shop, R = sh.rules || { timezone: 'America/Sao_Paulo', slotStep: 15, bufferMin: 0, minNoticeMin: 10, maxDays: 60, cancelHours: 2 };
  // v1.3.7: a página ficou longa demais; agora é dividida em seções no topo.
  const X = siteExtraParts();
  const TABS = [['dados', 'Dados e link'], ['aparencia', 'Aparência'], ['agenda', 'Horários e regras'], ['recebimento', 'Pix e sinal'], ['dominio', 'Domínio e TV'], ['indique', 'Indique e ganhe'], ['privacidade', 'Segurança e privacidade']];
  const T = TABS.some(([k]) => k === ui.siteTab) ? ui.siteTab : 'dados';
  const bar = `<nav class="subtabs" aria-label="Seções">${TABS.map(([k, l]) => `<button class="${k === T ? 'on' : ''}" data-act="site-tab" data-id="${k}" ${k === T ? 'aria-current="page"' : ''}>${l}</button>`).join('')}</nav>`;
  let body = '';
  if (T === 'dados') body = `  <div class="cols-21">
    <form class="card u-col" data-form="site-save"><h2>Dados do estabelecimento</h2>
      <div class="form-grid"><label class="fld"><span>Nome</span><input name="name" id="st-name" required minlength="2" maxlength="60" value="${esc(sh.name)}"></label>
      <label class="fld"><span>Endereço do link</span><input name="slug" id="st-slug" required minlength="3" maxlength="40" pattern="[a-z0-9-]+" title="Use letras minúsculas, números e hífen" value="${esc(sh.slug)}"></label>
      <label class="fld"><span>Telefone / WhatsApp</span><input name="phone" id="st-phone" maxlength="30" value="${esc(sh.phone)}" placeholder="(27) 99999-9999"></label>
      <label class="fld"><span>Endereço</span><input name="address" id="st-addr" maxlength="120" value="${esc(sh.address)}" placeholder="Rua, número, bairro"></label>
      <label class="fld"><span>Cidade</span><input name="city" id="st-city" maxlength="60" value="${esc(sh.city)}" placeholder="Vitória - ES"></label></div>
      <label class="fld"><span>Frase de apresentação</span><textarea name="tagline" id="st-tag" maxlength="200">${esc(sh.tagline)}</textarea></label>
      <label class="fld"><span>Link para avaliar no Google (opcional)</span><input name="googleReviewUrl" id="st-google" type="url" maxlength="300" value="${esc(sh.googleReviewUrl || '')}" placeholder="https://g.page/r/..."><small class="mut u-f12">Aparece para o cliente depois que ele avalia pelo link do atendimento.</small></label>
      ${ui.err && ui.err.startsWith('SITE:') ? `<p class="err">${esc(ui.err.slice(5))}</p>` : ''}
      <div><button class="btn pri">Salvar dados</button></div></form>
    <div class="card u-col"><h2>Link e QR Code</h2>
      <div class="linkbox"><span class="sp">${esc(S.siteUrl)}</span><button class="btn sm" data-act="copy-link">Copiar</button></div>
      <p class="mut u-m0 u-f13">Cole na bio do Instagram e no status do WhatsApp. Imprima o QR Code para a recepção.</p>
      <div class="qr" id="qr" aria-label="QR code do link"></div></div>
  </div>
`;
  else if (T === 'aparencia') body = photosCard() + X.style + `  <div class="card"><h2>Avaliações e depoimentos</h2><p class="mut u-m0 u-f13">As <b>avaliações</b> chegam pelos próprios clientes: ao concluir um atendimento, o cliente recebe um link único para avaliar (régua em Lembretes). Só elas entram na nota da página. Os <b>depoimentos</b> são cadastrados por você e aparecem separados, identificados como cadastrados pelo estabelecimento.</p>
    ${S.reviews.length ? S.reviews.map((r) => `<div class="row u-ais u-bt u-pt10 u-mt10"><div><b>${esc(r.name)}</b> ${r.source === 'cliente' ? '<span class="chip ok">Avaliação de cliente</span>' : '<span class="chip">Depoimento seu</span>'} <span class="u-stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span><div class="mut u-f13">${esc(r.text)}</div><small class="mut">${fd(r.date)}</small></div><span class="sp"></span>${confBtn('rev-del', 'Excluir', r.source === 'cliente' ? 'Excluir avaliação' : 'Excluir depoimento', 'btn sm danger', r.id, r.source === 'cliente' ? 'A avaliação some da página e da nota. O cliente poderá avaliar de novo pelo mesmo link.' : 'O depoimento some da página pública.')}</div>`).join('') : '<p class="mut">Nenhuma avaliação ou depoimento ainda.</p>'}
    <form class="u-col10 u-mt14" data-form="rev-new"><h3 class="u-f15 u-m0">Adicionar depoimento</h3><div class="form-grid">
    <label class="fld"><span>De quem é o depoimento</span><input name="name" required minlength="2" maxlength="60" placeholder="Nome do cliente"></label>
    <label class="fld"><span>Nota</span><select name="stars"><option value="5">5 estrelas</option><option value="4">4 estrelas</option><option value="3">3 estrelas</option><option value="2">2 estrelas</option><option value="1">1 estrela</option></select></label></div>
    <label class="fld"><span>Depoimento</span><textarea name="text" required minlength="2" maxlength="500" placeholder="O que o cliente disse, com a autorização dele"></textarea></label>
    <p class="mut u-m0 u-f12">Publique só depoimentos reais, com autorização de quem disse. Eles aparecem como “cadastrado pelo estabelecimento” e não entram na nota.</p>
    <div><button class="btn">Adicionar depoimento</button></div></form></div>
`;
  else if (T === 'agenda') body = `  <form class="card" data-form="hours-save"><h2>Horário de funcionamento</h2><div class="hrs">
    ${[1, 2, 3, 4, 5, 6, 0].map((i) => { const h = sh.hours[i]; return `<b>${DOW[i]}</b><label class="check"><input type="checkbox" name="o${i}" id="h-o${i}" ${h ? 'checked' : ''}> Abre</label><input class="inp" type="time" name="a${i}" id="h-a${i}" value="${hm(h ? h[0] : 540)}" step="900" aria-label="${DOW[i]} abre às"><input class="inp" type="time" name="z${i}" id="h-z${i}" value="${hm(h ? h[1] : 1140)}" step="900" aria-label="${DOW[i]} fecha às">`; }).join('')}
  </div>${ui.err && ui.err.startsWith('H:') ? `<p class="err">${esc(ui.err.slice(2))}</p>` : ''}<div class="u-mt12"><button class="btn pri">Salvar horários</button></div></form>
  <form class="card u-col" data-form="rules-save"><h2>Regras da agenda</h2>
    <p class="mut u-m0 u-f13">Valem para a página de agendamento e para o painel. O expediente de cada profissional e os serviços que ele faz ficam em Equipe.</p>
    <div class="form-grid">
    <label class="fld"><span>Fuso horário</span><select name="timezone" id="rl-tz">${BR_TZ.map(([v, l]) => `<option value="${v}" ${R.timezone === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}${BR_TZ.some(([v]) => v === R.timezone) ? '' : `<option value="${esc(R.timezone)}" selected>${esc(R.timezone)}</option>`}</select></label>
    <label class="fld"><span>Intervalo entre horários oferecidos</span><select name="slotStep" id="rl-step">${[5, 10, 15, 20, 30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${R.slotStep === n ? 'selected' : ''}>de ${n} em ${n} min</option>`).join('')}</select></label>
    <label class="fld"><span>Folga entre atendimentos (min)</span><input type="number" name="bufferMin" id="rl-buf" min="0" max="120" value="${R.bufferMin}"></label>
    <label class="fld"><span>Antecedência mínima para agendar (min)</span><input type="number" name="minNoticeMin" id="rl-notice" min="0" max="10080" value="${R.minNoticeMin}"></label>
    <label class="fld"><span>Agenda aberta para os próximos (dias)</span><input type="number" name="maxDays" id="rl-max" min="1" max="365" value="${R.maxDays}"></label>
    <label class="fld"><span>Cliente cancela ou remarca pelo link até (horas antes)</span><input type="number" name="cancelHours" id="rl-cancel" min="0" max="168" value="${R.cancelHours}"></label></div>
    ${ui.err && ui.err.startsWith('RL:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <div><button class="btn pri">Salvar regras</button></div></form>
  <form class="card u-col" data-form="questions-save"><h2>Perguntas antes do atendimento</h2>
    <p class="mut u-m0 u-f13">Até 8 perguntas que o cliente responde ao agendar pela página (ex.: preferência, tipo de cabelo, objetivo). As respostas aparecem no agendamento. <b>Evite pedir dados de saúde</b>: eles são dados sensíveis na LGPD.</p>
    ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const q = (sh.questions || [])[i] || { label: '', type: 'texto', options: [], required: false }; return `<div class="qrow"><input class="inp" name="ql${i}" maxlength="120" placeholder="Pergunta ${i + 1}" value="${esc(q.label)}"><select class="inp" name="qt${i}"><option value="texto" ${q.type === 'texto' ? 'selected' : ''}>Texto</option><option value="sim_nao" ${q.type === 'sim_nao' ? 'selected' : ''}>Sim ou não</option><option value="opcoes" ${q.type === 'opcoes' ? 'selected' : ''}>Opções</option></select><input class="inp" name="qo${i}" maxlength="300" placeholder="Opções separadas por vírgula" value="${esc((q.options || []).join(', '))}"><label class="check"><input type="checkbox" name="qr${i}" ${q.required ? 'checked' : ''}> Obrigatória</label><input type="hidden" name="qi${i}" value="${esc(q.id || '')}"></div>`; }).join('')}
    <div><button class="btn pri">Salvar perguntas</button></div></form>
`;
  else if (T === 'recebimento') body = `  ${(() => { const P = sh.payment || {}; return `<form class="card u-col" data-form="paycfg-save"><h2>Recebimento: Pix e sinal</h2>
    <p class="mut u-m0 u-f13">O QR do Pix é gerado com a sua chave e o dinheiro cai direto na sua conta, sem intermediário. Por isso a confirmação é manual: a recepção confere o extrato e marca "Pix caiu".</p>
    <div class="form-grid">
    <label class="fld"><span>Tipo da chave</span><select name="pixKeyType" id="pc-type"><option value="">Escolha</option>${[['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['email', 'E-mail'], ['telefone', 'Telefone'], ['aleatoria', 'Chave aleatória']].map(([v, l]) => `<option value="${v}" ${P.pixKeyType === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="fld"><span>Chave Pix</span><input name="pixKey" id="pc-key" maxlength="77" value="${esc(P.pixKey || '')}"></label>
    <label class="fld"><span>Nome do recebedor (até 25 letras)</span><input name="pixName" id="pc-name" maxlength="25" value="${esc(P.pixName || '')}" placeholder="${esc(sh.name)}"></label>
    <label class="fld"><span>Cidade do recebedor</span><input name="pixCity" id="pc-city" maxlength="15" value="${esc(P.pixCity || '')}" placeholder="${esc(sh.city || '')}"></label>
    <label class="fld"><span>Sinal no agendamento pela página</span><select name="depositMode" id="pc-mode"><option value="nenhum" ${P.depositMode === 'nenhum' ? 'selected' : ''}>Sem sinal</option><option value="percentual" ${P.depositMode === 'percentual' ? 'selected' : ''}>Percentual do valor</option><option value="fixo" ${P.depositMode === 'fixo' ? 'selected' : ''}>Valor fixo</option></select></label>
    <label class="fld"><span>Valor do sinal (% ou R$)</span><input type="number" name="depositValue" id="pc-val" min="0" step="0.01" value="${esc(P.depositValue || '')}"></label></div>
    <label class="fld"><span>Política do sinal (aparece para o cliente)</span><textarea name="depositPolicy" id="pc-pol" maxlength="300" placeholder="Ex.: o sinal é abatido no atendimento; remarcação grátis até 12h antes.">${esc(P.depositPolicy || '')}</textarea></label>
    ${ui.err && ui.err.startsWith('PC:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <div><button class="btn pri">Salvar recebimento</button></div></form>`; })()}
`;
  else if (T === 'dominio') body = `<div class="cols-2">${X.dom}${X.tv}</div>`;
  else if (T === 'indique') body = X.ref;
  else body = tfaCard() + `  <form class="card u-col" data-form="password"><h2>Sua senha</h2>
    <div class="form-grid"><label class="fld"><span>Senha atual</span><input type="password" name="current" id="pw-cur" required autocomplete="current-password"></label>
    <label class="fld"><span>Nova senha</span><input type="password" name="next" id="pw-next" required minlength="10" autocomplete="new-password"></label></div>
    ${ui.err && ui.err.startsWith('PW:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <div><button class="btn">Trocar senha</button></div></form>
  <div class="card"><h2>Sessões</h2><p class="mut u-m0 u-f13">Se um aparelho foi perdido ou você desconfia de acesso indevido, encerre a sessão em todos os dispositivos, inclusive neste. Você vai precisar entrar de novo.</p><div class="u-mt12">${confBtn('logout-all', 'Sair de todos os dispositivos', 'Encerrar tudo?', 'btn danger', '')}</div></div>  <div class="card"><h2>Seus dados</h2><p class="mut u-m0 u-f13">Baixe tudo o que é do seu estabelecimento (serviços, equipe, clientes, agendamentos, financeiro, avaliações e lista de espera) num arquivo JSON. Use para guardar uma cópia ou levar para outro sistema. Veja também os <a href="/termos" target="_blank" rel="noopener">Termos de uso</a> e o <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>.</p><div class="u-mt12"><button class="btn" data-act="export-data" ${ui.busy ? 'disabled' : ''}>Exportar meus dados</button></div></div>
  <div class="card"><h2>Documentos</h2><p class="mut u-m0 u-f13">Os textos que você aceitou ao criar a conta. Eles valem também para os dados dos seus clientes que ficam guardados aqui.</p><div class="row u-wrap u-mt10"><a class="btn" href="/termos" target="_blank" rel="noopener">Termos de uso</a><a class="btn" href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a></div></div>
`;
  return `<div class="ph"><div><h1>Minha página e conta</h1><p>Dados da sua página de agendamento, regras da agenda, recebimento e segurança da conta.</p></div><span class="sp"></span><a class="btn" href="${esc(S.siteUrl)}" target="_blank" rel="noopener">Abrir página</a></div>
${bar}${body}`;
}
function drawQR() {
  const el = document.getElementById('qr'); if (!el) return;
  if (typeof qrcode === 'undefined') { el.innerHTML = '<p class="mut">QR indisponível no momento.</p>'; return; }
  try { const q = qrcode(0, 'M'); q.addData(S.siteUrl); q.make(); el.innerHTML = q.createSvgTag(4, 2); } catch { el.innerHTML = ''; }
}

/* ============ ADMIN DA PLATAFORMA ============ */
const STAGES = ['Cadastro', 'Serviços', 'Equipe', 'Horários', '1º agendamento', 'Pagou'];
const plan = (id) => S.plans.find((p) => p.id === id);
function adminNav() {
  const n = (id, l, badge) => `<button class="nav ${ui.apane === id ? 'on' : ''}" data-act="apane" data-id="${id}">${NAV_IC[id] || ''}<span>${l}</span>${badge ? `<b>${badge}</b>` : ''}</button>`;
  const trials = S.accounts.filter((a) => a.status === 'trial').length;
  return `<div class="who">${esc(S.brand.name)} Admin<small>Gestão da plataforma</small></div>
  <div class="grp"><h6>Negócio</h6>${n('geral', 'Visão geral')}${n('contas', 'Contas', trials)}${n('planos', 'Planos')}</div>
  <div class="grp"><h6>Relacionamento</h6>${n('suporte', 'Suporte', (ui.asup && ui.asup.unread) || 0)}${n('indicacoes', 'Indicações')}</div>
  <div class="grp"><h6>Plataforma</h6>${n('auditoria', 'Auditoria')}${n('config', 'Configurações')}</div>`;
}
function adminPane() { return ({ geral: aGeral, contas: aContas, planos: aPlanos, auditoria: aAuditoria, config: aConfig, suporte: aSuporte, indicacoes: aIndicacoes }[ui.apane] || aGeral)(); }
// v1.3.0/P0-6: registro de auditoria (só leitura; o banco não aceita
// alterar nem apagar linhas).
const AUDIT_LABEL = {
  login: 'Entrou no sistema', '2fa.ligar': 'Ligou a verificação em duas etapas', '2fa.desligar': 'Desligou a verificação em duas etapas', '2fa.desligar_pelo_admin': 'Admin desligou a verificação em duas etapas da conta',
  'agenda.trocar_fuso': 'Trocou o fuso horário', 'api.criar_chave': 'Criou chave de API', 'api.revogar_chave': 'Revogou chave de API',
  'caixa.receber': 'Registrou recebimento no caixa', 'caixa.estornar': 'Estornou recebimento',
  'cliente.cancelar': 'Cliente cancelou pelo link', 'cliente.confirmar_presenca': 'Cliente confirmou presença', 'cliente.remarcar': 'Cliente remarcou pelo link', 'clientes.importar': 'Importou clientes de planilha',
  'dominio.definir': 'Definiu domínio próprio', 'dominio.remover': 'Removeu domínio próprio', 'dominio.verificar': 'Verificou domínio próprio',
  'equipe.criar_acesso': 'Criou acesso para a equipe', 'equipe.alterar_acesso': 'Alterou acesso da equipe', 'equipe.senha_provisoria': 'Gerou senha provisória para a equipe',
  'orcamento.criar': 'Criou orçamento', 'orcamento.aprovado': 'Cliente aprovou orçamento', 'orcamento.recusado': 'Cliente recusou orçamento',
  'pacote.vender': 'Vendeu pacote', 'pacote.cancelar': 'Cancelou pacote', 'pagamento.trocar_chave_pix': 'Trocou a chave Pix',
  'suporte.responder': 'Respondeu chamado de suporte', 'suporte.fechar': 'Fechou chamado de suporte',
  'tv.gerar_link': 'Gerou link da TV', 'tv.desligar': 'Desligou a TV', 'webhook.criar': 'Criou webhook', 'webhook.remover': 'Removeu webhook', 'whatsapp.configurar': 'Configurou o WhatsApp',
  login: 'Entrou', 'senha.trocar': 'Trocou a senha', 'senha.recuperar': 'Recuperou a senha', 'sessoes.encerrar_todas': 'Encerrou todas as sessões',
  'termos.aceitar': 'Aceitou os termos', 'conta.cadastro': 'Criou a conta', 'conta.exportar': 'Exportou os dados',
  'agendamento.situacao': 'Mudou a situação de um agendamento', 'agendamento.remarcar': 'Remarcou um agendamento',
  'cliente.editar': 'Editou um cliente', 'cliente.anonimizar': 'Anonimizou um cliente', 'cliente.excluir': 'Excluiu um cliente',
  'avaliacao.excluir': 'Excluiu uma avaliação', 'servico.excluir': 'Excluiu um serviço', 'profissional.excluir': 'Excluiu um profissional',
  'profissional.editar': 'Mudou comissão ou situação de um profissional', 'despesa.excluir': 'Excluiu uma despesa', 'pagina.trocar_link': 'Trocou o link da página',
  'admin.conta.criar': 'Admin criou uma conta', 'admin.conta.alterar': 'Admin alterou plano ou situação', 'admin.conta.senha_provisoria': 'Admin gerou senha provisória',
  'admin.conta.apagar': 'Admin apagou uma conta', 'admin.plano.criar': 'Admin criou um plano', 'admin.plano.alterar': 'Admin alterou um plano',
  'admin.plano.excluir': 'Admin excluiu um plano', 'admin.configuracoes': 'Admin alterou as configurações',
};
async function loadAudit(more) {
  try {
    const page = more ? ui.audPage + 1 : 1;
    const r = await api('GET', '/api/admin/audit?page=' + page + (ui.audTenant ? '&tenantId=' + encodeURIComponent(ui.audTenant) : ''));
    ui.audList = more ? [...(ui.audList || []), ...r.entries] : r.entries; ui.audPage = r.page; ui.audTotal = r.total; ui.audErr = null;
  } catch (e) { ui.audErr = e.message; }
  render();
}
// v1.3.7: detalhe completo de uma linha da auditoria.
const ROLE_LBL = { admin: 'Admin da plataforma', owner: 'Dono da conta', recepcao: 'Recepção', profissional: 'Profissional', publico: 'Visitante (página pública)', sistema: 'Sistema (tarefa automática)' };
function audDetail(e, accName) {
  const d = new Date(e.at);
  const when = d.toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const metaRows = Object.entries(e.meta || {}).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(Array.isArray(v) ? v.join(' para ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v))}</dd>`).join('');
  return `<tr class="aud-det"><td colspan="6"><dl class="aud-dl">
    <dt>Quando</dt><dd>${esc(when)}</dd>
    <dt>Quem</dt><dd>${esc(e.actorEmail || '(sem login)')}</dd>
    <dt>Papel</dt><dd>${esc(ROLE_LBL[e.actorRole] || e.actorRole || '')}</dd>
    <dt>Conta</dt><dd>${esc(accName(e.tenantId))}</dd>
    <dt>Ação</dt><dd>${esc(AUDIT_LABEL[e.action] || e.action)} <code>${esc(e.action)}</code></dd>
    ${e.target ? `<dt>Registro afetado</dt><dd>${esc(e.target)}</dd>` : ''}
    <dt>IP</dt><dd>${esc(e.ip || 'não registrado')}</dd>
    ${metaRows}
    <dt>Nº do registro</dt><dd>${esc(e.id)}</dd>
  </dl><p class="mut u-f12 u-m0">Por privacidade, o registro guarda só identificadores e os campos alterados, nunca nome ou telefone de cliente, senha ou código de acesso.</p></td></tr>`;
}
function aAuditoria() {
  if (!ui.audList && !ui.audErr) { if (!ui.audLoading) { ui.audLoading = true; loadAudit().finally(() => { ui.audLoading = false; }); } return '<div class="ph"><div><h1>Auditoria</h1></div></div><div class="loading">Carregando…</div>'; }
  const accName = (id) => (S.accounts.find((a) => a.id === id) || {}).name || (id ? 'Conta #' + id : 'Plataforma');
  const fdt = (iso) => { const d = new Date(iso); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const meta = (m) => Object.entries(m || {}).map(([k, v]) => esc(k) + ': ' + esc(Array.isArray(v) ? v.join(' para ') : v)).join(', ');
  return `<div class="ph"><div><h1>Auditoria</h1><p>Quem fez o quê, em qual conta e quando. As linhas não podem ser alteradas nem apagadas.</p></div></div>
  <div class="row u-mb12"><select class="inp u-wa" data-chg="aud-tenant" id="aud-tenant" aria-label="Filtrar por conta"><option value="">Todas as contas</option>${S.accounts.map((a) => `<option value="${a.id}" ${ui.audTenant === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
  ${ui.audErr ? `<div class="banner bad">Não consegui carregar. ${esc(ui.audErr)} <button class="btn sm" data-act="aud-retry">Tentar de novo</button></div>` : ''}
  <div class="card"><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Quando</th><th>Quem</th><th>Conta</th><th>Ação</th><th>Detalhes</th><th></th></tr></thead><tbody>
  ${(ui.audList || []).map((e) => `<tr class="${ui.audOpen === e.id ? 'aud-on' : ''}"><td data-lbl="Quando">${fdt(e.at)}</td><td data-lbl="Quem">${esc(e.actorEmail || (e.actorRole === 'publico' ? 'Visitante' : 'Sistema'))}</td><td data-lbl="Conta">${esc(accName(e.tenantId))}</td><td class="td-main" data-lbl="Ação">${esc(AUDIT_LABEL[e.action] || e.action)}</td><td data-lbl="Detalhes" class="mut u-f12">${meta(e.meta)}${e.target ? (meta(e.meta) ? ', ' : '') + esc(e.target) : ''}</td><td class="r"><button class="btn sm" data-act="aud-open" data-id="${e.id}" aria-expanded="${ui.audOpen === e.id}">${ui.audOpen === e.id ? 'Fechar' : 'Ver detalhes'}</button></td></tr>${ui.audOpen === e.id ? audDetail(e, accName) : ''}`).join('') || '<tr><td colspan="6" class="td-empty"><div class="empty">Nada registrado ainda.</div></td></tr>'}
  </tbody></table></div>${ui.audList && ui.audList.length < ui.audTotal ? `<div class="u-mt12"><button class="btn" data-act="aud-more">Carregar mais (${ui.audList.length} de ${ui.audTotal})</button></div>` : ''}</div>`;
}
function mrrAt(date) {
  return S.accounts.filter((a) => a.paidSince && a.paidSince <= date && (!a.cancelledAt || a.cancelledAt > date) && a.status !== 'cortesia' && (date < today() || a.status === 'ativo'))
    .reduce((s, a) => s + ((plan(a.planId) || {}).price || 0), 0);
}
function aGeral() {
  const T = today(), mrr = mrrAt(T), d = pd(T);
  const pts = [...Array(12)].map((_, i) => { const m = new Date(d.getFullYear(), d.getMonth() - 11 + i + 1, 0); return { l: MESC[m.getMonth()], v: mrrAt(i === 11 ? T : ymd(m)) }; });
  const prev = pts[10].v, paying = S.accounts.filter((a) => a.status === 'ativo').length, trials = S.accounts.filter((a) => a.status === 'trial');
  const mStart = ymd(new Date(d.getFullYear(), d.getMonth(), 1)), churn = S.accounts.filter((a) => a.cancelledAt && a.cancelledAt >= addD(T, -30)).length;
  const finished = S.accounts.filter((a) => a.status !== 'trial' && a.status !== 'cortesia'), conv = finished.length ? finished.filter((a) => a.paidSince).length / finished.length : 0;
  const newM = S.accounts.filter((a) => a.createdAt >= mStart).length;
  const ev = [];
  S.accounts.forEach((a) => {
    ev.push([a.createdAt, `<b>${esc(a.name)}</b> criou conta`, 'Teste grátis']);
    if (a.paidSince && a.paidSince <= T) ev.push([a.paidSince, `<b>${esc(a.name)}</b> assinou o ${esc((plan(a.planId) || {}).name || 'plano')}`, 'Assinatura']);
    if (a.cancelledAt) ev.push([a.cancelledAt, `<b>${esc(a.name)}</b> cancelou`, 'Cancelamento']);
  });
  ev.sort((x, y) => y[0].localeCompare(x[0]));
  const byPlan = S.plans.map((p) => { const n = S.accounts.filter((a) => a.planId === p.id && a.status === 'ativo').length; return { p, n, v: n * p.price }; });
  return `<div class="ph"><div><h1>Visão geral</h1><p>Receita recorrente e andamento das contas do ${esc(S.brand.name)}.</p></div></div>
  <div class="kpis">
    <div class="kpi hero"><div class="lbl">MRR atual</div><div class="val">${brl(mrr)}</div><div class="sub">${prev ? (mrr >= prev ? '+' : '−') + Math.abs(Math.round((mrr - prev) / prev * 100)) + '% vs. mês passado' : 'receita recorrente mensal'}</div></div>
    <div class="kpi"><div class="lbl">ARR</div><div class="val">${brl(mrr * 12)}</div><div class="sub">MRR × 12</div></div>
    <div class="kpi"><div class="lbl">Pagantes</div><div class="val">${paying}</div><div class="sub">ticket ${brl(paying ? mrr / paying : 0)}</div></div>
    <div class="kpi"><div class="lbl">Em teste</div><div class="val">${trials.length}</div><div class="sub">${newM} ${plu(newM, 'nova', 'novas')} no mês</div></div>
    <div class="kpi"><div class="lbl">Cancelamentos</div><div class="val">${churn}</div><div class="sub">nos últimos 30 dias</div></div>
    <div class="kpi"><div class="lbl">Teste para pagante</div><div class="val">${Math.round(conv * 100)}%</div><div class="sub">contas convertidas</div></div>
  </div>
  <div class="cols-21">
    <div class="card"><h2>MRR <small>últimos 12 meses</small></h2><div class="chart">${areaChart(pts)}</div></div>
    <div class="card"><h2>Receita por plano</h2>${byPlan.map((x) => `<div class="hbar"><span class="lb">${esc(x.p.name)} <span class="mut">(${x.n})</span></span><span class="b"><i class="${w5(mrr ? x.v / mrr * 100 : 0)}"></i></span><span class="num">${brl(x.v)}</span></div>`).join('')}
      <h3 class="u-f15 u-m0 u-mt14">Contas por situação</h3>${(() => { const tot = S.accounts.length || 1; return [['trial', 'Em teste'], ['ativo', 'Pagantes'], ['cortesia', 'Cortesia'], ['vencido', 'Teste vencido'], ['cancelado', 'Canceladas']].map(([k, l]) => { const n = S.accounts.filter((a) => a.status === k).length; return `<div class="hbar"><span class="lb">${l}</span><span class="b"><i class="${w5(n / tot * 100)}"></i></span><span class="num">${n}</span></div>`; }).join(''); })()}</div>
  </div>
  <div class="card"><h2>Atividade recente</h2>${ev.length ? `<div class="feed">${ev.slice(0, 8).map(([dt, t, k]) => `<div><span class="chip ${k === 'Cancelamento' ? 'bad' : k === 'Assinatura' ? 'ok' : 'acc'}">${k}</span><span>${t}</span><time>${diffD(T, dt) === 0 ? 'hoje' : diffD(T, dt) === 1 ? 'ontem' : 'há ' + diffD(T, dt) + ' dias'}</time></div>`).join('')}</div>` : '<div class="empty">Nenhuma conta ainda.</div>'}</div>`;
}
function aContas() {
  const T = today(), recent = S.accounts.filter((a) => a.createdAt >= addD(T, -90));
  const counts = STAGES.map((_, i) => recent.filter((a) => a.stage >= i).length);
  let rows = S.accounts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (ui.accF !== 'todos') rows = rows.filter((a) => a.status === ui.accF);
  const chip = { trial: '<span class="chip acc">Em teste</span>', ativo: '<span class="chip ok">Ativo</span>', vencido: '<span class="chip warn">Vencido</span>', cancelado: '<span class="chip bad">Cancelado</span>', cortesia: '<span class="chip">Cortesia</span>' };
  const f = (id, l) => `<button class="${ui.accF === id ? 'on' : ''}" data-act="acc-f" data-id="${id}">${l} (${id === 'todos' ? S.accounts.length : S.accounts.filter((a) => a.status === id).length})</button>`;
  return `<div class="ph"><div><h1>Contas</h1><p>Empresas cadastradas, plano atual e etapa de ativação.</p></div><span class="sp"></span><button class="btn pri" data-act="acc-new">Nova conta</button></div>
  <div class="card"><h2>Ativação <small>últimos 90 dias (${recent.length})</small></h2><div class="fun">${STAGES.map((s, i) => `<div class="fs"><div class="v">${counts[i]}</div><div class="l">${s}</div><div class="bar"><i class="${w5(recent.length ? counts[i] / recent.length * 100 : 0)}"></i></div></div>`).join('')}</div></div>
  <div class="seg">${f('todos', 'Todas')}${f('trial', 'Em teste')}${f('ativo', 'Ativas')}${f('vencido', 'Vencidas')}${f('cancelado', 'Canceladas')}${f('cortesia', 'Cortesia')}</div>
  <div class="card"><div class="tw"><table class="tbl tbl-resp"><thead><tr><th>Conta</th><th>Plano</th><th>Status</th><th>Etapa</th><th>Criada</th><th>Último acesso</th><th></th></tr></thead><tbody>
  ${rows.map((a) => { const left = a.status === 'trial' ? S.brand.trialDays - diffD(T, a.createdAt) : null; return `<tr><td class="td-main"><b>${esc(a.name)}</b><div class="mut u-f12">${esc(a.email)}, <a href="${esc(a.siteUrl)}" target="_blank" rel="noopener">página</a></div></td>
    <td data-lbl="Plano"><select class="inp u-p48 u-wa u-mh32" data-chg="acc-plan" data-id="${a.id}" id="ap-${a.id}" aria-label="Plano de ${esc(a.name)}">${S.plans.map((p) => `<option value="${p.id}" ${p.id === a.planId ? 'selected' : ''}>${esc(p.name)}, ${brl(p.price)}</option>`).join('')}</select></td>
    <td data-lbl="Status">${chip[a.status] || esc(a.status)}${left != null ? `<span class="mut u-f11 u-ml6">${left > 0 ? left + 'd' : 'expirou'}</span>` : ''}</td>
    <td data-lbl="Etapa">${STAGES[a.stage]}</td><td data-lbl="Criada">${fd(a.createdAt)}</td><td data-lbl="Acesso">${a.lastAccess ? fd(a.lastAccess) : 'nunca'}</td>
    <td class="r"><div class="row u-jfe-w">
      ${a.status !== 'ativo' ? `<button class="btn sm" data-act="acc-status" data-id="${a.id}|ativo">Ativar</button>` : ''}
      ${a.status !== 'cortesia' ? `<button class="btn sm" data-act="acc-status" data-id="${a.id}|cortesia">Cortesia</button>` : ''}
      ${a.totp ? confBtn('acc-2fa', 'Desligar 2FA', 'Desligar 2FA', 'btn sm', a.id, 'Use só se o responsável perdeu o celular e você confirmou quem ele é.') : ''}
      ${a.status === 'ativo' || a.status === 'trial' || a.status === 'cortesia' ? confBtn('acc-cancel', 'Cancelar', 'Cancelar conta', 'btn sm danger', a.id, 'A conta para de funcionar até ser reativada.') : ''}
      ${a.deletableAt === 'agora' || (a.deletableAt && a.deletableAt <= T) ? confBtn('acc-del', 'Excluir', 'Apagar conta', 'btn sm danger', a.id, 'Apaga a conta e todos os dados dela para sempre. Não dá para desfazer.') : a.deletableAt ? `<span class="mut u-f11" title="Carência de 30 dias após o cancelamento, para o dono exportar ou reativar">Apagar a partir de ${fd(a.deletableAt)}</span>` : ''}</div></td></tr>`; }).join('') || '<tr><td colspan="7" class="td-empty"><div class="empty">Nenhuma conta com esse status.</div></td></tr>'}
  </tbody></table></div></div>`;
}
function aPlanos() {
  return `<div class="ph"><div><h1>Planos</h1><p>Valores exibidos na página inicial. Planos inativos ficam ocultos.</p></div><span class="sp"></span><button class="btn pri" data-act="plan-edit">Novo plano</button></div>
  <div class="plans">${S.plans.map((p) => { const n = S.accounts.filter((a) => a.planId === p.id && a.status === 'ativo').length; return `<div class="card plan ${p.highlight ? 'hl' : ''}">
    <div class="row"><h2 class="u-m0">${esc(p.name)}</h2><span class="sp"></span>${p.highlight ? '<span class="chip acc">Destaque</span>' : ''}${p.active ? '' : '<span class="chip">Inativo</span>'}</div>
    <div class="pr">${brl(p.price)}<small> /mês</small></div><div class="plan-meta"><span>Até ${p.units} ${plu(p.units, 'profissional', 'profissionais')}</span><span>${n} ${plu(n, 'conta pagante', 'contas pagantes')}</span><span>${brl(n * p.price)}/mês</span></div>
    <ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    <div class="plan-acts u-mta"><button class="btn sm" data-act="plan-edit" data-id="${p.id}">Editar</button><details class="more" ${ui.confirm === 'plan-del' + p.id ? 'open' : ''}><summary class="btn sm" aria-label="Mais ações">Mais</summary><div class="more-menu"><button class="btn sm" data-act="plan-hl" data-id="${p.id}">${p.highlight ? 'Tirar destaque' : 'Destacar'}</button><button class="btn sm" data-act="plan-toggle" data-id="${p.id}">${p.active ? 'Desativar' : 'Ativar'}</button>${confBtn('plan-del', 'Excluir', 'Excluir plano', 'btn sm danger', p.id, 'Não dá para desfazer. Com contas nesse plano, a exclusão é recusada: desative o plano.')}</div></details></div></div>`; }).join('')}</div>`;
}
function aConfig() {
  const b = S.brand;
  return `<div class="ph"><div><h1>Configurações</h1><p>Nome da plataforma, dias de teste e senha de administrador.</p></div></div>
  ${tfaCard()}
  <form class="card u-col14" data-form="cfg-save">
    <h2>Identidade e acesso</h2>
    <div class="form-grid"><label class="fld"><span>Nome da marca</span><input name="name" id="cf-name" required minlength="2" maxlength="30" value="${esc(b.name)}"></label>
    <label class="fld"><span>Dias de teste grátis</span><input name="trialDays" id="cf-trial" type="number" min="0" max="60" required value="${b.trialDays}"></label></div>
    <label class="check"><input type="checkbox" name="maintenance" id="cf-maint" ${b.maintenance ? 'checked' : ''}> Modo manutenção (as páginas públicas mostram aviso e o agendamento online pausa; os painéis continuam funcionando)</label>
    ${ui.err && ui.err.startsWith('CFG:') ? `<p class="err">${esc(ui.err.slice(4))}</p>` : ''}
    <div><button class="btn pri">Salvar configurações</button></div></form>
  <form class="card u-col" data-form="password"><h2>Sua senha de administrador</h2>
    <div class="form-grid"><label class="fld"><span>Senha atual</span><input type="password" name="current" id="pw-cur" required autocomplete="current-password"></label>
    <label class="fld"><span>Nova senha</span><input type="password" name="next" id="pw-next" required minlength="10" autocomplete="new-password"></label></div>
    ${ui.err && ui.err.startsWith('PW:') ? `<p class="err">${esc(ui.err.slice(3))}</p>` : ''}
    <div><button class="btn">Trocar senha</button></div></form>
  <div class="card"><h2>Sessões</h2><p class="mut u-m0 u-f13">Se um aparelho foi perdido ou você desconfia de acesso indevido, encerre a sessão em todos os dispositivos, inclusive neste. Você vai precisar entrar de novo.</p><div class="u-mt12">${confBtn('logout-all', 'Sair de todos os dispositivos', 'Encerrar tudo?', 'btn danger', '')}</div></div>`;
}

/* ============ modais ============ */
function modalView() {
  const m = ui.modal; if (!m) return '';
  if (m.type === 'bk') return bkView();
  const wrap = (title, inner) => `<div class="ov" data-act="ov"><div class="md" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="row"><h3>${title}</h3><span class="sp"></span><button class="btn sm" data-act="modal-close" aria-label="Fechar">×</button></div>${inner}</div></div>`;
  const err = ui.err ? `<p class="err">${esc(ui.err)}</p>` : '';
  const saveBtn = (label) => `<button class="btn pri" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Salvando…' : label}</button>`;
  const footer = (label) => `${err}<div class="row"><span class="sp"></span><button type="button" class="btn" data-act="modal-close">Cancelar</button>${saveBtn(label)}</div>`;
  const staffOpts = (sel) => activeStaff().map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  if (m.type === 'appt') {
    // Onda 1: "Agendar" na lista de espera abre o modal já preenchido com
    // cliente, data, serviço e profissional da entrada.
    const pf = ui.wlPrefill || {};
    return wrap('Novo agendamento', `<form class="u-col" data-form="appt-new">
    ${pf.id ? `<p class="mut u-m0">Agendando para <b>${esc((cli(pf.clientId) || {}).name || '')}</b>, da lista de espera de ${fd(pf.date)}.</p>` : ''}
    <div class="form-grid"><label class="fld"><span>Cliente</span><select name="clientId" id="na-cli" data-chg="na-cli"><option value="">+ Cliente novo</option>${S.clients.slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<option value="${c.id}" ${pf.clientId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label class="fld"><span>Nome (se for novo)</span><input name="name" id="na-name" placeholder="Nome do cliente"></label>
    <label class="fld"><span>WhatsApp (se for novo)</span><input name="phone" id="na-phone" placeholder="(27) 99999-9999"></label>
    <label class="fld"><span>Profissional</span><select name="staffId" id="na-staff" required>${staffOpts(pf.staffId || (ui.agStaff !== 'all' ? ui.agStaff : ''))}</select></label>
    <label class="fld"><span>Data</span><input type="date" name="date" id="na-date" required value="${pf.date || (ui.agDay >= today() ? ui.agDay : today())}"></label>
    <label class="fld"><span>Hora</span><input type="time" name="time" id="na-time" required step="900" value="10:00"></label></div>
    <div><span class="mut u-f12 u-fw6">Serviços</span><div class="form-grid u-mt6">${S.services.filter((s) => s.active).map((s) => `<label class="check"><input type="checkbox" name="svc_${s.id}" id="na-s-${s.id}" ${pf.serviceId === s.id ? 'checked' : ''}> ${esc(s.name)} <span class="mut">${brl(s.price)}</span></label>`).join('') || '<span class="mut">Cadastre serviços primeiro.</span>'}</div></div>
    <label class="fld" id="na-pkg-wrap"><span>Usar sessão de pacote (opcional)</span><select name="clientPackageId" id="na-pkg"><option value="">Sem pacote</option></select></label>
    <label class="check"><input type="checkbox" name="walkin" id="na-walk"> Chegou sem horário (já atendido agora)</label>
    <label class="check"><input type="checkbox" name="overbook" id="na-over"> Permitir sobreposição (encaixe). Só marque se o horário já estiver ocupado e você quiser atender mesmo assim</label>
    ${footer('Salvar agendamento')}</form>`);
  }
  if (m.type === 'move') {
    const a = S.appts.find((x) => x.id === m.id); if (!a) return '';
    return wrap('Remarcar horário', `<p class="mut u-m0">${esc((cli(a.clientId) || {}).name)}, ${esc(svcNames(a))}, marcado para ${fd(a.date)} às ${hm(a.start)}</p><form class="u-col" data-form="appt-move">
    <div class="form-grid"><label class="fld"><span>Nova data</span><input type="date" name="date" id="mv-date" required value="${a.date >= today() ? a.date : today()}"></label><label class="fld"><span>Nova hora</span><input type="time" name="time" id="mv-time" required step="900" value="${hm(a.start)}"></label><label class="fld"><span>Profissional</span><select name="staffId" id="mv-staff">${staffOpts(a.staffId)}</select></label></div>
    <label class="check"><input type="checkbox" name="overbook" id="mv-over"> Permitir sobreposição (encaixe). Só marque se o novo horário já estiver ocupado e você quiser atender mesmo assim</label>
    ${footer('Remarcar')}</form>`);
  }
  if (m.type === 'block') return wrap('Bloquear horário', `<form class="u-col" data-form="block-new"><div class="form-grid">
    <label class="fld"><span>Data</span><input type="date" name="date" id="bl-date" required value="${ui.agDay >= today() ? ui.agDay : today()}"></label>
    <label class="fld"><span>Quem</span><select name="staffId" id="bl-staff"><option value="">Toda a equipe (feriado)</option>${staffOpts('')}</select></label>
    <label class="fld"><span>Das</span><input type="time" name="from" id="bl-from" required step="900" value="12:00"></label>
    <label class="fld"><span>Até</span><input type="time" name="to" id="bl-to" required step="900" value="13:00"></label>
    <label class="fld"><span>Motivo</span><input name="reason" id="bl-reason" maxlength="60" placeholder="Almoço, folga, feriado"></label></div>
    <label class="check"><input type="checkbox" name="allday" id="bl-all"> Dia inteiro</label>
    ${footer('Bloquear')}</form>`);
  if (m.type === 'import') return wrap('Importar clientes', `<form class="u-col" data-form="cli-import"><p class="mut u-m0 u-f13">Cole as linhas da planilha (ou escolha um arquivo .csv) com <b>nome; WhatsApp; etiquetas</b>, uma pessoa por linha. Separador: ponto e vírgula, vírgula ou tabulação. A primeira linha pode ser o cabeçalho. Telefone já cadastrado não duplica.</p>
    <input type="file" accept=".csv,.txt,text/csv" id="imp-file" data-chg="imp-file">
    <textarea class="inp" name="csv" id="imp-csv" rows="8" placeholder="Maria Silva;(27) 99999-0000;VIP
João Souza;(27) 98888-0000">${esc(ui.impText || '')}</textarea>
    ${ui.impResult ? `<p class="ok-line">${ui.impResult.created} ${plu(ui.impResult.created, 'cliente novo', 'clientes novos')}, ${ui.impResult.merged} já existiam (etiquetas somadas), ${ui.impResult.skipped} ${plu(ui.impResult.skipped, 'linha ignorada', 'linhas ignoradas')}.</p>${ui.impResult.errors.length ? `<p class="mut u-f12 u-m0">${ui.impResult.errors.map(esc).join('<br>')}</p>` : ''}` : ''}
    ${footer('Importar')}</form>`);
  if (m.type === 'cpkg') {
    const c = cli(m.id), L = ui.cpkgs;
    return wrap('Pacotes de ' + esc(c ? c.name.split(' ')[0] : ''), `<div class="u-col">${!L ? '<p class="mut">Carregando…</p>' : L.length ? `<div class="list">${L.map((p) => `<div class="li"><div class="u-mw0"><div class="row u-g6"><span class="nm">${esc(p.name)}</span>${p.status === 'cancelado' ? '<span class="chip">Cancelado</span>' : p.expiresOn < today() ? '<span class="chip bad">Vencido</span>' : `<span class="chip ok">${p.left} ${plu(p.left, 'sessão livre', 'sessões livres')}</span>`}</div><div class="meta">${p.used} ${plu(p.used, 'usada', 'usadas')}, ${p.reserved} ${plu(p.reserved, 'agendada', 'agendadas')} de ${p.sessions}. Vence em ${fd(p.expiresOn)}. ${brl(p.price)}</div></div><div class="acts">${p.status === 'ativo' ? `<button class="btn sm" data-act="cpkg-pay" data-id="${p.id}|${p.price}">Receber</button>${isOwner() ? confBtn('cpkg-cancel', 'Cancelar', 'Cancelar pacote', 'btn sm danger', p.id, 'As sessões livres deixam de valer.') : ''}` : ''}</div></div>`).join('')}</div>` : '<p class="mut u-m0">Nenhum pacote ainda.</p>'}
    ${(ui.pkgCatalog || []).filter((p) => p.active).length ? `<form class="row u-wrap" data-form="cpkg-sell"><select class="inp u-wa" name="packageId" required><option value="">Vender pacote…</option>${ui.pkgCatalog.filter((p) => p.active).map((p) => `<option value="${p.id}">${esc(p.name)}, ${p.sessions} sessões, ${brl(p.price)}</option>`).join('')}</select><button class="btn pri">Vender</button></form>` : `<p class="mut u-f12 u-m0">${isOwner() ? 'Cadastre pacotes em Serviços para vender aqui.' : 'Nenhum pacote no catálogo.'}</p>`}
    ${ui.err ? `<p class="err">${esc(ui.err)}</p>` : ''}</div>`);
  }
  if (m.type === 'quote') {
    const c = cli(m.id);
    return wrap('Orçamento para ' + esc(c ? c.name : ''), `<form class="u-col" data-form="quote-save"><p class="mut u-m0 u-f13">Um item por linha: <b>descrição; quantidade; valor unitário</b>. O cliente recebe um link para ver e aprovar.</p>
    <textarea class="inp" name="items" id="qt-items" rows="5" required placeholder="Coloração completa; 1; 180
Hidratação; 2; 40"></textarea>
    <div class="form-grid"><label class="fld"><span>Validade (dias)</span><input type="number" name="validDays" min="1" max="90" value="15"></label></div>
    <label class="fld"><span>Observações</span><textarea name="notes" maxlength="500" rows="2"></textarea></label>
    <input type="hidden" name="clientId" value="${esc(m.id)}">${footer('Criar orçamento')}</form>`);
  }
  if (m.type === 'quotes') {
    const Q = ui.quotes, stc = { enviado: '<span class="chip acc">Aguardando</span>', aprovado: '<span class="chip ok">Aprovado</span>', recusado: '<span class="chip bad">Recusado</span>', cancelado: '<span class="chip">Cancelado</span>' };
    return wrap('Orçamentos', `<div class="u-col">${!Q ? '<p class="mut">Carregando…</p>' : Q.length ? `<div class="list">${Q.map((q) => { const c = cli(q.clientId), days = diffD(today(), q.createdAt.slice(0, 10)); return `<div class="li"><div class="u-mw0"><div class="row u-g6"><span class="nm">${esc(c ? c.name : 'Cliente')}</span>${stc[q.status] || ''}${q.status === 'enviado' && q.validUntil < today() ? '<span class="chip">Vencido</span>' : q.status === 'enviado' && days >= 3 ? `<span class="chip warn">parado há ${days}d</span>` : ''}</div><div class="meta">${brl(q.total)}, ${q.items.map((i) => esc(i.desc)).join(', ')}. Criado em ${fd(q.createdAt.slice(0, 10))}${q.declineReason ? '. Motivo: ' + esc(q.declineReason) : ''}</div></div>
      <div class="acts"><button class="btn sm" data-act="quote-copy" data-id="${q.id}">${q.status === 'enviado' ? 'Copiar mensagem' : 'Copiar link'}</button>${q.status === 'aprovado' ? `<button class="btn sm pri" data-act="quote-pay" data-id="${q.id}|${q.total}">Receber</button>` : ''}${q.status === 'enviado' ? `<button class="btn sm danger" data-act="quote-cancel" data-id="${q.id}">Cancelar</button>` : ''}</div></div>`; }).join('')}</div>` : '<p class="mut u-m0">Nenhum orçamento ainda. Crie pelo botão Orçamento na lista de clientes.</p>'}</div>`);
  }
  if (m.type === 'pkg') {
    const p = (ui.pkgCatalog || []).find((x) => x.id === m.id) || { name: '', serviceId: '', sessions: 4, price: '', validDays: 90 };
    return wrap(m.id ? 'Editar pacote' : 'Novo pacote', `<form class="u-col" data-form="pkg-save"><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" required maxlength="60" value="${esc(p.name)}" placeholder="Ex.: 4 cortes"></label>
    <label class="fld"><span>Serviço</span><select name="serviceId" required>${S.services.map((x) => `<option value="${x.id}" ${p.serviceId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="fld"><span>Sessões</span><input type="number" name="sessions" min="2" max="100" required value="${p.sessions}"></label>
    <label class="fld"><span>Preço do pacote (R$)</span><input type="number" name="price" min="0" step="0.01" required value="${p.price}"></label>
    <label class="fld"><span>Validade (dias após a venda)</span><input type="number" name="validDays" min="7" max="730" required value="${p.validDays}"></label></div>
    <p class="mut u-f12 u-m0">Concluir ou faltar consome uma sessão; agendar reserva; cancelar devolve.</p>${footer('Salvar pacote')}</form>`);
  }
  if (m.type === 'pay') return wrap(m.id ? 'Receber' : 'Recebimento avulso', payModal(m));
  if (m.type === 'void') return wrap('Estornar recebimento', `<form class="u-col" data-form="pay-void"><p class="mut u-m0">O recebimento continua no registro, marcado como estornado, e sai do total do caixa.</p>
    <label class="fld"><span>Motivo</span><input name="reason" id="void-reason" required minlength="3" maxlength="120" placeholder="Ex.: Pix não caiu, valor errado"></label>${footer('Estornar')}</form>`);
  if (m.type === 'member') return wrap('Novo acesso ao painel', `<form class="u-col" data-form="member-new"><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" id="mb-name" required minlength="2" maxlength="60"></label>
    <label class="fld"><span>E-mail</span><input name="email" id="mb-email" type="email" required></label>
    <label class="fld"><span>Tipo de acesso</span><select name="role" id="mb-role"><option value="recepcao">Recepção (agenda, clientes, caixa)</option><option value="profissional">Profissional (só a própria agenda)</option></select></label>
    <label class="fld"><span>Profissional (se for acesso de profissional)</span><select name="staffId" id="mb-staff"><option value="">Escolha</option>${S.staff.filter((x) => x.active).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label></div>
    <p class="mut u-f12 u-m0">Geramos uma senha provisória para você entregar. No primeiro acesso a pessoa troca a senha e aceita os termos.</p>${footer('Criar acesso')}</form>`);
  if (m.type === 'svc') {
    const s = svc(m.id) || { name: '', dur: 30, price: '', desc: '' };
    return wrap(m.id ? 'Editar serviço' : 'Novo serviço', `<form class="u-col" data-form="svc-save"><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" id="sv-name" required maxlength="60" value="${esc(s.name)}"></label>
    <label class="fld"><span>Duração (min)</span><input type="number" name="dur" id="sv-dur" required min="5" max="600" step="5" value="${s.dur}"></label>
    <label class="fld"><span>Preço (R$)</span><input type="number" name="price" id="sv-price" required min="0" step="0.01" value="${s.price}"></label></div>
    <label class="fld"><span>Descrição curta</span><input name="desc" id="sv-desc" maxlength="120" value="${esc(s.desc)}"></label>
    <label class="fld"><span>Retorno previsto (dias, opcional)</span><input type="number" name="returnDays" id="sv-ret" min="1" max="730" value="${s.returnDays ?? ''}" placeholder="Ex.: 30 para corte, 180 para limpeza"><small class="mut u-f12">Quem fez esse serviço e não voltou nesse prazo aparece em Relatórios, no radar de retorno.</small></label>
    ${footer('Salvar serviço')}</form>`);
  }
  if (m.type === 'stf') {
    const s = stf(m.id) || { name: S.staff.length ? '' : (S.owner.name || ''), role: '', commission: S.staff.length ? 35 : 100, active: true };
    return wrap(m.id ? 'Editar profissional' : 'Novo profissional', `<form class="u-col" data-form="stf-save"><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" id="sf-name" required maxlength="60" value="${esc(s.name)}"></label>
    <label class="fld"><span>Especialidade</span><input name="role" id="sf-role" maxlength="60" value="${esc(s.role)}" placeholder="Ex.: Corte, coloração, estética"></label>
    <label class="fld"><span>Comissão (%)</span><input type="number" name="commission" id="sf-com" required min="0" max="100" value="${s.commission}"></label></div>
    <p class="mut u-m0 u-f13">Se você é o dono e atende, use 100% para a sua receita aparecer inteira.</p>
    ${m.id ? `<div class="row u-g14 media-staff">${avatar(s, 'ph-av big')}<div class="u-col6"><b>Foto</b><small class="mut">Aparece na página quando o cliente escolhe o profissional.</small><div class="row u-wrap">${fileBtn(s.photoUrl ? 'Trocar foto' : 'Enviar foto', 'staff', m.id)}${s.photoUrl ? confBtn('media-del', 'Remover', 'Remover foto', 'btn sm danger', 'staff|' + m.id) : ''}</div></div></div>` : '<p class="mut u-m0 u-f12">Depois de salvar, dá para colocar a foto do profissional.</p>'}
    ${(() => { const fut = m.id ? S.appts.filter((a) => a.staffId === m.id && a.status === 'confirmado' && a.date >= today()).sort((x, y) => (x.date + String(x.start).padStart(4, '0')).localeCompare(y.date + String(y.start).padStart(4, '0'))) : []; if (!fut.length) return ''; const names = [...new Set(fut.slice(0, 3).map((a) => (cli(a.clientId) || {}).name).filter(Boolean))].join(', '); return `<p class="err u-m0">Atenção: ${esc(s.name)} tem ${fut.length} agendamento(s) futuro(s) confirmado(s), o primeiro em ${fd(fut[0].date)} às ${hm(fut[0].start)}${names ? ' (' + esc(names) + ')' : ''}. Se desmarcar "Atendendo", eles ficam sem profissional. Remarque ou cancele antes de afastar.</p>`; })()}
    <label class="check"><input type="checkbox" name="active" id="sf-active" ${s.active ? 'checked' : ''}> Atendendo (aparece na página e na agenda)</label>
    <div><span class="mut u-f12 u-fw6">Serviços que faz</span><p class="mut u-f12 u-m0">Nenhum marcado = faz todos.</p><div class="form-grid u-mt6">${S.services.map((x) => `<label class="check"><input type="checkbox" name="ss_${x.id}" id="sf-s-${x.id}" ${(s.serviceIds || []).includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('') || '<span class="mut">Cadastre serviços primeiro.</span>'}</div></div>
    <div><label class="check"><input type="checkbox" name="ownHours" id="sf-own" data-act="sf-own" ${s.hours ? 'checked' : ''}> Expediente próprio (se desmarcado, segue o horário do estabelecimento)</label>
    <div class="hrs hrs-staff ${s.hours ? '' : 'u-hide'}" id="sf-hours">${[1, 2, 3, 4, 5, 6, 0].map((i) => { const dh = s.hours ? s.hours[i] : (S.shop.hours[i] ? [S.shop.hours[i]] : null); const iv = dh || []; const a0 = iv[0] ? iv[0][0] : 540, z0 = iv.length ? iv[iv.length - 1][1] : 1140, p1 = iv.length > 1 ? iv[0][1] : '', p2 = iv.length > 1 ? iv[1][0] : ''; return `<b>${DOW[i].slice(0, 3)}</b><label class="check"><input type="checkbox" name="w${i}" id="sf-w${i}" ${dh ? 'checked' : ''}> Atende</label><input class="inp" type="time" name="a${i}" step="300" value="${hm(a0)}" aria-label="${DOW[i]} começa"><input class="inp" type="time" name="z${i}" step="300" value="${hm(z0)}" aria-label="${DOW[i]} termina"><span></span><span class="mut u-f12">pausa</span><input class="inp" type="time" name="p${i}" step="300" value="${p1 === '' ? '' : hm(p1)}" aria-label="${DOW[i]} pausa de"><input class="inp" type="time" name="q${i}" step="300" value="${p2 === '' ? '' : hm(p2)}" aria-label="${DOW[i]} pausa até">`; }).join('')}</div>
    <p class="mut u-f12 u-m0 ${s.hours ? '' : 'u-hide'}" id="sf-hours-note">Em cada dia: começa e termina; na linha de baixo, a pausa (opcional, ex.: almoço). O horário do estabelecimento sempre limita.</p></div>
    ${footer('Salvar')}</form>`);
  }
  if (m.type === 'cli') {
    const c = cli(m.id) || { name: '', phone: '' };
    return wrap('Editar cliente', `<form class="u-col" data-form="cli-save"><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" id="cl-name" required minlength="2" maxlength="80" value="${esc(c.name)}"></label>
    <label class="fld"><span>WhatsApp</span><input name="phone" id="cl-phone" maxlength="30" value="${esc(c.phone)}" placeholder="(27) 99999-9999"></label></div>
    <label class="fld"><span>Etiquetas (separadas por vírgula)</span><input name="tags" id="cl-tags" maxlength="200" value="${esc((c.tags || []).join(', '))}" placeholder="Ex.: VIP, coloração, indicação"><small class="mut u-f12">Toda a equipe vê as etiquetas: não use para dados de saúde ou outros dados sensíveis.</small></label>
    ${c.source ? `<p class="mut u-m0 u-f12">Origem: ${esc({ site: 'página de agendamento', painel: 'painel', balcao: 'balcão', importacao: 'importação' }[c.source] || c.source)}${c.utmSource ? ', ' + esc(c.utmSource) : ''}${c.utmCampaign ? ' / ' + esc(c.utmCampaign) : ''}</p>` : ''}
    <p class="mut u-m0 u-f13">O WhatsApp identifica o cliente: se outro cadastro já usar esse número, o sistema avisa.</p>
    ${footer('Salvar cliente')}</form>`);
  }
  if (m.type === 'exp') return wrap('Lançar despesa', `<form class="u-col" data-form="exp-new"><div class="form-grid">
    <label class="fld"><span>Descrição</span><input name="desc" id="ex-desc" required maxlength="80" placeholder="Aluguel, produtos, luz"></label>
    <label class="fld"><span>Valor (R$)</span><input type="number" name="amount" id="ex-amount" required min="0.01" step="0.01"></label>
    <label class="fld"><span>Data</span><input type="date" name="date" id="ex-date" required value="${today()}"></label>
    <label class="fld"><span>Categoria</span><select name="cat" id="ex-cat">${['Estrutura', 'Contas', 'Produtos', 'Equipamentos', 'Marketing', 'Outros'].map((c) => `<option>${c}</option>`).join('')}</select></label></div>
    <label class="check"><input type="checkbox" name="fixed" id="ex-fixed"> Conta fixa (todo mês)</label>
    ${footer('Lançar')}</form>`);
  if (m.type === 'acc') return wrap('Nova conta', `<form class="u-col" data-form="acc-new"><div class="form-grid">
    <label class="fld"><span>Nome do estabelecimento</span><input name="name" id="ac-name" required minlength="2" maxlength="60"></label>
    <label class="fld"><span>E-mail do dono</span><input type="email" name="email" id="ac-email" required></label>
    <label class="fld"><span>Plano</span><select name="planId" id="ac-plan">${S.plans.filter((p) => p.active).map((p) => `<option value="${p.id}">${esc(p.name)}, ${brl(p.price)}</option>`).join('')}</select></label>
    <label class="fld"><span>Ramo do negócio</span><select name="niche" id="ac-niche">${NICHE_LIST.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label></div>
    <p class="mut u-m0 u-f13">A conta começa com ${S.brand.trialDays} dias de teste. Geramos uma senha provisória para enviar ao dono.</p>
    ${footer('Criar conta')}</form>`);
  if (m.type === 'plan') {
    const p = plan(m.id) || { name: '', price: '', units: 1, features: [] };
    return wrap(m.id ? 'Editar plano' : 'Novo plano', `<form class="u-col" data-form="plan-save"><div class="form-grid">
    <label class="fld"><span>Nome</span><input name="name" id="pl-name" required maxlength="40" value="${esc(p.name)}"></label>
    <label class="fld"><span>Preço por mês (R$)</span><input type="number" name="price" id="pl-price" required min="0" step="0.01" value="${p.price}"></label>
    <label class="fld"><span>Profissionais ativos (máximo)</span><input type="number" name="units" id="pl-units" required min="1" max="100" value="${p.units}"></label></div>
    <label class="fld"><span>Recursos (um por linha)</span><textarea name="features" id="pl-feat">${esc(p.features.join('\n'))}</textarea></label>
    <p class="mut u-m0 u-f12">A lista aparece na página de venda. Inclua só o que o sistema já entrega: recurso anunciado e não entregue pode ser tratado como propaganda enganosa.</p>
    ${footer('Salvar plano')}</form>`);
  }
  return '';
}
function openModal(type, id) { ui.modal = { type, id }; ui.err = null; ui.confirm = null; render(); }
function closeModal() { ui.modal = null; ui.bk = null; ui.err = null; render(); }

/* ============ ações ============ */
const armed = (key, id) => { const k = key + (id || ''); if (ui.confirm === k) { ui.confirm = null; return true; } ui.confirm = k; render(); return false; };
async function loadHistory() {
  if (S.histLoaded || S.histLoading) return;
  S.histLoading = true;
  try {
    const r = await api('GET', '/api/app/history?from=' + addD(today(), -365) + '&to=' + addD(today(), 30));
    const haveA = new Set(S.appts.map((a) => a.id)), haveE = new Set(S.expenses.map((e) => e.id));
    r.appts.forEach((a) => { if (!haveA.has(a.id)) S.appts.push(a); });
    r.expenses.forEach((e) => { if (!haveE.has(e.id)) S.expenses.push(e); });
    S.histLoaded = true; S.histErr = null; reindex(); render();
  } catch (e) { S.histErr = e.message; render(); /* mantém a janela do bootstrap */ } finally { S.histLoading = false; }
}
// Carrega os dados do painel atual. Sem ele, recarregar a página (ou abrir
// direto) num painel que carrega dados (Lembretes, Lista de espera,
// Relatórios, Financeiro, Clientes) deixava a tela em "Carregando…" para
// sempre, porque só o clique no menu (goPane) carregava.
const loadPane = (id) => { if (id === 'conversas') loadConversations(); if (id === 'site' && isOwner()) { loadSiteExtra(); loadTfa(); } if (id === 'integracoes') loadIntg(); if (id === 'suporte') loadSupport(); if (id === 'lembretes' && isOwner()) loadWa(); if (id === 'servicos' || id === 'clientes' || id === 'caixa') loadPkgCatalog(); if (id === 'caixa') loadCash(); if (id === 'equipe' && isOwner()) loadTeam(); if ((id === 'financeiro' || id === 'clientes') && myRole() !== 'profissional') loadHistory(); if (id === 'lembretes') { ui.remErr = null; loadReminders(); } if (id === 'espera') { ui.wlErr = null; loadWaitlist(); } if (id === 'relatorios') { ui.repErr = null; loadReport(); } };
const goPane = (id) => { ui.pane = id; ui.err = null; ui.confirm = null; ui.modal = null; ui.wlPrefill = null; try { history.replaceState(null, '', '#' + id); } catch { /* sem histórico */ } render(); window.scrollTo(0, 0); loadPane(id); };
async function setStatus(id, status) {
  const r = await api('PATCH', '/api/app/appointments/' + id, { status });
  upsert(S.appts, r.appointment); reindex(); render();
  // Onda 1: cancelar libera a vaga para quem espera; concluir cria o pedido
  // de avaliação (quando a regra está ligada).
  if (status === 'cancelado' && r.waitlist && r.waitlist.length) toast(`Vaga liberada: ${r.waitlist.length} pessoa${r.waitlist.length === 1 ? '' : 's'} na lista de espera para esse dia. Veja em Lista de espera.`);
  if (status === 'concluido' && r.reviewRequest) toast('Atendimento concluído. Pedido de avaliação criado.');
}
function clientFromServer(c) { if (c && !cli(c.id)) S.clients.push(c); }

const ACT = {
  scroll: (el, id) => { const t = document.getElementById(id); if (t) t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
  'copy-phone': () => copy(S.shop.phone, 'Número copiado. Cole no WhatsApp.'),
  'bk-open': (el, id) => bkOpen(id),
  'bk-staff': (el, id) => { const b = ui.bk; b.staffId = id; b.time = null; const sel = id === 'any' ? null : stf(id); if (sel && sel.serviceIds && sel.serviceIds.length) b.serviceIds = b.serviceIds.filter((x) => sel.serviceIds.includes(x)); render(); },
  'bk-svc': (el, id) => { const b = ui.bk; b.serviceIds = b.serviceIds.includes(id) ? b.serviceIds.filter((x) => x !== id) : [...b.serviceIds, id]; b.time = null; render(); },
  'bk-next': () => { ui.bk.step++; ui.bk.err = null; if (ui.bk.step === 3) ui.bk.auto = true; render(); if (ui.bk.step === 3) loadSlots(); },
  'bk-back': () => { ui.bk.step--; ui.bk.err = null; if (ui.bk.step === 3) ui.bk.auto = true; render(); if (ui.bk.step === 3) loadSlots(); },
  'bk-go': (el, id) => { ui.bk.step = +id; ui.bk.err = null; if (ui.bk.step === 3) ui.bk.auto = true; render(); if (ui.bk.step === 3) loadSlots(); },
  'bk-week': (el, id) => { const b = ui.bk; b.week = Math.max(0, b.week + +id); const start = addD(today(), b.week * 7); b.date = [...Array(7)].map((_, i) => addD(start, i)).find(hoursOf) || start; b.time = null; b.auto = true; loadSlots(); },
  'bk-day': (el, id) => { ui.bk.date = id; ui.bk.time = null; ui.bk.auto = false; loadSlots(); },
  'bk-time': (el, id) => { const [t, s] = id.split('|'); ui.bk.time = +t; ui.bk.slotStaff = s; render(); },
  'bk-first': (el, id) => { const [t, s] = id.split('|'); ui.bk.time = +t; ui.bk.slotStaff = s; render(); },
  'modal-close': closeModal,
  'copy-pix': (el, id) => copy(id, 'Código Pix copiado.'),
  'copy-text': (el, id) => copy(id, 'Copiado.'),
  'totp-back': () => { ui.totpTicket = null; ui.err = null; render(); },
  'media-del': async (el, id) => {
    const [kind, staffId] = String(id).split('|');
    if (!armed('media-del', id)) return;
    try { await api('DELETE', '/api/app/media/' + kind + (staffId ? '?staffId=' + staffId : '')); if (kind === 'logo') S.shop.logoUrl = null; else if (kind === 'cover') S.shop.coverUrl = null; else { const st = S.staff.find((x) => x.id === staffId); if (st) st.photoUrl = null; } render(); toast('Foto removida.'); } catch (e) { toast(e.message); }
  },
  'home-feat': (el, id) => { ui.homeFeat = id; render(); const b = document.getElementById('fx-' + id); if (b) { b.focus({ preventScroll: true }); try { b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* navegador antigo */ } } },
  'site-tab': (el, id) => { ui.siteTab = id; ui.err = null; render(); if (id === 'dados') drawQR(); window.scrollTo(0, 0); },
  'tfa-done': () => { ui.tfa.codes = null; if (ui.tfaForce) { ui.tfaForce = false; boot(); } else render(); },
  'tfa-cancel': () => { ui.tfa.setup = null; render(); },
  'ap-call': async (el, id) => { try { const r = await api('POST', '/api/app/appointments/' + id + '/call'); const a = S.appts.find((x) => x.id === id); if (a) { a.calledAt = r.calledAt; a.checkedInAt = a.checkedInAt || r.calledAt; } reindex(); if (ui.pane === 'caixa') loadCash(); else render(); toast('Cliente chamado na TV.'); } catch (e) { toast(e.message); } },
  'tv-on': async () => { try { ui.sx = await api('POST', '/api/app/tv'); render(); } catch (e) { toast(e.message); } },
  'tv-off': async () => { if (!armed('tv-off', '')) return; try { ui.sx = await api('DELETE', '/api/app/tv'); render(); } catch (e) { toast(e.message); } },
  'dom-verify': async () => { try { ui.sx = await api('POST', '/api/app/domain/verify'); ui.err = null; toast('Domínio verificado. O HTTPS é emitido no primeiro acesso.'); } catch (e) { ui.err = 'DOM:' + e.message; render(); } },
  'dom-del': async () => { if (!armed('dom-del', '')) return; try { ui.sx = await api('PUT', '/api/app/domain', { domain: '' }); render(); } catch (e) { toast(e.message); } },
  'sx-retry': () => { ui.sxErr = null; loadSiteExtra(); },
  'intg-retry': () => { ui.intgErr = null; loadIntg(); },
  'key-hide': () => { ui.newKey = null; ui.newWhSecret = null; render(); },
  'key-del': async (el, id) => { if (!armed('key-del', id)) return; try { await api('DELETE', '/api/app/api-keys/' + id); toast('Chave revogada.'); loadIntg(); } catch (e) { toast(e.message); } },
  'wh-test': async (el, id) => { try { const r = await api('POST', '/api/app/webhooks/' + id + '/test'); toast('Teste entregue (resposta ' + r.status + ').'); } catch (e) { toast(e.message); } loadIntg(); },
  'wh-toggle': async (el, val) => { const [id, v] = val.split('|'); try { await api('PATCH', '/api/app/webhooks/' + id, { active: v === '1' }); loadIntg(); } catch (e) { toast(e.message); } },
  'wh-del': async (el, id) => { if (!armed('wh-del', id)) return; try { await api('DELETE', '/api/app/webhooks/' + id); toast('Webhook removido.'); loadIntg(); } catch (e) { toast(e.message); } },
  'wh-log': async (el, id) => { if (ui.whLogId === id) { ui.whLogId = null; return render(); } try { ui.whLog = (await api('GET', '/api/app/webhooks/' + id + '/deliveries')).deliveries; ui.whLogId = id; } catch (e) { toast(e.message); } render(); },
  'wh-resend': async (el, id) => { try { const r = await api('POST', '/api/app/webhooks/deliveries/' + id + '/resend'); toast(r.status === 'enviado' ? 'Entregue.' : 'Ainda falhando: ' + (r.error || '')); ui.whLog = (await api('GET', '/api/app/webhooks/' + ui.whLogId + '/deliveries')).deliveries; render(); } catch (e) { toast(e.message); } },
  'sup-open': (el, id) => openTicket(id),
  'sup-new-open': () => { ui.supNew = true; ui.supId = null; render(); },
  'sup-close': async () => { try { await api('POST', '/api/app/support/' + ui.supId + '/close'); await loadSupport(); await openTicket(ui.supId); } catch (e) { toast(e.message); } },
  'asup-open': (el, id) => openAdminTicket(id),
  'asup-f': (el, id) => { ui.asupF = id; loadAdminSupport(); },
  'acc-2fa': async (el, id) => { if (!armed('acc-2fa', id)) return; try { await api('POST', '/api/admin/accounts/' + id + '/disable-2fa'); const a = S.accounts.find((x) => x.id === id); if (a) a.totp = false; toast('2FA desligado. O responsável entra só com a senha e pode ligar de novo.'); render(); } catch (e) { toast(e.message); } },
  'wa-retry': () => { ui.waErr = null; ui.wa = null; render(); loadWa(); },
  'wa-test': async (el) => { const inp = el.closest('form').querySelector('[name=testPhone]'); try { await api('POST', '/api/app/whatsapp/test', { phone: inp ? inp.value : '' }); toast('Mensagem de teste enviada.'); ui.err = null; } catch (e) { ui.err = 'WA:' + e.message; } loadWa(); },
  'conv-refresh': () => { ui.convErr = null; loadConversations(); },
  'conv-open': async (el, id) => { await loadThread(id); const m = document.getElementById('conv-msgs'); if (m) m.scrollTop = m.scrollHeight; },
  'qv-approve': async () => { try { S.quote = await api('POST', `/api/public/quote/${encodeURIComponent(BOOT.token)}/aprovar`); ui.qv.err = null; } catch (e) { ui.qv.err = e.message; } render(); },
  'qv-refuse': () => { ui.qv.refuse = true; render(); },
  'qv-back': () => { ui.qv.refuse = false; render(); },
  'cli-tag': (el, id) => { ui.cliTag = ui.cliTag === id ? '' : id; render(); },
  'cli-list-msg': () => { const cs = clientStats(); const rows = S.clients.filter((c) => (c.tags || []).some((t) => t.toLowerCase() === ui.cliTag.toLowerCase()) && c.phone); copy(rows.map((c) => `${c.name};${c.phone}`).join('\n'), `${rows.length} contatos copiados (nome;WhatsApp).`); },
  'cli-import': () => { ui.impResult = null; ui.impText = ''; openModal('import'); },
  'cli-pkg': async (el, id) => { ui.cpkgs = null; openModal('cpkg', id); try { ui.cpkgs = (await api('GET', '/api/app/clients/' + id + '/packages')).packages; } catch (e) { ui.err = e.message; } render(); },
  'cpkg-cancel': async (el, id) => { if (!armed('cpkg-cancel', id)) return; await api('POST', '/api/app/client-packages/' + id + '/cancel'); ui.cpkgs = (await api('GET', '/api/app/clients/' + ui.modal.id + '/packages')).packages; toast('Pacote cancelado.'); render(); },
  'cpkg-pay': (el, id) => { const [pid, price] = id.split('|'); ui.pay = { method: 'pix', amount: price, given: '', pix: null, kind: 'avulso', clientPackageId: pid }; openModal('pay', null); },
  'quote-new': (el, id) => openModal('quote', id),
  'quote-list': async () => { ui.quotes = null; openModal('quotes'); try { ui.quotes = (await api('GET', '/api/app/quotes')).quotes; } catch (e) { ui.err = e.message; } render(); },
  'quote-copy': (el, id) => { const q = ui.quotes.find((x) => x.id === id), c = cli(q.clientId); copy(q.status === 'enviado' ? `Oi, ${c ? c.name.split(' ')[0] : ''}! Segue o orçamento da ${S.shop.name} (${brl(q.total)}). Dá para ver e aprovar por aqui: ${q.url}` : q.url, 'Copiado. Cole no WhatsApp do cliente.'); },
  'quote-cancel': async (el, id) => { await api('POST', '/api/app/quotes/' + id + '/cancel'); ui.quotes = (await api('GET', '/api/app/quotes')).quotes; render(); },
  'quote-pay': (el, id) => { const [qid, total] = id.split('|'); ui.pay = { method: 'pix', amount: total, given: '', pix: null, kind: 'avulso', quoteId: qid }; openModal('pay', null); },
  'pkg-edit': (el, id) => openModal('pkg', id || null),
  'pkg-toggle': async (el, id) => { const p = ui.pkgCatalog.find((x) => x.id === id); await api('PUT', '/api/app/packages/' + id, { active: !p.active }); loadPkgCatalog(); },
  'ap-arrive': async (el, id) => { const [aid, v] = id.split('|'); const r = await api('PATCH', '/api/app/appointments/' + aid, { arrived: v === '1' }); upsert(S.appts, r.appointment); reindex(); if (ui.pane === 'caixa') loadCash(); else render(); toast(v === '1' ? 'Chegada registrada.' : 'Chegada desfeita.'); },
  'cash-retry': () => { ui.cashErr = null; ui.cash = null; render(); loadCash(); },
  'pay-new': (el, id) => { ui.pay = null; openModal('pay', id || null); },
  'pay-method': (el, id) => { ui.pay.method = id; ui.pay.pix = null; render(); },
  'pay-kind': (el) => { const C = ui.cash, a = C.queue.find((x) => x.id === ui.modal.id); ui.pay.kind = el.checked ? 'sinal' : 'atendimento'; ui.pay.amount = el.checked ? a.deposit : a.balance; ui.pay.pix = null; render(); },
  'pay-pix': async (el, id) => { try { ui.pay.pix = (await api('POST', '/api/app/pix', { amount: Number(ui.pay.amount), appointmentId: id || null })).payload; ui.err = null; } catch (e) { ui.err = e.message; } render(); },
  'pay-void': (el, id) => openModal('void', id),
  'member-new': () => openModal('member'),
  'team-retry': () => { ui.teamErr = null; ui.team = null; render(); loadTeam(); },
  'member-reset': async (el, id) => { const r = await api('POST', '/api/app/team/' + id + '/reset-password'); toast('Nova senha provisória. Entregue à pessoa:', `Painel: ${location.origin}/app\nSenha provisória: ${r.tempPassword}`); loadTeam(); },
  'member-toggle': async (el, id) => { const u = ui.team.find((x) => x.id === id); await api('PATCH', '/api/app/team/' + id, { active: !u.active }); toast(u.active ? 'Acesso desativado. A pessoa saiu do painel na hora.' : 'Acesso reativado.'); loadTeam(); },
  'mg-mode': (el, id) => { ui.mg.mode = id || null; ui.mg.err = null; ui.mg.msg = null; ui.mg.date = null; ui.mg.slots = null; ui.mg.time = null; render(); },
  'mg-day': (el, id) => { ui.mg.date = id; mgLoadSlots(); },
  'mg-time': (el, id) => { const [t, s] = id.split('|'); ui.mg.time = +t; ui.mg.slotStaff = s; render(); },
  'mg-confirm': async () => { try { S.manage = await api('POST', `/api/public/appt/${encodeURIComponent(BOOT.token)}/confirm`); ui.mg.msg = 'Presença confirmada. Até lá!'; ui.mg.err = null; } catch (e) { ui.mg.err = e.message; } render(); },
  'mg-cancel': async () => { if (!armed('mg-cancel', '')) return; try { S.manage = await api('POST', `/api/public/appt/${encodeURIComponent(BOOT.token)}/cancel`); ui.mg.msg = 'Agendamento cancelado.'; ui.mg.err = null; } catch (e) { ui.mg.err = e.message; } render(); },
  'mg-move': async () => { const g = ui.mg; try { S.manage = await api('POST', `/api/public/appt/${encodeURIComponent(BOOT.token)}/reschedule`, { date: g.date, start: g.time, staffId: g.slotStaff }); ui.mg = { mode: null, msg: 'Remarcado. O novo horário já está valendo.' }; } catch (e) { g.err = e.message; if (e.status === 409) mgLoadSlots(); } render(); },
  ov: (el, id, e) => { if (e.target === el) closeModal(); },
  pane: (el, id) => { ui.navOpen = false; goPane(id); },
  'nav-toggle': () => { ui.navOpen = !ui.navOpen; render(); },
  'nav-close': () => { ui.navOpen = false; render(); },
  apane: (el, id) => { ui.navOpen = false; ui.apane = id; ui.confirm = null; ui.err = null; if (id === 'suporte') { ui.asupId = null; loadAdminSupport(); } if (id === 'indicacoes') loadAdminRefs(); if (id === 'config') loadTfa(); try { history.replaceState(null, '', '#' + id); } catch { /* sem histórico */ } render(); window.scrollTo(0, 0); },
  logout: async () => { if (!armed('logout', '')) return; try { await api('POST', '/api/auth/logout'); } catch { /* sai mesmo assim */ } ui.logged = false; S = MODE === 'admin' ? null : S; location.reload(); },
  'logout-all': async () => { if (!armed('logout-all', '')) return; try { await api('POST', '/api/auth/logout-all'); } catch { /* sai mesmo assim */ } ui.logged = false; location.reload(); },
  'new-appt': () => { if (!S.staff.length || !S.services.length) { toast('Cadastre pelo menos um serviço e um profissional antes.'); return; } ui.wlPrefill = null; openModal('appt'); },
  'new-block': () => openModal('block'),
  'ap-done': (el, id) => setStatus(id, 'concluido'),
  'ap-miss': (el, id) => setStatus(id, 'faltou'),
  'ap-undo': (el, id) => setStatus(id, 'confirmado'),
  'ap-cancel': (el, id) => { if (armed('ap-cancel', id)) return setStatus(id, 'cancelado'); },
  'ap-move': (el, id) => openModal('move', id),
  'block-del': async (el, id) => { await api('DELETE', '/api/app/blocks/' + id); S.blocks = S.blocks.filter((b) => b.id !== id); render(); },
  'ag-day': (el, id) => { ui.agDay = id; render(); },
  'ag-month': (el, id) => { const [y, m] = ui.agMonth.split('-').map(Number), d = new Date(y, m - 1 + +id, 1); ui.agMonth = ymd(d).slice(0, 7); ui.agDay = ui.agMonth === today().slice(0, 7) ? today() : ymd(d); render(); },
  'ag-staff': (el, id) => { ui.agStaff = id; render(); },
  'cli-f': (el, id) => { ui.cliF = id; render(); },
  'cli-go': (el, id) => { ui.cliF = id; goPane('clientes'); },
  'cli-msg': (el, id) => { const c = cli(id); copy(`Oi, ${c.name.split(' ')[0]}! Faz um tempo que você não passa na ${S.shop.name}. Tem horário livre essa semana, é só marcar pelo link: ${S.siteUrl}`, 'Convite copiado. Cole na conversa do WhatsApp.'); },
  'cli-remind': (el, id) => { const c = cli(id), cs = clientStats()[id]; copy(`Oi, ${c.name.split(' ')[0]}! Passando para lembrar do seu horário na ${S.shop.name} em ${fd(cs.next)}. Se precisar remarcar, é pelo link: ${S.siteUrl}`, 'Lembrete copiado. Cole na conversa do WhatsApp.'); },
  'cli-edit': (el, id) => openModal('cli', id),
  'cli-more': async () => { const page = (S.clientsPage || 1) + 1; const r = await api('GET', '/api/app/clients?page=' + page + '&limit=200'); r.clients.forEach((c) => clientFromServer(c)); S.clientsPage = r.page; S.clientsTotal = r.total; render(); },
  'cli-del': async (el, id) => { if (!armed('cli-del', id)) return; const r = await api('DELETE', '/api/app/clients/' + id); if (r.anonymized) { upsert(S.clients, r.client); toast('Cliente anonimizado: o histórico de agendamentos foi mantido, sem nome e telefone (LGPD).'); } else { S.clients = S.clients.filter((c) => c.id !== id); if (S.clientsTotal) S.clientsTotal--; } render(); },
  'rev-del': async (el, id) => { if (!armed('rev-del', id)) return; await api('DELETE', '/api/app/reviews/' + id); S.reviews = S.reviews.filter((x) => x.id !== id); render(); },
  'svc-edit': (el, id) => openModal('svc', id),
  'svc-reviewed': async () => { try { await api('POST', '/api/app/services/reviewed'); S.shop.starterServices = false; render(); toast('Pronto. Seus serviços estão revisados.'); } catch (e) { toast(e.message); } },
  'svc-suggest': async () => { const r = await api('POST', '/api/app/services/suggested'); S.services = r.services; toast('Serviços adicionados. Ajuste os preços se precisar.'); },
  'svc-toggle': async (el, id) => { const s = svc(id); const r = await api('PUT', '/api/app/services/' + id, { active: !s.active }); upsert(S.services, r.service); render(); },
  'svc-del': async (el, id) => { if (!armed('svc-del', id)) return; await api('DELETE', '/api/app/services/' + id); S.services = S.services.filter((s) => s.id !== id); render(); },
  'stf-edit': (el, id) => openModal('stf', id),
  'sf-own': (el) => { for (const x of ['sf-hours', 'sf-hours-note']) { const n = document.getElementById(x); if (n) n.classList.toggle('u-hide', !el.checked); } },
  'stf-del': async (el, id) => { if (!armed('stf-del', id)) return; await api('DELETE', '/api/app/staff/' + id); S.staff = S.staff.filter((s) => s.id !== id); render(); },
  fin: (el, id) => { ui.fin = id; render(); },
  // Onda 1: lembretes, lista de espera e relatórios
  'rem-rule': async (el, id) => {
    const r = await api('PUT', '/api/app/reminders/rules', { [id]: !ui.remRules[id] });
    ui.remRules = r.rules; render();
    toast(r.rules[id] ? 'Regra ligada. Os envios que faltam foram agendados.' : 'Regra desligada. Os envios pendentes dela foram apagados.');
  },
  'resend-verify': async () => { await api('POST', '/api/auth/resend-verification', { email: S.owner.email }); toast('Se o e-mail ainda não foi confirmado, um código novo foi enviado para o canal configurado.'); },
  'rem-resend': async (el, id) => { await api('POST', '/api/app/reminders/' + id + '/resend'); toast('Envio reagendado para agora.'); loadReminders(); },
  'req-resend': async (el, id) => { await api('POST', '/api/app/review-requests/' + id + '/resend'); toast('Pedido de avaliação reagendado para agora.'); loadReminders(); },
  // CORREÇÃO (06/12/2026, v1.2.9/D4): tentar de novo depois de uma falha de
  // carregamento, limpa o erro e recarrega o painel.
  'rem-retry': () => { ui.remErr = null; ui.remRules = null; render(); loadReminders(); },
  'wl-retry': () => { ui.wlErr = null; ui.wlList = null; render(); loadWaitlist(); },
  'rep-retry': () => { ui.repErr = null; ui.repData = null; render(); loadReport(); },
  'hist-retry': () => { S.histErr = null; S.histLoaded = false; render(); loadHistory(); },
  'wl-f': (el, id) => { ui.wlF = id; ui.wlList = null; ui.wlPage = 1; render(); loadWaitlist(); },
  // CORREÇÃO (06/12/2026, P2): paginação das listas da onda 1, o log, os
  // pedidos e a lista de espera vinham cortados em 100 sem avisar. O botão
  // busca a próxima página e soma à lista.
  'log-more': async () => { const r = await api('GET', '/api/app/reminders/log?page=' + (ui.remLogPage + 1)); ui.remLog = [...(ui.remLog || []), ...r.log]; ui.remLogPage = r.page; ui.remLogTotal = r.total; render(); },
  'req-more': async () => { const r = await api('GET', '/api/app/review-requests?page=' + (ui.remReqsPage + 1)); ui.remReqs = [...(ui.remReqs || []), ...r.requests]; ui.remReqsPage = r.page; ui.remReqsTotal = r.total; render(); },
  'wl-more': async () => { const r = await api('GET', '/api/app/waitlist?status=' + ui.wlF + '&page=' + (ui.wlPage + 1)); ui.wlList = [...(ui.wlList || []), ...r.waitlist]; ui.wlPage = r.page; ui.wlTotal = r.total; render(); },
  'wl-offer': async (el, id) => {
    // CORREÇÃO (06/12/2026, P1/M8): a oferta só é marcada quando a entrega
    // teve sucesso. Sem canal, o servidor devolve delivered: false e a
    // entrada continua 'aguardando': o dono copia a mensagem, envia à mão e
    // confirma no botão (manual: true), só aí a entrada vira 'oferecido'.
    const manual = !!ui.wlManual[id];
    const r = await api('POST', '/api/app/waitlist/' + id + '/offer', manual ? { manual: true } : {});
    const w = r.entry;
    const msg = `Oi, ${w.name.split(' ')[0]}! Liberou um horário na ${S.shop.name} para ${fdl(w.date)}${w.serviceName ? ' (' + w.serviceName + ')' : ''}. Quer ficar com ele? Responda aqui que eu já deixo marcado para você.`;
    if (r.delivered === true) { delete ui.wlManual[id]; toast('Vaga oferecida. O cliente recebeu o aviso no WhatsApp.'); }
    else if (r.delivered === 'manual') { delete ui.wlManual[id]; toast('Vaga marcada como oferecida (aviso enviado à mão).'); }
    else { ui.wlManual[id] = true; toast('O aviso automático não saiu (sem canal). Copie a mensagem, envie no WhatsApp e toque em "Confirmar envio manual".', msg); }
    loadWaitlist();
  },
  'wl-book': (el, id) => {
    const w = (ui.wlList || []).find((x) => x.id === id); if (!w) return;
    ui.wlPrefill = { id: w.id, clientId: w.clientId, date: w.date, serviceId: w.serviceId, staffId: w.staffId };
    ui.agDay = w.date; ui.agMonth = w.date.slice(0, 7); openModal('appt');
  },
  'wl-cancel': async (el, id) => { if (!armed('wl-cancel', id)) return; await api('PATCH', '/api/app/waitlist/' + id, { status: 'cancelado' }); loadWaitlist(); },
  'rep-period': (el, id) => { ui.repPeriod = id; ui.repData = null; render(); loadReport(); },
  'ret-msg': (el, id) => { const [cid, svcName] = id.split('|'); const x = (ui.repRet.list || []).find((y) => y.clientId === cid); if (!x) return; copy(`Oi, ${x.name.split(' ')[0]}! Já está na hora do seu ${svcName.toLowerCase()} aqui na ${S.shop.name}. Quer marcar? É só escolher o horário: ${S.siteUrl}`, 'Convite copiado. Cole no WhatsApp do cliente.'); },
  'rep-msg': (el, id) => { const c = cli(id); if (!c) return; copy(`Oi, ${c.name.split(' ')[0]}! Faz um tempo que você não passa na ${S.shop.name}. Tem horário livre essa semana, é só marcar pelo link: ${S.siteUrl}`, 'Convite copiado. Cole na conversa do WhatsApp.'); },
  'exp-new': () => openModal('exp'),
  'exp-del': async (el, id) => { if (!armed('exp-del', id)) return; await api('DELETE', '/api/app/expenses/' + id); S.expenses = S.expenses.filter((e) => e.id !== id); render(); },
  'copy-link': () => { if (!S.flags.linkCopied) { S.flags.linkCopied = true; api('POST', '/api/app/link-copied').catch(() => {}); } copy(S.siteUrl, 'Link copiado. Cole na bio e no status.'); },
  'export-data': async () => {
    const data = await api('GET', '/api/app/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${S.shop.slug}-dados-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Arquivo com seus dados baixado.');
  },
  'copy-csv': () => {
    const [a, b] = range(ui.fin), lines = ['data;tipo;descricao;profissional;valor'];
    apptsIn(a, b).filter((x) => x.status === 'concluido').sort((x, y) => x.date.localeCompare(y.date) || x.start - y.start)
      .forEach((x) => lines.push([x.date, 'entrada', svcNames(x), (stf(x.staffId) || {}).name || '', x.price.toFixed(2).replace('.', ',')].join(';')));
    S.expenses.filter((e) => e.date >= a && e.date <= b).forEach((e) => lines.push([e.date, 'saida', e.desc, '', '-' + e.amount.toFixed(2).replace('.', ',')].join(';')));
    copy(lines.join('\n'), 'Extrato copiado. Cole numa planilha.');
  },
  // admin
  'acc-f': (el, id) => { ui.accF = id; render(); },
  'aud-more': () => loadAudit(true),
  'aud-open': (el, id) => { ui.audOpen = ui.audOpen === id ? null : id; render(); },
  'aud-retry': () => { ui.audErr = null; ui.audList = null; render(); },
  'acc-new': () => openModal('acc'),
  'acc-status': async (el, val) => { const [id, status] = val.split('|'); const r = await api('PATCH', '/api/admin/accounts/' + id, { status }); upsert(S.accounts, r.account); toast(status === 'ativo' ? r.account.name + ' ativada.' : r.account.name + ' agora usa de cortesia e não entra no MRR.'); },
  'acc-cancel': async (el, id) => { if (!armed('acc-cancel', id)) return; const r = await api('PATCH', '/api/admin/accounts/' + id, { status: 'cancelado' }); upsert(S.accounts, r.account); render(); },
  'acc-del': async (el, id) => { if (!armed('acc-del', id)) return; await api('DELETE', '/api/admin/accounts/' + id); S.accounts = S.accounts.filter((a) => a.id !== id); toast('Conta e todos os dados dela foram apagados.'); },
  'plan-edit': (el, id) => openModal('plan', id),
  'plan-toggle': async (el, id) => { const r = await api('PUT', '/api/admin/plans/' + id, { active: !plan(id).active }); S.plans = r.plans; render(); },
  'plan-hl': async (el, id) => { const r = await api('PUT', '/api/admin/plans/' + id, { highlight: !plan(id).highlight }); S.plans = r.plans; render(); },
  'plan-del': async (el, id) => { if (!armed('plan-del', id)) return; await api('DELETE', '/api/admin/plans/' + id); S.plans = S.plans.filter((p) => p.id !== id); render(); },
};
const CONFIRM_ACTS = ['media-del', 'acc-2fa', 'key-del', 'wh-del', 'tv-off', 'dom-del', 'cpkg-cancel', 'mg-cancel', 'logout', 'logout-all', 'ap-cancel', 'svc-del', 'stf-del', 'exp-del', 'acc-cancel', 'acc-del', 'plan-del', 'cli-del', 'rev-del', 'wl-cancel'];

const FORM = {
  login: async (d) => {
    ui.err = null;
    let r;
    try { r = await api('POST', '/api/auth/login', { email: d.email, password: d.password }); }
    catch (e) { ui.err = e.message; return render(); }
    if (r.needTotp) { ui.totpTicket = r.ticket; ui.focus = 'tf-code'; return render(); }
    // CORREÇÃO (05/12/2026, P0/M5): senha provisória exige troca, o boot
    // volta 403 e a tela de troca aparece em vez do painel.
    ui.mustChange = !!r.mustChangePassword;
    await boot();
  },
  'verify-email': async (d) => {
    try {
      await api('POST', '/api/auth/verify-email', { email: S.owner.email, token: d.token });
      S.owner.emailVerified = true; ui.err = null; toast('E-mail confirmado.');
    } catch (e) { ui.err = 'VE:' + e.message; render(); }
  },
  'totp-login': async (d) => {
    try {
      const r = await api('POST', '/api/auth/2fa/login', { ticket: ui.totpTicket, code: d.code });
      ui.totpTicket = null; ui.err = null; ui.mustChange = !!r.mustChangePassword;
      if (r.recoveryLeft !== undefined) toast(`Você usou um código de recuperação. Restam ${r.recoveryLeft}.`);
      await boot();
    } catch (e) { ui.err = e.message; if (/acabou|Entre de novo/.test(e.message)) ui.totpTicket = null; render(); }
  },
  'tfa-setup': async (d) => { try { ui.tfa.setup = await api('POST', '/api/auth/2fa/setup', { password: d.password }); ui.tfa.err = null; } catch (e) { ui.tfa.err = e.message; } render(); },
  'tfa-enable': async (d) => { try { const r = await api('POST', '/api/auth/2fa/enable', { code: d.code }); ui.tfa.codes = r.recoveryCodes; ui.tfa.setup = null; ui.tfa.err = null; ui.tfa.status = { ...ui.tfa.status, enabled: true, recoveryLeft: 8 }; } catch (e) { ui.tfa.err = e.message; } render(); },
  'tfa-disable': async (d) => { try { await api('POST', '/api/auth/2fa/disable', { password: d.password, code: d.code }); toast('Verificação em duas etapas desligada.'); ui.tfa.err = null; loadTfa(); } catch (e) { ui.tfa.err = e.message; render(); } },
  'style-save': async (d) => {
    const body = { color: d.color, hero: d.hero, about: d.about, instagram: d.instagram, bookLabel: d.bookLabel, showPrices: !!d.showPrices, showTeam: !!d.showTeam, showReviews: !!d.showReviews, showMap: !!d.showMap };
    try { const r = await api('PUT', '/api/app/site-style', body); S.shop = r.shop; ui.err = null; toast('Aparência da página salva.'); } catch (e) { ui.err = 'STY:' + e.message; render(); }
  },
  'domain-save': async (d) => { try { ui.sx = await api('PUT', '/api/app/domain', { domain: d.domain }); ui.err = null; toast(ui.sx.domain.value ? 'Domínio salvo. Agora crie o registro no DNS e verifique.' : 'Domínio removido.'); } catch (e) { ui.err = 'DOM:' + e.message; render(); } },
  'key-new': async (d, f) => { try { const r = await api('POST', '/api/app/api-keys', { name: d.name, scope: d.scope }); ui.newKey = r.key; f.reset(); ui.err = null; loadIntg(); } catch (e) { ui.err = 'KEY:' + e.message; render(); } },
  'wh-new': async (d, f) => {
    const events = [...f.querySelectorAll('input[name^="ev_"]:checked')].map((x) => x.name.slice(3));
    try { const r = await api('POST', '/api/app/webhooks', { url: d.url, events: events.length ? events : ['*'] }); ui.newWhSecret = r.secret; f.reset(); ui.err = null; loadIntg(); } catch (e) { ui.err = 'WH:' + e.message; render(); }
  },
  'sup-new': async (d, f) => { try { const r = await api('POST', '/api/app/support', { subject: d.subject, body: d.body }); f.reset(); ui.supNew = false; toast('Chamado aberto. A resposta aparece aqui.'); await loadSupport(); await openTicket(r.ticket.id); } catch (e) { toast(e.message); } },
  'sup-msg': async (d, f) => { try { await api('POST', '/api/app/support/' + ui.supId, { body: d.body }); f.reset(); await openTicket(ui.supId); } catch (e) { toast(e.message); } },
  'asup-msg': async (d, f) => { try { await api('POST', '/api/admin/support/' + ui.asupId, { body: d.body, close: !!d.close }); f.reset(); toast('Resposta enviada.'); await loadAdminSupport(); await openAdminTicket(ui.asupId); } catch (e) { toast(e.message); } },
  'ref-reward': async (d) => { try { await api('PUT', '/api/admin/referrals', { reward: d.reward }); toast('Recompensa salva.'); loadAdminRefs(); } catch (e) { toast(e.message); } },
  signup: async (d) => {
    try { const ref = new URLSearchParams(location.search).get('ref') || undefined; await api('POST', '/api/auth/signup', { ...d, ref, acceptTerms: !!d.acceptTerms }); location.href = '/app'; }
    catch (e) { ui.err = e.message; render(); }
  },
  'bk-confirm': async (d) => {
    const b = ui.bk; b.name = d.name; b.phone = d.phone; b.err = null;
    if (d.name.trim().length < 2) { b.err = 'Digite seu nome.'; return render(); }
    if (d.phone.replace(/\D/g, '').length < 10) { b.err = 'Digite o WhatsApp com DDD, por exemplo (27) 99999-9999.'; return render(); }
    try {
      const answers = {}; for (const k of Object.keys(d)) if (k.startsWith('ans_')) answers[k.slice(4)] = d[k];
      b.answers = answers;
      // v1.3.3: origem da visita (links com ?utm_source=instagram&utm_campaign=...).
      const qp = new URLSearchParams(location.search);
      const r = await api('POST', `/api/public/${encodeURIComponent(BOOT.slug)}/book`, { serviceIds: b.serviceIds, staffId: b.staffId === 'any' ? 'any' : b.slotStaff, date: b.date, start: b.time, name: d.name, phone: d.phone, answers, utmSource: qp.get('utm_source') || qp.get('origem') || '', utmCampaign: qp.get('utm_campaign') || '' });
      b.done = r.appointment; render();
    } catch (e) { b.err = e.message; if (e.status === 409) { b.slotsKey = ''; } render(); }
  },
  // Onda 1: entrar na lista de espera quando o dia está sem horários livres.
  'wl-join': async (d) => {
    const b = ui.bk;
    b.wl = b.wl || { name: '', phone: '', err: null, done: null };
    b.wl.name = d.name; b.wl.phone = d.phone; b.wl.err = null;
    try {
      const r = await api('POST', `/api/public/${encodeURIComponent(BOOT.slug)}/waitlist`, { date: b.date, serviceIds: b.serviceIds, staffId: b.staffId === 'any' ? 'any' : b.slotStaff, name: d.name, phone: d.phone });
      b.wl.done = r.duplicate
        ? `Você já está na fila para ${fdl(b.date)}, é a ${r.entry.position}ª pessoa. Avisamos no WhatsApp quando liberar.`
        : `Você é a ${r.entry.position}ª pessoa na fila para ${fdl(b.date)}. Avisamos no WhatsApp quando liberar.`;
    } catch (e) { b.wl.err = e.message; }
    render();
  },
  // Onda 1: adicionar alguém à lista de espera manualmente, no painel.
  'wl-add': async (d, f) => {
    const r = await api('POST', '/api/app/waitlist', { date: d.date, serviceId: d.serviceId || null, staffId: d.staffId || null, name: d.name, phone: d.phone });
    ui.wlF = 'aguardando'; f.reset(); toast(r.duplicate ? 'Essa pessoa já estava na lista de espera para esse dia.' : 'Adicionado à lista de espera.'); loadWaitlist();
  },
  'appt-new': async (d) => {
    const ids = Object.keys(d).filter((k) => k.startsWith('svc_')).map((k) => k.slice(4));
    if (!ids.length) { ui.err = 'Marque pelo menos um serviço.'; return render(); }
    if (!d.clientId && (!d.name || d.name.trim().length < 2)) { ui.err = 'Escolha um cliente ou digite o nome do cliente novo.'; return render(); }
    const r = await api('POST', '/api/app/appointments', { clientId: d.clientId || null, name: d.name, phone: d.phone, staffId: d.staffId, date: d.date, start: mh(d.time), serviceIds: ids, walkin: !!d.walkin, overbook: !!d.overbook, waitlistId: ui.wlPrefill?.id || null, clientPackageId: d.clientPackageId || null });
    clientFromServer(r.client); S.appts.push(r.appointment); reindex();
    ui.agDay = r.appointment.date; ui.agMonth = r.appointment.date.slice(0, 7); ui.modal = null; ui.err = null;
    const wasWl = !!ui.wlPrefill; ui.wlPrefill = null;
    toast(wasWl ? 'Agendamento criado a partir da lista de espera.' : r.appointment.overbook ? 'Encaixe registrado (sobreposição).' : d.walkin ? 'Atendimento registrado.' : 'Agendamento salvo para ' + fd(r.appointment.date) + ' às ' + hm(r.appointment.start) + '.');
  },
  'appt-move': async (d) => {
    const r = await api('PATCH', '/api/app/appointments/' + ui.modal.id, { date: d.date, start: mh(d.time), staffId: d.staffId, overbook: !!d.overbook });
    upsert(S.appts, r.appointment); reindex(); ui.agDay = d.date; ui.agMonth = d.date.slice(0, 7); ui.modal = null; ui.err = null;
    toast('Remarcado para ' + fd(d.date) + ' às ' + d.time + '.');
  },
  'block-new': async (d) => {
    const h = hoursOf(d.date) || [0, 1440];
    const from = d.allday ? h[0] : mh(d.from), to = d.allday ? h[1] : mh(d.to);
    const r = await api('POST', '/api/app/blocks', { date: d.date, staffId: d.staffId || null, from, to, reason: d.reason });
    S.blocks.push(r.block); ui.agDay = d.date; ui.agMonth = d.date.slice(0, 7); ui.modal = null; ui.err = null;
    toast(r.clash ? `Bloqueado. Atenção: ${r.clash} cliente(s) já marcados nesse período, remarque-os.` : 'Horário bloqueado.');
  },
  'cli-save': async (d) => {
    const r = await api('PUT', '/api/app/clients/' + ui.modal.id, { name: d.name, phone: d.phone, tags: String(d.tags || '').split(',') });
    upsert(S.clients, r.client); ui.modal = null; toast('Cliente atualizado.');
  },
  'rev-new': async (d, f) => {
    const r = await api('POST', '/api/app/reviews', { name: d.name, stars: +d.stars, text: d.text });
    S.reviews.unshift(r.review); f.reset(); toast('Depoimento adicionado à página, identificado como cadastrado por você.');
  },
  'accept-terms': async (d) => {
    try { await api('POST', '/api/auth/accept-terms', { accept: !!d.accept }); ui.needTerms = false; ui.err = null; await boot(); }
    catch (e) { ui.err = 'TA:' + e.message; render(); }
  },
  'review-send': async (d) => {
    const f = ui.rv; f.stars = +d.stars; f.name = d.name; f.text = d.text; f.err = null;
    try { f.done = await api('POST', '/api/public/review/' + encodeURIComponent(BOOT.token), { stars: +d.stars, text: d.text, name: d.name }); }
    catch (e) { f.err = e.message; if (e.status === 409) S.review.answered = true; }
    render();
  },
  'svc-save': async (d) => {
    const body = { name: d.name, dur: +d.dur, price: +d.price, desc: d.desc, returnDays: d.returnDays === '' ? null : +d.returnDays };
    const r = ui.modal.id ? await api('PUT', '/api/app/services/' + ui.modal.id, body) : await api('POST', '/api/app/services', body);
    upsert(S.services, r.service); S.shop.starterServices = false; ui.modal = null; toast('Serviço salvo. Já aparece na sua página.');
  },
  'stf-save': async (d) => {
    let hours = null;
    if (d.ownHours) {
      hours = [0, 1, 2, 3, 4, 5, 6].map((i) => {
        if (!d['w' + i]) return null;
        const a = mh(d['a' + i]), z = mh(d['z' + i]);
        if (d['p' + i] && d['q' + i]) { const p = mh(d['p' + i]), q = mh(d['q' + i]); if (p > a && q > p && z > q) return [[a, p], [q, z]]; }
        return [[a, z]];
      });
    }
    const serviceIds = Object.keys(d).filter((k) => k.startsWith('ss_')).map((k) => k.slice(3));
    const body = { name: d.name, role: d.role, commission: +d.commission, active: !!d.active, hours, serviceIds };
    const r = ui.modal.id ? await api('PUT', '/api/app/staff/' + ui.modal.id, body) : await api('POST', '/api/app/staff', body);
    upsert(S.staff, r.staff); ui.modal = null;
    toast(!body.active && r.futureAppointments ? 'Profissional afastado. Atenção: ' + r.futureAppointments + ' agendamento(s) futuro(s) ficaram sem profissional. Remarque-os.' : 'Profissional salvo.');
  },
  'exp-new': async (d) => {
    const r = await api('POST', '/api/app/expenses', { desc: d.desc, amount: +d.amount, date: d.date, cat: d.cat, fixed: !!d.fixed });
    S.expenses.push(r.expense); ui.modal = null; toast('Despesa lançada.');
  },
  'site-save': async (d) => {
    try { const r = await api('PUT', '/api/app/shop', d); S.shop = r.shop; S.siteUrl = r.siteUrl; ui.err = null; toast('Dados salvos. A página já foi atualizada.'); }
    catch (e) { ui.err = 'SITE:' + e.message; render(); }
  },
  'pay-save': async (d) => {
    const P = ui.pay;
    const r = await api('POST', '/api/app/payments', { appointmentId: d.appointmentId || null, amount: Number(d.amount), method: P.method, kind: d.appointmentId ? P.kind : 'avulso', cashGiven: d.cashGiven || null, note: d.note || '', clientPackageId: P.clientPackageId || null, quoteId: P.quoteId || null });
    ui.modal = null; ui.pay = null; ui.err = null;
    toast(r.payment.change ? `Recebido. Troco: ${brl(r.payment.change)}.` : 'Recebimento registrado.');
    if (ui.pane === 'caixa') loadCash();
  },
  'cli-import': async (d) => {
    const lines = String(d.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rows = lines.map((l) => { const sep = l.includes(';') ? ';' : l.includes('\t') ? '\t' : ','; const p = l.split(sep).map((x) => x.trim().replace(/^"|"$/g, '')); return { name: p[0] || '', phone: p[1] || '', tags: p.slice(2).join('|') }; })
      .filter((r, i) => !(i === 0 && /^nome$/i.test(r.name)));
    ui.impText = d.csv;
    ui.impResult = await api('POST', '/api/app/clients/import', { rows });
    toast('Importação concluída.'); boot();
  },
  'cpkg-sell': async (d) => {
    const r = await api('POST', '/api/app/client-packages', { clientId: ui.modal.id, packageId: d.packageId });
    ui.cpkgs = [r.clientPackage, ...(ui.cpkgs || [])]; ui.err = null; toast('Pacote vendido. Use "Receber" para registrar o pagamento.');
  },
  'quote-save': async (d) => {
    const items = String(d.items || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split(';').map((x) => x.trim()); return { desc: p[0], qty: Number(p[1] || 1), price: Number(String(p[2] || '0').replace(',', '.')) }; });
    const r = await api('POST', '/api/app/quotes', { clientId: d.clientId, items, notes: d.notes, validDays: Number(d.validDays) });
    ui.modal = null; ui.err = null;
    const c = cli(d.clientId);
    toast('Orçamento criado. Mande o link para o cliente:', `Oi, ${c ? c.name.split(' ')[0] : ''}! Segue o orçamento da ${S.shop.name} (${brl(r.quote.total)}). Dá para ver e aprovar por aqui: ${r.quote.url}`);
  },
  'quote-refuse': async (d) => { try { S.quote = await api('POST', `/api/public/quote/${encodeURIComponent(BOOT.token)}/recusar`, { reason: d.reason }); ui.qv = { err: null, refuse: false }; } catch (e) { ui.qv.err = e.message; } render(); },
  'pkg-save': async (d) => {
    const body = { name: d.name, serviceId: d.serviceId, sessions: Number(d.sessions), price: Number(d.price), validDays: Number(d.validDays) };
    if (ui.modal.id) await api('PUT', '/api/app/packages/' + ui.modal.id, body); else await api('POST', '/api/app/packages', body);
    ui.modal = null; ui.err = null; toast('Pacote salvo.'); loadPkgCatalog();
  },
  'questions-save': async (d) => {
    const questions = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: d['qi' + i] || '', label: d['ql' + i] || '', type: d['qt' + i], options: String(d['qo' + i] || '').split(','), required: !!d['qr' + i] })).filter((q) => q.label.trim());
    const r = await api('PUT', '/api/app/questions', { questions }); S.shop = { ...S.shop, questions: r.questions }; toast('Perguntas salvas.');
  },
  'pay-void': async (d) => { await api('POST', '/api/app/payments/' + ui.modal.id + '/void', { reason: d.reason }); ui.modal = null; ui.err = null; toast('Recebimento estornado.'); loadCash(); },
  'member-new': async (d) => {
    const r = await api('POST', '/api/app/team', { name: d.name, email: d.email, role: d.role, staffId: d.role === 'profissional' ? d.staffId : null });
    ui.modal = null; ui.err = null; loadTeam();
    toast('Acesso criado. Entregue os dados à pessoa:', `Painel: ${location.origin}/app\nE-mail: ${r.member.email}\nSenha provisória: ${r.tempPassword}`);
  },
  'paycfg-save': async (d) => {
    try {
      const r = await api('PUT', '/api/app/payment-settings', { pixKeyType: d.pixKeyType, pixKey: d.pixKey, pixName: d.pixName, pixCity: d.pixCity, depositMode: d.depositMode, depositValue: d.depositValue === '' ? 0 : Number(d.depositValue), depositPolicy: d.depositPolicy });
      S.shop = { ...S.shop, payment: r.shop.payment, deposit: r.shop.deposit }; ui.err = null; toast('Recebimento salvo.');
    } catch (e) { ui.err = 'PC:' + e.message; render(); }
  },
  'wa-save': async (d) => {
    const P = d.provider;
    const body = { provider: P, evolution: { baseUrl: d.e_baseUrl, instance: d.e_instance, apiKey: d.e_apiKey }, zapi: { instanceId: d.z_instanceId, token: d.z_token, clientToken: d.z_clientToken },
      meta: { phoneNumberId: d.m_phoneNumberId, accessToken: d.m_accessToken, language: d.m_language || 'pt_BR', templates: Object.fromEntries(Object.keys(KIND_LABEL).map((k) => [k, d['mt_' + k] || ''])) },
      templates: Object.fromEntries(Object.keys(KIND_LABEL).map((k) => [k, d['t_' + k] || ''])) };
    try { ui.wa = await api('PUT', '/api/app/whatsapp', body); ui.waProv = ui.wa.provider; ui.err = null; ui.remWebhook = ui.wa.channel; toast('Canal do WhatsApp salvo.'); }
    catch (e) { ui.err = 'WA:' + e.message; render(); }
  },
  'conv-send': async (d, f) => {
    try { await api('POST', '/api/app/conversations/' + ui.convKey, { text: d.text }); f.reset(); await loadThread(ui.convKey); const m = document.getElementById('conv-msgs'); if (m) m.scrollTop = m.scrollHeight; }
    catch (e) { toast(e.message); }
  },
  'rules-save': async (d) => {
    try {
      const r = await api('PUT', '/api/app/schedule-settings', { timezone: d.timezone, slotStep: +d.slotStep, bufferMin: +d.bufferMin, minNoticeMin: +d.minNoticeMin, maxDays: +d.maxDays, cancelHours: +d.cancelHours });
      S.shop = { ...S.shop, rules: r.shop.rules }; ui.err = null; toast('Regras da agenda salvas.');
    } catch (e) { ui.err = 'RL:' + e.message; render(); }
  },
  'hours-save': async (d) => {
    const nh = [];
    for (let i = 0; i < 7; i++) nh[i] = d['o' + i] ? [mh(d['a' + i]), mh(d['z' + i])] : null;
    try { const r = await api('PUT', '/api/app/hours', { hours: nh }); S.shop.hours = r.hours; ui.err = null; toast('Horários salvos.'); }
    catch (e) { ui.err = 'H:' + e.message; render(); }
  },
  password: async (d, f) => {
    try {
      await api('PUT', '/api/auth/password', d); ui.err = null; f.reset(); toast('Senha trocada.');
      if (ui.mustChange) { ui.mustChange = false; await boot(); }
    }
    catch (e) { ui.err = 'PW:' + e.message; render(); }
  },
  'acc-new': async (d) => {
    const r = await api('POST', '/api/admin/accounts', d);
    S.accounts.unshift(r.account); ui.modal = null; ui.accF = 'todos';
    toast(`Conta criada. Envie os dados de acesso para o dono:`, `Painel: ${location.origin}/app\nE-mail: ${r.account.email}\nSenha provisória: ${r.tempPassword}`);
  },
  'plan-save': async (d) => {
    const body = { name: d.name, price: +d.price, units: +d.units, features: d.features.split('\n') };
    const r = ui.modal.id ? await api('PUT', '/api/admin/plans/' + ui.modal.id, body) : await api('POST', '/api/admin/plans', body);
    if (r.plans) S.plans = r.plans; else S.plans.push(r.plan);
    ui.modal = null; toast('Plano salvo.');
  },
  'cfg-save': async (d) => {
    try { const r = await api('PUT', '/api/admin/settings', { name: d.name, trialDays: +d.trialDays, maintenance: !!d.maintenance }); S.brand = r.brand; ui.err = null; toast('Configurações salvas.'); }
    catch (e) { ui.err = 'CFG:' + e.message; render(); }
  },
};

function handleErr(e) {
  if (e && e.status === 401 && (MODE === 'painel' || MODE === 'admin')) { ui.logged = false; ui.modal = null; ui.err = 'Sua sessão expirou. Entre de novo.'; render(); return; }
  if (ui.modal && ui.modal.type !== 'bk') { ui.err = e.message; render(); } else toast(e.message);
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, f = ACT[act]; if (!f) return;
  if (act === 'ov' && e.target !== el) return;
  if (!CONFIRM_ACTS.includes(act)) ui.confirm = null;
  Promise.resolve().then(() => f(el, el.dataset.id, e)).catch(handleErr);
});
document.addEventListener('submit', (e) => {
  const f = e.target; if (!f.dataset.form) return;
  e.preventDefault();
  if (ui.busy) return;
  const d = {}; for (const [k, v] of new FormData(f).entries()) d[k] = v;
  ui.busy = true; render();
  Promise.resolve().then(() => FORM[f.dataset.form](d, f)).catch(handleErr).finally(() => { ui.busy = false; render(); });
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.chg === 'na-cli') {
    const sel = document.getElementById('na-pkg'); if (!sel) return;
    sel.innerHTML = '<option value="">Sem pacote</option>';
    if (!el.value) return;
    api('GET', '/api/app/clients/' + el.value + '/packages').then((r) => { const ok = r.packages.filter((p) => p.status === 'ativo' && p.left > 0 && p.expiresOn >= today()); sel.innerHTML = '<option value="">Sem pacote</option>' + ok.map((p) => `<option value="${p.id}">${esc(p.name)} (${p.left} ${plu(p.left, 'livre', 'livres')})</option>`).join(''); }).catch(() => {});
    return;
  }
  if (el.dataset.chg === 'imp-file' && el.files && el.files[0]) { const fr = new FileReader(); fr.onload = () => { const ta = document.getElementById('imp-csv'); if (ta) ta.value = String(fr.result || ''); }; fr.readAsText(el.files[0]); return; }
  if (el.dataset.chg === 'media-file') { const f = el.files && el.files[0]; if (f) uploadMedia(f, el.dataset.kind, el.dataset.staff || undefined); return; }
  if (el.dataset.chg === 'wa-prov') { ui.waProv = el.value; render(); return; }
  if (el.dataset.chg === 'cash-date') { ui.cashDate = el.value || today(); ui.cash = null; render(); loadCash(); return; }
  if (el.dataset.chg === 'aud-tenant') { ui.audTenant = el.value; ui.audList = null; ui.audErr = null; render(); return; }
  if (el.dataset.chg === 'acc-plan') {
    api('PATCH', '/api/admin/accounts/' + el.dataset.id, { planId: el.value })
      .then((r) => { upsert(S.accounts, r.account); toast(r.account.name + ' mudou para o plano ' + plan(el.value).name + '.'); }).catch(handleErr);
  }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.live) { ui[el.dataset.live] = el.value; ui.focus = el.id; render(); }
  // Caixa: troco calculado enquanto digita (v1.3.2).
  if (el.dataset.livePay && ui.pay) { ui.pay[el.dataset.livePay] = el.value; if (el.dataset.livePay === 'amount') ui.pay.pix = null; ui.focus = el.id; render(); }
});
// Setas do teclado trocam a área na lista de recursos da página do produto.
document.addEventListener('keydown', (e) => {
  const b = e.target.closest && e.target.closest('.fx-tabs [data-act="home-feat"]'); if (!b) return;
  const k = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!k) return;
  e.preventDefault(); const ix = HOME_FEATS.findIndex((f) => f.id === b.dataset.id); const nx = HOME_FEATS[(ix + k + HOME_FEATS.length) % HOME_FEATS.length];
  ACT['home-feat'](b, nx.id);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.modal) closeModal(); else if (e.key === 'Escape' && ui.navOpen) { ui.navOpen = false; render(); } });
window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (MODE === 'painel' && ['inicio', 'agenda', 'caixa', 'clientes', 'conversas', 'lembretes', 'espera', 'relatorios', 'servicos', 'equipe', 'financeiro', 'site', 'integracoes', 'suporte'].includes(h)) { ui.pane = h; render(); if (ui.logged) loadPane(h); }
  if (MODE === 'admin' && ['geral', 'contas', 'planos', 'auditoria', 'config', 'suporte', 'indicacoes'].includes(h)) { ui.apane = h; if (h === 'auditoria') ui.audList = null; render(); }
});

/* ============ início ============ */
async function boot() {
  const h = location.hash.slice(1);
  if (MODE === 'painel' && ['inicio', 'agenda', 'caixa', 'clientes', 'conversas', 'lembretes', 'espera', 'relatorios', 'servicos', 'equipe', 'financeiro', 'site', 'integracoes', 'suporte'].includes(h)) ui.pane = h;
  if (MODE === 'admin' && ['geral', 'contas', 'planos', 'auditoria', 'config', 'suporte', 'indicacoes'].includes(h)) ui.apane = h;
  try {
    if (MODE === 'site') {
      S = await api('GET', '/api/public/' + encodeURIComponent(BOOT.slug));
      document.title = `${S.shop.name}, ${S.brand.name}`;
    } else if (MODE === 'painel' || MODE === 'admin') {
      try {
        S = await api('GET', MODE === 'painel' ? '/api/app/bootstrap' : '/api/admin/bootstrap');
        ui.logged = true; ui.err = null; reindex();
      } catch (e) {
        if (e.status !== 401 && e.status !== 403) throw e;
        ui.logged = false;
        ui.needTerms = e.status === 403 && e.code === 'terms';
        ui.tfaForce = e.status === 403 && e.code === 'totp_required';
        if (e.status === 403 && !ui.needTerms && !ui.tfaForce) ui.err = e.message;
        if (ui.tfaForce) loadTfa();
        if (!S) S = { brand: (await api('GET', '/api/platform')).brand };
      }
    } else if (MODE === 'tv') {
      S = { tv: await api('GET', '/api/public/tv/' + encodeURIComponent(BOOT.token)) };
      document.title = 'Chamada, ' + S.tv.shop.name;
      setInterval(refreshTv, 8000);
    } else if (MODE === 'home' || MODE === 'cadastro' || MODE === 'termos' || MODE === 'privacidade') {
      S = await api('GET', '/api/platform');
    } else if (MODE === 'orcamento') {
      const [p, qv] = await Promise.all([api('GET', '/api/platform'), api('GET', '/api/public/quote/' + encodeURIComponent(BOOT.token))]);
      S = { ...p, quote: qv };
    } else if (MODE === 'gerenciar') {
      const [p, mg] = await Promise.all([api('GET', '/api/platform'), api('GET', '/api/public/appt/' + encodeURIComponent(BOOT.token))]);
      S = { ...p, manage: mg };
    } else if (MODE === 'avaliar') {
      const [p, rv] = await Promise.all([api('GET', '/api/platform'), api('GET', '/api/public/review/' + encodeURIComponent(BOOT.token))]);
      S = { ...p, review: rv };
    }
  } catch (e) {
    ui.fatal = e.status === 404 ? { title: 'Não encontrado', text: e.message } : { title: 'Ops', text: e.message };
  }
  if (ui.logged && !canPane(ui.pane)) ui.pane = homePane();
  if (ui.logged) loadPane(ui.pane);
  if (ui.logged && MODE === 'painel' && isOwner() && ui.pane !== 'suporte') loadSupport();
  if (ui.logged && MODE === 'admin') api('GET', '/api/admin/support').then((r) => { if (!ui.asup || !ui.asup.tickets.length) { ui.asup = r; render(); } }).catch(() => {});
  ui.loading = false;
  render();
}
boot();
// Menu "Mais": fecha ao clicar fora e mantém só um aberto.
document.addEventListener('click', (e) => { if (!e.target.isConnected) return; const cur = e.target.closest && e.target.closest('details.more'); document.querySelectorAll('details.more[open]').forEach((d) => { if (d !== cur) d.open = false; }); });
setInterval(() => { if (MODE === 'painel' && ui.logged && ui.pane === 'conversas' && !(document.activeElement && document.activeElement.id === 'conv-text')) loadConversations(); }, 30000);
setInterval(() => { if (!ui.modal && !ui.busy && !(document.activeElement && document.activeElement.matches('input,textarea,select'))) render(); }, 60000);
