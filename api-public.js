import { HttpError, bad, notFound, forbidden, conflict, unauthorized, str, int, id, email as vEmail } from './http.js';
import { hashPassword, verifyPassword } from './auth.js';
import { allow } from './ratelimit.js';
import { getBrand } from './db.js';
import { today, nowMin, addD, isDate, digits, hm } from './util.js';
import * as sched from './schedule.js';
import { mapService, mapStaff, mapReview, mapShop, mapPlan, createTenant, refreshStatus, canBook, findOrCreateClient } from './model.js';

export function registerPublic(add, { db, notify, session }) {
  const tenantBySlug = async (slug) => {
    const [t, brand] = await Promise.all([db.get('SELECT * FROM tenants WHERE slug = ?', String(slug).toLowerCase()), getBrand(db)]);
    if (!t) throw notFound('Esse estabelecimento não existe ou mudou de endereço.');
    await refreshStatus(db, t, brand);
    return { t, brand };
  };
  const bookable = async (slug) => {
    const { t, brand } = await tenantBySlug(slug);
    if (brand.maintenance) throw new HttpError(503, 'O agendamento está em manutenção. Tente de novo em alguns minutos.');
    if (!canBook(t)) throw forbidden('O agendamento online deste estabelecimento está pausado. Chame no WhatsApp.');
    return t;
  };
  const pickServices = async (q, tenantId, raw) => {
    const ids = Array.isArray(raw) ? raw : String(raw || '').split(',').filter(Boolean);
    if (!ids.length || ids.length > 10) throw bad('Escolha pelo menos um serviço.');
    const svcs = await Promise.all(ids.map((x) => q.get('SELECT * FROM services WHERE id = ? AND tenant_id = ? AND active = 1', id(x), tenantId)));
    if (svcs.some((s) => !s)) throw bad('Um dos serviços escolhidos não está mais disponível.');
    return { svcs, dur: svcs.reduce((a, s) => a + s.dur, 0), price: svcs.reduce((a, s) => a + s.price, 0) };
  };
  const checkDateRange = (date) => {
    if (!isDate(date)) throw bad('Data inválida.');
    if (date < today()) throw bad('Escolha uma data de hoje em diante.');
    if (date > addD(today(), 60)) throw bad('Dá para marcar com até 60 dias de antecedência.');
  };

  // ---------- plataforma ----------
  add('GET', '/api/platform', async () => {
    const [brand, plans] = await Promise.all([getBrand(db), db.all('SELECT * FROM plans WHERE active = 1 ORDER BY price')]);
    return { brand: { name: brand.name, trialDays: brand.trialDays }, plans: plans.map(mapPlan) };
  });

  // ---------- site público ----------
  add('GET', '/api/public/:slug', async (ctx) => {
    const { t, brand } = await tenantBySlug(ctx.params.slug);
    const [svcRows, staffRows, revRows] = await Promise.all([
      db.all('SELECT * FROM services WHERE tenant_id = ? AND active = 1 ORDER BY id', t.id),
      db.all('SELECT * FROM staff WHERE tenant_id = ? AND active = 1 ORDER BY id', t.id),
      db.all('SELECT * FROM reviews WHERE tenant_id = ? ORDER BY date DESC LIMIT 6', t.id),
    ]);
    const services = svcRows.map(mapService);
    const staff = staffRows.map(mapStaff).map(({ commission, ...s }) => s);
    return {
      brand: { name: brand.name }, maintenance: !!brand.maintenance,
      bookingOpen: canBook(t) && !brand.maintenance && services.length > 0 && staff.length > 0,
      shop: mapShop(t), services, staff, reviews: revRows.map(mapReview),
    };
  });

  add('GET', '/api/public/:slug/slots', async (ctx) => {
    const t = await bookable(ctx.params.slug), date = ctx.query.get('date');
    checkDateRange(date);
    const { dur } = await pickServices(db, t.id, ctx.query.get('services'));
    const staffParam = ctx.query.get('staff') || 'any';
    let staffId = 'any';
    if (staffParam !== 'any') {
      staffId = id(staffParam);
      if (!(await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ? AND active = 1', staffId, t.id))) throw bad('Profissional indisponível.');
    }
    return { date, dur, slots: await sched.slots(db, t, date, dur, staffId) };
  });

  add('POST', '/api/public/:slug/book', async (ctx) => {
    if (!allow('book:' + ctx.ip, 20, 3600e3)) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde ou chame no WhatsApp.');
    const t = await bookable(ctx.params.slug), b = ctx.body;
    const name = str(b.name, 'seu nome', { min: 2, max: 80 });
    const phone = str(b.phone, 'o WhatsApp', { max: 30 });
    if (digits(phone).length < 10) throw bad('Digite o WhatsApp com DDD, por exemplo (27) 99999-9999.');
    checkDateRange(b.date);
    const start = int(b.start, 'horário', { min: 0, max: 1439 });
    if (b.date === today() && start < nowMin()) throw bad('Esse horário já passou. Escolha outro.');
    const { svcs, dur, price } = await pickServices(db, t.id, b.serviceIds);
    const wanted = b.staffId === 'any' || b.staffId == null ? 'any' : id(b.staffId);
    if (wanted !== 'any' && !(await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ? AND active = 1', wanted, t.id))) throw bad('Profissional indisponível.');

    // Confere e grava dentro da mesma transação: dois clientes não ficam com o mesmo horário.
    const appt = await db.tx(async (q) => {
      let staffId = wanted;
      if (wanted === 'any') {
        const s = (await sched.slots(q, t, b.date, dur, 'any')).find((x) => x.t === start);
        if (!s) throw conflict('Esse horário acabou de ser ocupado. Volte e escolha outro.');
        staffId = Number(s.staffId);
      } else if (await sched.check(q, t, b.date, start, dur, wanted)) {
        throw conflict('Esse horário acabou de ser ocupado. Volte e escolha outro.');
      }
      const c = await findOrCreateClient(q, t.id, name, phone);
      const r = await q.run(`INSERT INTO appointments (tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, source, created_at)
        VALUES (?,?,?,?,?,?,?,?, 'confirmado', 'site', ?)`, t.id, b.date, start, dur, staffId, c.id, JSON.stringify(svcs.map((s) => s.id)), price, new Date().toISOString());
      const st = await q.get('SELECT name FROM staff WHERE id = ?', staffId);
      return { id: String(r.lastInsertRowid), date: b.date, start, dur, price, staffName: st.name, services: svcs.map((s) => s.name), client: { name: c.name, phone: c.phone } };
    });
    await notify('agendamento.criado', {
      barbearia: { slug: t.slug, nome: t.name, telefone: t.phone },
      agendamento: { data: appt.date, hora: hm(appt.start), servicos: appt.services, profissional: appt.staffName, valor: appt.price },
      cliente: appt.client,
    });
    return { appointment: appt };
  });

  // ---------- conta ----------
  add('POST', '/api/auth/login', async (ctx) => {
    if (!allow('login:' + ctx.ip, 10, 15 * 60e3)) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
    const e = String(ctx.body.email || '').trim().toLowerCase();
    const u = await db.get('SELECT * FROM users WHERE email = ?', e);
    if (!u || !verifyPassword(String(ctx.body.password || ''), u.pass_hash)) throw unauthorized('E-mail ou senha não conferem. Confira os dados e tente de novo.');
    if (u.tenant_id) await db.run('UPDATE tenants SET last_access = ? WHERE id = ?', today(), u.tenant_id);
    session.start(ctx, u);
    return { role: u.role };
  });

  add('POST', '/api/auth/logout', async (ctx) => { session.end(ctx); return { ok: true }; });

  add('POST', '/api/auth/signup', async (ctx) => {
    if (!allow('signup:' + ctx.ip, 5, 3600e3)) throw new HttpError(429, 'Muitos cadastros seguidos deste endereço. Tente de novo mais tarde.');
    const b = ctx.body;
    const business = str(b.business, 'o nome do negócio', { min: 2, max: 60 });
    const ownerName = str(b.ownerName, 'seu nome', { min: 2, max: 60 });
    const em = vEmail(b.email);
    const password = str(b.password, 'a senha', { min: 8, max: 100 });
    const { tenantId } = await createTenant(db, { name: business, slug: b.slug, email: em, password, ownerName });
    session.start(ctx, await db.get('SELECT * FROM users WHERE tenant_id = ?', tenantId));
    return { ok: true };
  });

  add('PUT', '/api/auth/password', async (ctx) => {
    const u = ctx.user;
    if (!u) throw unauthorized();
    if (!verifyPassword(String(ctx.body.current || ''), u.pass_hash)) throw bad('A senha atual não confere.');
    const next = str(ctx.body.next, 'a nova senha', { min: 8, max: 100 });
    await db.run('UPDATE users SET pass_hash = ? WHERE id = ?', hashPassword(next), u.id);
    session.start(ctx, await db.get('SELECT * FROM users WHERE id = ?', u.id));
    return { ok: true };
  });
}
