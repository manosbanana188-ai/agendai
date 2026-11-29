import { pd, today, nowMin, hm } from './util.js';

// Regras de agenda que valem tanto para o site quanto para o painel.
// Todas recebem `q` (o banco ou uma transação aberta), para conferir e gravar no mesmo passo.
const apptsOn = (q, tid, date) => q.all("SELECT id, staff_id, start, dur FROM appointments WHERE tenant_id = ? AND date = ? AND status != 'cancelado'", tid, date);
const blocksOn = (q, tid, date) => q.all('SELECT staff_id, from_min, to_min FROM blocks WHERE tenant_id = ? AND date = ?', tid, date);

export const hoursOf = (tenant, date) => JSON.parse(tenant.hours)[pd(date).getDay()] || null;

function isBusy(appts, blocks, staffId, start, dur, ignoreId = 0) {
  return appts.some((a) => a.id !== ignoreId && a.staff_id === staffId && a.start < start + dur && start < a.start + a.dur)
    || blocks.some((b) => (b.staff_id == null || b.staff_id === staffId) && b.from_min < start + dur && start < b.to_min);
}

// Horários livres em passos de 15 min. staffId = 'any' escolhe o profissional menos ocupado.
export async function slots(q, tenant, date, dur, staffId) {
  const h = hoursOf(tenant, date), T = today();
  if (!h || date < T) return [];
  const [appts, blocks, staffRows] = await Promise.all([
    apptsOn(q, tenant.id, date), blocksOn(q, tenant.id, date),
    staffId === 'any' ? q.all('SELECT id FROM staff WHERE tenant_id = ? AND active = 1', tenant.id) : Promise.resolve([{ id: staffId }]),
  ]);
  const load = (s) => appts.filter((a) => a.staff_id === s).length;
  const ordered = staffRows.map((r) => r.id).sort((a, b) => load(a) - load(b));
  const res = [];
  for (let t = h[0]; t + dur <= h[1]; t += 15) {
    if (date === T && t < nowMin() + 10) continue;
    const free = ordered.find((s) => !isBusy(appts, blocks, s, t, dur));
    if (free) res.push({ t, staffId: String(free) });
  }
  return res;
}

// Retorna a mensagem de erro, ou null se o horário pode ser usado.
export async function check(q, tenant, date, start, dur, staffId, ignoreId = 0, staffName = 'O profissional') {
  const h = hoursOf(tenant, date);
  if (!h) return 'A barbearia não abre nesse dia. Escolha outra data ou ajuste os horários em Meu site.';
  if (start < h[0] || start + dur > h[1]) return `Fora do horário de funcionamento (${hm(h[0])} às ${hm(h[1])}).`;
  const [appts, blocks] = await Promise.all([apptsOn(q, tenant.id, date), blocksOn(q, tenant.id, date)]);
  if (isBusy(appts, blocks, staffId, start, dur, ignoreId)) return `${staffName} já está ocupado nesse horário. Escolha outro horário ou profissional.`;
  return null;
}
