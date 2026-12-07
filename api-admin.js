import { nicheOf } from './model.js';
import { HttpError } from './http.js';
import { bad, notFound, conflict, forbidden, unauthorized, str, num, int, id, email as vEmail } from './http.js';
import { getBrand, setSetting } from './db.js';
import { randomPassword, hashPassword } from './auth.js';
import { today, toCents } from './util.js';
import { mapPlan, createTenant, refreshStatus, accountStage, deleteTenant } from './model.js';
import { audit, mapAudit } from './audit.js';
import { addD } from './util.js';

// v1.3.0/P0-6: carência antes de apagar uma conta com dados. Conta vazia
// (sem clientes nem agendamentos, ex.: cadastro de teste) pode ser apagada
// na hora. Conta com dados precisa estar cancelada há DELETE_GRACE_DAYS
// dias: nesse tempo o dono ainda pode pedir a reativação ou exportar tudo.
export const DELETE_GRACE_DAYS = Math.max(0, Number(process.env.DELETE_GRACE_DAYS ?? 30));
export function deletableAt(r) {
  if (!r.client_count && !r.appt_count) return 'agora';
  if (r.status !== 'cancelado' || !r.cancelled_at) return null;
  return addD(r.cancelled_at, DELETE_GRACE_DAYS);
}

const ACCOUNT_STATUSES = ['trial', 'ativo', 'vencido', 'cancelado', 'cortesia'];

export function registerAdmin(add, { db, siteUrl }) {
  const admin = (ctx) => {
    if (!ctx.user) throw unauthorized();
    if (ctx.user.role !== 'admin') throw forbidden('Essa conta não é de administrador.');
    // CORREÇÃO (05/12/2026, P0/M5): senha provisória só serve para trocar a
    // senha, o admin fica bloqueado até lá (mesma regra do dono).
    if (ctx.user.must_change) throw forbidden('Sua senha é provisória. Troque a senha para continuar.');
    // v1.3.5 (lote 5): com ADMIN_REQUIRE_2FA=1, o admin só usa o painel
    // depois de ligar a verificação em duas etapas.
    if (process.env.ADMIN_REQUIRE_2FA === '1' && !ctx.user.totp_enabled_at) throw new HttpError(403, 'Ligue a verificação em duas etapas para usar o admin.', 'totp_required');
  };
  const ACCOUNT_SQL = `SELECT t.*, u.email, u.totp_enabled_at owner_totp,
      (SELECT COUNT(*) FROM services s WHERE s.tenant_id = t.id) service_count,
      (SELECT COUNT(*) FROM staff st WHERE st.tenant_id = t.id) staff_count,
      (SELECT COUNT(*) FROM appointments a WHERE a.tenant_id = t.id) appt_count,
      (SELECT COUNT(*) FROM clients c WHERE c.tenant_id = t.id) client_count
    FROM tenants t LEFT JOIN users u ON u.tenant_id = t.id AND u.role = 'owner'`;
  const mapAccount = async (ctx, r, brand) => {
    await refreshStatus(db, r, brand);
    return {
      id: String(r.id), name: r.name, slug: r.slug, email: r.email || '', totp: !!r.owner_totp, niche: r.niche, planId: r.plan_id ? String(r.plan_id) : null,
      status: r.status, createdAt: r.created_at, paidSince: r.paid_since, cancelledAt: r.cancelled_at, lastAccess: r.last_access,
      stage: accountStage(r), siteUrl: siteUrl(ctx, r.slug), deletableAt: deletableAt(r),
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
    const { tenantId } = await createTenant(db, { name: str(b.name, 'o nome do negócio', { min: 2, max: 60 }), email: vEmail(b.email), password: tempPassword, planId: p.id, niche: nicheOf(b.niche), starter: true });
    // CORREÇÃO (04/12/2026, C4): senha provisória exige troca no primeiro login.
    await db.run('UPDATE users SET must_change = 1 WHERE tenant_id = ?', tenantId);
    await audit(db, ctx, 'admin.conta.criar', { tenantId, meta: { plano: String(p.id) } });
    return { account: await account(ctx, tenantId), tempPassword };
  });
  // CORREÇÃO (04/12/2026, C4): recuperação de senha pelo admin. Caminho
  // operacional enquanto não há envio de e-mail: o dono esqueceu a senha, o
  // admin gera uma provisória, entrega por um canal seguro e o dono é obrigado
  // a trocá-la no primeiro login (must_change=1). A senha antiga deixa de
  // valer na hora, porque a troca muda o passwordVersion e derruba as sessões.
  add('POST', '/api/admin/accounts/:id/reset-password', async (ctx) => {
    admin(ctx);
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', id(ctx.params.id));
    if (!t) throw notFound('Essa conta não existe mais.');
    const u = await db.get("SELECT * FROM users WHERE tenant_id = ? AND role = 'owner'", t.id);
    if (!u) throw notFound('Essa conta não tem dono.');
    const tempPassword = randomPassword();
    await db.run('UPDATE users SET pass_hash = ?, must_change = 1 WHERE id = ?', hashPassword(tempPassword), u.id);
    await db.run('DELETE FROM password_resets WHERE email = ?', u.email);
    // CORREÇÃO (05/12/2026, P0/H6): a senha antiga deixa de valer na hora,
    // derruba as sessões ativas junto com a troca.
    await db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
    await audit(db, ctx, 'admin.conta.senha_provisoria', { tenantId: t.id, target: 'users:' + u.id });
    return { tempPassword };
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
    if (b.planId !== undefined || b.status !== undefined) {
      await audit(db, ctx, 'admin.conta.alterar', { tenantId: t.id, meta: { plano: b.planId !== undefined ? [String(t.plan_id), String(b.planId)] : undefined, situacao: b.status !== undefined ? [t.status, b.status] : undefined } });
    }
    return { account: await account(ctx, t.id) };
  });
  add('DELETE', '/api/admin/accounts/:id', async (ctx) => {
    admin(ctx);
    const r = await db.get(ACCOUNT_SQL + ' WHERE t.id = ?', id(ctx.params.id));
    if (!r) throw notFound('Essa conta não existe mais.');
    const when = deletableAt(r);
    if (!when) throw conflict(`Essa conta tem clientes ou agendamentos. Cancele a conta primeiro: os dados só podem ser apagados ${DELETE_GRACE_DAYS} dias depois do cancelamento, para o dono poder exportar tudo ou voltar.`);
    if (when !== 'agora' && when > today()) {
      const [y, m, d] = when.split('-');
      throw conflict(`A conta foi cancelada em ${r.cancelled_at.split('-').reverse().join('/')}. Os dados só podem ser apagados a partir de ${d}/${m}/${y}.`);
    }
    await deleteTenant(db, r.id);
    await audit(db, ctx, 'admin.conta.apagar', { tenantId: r.id, meta: { slug: r.slug, clientes: r.client_count, agendamentos: r.appt_count } });
    return { ok: true };
  });

  // ---------- registro de auditoria (v1.3.0/P0-6) ----------
  // Só leitura, paginado (100 por vez), filtrável por conta. A tabela não
  // aceita UPDATE nem DELETE (gatilhos no banco).
  add('GET', '/api/admin/audit', async (ctx) => {
    admin(ctx);
    const page = Math.max(1, parseInt(ctx.query.get('page') || '1', 10) || 1), limit = 100;
    const tq = ctx.query.get('tenantId');
    const where = tq ? 'WHERE tenant_id = ?' : '', args = tq ? [id(tq)] : [];
    const total = (await db.get(`SELECT COUNT(*) n FROM audit_log ${where}`, ...args)).n;
    const rows = await db.all(`SELECT * FROM audit_log ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
    return { entries: rows.map(mapAudit), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
  });

  // ---------- planos ----------
  const planBody = (b) => ({
    name: str(b.name, 'o nome do plano', { max: 40 }), price: toCents(num(b.price, 'preço', { min: 0, max: 100000 })),
    units: int(b.units, 'unidades', { min: 1, max: 100 }),
    features: (Array.isArray(b.features) ? b.features : []).map((f) => String(f).trim()).filter(Boolean).slice(0, 12).map((f) => f.slice(0, 80)),
  });
  add('POST', '/api/admin/plans', async (ctx) => {
    admin(ctx);
    const v = planBody(ctx.body);
    const r = await db.run('INSERT INTO plans (name, price, units, features, active, highlight) VALUES (?,?,?,?,1,0)', v.name, v.price, v.units, JSON.stringify(v.features));
    await audit(db, ctx, 'admin.plano.criar', { target: 'plans:' + r.lastInsertRowid });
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
    await audit(db, ctx, 'admin.plano.alterar', { target: 'plans:' + p.id, meta: { campos: Object.keys(b) } });
    return { plans: await allPlans() };
  });
  add('DELETE', '/api/admin/plans/:id', async (ctx) => {
    admin(ctx);
    const p = await planOrThrow(ctx.params.id);
    if (await db.get("SELECT id FROM tenants WHERE plan_id = ? AND status != 'cancelado' LIMIT 1", p.id)) throw conflict('Há contas nesse plano. Mude as contas de plano ou desative o plano.');
    await db.tx(async (q) => { await q.run('UPDATE tenants SET plan_id = NULL WHERE plan_id = ?', p.id); await q.run('DELETE FROM plans WHERE id = ?', p.id); await audit(q, ctx, 'admin.plano.excluir', { target: 'plans:' + p.id }); });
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
    await audit(db, ctx, 'admin.configuracoes', { meta: { marca: brand.name, diasTeste: brand.trialDays, manutencao: brand.maintenance } });
    return { brand };
  });
}
