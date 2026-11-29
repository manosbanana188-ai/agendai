import { bad, notFound, conflict, forbidden, unauthorized, str, num, int, id, email as vEmail } from './http.js';
import { getBrand, setSetting } from './db.js';
import { randomPassword } from './auth.js';
import { today } from './util.js';
import { mapPlan, createTenant, refreshStatus, accountStage, deleteTenant } from './model.js';

const ACCOUNT_STATUSES = ['trial', 'ativo', 'vencido', 'cancelado', 'cortesia'];

export function registerAdmin(add, { db, siteUrl }) {
  const admin = (ctx) => {
    if (!ctx.user) throw unauthorized();
    if (ctx.user.role !== 'admin') throw forbidden('Essa conta não é de administrador.');
  };
  const ACCOUNT_SQL = `SELECT t.*, u.email,
      (SELECT COUNT(*) FROM services s WHERE s.tenant_id = t.id) service_count,
      (SELECT COUNT(*) FROM staff st WHERE st.tenant_id = t.id) staff_count,
      (SELECT COUNT(*) FROM appointments a WHERE a.tenant_id = t.id) appt_count
    FROM tenants t LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'`;
  const mapAccount = async (ctx, r, brand) => {
    await refreshStatus(db, r, brand);
    return {
      id: String(r.id), name: r.name, slug: r.slug, email: r.email || '', niche: r.niche, planId: r.plan_id ? String(r.plan_id) : null,
      status: r.status, createdAt: r.created_at, paidSince: r.paid_since, cancelledAt: r.cancelled_at, lastAccess: r.last_access,
      stage: accountStage(r), siteUrl: siteUrl(ctx, r.slug),
    };
  };
  const account = async (ctx, tid) => {
    const r = await db.get(ACCOUNT_SQL + ' WHERE t.id = ?', tid);
    if (!r) throw notFound('Essa conta não existe mais.');
    return mapAccount(ctx, r, await getBrand(db));
  };
  const planOrThrow = async (pid) => {
    const p = await db.get('SELECT * FROM plans WHERE id = ?', id(pid));
    if (!p) throw bad('Escolha um plano.');
    return p;
  };
  const allPlans = async () => (await db.all('SELECT * FROM plans ORDER BY price')).map(mapPlan);

  add('GET', '/api/admin/bootstrap', async (ctx) => {
    admin(ctx);
    const [brand, plans, rows] = await Promise.all([getBrand(db), allPlans(), db.all(ACCOUNT_SQL + ' ORDER BY t.created_at DESC')]);
    const accounts = [];
    for (const r of rows) accounts.push(await mapAccount(ctx, r, brand));
    return { admin: { email: ctx.user.email }, brand, plans, accounts };
  });

  // ---------- contas ----------
  add('POST', '/api/admin/accounts', async (ctx) => {
    admin(ctx);
    const b = ctx.body, p = await planOrThrow(b.planId), tempPassword = randomPassword();
    const { tenantId } = await createTenant(db, { name: str(b.name, 'o nome do negócio', { min: 2, max: 60 }), email: vEmail(b.email), password: tempPassword, planId: p.id });
    return { account: await account(ctx, tenantId), tempPassword };
  });
  add('PATCH', '/api/admin/accounts/:id', async (ctx) => {
    admin(ctx);
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', id(ctx.params.id));
    if (!t) throw notFound('Essa conta não existe mais.');
    const b = ctx.body;
    if (b.planId !== undefined) await db.run('UPDATE tenants SET plan_id = ? WHERE id = ?', (await planOrThrow(b.planId)).id, t.id);
    if (b.status !== undefined) {
      if (!ACCOUNT_STATUSES.includes(b.status)) throw bad('Situação inválida.');
      const T = today();
      if (b.status === 'ativo') await db.run("UPDATE tenants SET status = 'ativo', cancelled_at = NULL, paid_since = COALESCE(paid_since, ?) WHERE id = ?", T, t.id);
      else if (b.status === 'cancelado') await db.run("UPDATE tenants SET status = 'cancelado', cancelled_at = ? WHERE id = ?", T, t.id);
      else await db.run('UPDATE tenants SET status = ? WHERE id = ?', b.status, t.id);
    }
    return { account: await account(ctx, t.id) };
  });
  add('DELETE', '/api/admin/accounts/:id', async (ctx) => {
    admin(ctx);
    await deleteTenant(db, id(ctx.params.id));
    return { ok: true };
  });

  // ---------- planos ----------
  const planBody = (b) => ({
    name: str(b.name, 'o nome do plano', { max: 40 }), price: Math.round(num(b.price, 'preço', { min: 0, max: 100000 }) * 100) / 100,
    units: int(b.units, 'unidades', { min: 1, max: 100 }),
    features: (Array.isArray(b.features) ? b.features : []).map((f) => String(f).trim()).filter(Boolean).slice(0, 12).map((f) => f.slice(0, 80)),
  });
  add('POST', '/api/admin/plans', async (ctx) => {
    admin(ctx);
    const v = planBody(ctx.body);
    const r = await db.run('INSERT INTO plans (name, price, units, features, active, highlight) VALUES (?,?,?,?,1,0)', v.name, v.price, v.units, JSON.stringify(v.features));
    return { plan: mapPlan(await db.get('SELECT * FROM plans WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('PUT', '/api/admin/plans/:id', async (ctx) => {
    admin(ctx);
    const p = await planOrThrow(ctx.params.id), b = ctx.body;
    if ('active' in b && Object.keys(b).length === 1) await db.run('UPDATE plans SET active = ? WHERE id = ?', b.active ? 1 : 0, p.id);
    else if ('highlight' in b && Object.keys(b).length === 1) {
      await db.tx(async (q) => { await q.run('UPDATE plans SET highlight = 0'); if (b.highlight) await q.run('UPDATE plans SET highlight = 1 WHERE id = ?', p.id); });
    } else {
      const v = planBody(b);
      await db.run('UPDATE plans SET name = ?, price = ?, units = ?, features = ? WHERE id = ?', v.name, v.price, v.units, JSON.stringify(v.features), p.id);
    }
    return { plans: await allPlans() };
  });
  add('DELETE', '/api/admin/plans/:id', async (ctx) => {
    admin(ctx);
    const p = await planOrThrow(ctx.params.id);
    if (await db.get("SELECT id FROM tenants WHERE plan_id = ? AND status != 'cancelado' LIMIT 1", p.id)) throw conflict('Há contas nesse plano. Mude as contas de plano ou desative o plano.');
    await db.tx(async (q) => { await q.run('UPDATE tenants SET plan_id = NULL WHERE plan_id = ?', p.id); await q.run('DELETE FROM plans WHERE id = ?', p.id); });
    return { ok: true };
  });

  // ---------- configurações ----------
  add('PUT', '/api/admin/settings', async (ctx) => {
    admin(ctx);
    const b = ctx.body;
    const brand = {
      ...(await getBrand(db)),
      name: str(b.name, 'o nome da marca', { min: 2, max: 30 }),
      trialDays: int(b.trialDays, 'dias de teste', { min: 0, max: 60 }),
      maintenance: !!b.maintenance,
    };
    await setSetting(db, 'brand', brand);
    return { brand };
  });
}
