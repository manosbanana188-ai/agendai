import { pd, today, nowMin, hm, addD } from './util.js';

// Regras de agenda que valem tanto para o site quanto para o painel.
// Todas recebem `q` (o banco ou uma transação aberta), para conferir e gravar no mesmo passo.
//
// v1.3.1 (lote 1):
//  - Fuso por estabelecimento (tenant.timezone) em todo "hoje" e "agora".
//  - Expediente por profissional (staff.hours): 7 posições (domingo = 0),
//    cada uma null (folga) ou uma lista de intervalos [[início, fim], ...] em
//    minutos, para ter pausa de almoço. staff.hours NULL = segue o horário
//    do estabelecimento. O horário do estabelecimento sempre limita: o
//    profissional não atende com a casa fechada.
//  - Serviços por profissional (staff_services). Sem nenhuma linha, faz todos.
//  - Regras configuráveis: passo dos horários (slot_step), folga entre
//    atendimentos (buffer_min), antecedência mínima (min_notice_min) e
//    horizonte (max_days).
const apptsOn = (q, tid, date) => q.all("SELECT id, staff_id, start, dur FROM appointments WHERE tenant_id = ? AND date = ? AND status != 'cancelado'", tid, date);
const blocksOn = (q, tid, date) => q.all('SELECT staff_id, from_min, to_min FROM blocks WHERE tenant_id = ? AND date = ?', tid, date);

export const hoursOf = (tenant, date) => JSON.parse(tenant.hours)[pd(date).getDay()] || null;
export const rulesOf = (t) => ({
  timezone: t.timezone || 'America/Sao_Paulo', slotStep: Number(t.slot_step) || 15, bufferMin: Number(t.buffer_min) || 0,
  minNoticeMin: t.min_notice_min == null ? 10 : Number(t.min_notice_min), maxDays: Number(t.max_days) || 60, cancelHours: t.cancel_hours == null ? 2 : Number(t.cancel_hours),
});

// Valida e normaliza o expediente de um profissional (ou null = segue a casa).
export function normalizeStaffHours(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.length !== 7) throw new Error('Expediente inválido: informe os 7 dias da semana.');
  return raw.map((day) => {
    if (day == null || (Array.isArray(day) && !day.length)) return null;
    if (!Array.isArray(day) || day.length > 4) throw new Error('Expediente inválido.');
    const iv = day.map((p) => {
      const a = Number(p?.[0]), z = Number(p?.[1]);
      if (!Number.isInteger(a) || !Number.isInteger(z) || a < 0 || z > 1440 || z <= a) throw new Error('Cada intervalo do expediente precisa terminar depois de começar.');
      return [a, z];
    }).sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < iv.length; i++) if (iv[i][0] < iv[i - 1][1]) throw new Error('Os intervalos do expediente não podem se sobrepor.');
    return iv;
  });
}

// Intervalos em que o profissional atende na data (dentro do horário da casa).
export function workIntervals(tenant, staff, date) {
  const shop = hoursOf(tenant, date);
  if (!shop) return [];
  if (!staff || staff.hours == null) return [shop];
  let own;
  try { own = JSON.parse(staff.hours)[pd(date).getDay()]; } catch { own = null; }
  if (!own) return [];
  return own.map(([a, z]) => [Math.max(a, shop[0]), Math.min(z, shop[1])]).filter(([a, z]) => z > a);
}
const fitsWork = (iv, start, dur) => iv.some(([a, z]) => start >= a && start + dur <= z);

function isBusy(appts, blocks, staffId, start, dur, ignoreId = 0, buffer = 0) {
  return appts.some((a) => a.id !== ignoreId && a.staff_id === staffId && a.start < start + dur + buffer && start < a.start + a.dur + buffer)
    || blocks.some((b) => (b.staff_id == null || b.staff_id === staffId) && b.from_min < start + dur && start < b.to_min);
}

// Profissionais (ativos) que fazem TODOS os serviços pedidos.
export async function staffForServices(q, tenantId, serviceIds = [], onlyStaffId = null) {
  const rows = onlyStaffId
    ? await q.all('SELECT * FROM staff WHERE tenant_id = ? AND id = ? AND active = 1', tenantId, onlyStaffId)
    : await q.all('SELECT * FROM staff WHERE tenant_id = ? AND active = 1 ORDER BY id', tenantId);
  if (!rows.length || !serviceIds.length) return rows;
  const links = await q.all('SELECT staff_id, service_id FROM staff_services WHERE tenant_id = ?', tenantId);
  const by = new Map();
  for (const l of links) { if (!by.has(l.staff_id)) by.set(l.staff_id, new Set()); by.get(l.staff_id).add(Number(l.service_id)); }
  return rows.filter((s) => !by.has(s.id) || serviceIds.every((id) => by.get(s.id).has(Number(id))));
}

// Horários livres. staffId = 'any' escolhe o profissional menos ocupado.
export async function slots(q, tenant, date, dur, staffId, serviceIds = []) {
  const R = rulesOf(tenant), T = today(R.timezone);
  if (!hoursOf(tenant, date) || date < T || date > addD(T, R.maxDays)) return [];
  const staffRows = await staffForServices(q, tenant.id, serviceIds, staffId === 'any' ? null : staffId);
  if (!staffRows.length) return [];
  const [appts, blocks] = await Promise.all([apptsOn(q, tenant.id, date), blocksOn(q, tenant.id, date)]);
  const load = (s) => appts.filter((a) => a.staff_id === s).length;
  const ordered = staffRows.map((s) => ({ s, iv: workIntervals(tenant, s, date) })).filter((x) => x.iv.length).sort((a, b) => load(a.s.id) - load(b.s.id));
  if (!ordered.length) return [];
  const first = Math.min(...ordered.flatMap((x) => x.iv.map((i) => i[0]))), last = Math.max(...ordered.flatMap((x) => x.iv.map((i) => i[1])));
  const minStart = date === T ? nowMin(R.timezone) + R.minNoticeMin : -1;
  const res = [];
  for (let t = first; t + dur <= last; t += R.slotStep) {
    if (t < minStart) continue;
    const free = ordered.find((x) => fitsWork(x.iv, t, dur) && !isBusy(appts, blocks, x.s.id, t, dur, 0, R.bufferMin));
    if (free) res.push({ t, staffId: String(free.s.id) });
  }
  return res;
}

// Retorna a mensagem de erro, ou null se o horário pode ser usado.
// opts.skipHours: só verifica sobreposição/bloqueio, sem expediente. Usado
// pelo walk-in: ele registra algo que já aconteceu.
// opts.skipBusy: pula só a sobreposição/bloqueio (o expediente vale). Usado
// pelo encaixe explícito do painel (overbook). Nunca usado pelo site.
// opts.serviceIds: confere se o profissional faz esses serviços.
export async function check(q, tenant, date, start, dur, staffId, ignoreId = 0, staffName = 'O profissional', opts = {}) {
  const R = rulesOf(tenant);
  const shop = hoursOf(tenant, date);
  const staff = await q.get('SELECT * FROM staff WHERE tenant_id = ? AND id = ?', tenant.id, staffId);
  if (opts.serviceIds && opts.serviceIds.length && !(await staffForServices(q, tenant.id, opts.serviceIds, staffId)).length) {
    return `${staffName} não faz ${opts.serviceIds.length > 1 ? 'todos esses serviços' : 'esse serviço'}. Escolha outro profissional ou ajuste em Equipe.`;
  }
  if (!opts.skipHours) {
    if (!shop) return 'O estabelecimento não abre nesse dia. Escolha outra data ou ajuste os horários em Minha página.';
    if (start < shop[0] || start + dur > shop[1]) return `Fora do horário de funcionamento (${hm(shop[0])} às ${hm(shop[1])}).`;
    const iv = workIntervals(tenant, staff, date);
    if (!fitsWork(iv, start, dur)) {
      return iv.length ? `Fora do expediente de ${staffName} nesse dia (${iv.map(([a, z]) => hm(a) + ' às ' + hm(z)).join(', ')}).` : `${staffName} não atende nesse dia.`;
    }
  }
  if (opts.skipBusy) return null;
  const [appts, blocks] = await Promise.all([apptsOn(q, tenant.id, date), blocksOn(q, tenant.id, date)]);
  if (isBusy(appts, blocks, staffId, start, dur, ignoreId, R.bufferMin)) return `${staffName} já está ocupado nesse horário. Escolha outro horário ou profissional.`;
  return null;
}
