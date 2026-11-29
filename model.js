import { hashPassword } from './auth.js';
import { DEFAULT_HOURS, today, diffD, digits, slugify, RESERVED_SLUGS } from './util.js';
import { conflict } from './http.js';

// ---------- conversão linha do banco → objeto da API (ids como texto) ----------
const S = (v) => (v == null ? null : String(v));
export const mapService = (r) => ({ id: S(r.id), name: r.name, dur: r.dur, price: r.price, desc: r.descr, active: !!r.active });
export const mapStaff = (r) => ({ id: S(r.id), name: r.name, role: r.role, commission: r.commission, active: !!r.active });
export const mapClient = (r) => ({ id: S(r.id), name: r.name, phone: r.phone, since: r.since });
export const mapAppt = (r) => ({
  id: S(r.id), date: r.date, start: r.start, dur: r.dur, staffId: S(r.staff_id), clientId: S(r.client_id),
  serviceIds: JSON.parse(r.service_ids).map(String), price: r.price, status: r.status, source: r.source,
});
export const mapBlock = (r) => ({ id: S(r.id), date: r.date, staffId: S(r.staff_id), from: r.from_min, to: r.to_min, reason: r.reason });
export const mapExpense = (r) => ({ id: S(r.id), date: r.date, desc: r.descr, amount: r.amount, cat: r.cat, fixed: !!r.fixed });
export const mapReview = (r) => ({ name: r.name, date: r.date, stars: r.stars, text: r.text });
export const mapPlan = (r) => ({ id: S(r.id), name: r.name, price: r.price, units: r.units, features: JSON.parse(r.features), active: !!r.active, highlight: !!r.highlight });
export const mapShop = (t) => ({ name: t.name, slug: t.slug, tagline: t.tagline, address: t.address, city: t.city, phone: t.phone, hours: JSON.parse(t.hours) });

// Apaga uma barbearia e tudo que é dela, na ordem que respeita as chaves estrangeiras.
export const TENANT_TABLES = ['appointments', 'blocks', 'clients', 'expenses', 'reviews', 'services', 'staff', 'users'];
export async function deleteTenant(db, tid) {
  await db.tx(async (t) => {
    for (const tbl of TENANT_TABLES) await t.run(`DELETE FROM ${tbl} WHERE tenant_id = ?`, tid);
    await t.run('DELETE FROM tenants WHERE id = ?', tid);
  });
}

// ---------- inquilinos (cada barbearia é um inquilino) ----------
export async function uniqueSlug(db, base, ignoreTenantId = 0) {
  let s = slugify(base) || 'barbearia';
  if (RESERVED_SLUGS.has(s)) s += '-1';
  let candidate = s, i = 2;
  while (await db.get('SELECT id FROM tenants WHERE slug = ? AND id != ?', candidate, ignoreTenantId)) candidate = `${s}-${i++}`;
  return candidate;
}

export async function createTenant(db, { name, slug, email, password, ownerName = '', planId, status = 'trial', createdAt = today(), niche = 'barbearia' }) {
  if (await db.get('SELECT id FROM users WHERE email = ?', email)) throw conflict('Já existe uma conta com esse e-mail. Entre com ele ou use outro.');
  const finalSlug = await uniqueSlug(db, slug || name);
  const plan = planId || (await db.get('SELECT id FROM plans WHERE active = 1 ORDER BY highlight DESC, price ASC LIMIT 1'))?.id || null;
  const passHash = hashPassword(password);
  return db.tx(async (t) => {
    const r = await t.run(`INSERT INTO tenants (slug, name, niche, plan_id, status, created_at, last_access, hours) VALUES (?,?,?,?,?,?,?,?)`,
      finalSlug, name, niche, plan, status, createdAt, createdAt, JSON.stringify(DEFAULT_HOURS));
    const tenantId = Number(r.lastInsertRowid);
    await t.run('INSERT INTO users (tenant_id, name, email, pass_hash, role, created_at) VALUES (?,?,?,?,?,?)', tenantId, ownerName, email, passHash, 'owner', createdAt);
    return { tenantId, slug: finalSlug };
  });
}

// Teste grátis vencido vira "vencido" na primeira vez que alguém olha.
export async function refreshStatus(db, t, brand) {
  if (t.status === 'trial' && diffD(today(), t.created_at) >= brand.trialDays) {
    await db.run("UPDATE tenants SET status = 'vencido' WHERE id = ?", t.id);
    t.status = 'vencido';
  }
  return t;
}
export const canBook = (t) => ['trial', 'ativo', 'cortesia'].includes(t.status);
export const trialLeft = (t, brand) => (t.status === 'trial' ? Math.max(0, brand.trialDays - diffD(today(), t.created_at)) : null);

export async function findOrCreateClient(db, tenantId, name, phone) {
  const d = digits(phone);
  if (d) {
    const c = await db.get('SELECT * FROM clients WHERE tenant_id = ? AND phone_digits = ?', tenantId, d);
    if (c) return c;
  }
  const r = await db.run('INSERT INTO clients (tenant_id, name, phone, phone_digits, since) VALUES (?,?,?,?,?)', tenantId, name, phone || '', d, today());
  return { id: Number(r.lastInsertRowid), tenant_id: tenantId, name, phone: phone || '', phone_digits: d, since: today() };
}

// Etapa de ativação de cada conta, para o funil do admin.
export function accountStage(row) {
  const hours = JSON.parse(row.hours || '[]');
  if (row.paid_since) return 5;
  if (row.appt_count > 0) return 4;
  if (row.service_count > 0 && row.staff_count > 0 && hours.some(Boolean)) return 3;
  if (row.service_count > 0 && row.staff_count > 0) return 2;
  if (row.service_count > 0) return 1;
  return 0;
}
