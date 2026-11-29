import { bad, notFound, conflict, forbidden, unauthorized, str, optStr, num, int, id } from './http.js';
import { getBrand } from './db.js';
import { today, nowMin, addD, isDate, hm, slugify, RESERVED_SLUGS, SUGGESTED_SERVICES } from './util.js';
import * as sched from './schedule.js';
import {
  mapService, mapStaff, mapClient, mapAppt, mapBlock, mapExpense, mapReview, mapShop,
  refreshStatus, trialLeft, findOrCreateClient,
} from './model.js';

const STATUSES = ['confirmado', 'concluido', 'faltou', 'cancelado'];
const CATS = ['Estrutura', 'Contas', 'Produtos', 'Equipamentos', 'Marketing', 'Outros'];
const TABLES = new Set(['appointments', 'blocks', 'clients', 'expenses', 'services', 'staff']);

export function registerApp(add, { db, notify, siteUrl }) {
  // Toda rota daqui exige o dono logado, e só enxerga dados do próprio inquilino.
  const owner = async (ctx) => {
    if (!ctx.user) throw unauthorized();
    if (ctx.user.role !== 'owner' || !ctx.user.tenant_id) throw forbidden('Essa conta não é de um estabelecimento.');
    const [t, brand] = await Promise.all([db.get('SELECT * FROM tenants WHERE id = ?', ctx.user.tenant_id), getBrand(db)]);
    if (!t) throw unauthorized();
    await refreshStatus(db, t, brand);
    t.brand = brand;
    return t;
  };
  const own = async (table, rowId, tid) => {
    if (!TABLES.has(table)) throw new Error('tabela inválida');
    const r = await db.get(`SELECT * FROM ${table} WHERE id = ? AND tenant_id = ?`, id(rowId), tid);
    if (!r) throw notFound('Esse item não existe mais. Atualize a página.');
    return r;
  };
  const staffOf = async (tid, sid) => {
    const s = await db.get('SELECT * FROM staff WHERE id = ? AND tenant_id = ?', id(sid), tid);
    if (!s) throw bad('Escolha um profissional.');
    return s;
  };
  const servicesOf = async (tid, raw) => {
    const ids = Array.isArray(raw) ? raw : [];
    if (!ids.length || ids.length > 10) throw bad('Marque pelo menos um serviço.');
    const svcs = await Promise.all(ids.map((x) => db.get('SELECT * FROM services WHERE id = ? AND tenant_id = ?', id(x), tid)));
    if (svcs.some((s) => !s)) throw bad('Um dos serviços não existe mais.');
    return { svcs, dur: svcs.reduce((a, s) => a + s.dur, 0), price: svcs.reduce((a, s) => a + s.price, 0) };
  };
  const getAppt = async (q, aid) => mapAppt(await q.get('SELECT * FROM appointments WHERE id = ?', aid));

  add('GET', '/api/app/bootstrap', async (ctx) => {
    const t = await owner(ctx), brand = t.brand, tid = t.id, T = today();
    const [plan, services, staff, clients, appts, blocks, expenses, reviews] = await Promise.all([
      t.plan_id ? db.get('SELECT name, price FROM plans WHERE id = ?', t.plan_id) : null,
      db.all('SELECT * FROM services WHERE tenant_id = ? ORDER BY id', tid),
      db.all('SELECT * FROM staff WHERE tenant_id = ? ORDER BY id', tid),
      db.all('SELECT * FROM clients WHERE tenant_id = ? ORDER BY name', tid),
      db.all('SELECT * FROM appointments WHERE tenant_id = ? AND date >= ?', tid, addD(T, -200)),
      db.all('SELECT * FROM blocks WHERE tenant_id = ? AND date >= ?', tid, addD(T, -60)),
      db.all('SELECT * FROM expenses WHERE tenant_id = ? AND date >= ?', tid, addD(T, -200)),
      db.all('SELECT * FROM reviews WHERE tenant_id = ? ORDER BY date DESC', tid),
    ]);
    return {
      brand: { name: brand.name, domain: brand.domain },
      owner: { email: ctx.user.email, name: ctx.user.name },
      tenant: { status: t.status, trialLeft: trialLeft(t, brand), planName: plan?.name || null, planPrice: plan?.price || null },
      siteUrl: siteUrl(ctx, t.slug), shop: mapShop(t),
      services: services.map(mapService), staff: staff.map(mapStaff), clients: clients.map(mapClient), appts: appts.map(mapAppt),
      blocks: blocks.map(mapBlock), expenses: expenses.map(mapExpense), reviews: reviews.map(mapReview),
      flags: { linkCopied: !!t.link_copied },
    };
  });

  // ---------- agendamentos ----------
  add('POST', '/api/app/appointments', async (ctx) => {
    const t = await owner(ctx), b = ctx.body, st = await staffOf(t.id, b.staffId);
    const { svcs, dur, price } = await servicesOf(t.id, b.serviceIds);
    const walkin = !!b.walkin;
    let date = b.date, start;
    if (walkin) { date = today(); start = Math.floor(nowMin() / 15) * 15; }
    else {
      if (!isDate(date)) throw bad('Escolha a data.');
      start = int(b.start, 'horário', { min: 0, max: 1439 });
    }
    let client = null;
    if (b.clientId) client = await own('clients', b.clientId, t.id);
    const newName = client ? null : str(b.name, 'o nome do cliente', { min: 2, max: 80 });
    const newPhone = client ? null : optStr(b.phone, 'o WhatsApp', 30);
    const result = await db.tx(async (q) => {
      if (!walkin) { const err = await sched.check(q, t, date, start, dur, st.id, 0, st.name); if (err) throw conflict(err); }
      const c = client || await findOrCreateClient(q, t.id, newName, newPhone);
      const r = await q.run(`INSERT INTO appointments (tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, source, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, t.id, date, start, dur, st.id, c.id, JSON.stringify(svcs.map((s) => s.id)), price,
        walkin ? 'concluido' : 'confirmado', walkin ? 'balcao' : 'painel', new Date().toISOString());
      return { appointment: await getAppt(q, Number(r.lastInsertRowid)), client: mapClient(c) };
    });
    return result;
  });

  add('PATCH', '/api/app/appointments/:id', async (ctx) => {
    const t = await owner(ctx), a = await own('appointments', ctx.params.id, t.id), b = ctx.body;
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) throw bad('Situação inválida.');
      await db.tx(async (q) => {
        if (b.status === 'confirmado' && a.status === 'cancelado') {
          const err = await sched.check(q, t, a.date, a.start, a.dur, a.staff_id, a.id);
          if (err) throw conflict('Não dá para reabrir: ' + err.charAt(0).toLowerCase() + err.slice(1));
        }
        await q.run('UPDATE appointments SET status = ? WHERE id = ?', b.status, a.id);
      });
      if (b.status === 'cancelado') await notify('agendamento.cancelado', { barbearia: { slug: t.slug }, agendamento: { id: String(a.id), data: a.date, hora: hm(a.start) } });
    } else {
      if (!isDate(b.date) || b.date < today()) throw bad('Escolha uma data de hoje em diante.');
      const start = int(b.start, 'horário', { min: 0, max: 1439 });
      const st = await staffOf(t.id, b.staffId ?? a.staff_id);
      await db.tx(async (q) => {
        const err = await sched.check(q, t, b.date, start, a.dur, st.id, a.id, st.name);
        if (err) throw conflict(err);
        await q.run("UPDATE appointments SET date = ?, start = ?, staff_id = ?, status = 'confirmado' WHERE id = ?", b.date, start, st.id, a.id);
      });
    }
    return { appointment: await getAppt(db, a.id) };
  });

  // ---------- bloqueios ----------
  add('POST', '/api/app/blocks', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    if (!isDate(b.date)) throw bad('Escolha a data.');
    const staffId = b.staffId ? (await staffOf(t.id, b.staffId)).id : null;
    const from = int(b.from, 'horário inicial', { min: 0, max: 1440 }), to = int(b.to, 'horário final', { min: 0, max: 1440 });
    if (to <= from) throw bad('O horário final precisa ser depois do inicial.');
    const reason = optStr(b.reason, 'o motivo', 60) || (staffId ? 'Folga' : 'Feriado');
    const r = await db.run('INSERT INTO blocks (tenant_id, date, staff_id, from_min, to_min, reason) VALUES (?,?,?,?,?,?)', t.id, b.date, staffId, from, to, reason);
    const clash = (await db.get("SELECT COUNT(*) n FROM appointments WHERE tenant_id = ? AND date = ? AND status = 'confirmado' AND (? IS NULL OR staff_id = ?) AND start < ? AND ? < start + dur",
      t.id, b.date, staffId, staffId, to, from)).n;
    return { block: mapBlock(await db.get('SELECT * FROM blocks WHERE id = ?', Number(r.lastInsertRowid))), clash };
  });
  add('DELETE', '/api/app/blocks/:id', async (ctx) => {
    const t = await owner(ctx), bl = await own('blocks', ctx.params.id, t.id);
    await db.run('DELETE FROM blocks WHERE id = ?', bl.id);
    return { ok: true };
  });

  // ---------- serviços ----------
  const serviceBody = (b) => ({
    name: str(b.name, 'o nome do serviço', { max: 60 }), dur: int(b.dur, 'duração', { min: 5, max: 600 }),
    price: Math.round(num(b.price, 'preço', { min: 0, max: 100000 }) * 100) / 100, desc: optStr(b.desc, 'a descrição', 120),
  });
  add('POST', '/api/app/services', async (ctx) => {
    const t = await owner(ctx), v = serviceBody(ctx.body);
    const r = await db.run('INSERT INTO services (tenant_id, name, dur, price, descr, active) VALUES (?,?,?,?,?,1)', t.id, v.name, v.dur, v.price, v.desc);
    return { service: mapService(await db.get('SELECT * FROM services WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('POST', '/api/app/services/suggested', async (ctx) => {
    const t = await owner(ctx);
    await db.tx(async (q) => { for (const s of SUGGESTED_SERVICES) await q.run('INSERT INTO services (tenant_id, name, dur, price, descr, active) VALUES (?,?,?,?,?,1)', t.id, s.name, s.dur, s.price, s.desc); });
    return { services: (await db.all('SELECT * FROM services WHERE tenant_id = ? ORDER BY id', t.id)).map(mapService) };
  });
  add('PUT', '/api/app/services/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('services', ctx.params.id, t.id), b = ctx.body;
    if (Object.keys(b).length === 1 && 'active' in b) await db.run('UPDATE services SET active = ? WHERE id = ?', b.active ? 1 : 0, s.id);
    else { const v = serviceBody(b); await db.run('UPDATE services SET name = ?, dur = ?, price = ?, descr = ? WHERE id = ?', v.name, v.dur, v.price, v.desc, s.id); }
    return { service: mapService(await db.get('SELECT * FROM services WHERE id = ?', s.id)) };
  });
  add('DELETE', '/api/app/services/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('services', ctx.params.id, t.id);
    // Procura o id dentro da lista JSON de serviços de cada atendimento.
    const used = await db.get("SELECT a.id FROM appointments a, json_each(a.service_ids) j WHERE a.tenant_id = ? AND j.value = ? LIMIT 1", t.id, s.id);
    if (used) throw conflict('Esse serviço já foi usado em atendimentos. Pause o serviço em vez de excluir, para manter o histórico.');
    await db.run('DELETE FROM services WHERE id = ?', s.id);
    return { ok: true };
  });

  // ---------- equipe ----------
  const staffBody = (b) => ({
    name: str(b.name, 'o nome', { max: 60 }), role: optStr(b.role, 'a especialidade', 60),
    commission: num(b.commission, 'comissão', { min: 0, max: 100 }), active: b.active ? 1 : 0,
  });
  add('POST', '/api/app/staff', async (ctx) => {
    const t = await owner(ctx), v = staffBody(ctx.body);
    const r = await db.run('INSERT INTO staff (tenant_id, name, role, commission, active) VALUES (?,?,?,?,?)', t.id, v.name, v.role, v.commission, v.active);
    return { staff: mapStaff(await db.get('SELECT * FROM staff WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('PUT', '/api/app/staff/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('staff', ctx.params.id, t.id), v = staffBody(ctx.body);
    await db.run('UPDATE staff SET name = ?, role = ?, commission = ?, active = ? WHERE id = ?', v.name, v.role, v.commission, v.active, s.id);
    return { staff: mapStaff(await db.get('SELECT * FROM staff WHERE id = ?', s.id)) };
  });
  add('DELETE', '/api/app/staff/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('staff', ctx.params.id, t.id);
    if (await db.get('SELECT id FROM appointments WHERE staff_id = ? LIMIT 1', s.id)) throw conflict('Esse profissional tem atendimentos no histórico. Marque como afastado em vez de excluir.');
    await db.tx(async (q) => { await q.run('DELETE FROM blocks WHERE staff_id = ?', s.id); await q.run('DELETE FROM staff WHERE id = ?', s.id); });
    return { ok: true };
  });

  // ---------- financeiro ----------
  add('POST', '/api/app/expenses', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    if (!isDate(b.date)) throw bad('Escolha a data.');
    const cat = CATS.includes(b.cat) ? b.cat : 'Outros';
    const amount = Math.round(num(b.amount, 'valor', { min: 0.01, max: 10000000 }) * 100) / 100;
    const r = await db.run('INSERT INTO expenses (tenant_id, date, descr, amount, cat, fixed) VALUES (?,?,?,?,?,?)',
      t.id, b.date, str(b.desc, 'a descrição', { max: 80 }), amount, cat, b.fixed ? 1 : 0);
    return { expense: mapExpense(await db.get('SELECT * FROM expenses WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('DELETE', '/api/app/expenses/:id', async (ctx) => {
    const t = await owner(ctx), e = await own('expenses', ctx.params.id, t.id);
    await db.run('DELETE FROM expenses WHERE id = ?', e.id);
    return { ok: true };
  });

  // ---------- site ----------
  add('PUT', '/api/app/shop', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    const slug = slugify(str(b.slug, 'o endereço do link', { min: 3, max: 40 }));
    if (slug.length < 3 || RESERVED_SLUGS.has(slug)) throw bad('Escolha outro endereço para o link.');
    if (await db.get('SELECT id FROM tenants WHERE slug = ? AND id != ?', slug, t.id)) throw conflict('Esse endereço de link já está em uso por outro estabelecimento. Escolha outro.');
    await db.run('UPDATE tenants SET name = ?, slug = ?, phone = ?, address = ?, city = ?, tagline = ? WHERE id = ?',
      str(b.name, 'o nome', { min: 2, max: 60 }), slug, optStr(b.phone, 'o telefone', 30), optStr(b.address, 'o endereço', 120),
      optStr(b.city, 'a cidade', 60), optStr(b.tagline, 'a frase de apresentação', 200), t.id);
    const nt = await db.get('SELECT * FROM tenants WHERE id = ?', t.id);
    return { shop: mapShop(nt), siteUrl: siteUrl(ctx, nt.slug) };
  });
  add('PUT', '/api/app/hours', async (ctx) => {
    const t = await owner(ctx), h = ctx.body.hours;
    if (!Array.isArray(h) || h.length !== 7) throw bad('Horários inválidos.');
    const clean = h.map((d) => {
      if (d == null) return null;
      const a = int(d[0], 'horário de abrir', { min: 0, max: 1440 }), z = int(d[1], 'horário de fechar', { min: 0, max: 1440 });
      if (z <= a) throw bad('O horário de fechar precisa ser depois do de abrir.');
      return [a, z];
    });
    await db.run('UPDATE tenants SET hours = ? WHERE id = ?', JSON.stringify(clean), t.id);
    return { hours: clean };
  });
  add('POST', '/api/app/link-copied', async (ctx) => {
    const t = await owner(ctx);
    await db.run('UPDATE tenants SET link_copied = 1 WHERE id = ?', t.id);
    return { ok: true };
  });
}
