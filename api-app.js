import { HttpError, bad, notFound, conflict, forbidden, unauthorized, str, optStr, num, int, id, email as vEmail } from './http.js';
import { allow } from './ratelimit.js';
import { audit } from './audit.js';
import { hashPassword, randomPassword } from './auth.js';
import { pixPayload, normalizePixKey, PIX_KEY_TYPES } from './pix.js';
import { PROVIDERS, KINDS, DEFAULT_TEMPLATES, encryptJson, decryptJson, hashToken, varsFor, assertPublicUrl, phoneKey, waNumber } from './wa.js';
import crypto from 'node:crypto';
import { TERMS_VERSION } from './legal.js';
import { getBrand } from './db.js';
import { today, nowMin, addD, isDate, hm, slugify, RESERVED_SLUGS, SUGGESTED_SERVICES, toCents, toReais, digits, localIso, isTimeZone, diffD } from './util.js';
import * as sched from './schedule.js';
import {
  getRules, setRules, scheduleRemindersForAppt, cancelReminders, rescheduleReminders,
  createReviewRequest, cancelReviewRequest, processDue,
  waitlistMatches, expireWaitlistOffers, noshowReport, mapReminderSend, mapWaitlist, mapReviewRequest,
} from './wave1.js';
import {
  mapService, mapStaff, mapClient, mapAppt, mapBlock, mapExpense, mapReview, mapShop,
  refreshStatus, trialLeft, findOrCreateClient, staffServiceMap, newManageToken, mapPayment, mapShopPrivate, depositFor,
  cleanTags, cleanQuestions, mapPackage, mapQuote, mapClientPackage, packageBalance, NICHES } from './model.js';

const STATUSES = ['confirmado', 'concluido', 'faltou', 'cancelado'];
const CATS = ['Estrutura', 'Contas', 'Produtos', 'Equipamentos', 'Marketing', 'Outros'];
const TABLES = new Set(['appointments', 'blocks', 'clients', 'expenses', 'services', 'staff']);

export function registerApp(add, { db, notify, siteUrl, publicOrigin, webhookUrl, messenger, secret }) {
  // v1.3.2 (lote 2): papéis da equipe. O dono vê tudo. A recepção cuida de
  // agenda, clientes, lista de espera, lembretes e caixa, sem financeiro,
  // comissões, configurações nem exportação. O profissional vê e mexe só
  // na própria agenda. As permissões valem no servidor, não só na tela.
  const ROLE_PERMS = {
    recepcao: new Set(['agenda', 'clientes', 'espera', 'lembretes', 'caixa', 'conversas']),
    profissional: new Set(['agenda.propria']),
  };
  const member = async (ctx, perm = 'owner') => {
    if (!ctx.user) throw unauthorized();
    const role = ctx.user.role;
    if (!['owner', 'recepcao', 'profissional'].includes(role) || !ctx.user.tenant_id) throw forbidden('Essa conta não é de um estabelecimento.');
    // CORREÇÃO (05/12/2026, P0/M5): senha provisória só serve para trocar a
    // senha, o painel fica bloqueado até lá.
    if (ctx.user.must_change) throw forbidden('Sua senha é provisória. Troque a senha para continuar.');
    // v1.3.0/P0-6: sem aceite da versão vigente dos Termos e do Aviso de
    // privacidade, o painel fica bloqueado (o frontend mostra a tela de aceite).
    if (ctx.user.terms_version !== TERMS_VERSION) throw new HttpError(403, 'Para continuar, leia e aceite os Termos de uso e o Aviso de privacidade.', 'terms');
    if (role !== 'owner' && perm !== 'any') {
      const perms = ROLE_PERMS[role];
      const allowed = perm === 'agenda' ? (perms.has('agenda') || perms.has('agenda.propria')) : perms.has(perm);
      if (!allowed) throw forbidden('Seu acesso não inclui essa área. Fale com o responsável pelo estabelecimento.');
    }
    const [t, brand] = await Promise.all([db.get('SELECT * FROM tenants WHERE id = ?', ctx.user.tenant_id), getBrand(db)]);
    if (!t) throw unauthorized();
    await refreshStatus(db, t, brand);
    t.brand = brand;
    // v1.3.1 (lote 1): "hoje" e "agora" no fuso do estabelecimento.
    t.R = sched.rulesOf(t); t.T = today(t.R.timezone);
    t.role = role; t.myStaffId = role === 'profissional' ? ctx.user.staff_id : null;
    if (role === 'profissional' && !t.myStaffId) throw forbidden('Seu acesso de profissional ainda não foi ligado a um profissional da equipe. Fale com o responsável.');
    return t;
  };
  // Rotas só do dono (financeiro, equipe, serviços, configurações...).
  const owner = (ctx) => member(ctx, 'owner');
  // Profissional só mexe no que é dele.
  const mustOwnStaff = (t, staffId) => {
    if (t.role === 'profissional' && String(staffId) !== String(t.myStaffId)) throw forbidden('Você só pode mexer na sua própria agenda.');
  };
  const staffList = async (tid) => {
    const [rows, ssm] = await Promise.all([db.all('SELECT * FROM staff WHERE tenant_id = ? ORDER BY id', tid), staffServiceMap(db, tid)]);
    return rows.map((r) => mapStaff(r, ssm.get(String(r.id))));
  };
  const dateWindow = (t, date) => {
    if (date < t.T) throw bad('Escolha uma data de hoje em diante.');
    if (date > addD(t.T, t.R.maxDays)) throw bad(`Dá para marcar com até ${t.R.maxDays} dias de antecedência.`);
  };
  const own = async (table, rowId, tid) => {
    if (!TABLES.has(table)) throw new Error('tabela inválida');
    const r = await db.get(`SELECT * FROM ${table} WHERE id = ? AND tenant_id = ?`, id(rowId), tid);
    if (!r) throw notFound('Esse item não existe mais. Atualize a página.');
    return r;
  };
  // CORREÇÃO (04/12/2026): agendamento pelo painel só aceita profissional ativo,
  // como o site público já fazia. Bloqueios continuam podendo mirar qualquer
  // profissional (requireActive=false), para não travar a folga de quem foi afastado.
  const staffOf = async (tid, sid, { requireActive = false } = {}) => {
    const s = await db.get('SELECT * FROM staff WHERE id = ? AND tenant_id = ?', id(sid), tid);
    if (!s) throw bad('Escolha um profissional.');
    if (requireActive && !s.active) throw bad('Esse profissional está afastado. Escolha outro.');
    return s;
  };
  const servicesOf = async (tid, raw) => {
    const ids = Array.isArray(raw) ? raw : [];
    if (!ids.length || ids.length > 10) throw bad('Marque pelo menos um serviço.');
    const svcs = await Promise.all(ids.map((x) => db.get('SELECT * FROM services WHERE id = ? AND tenant_id = ? AND active = 1', id(x), tid)));
    if (svcs.some((s) => !s)) throw bad('Um dos serviços não existe mais.');
    return { svcs, dur: svcs.reduce((a, s) => a + s.dur, 0), price: svcs.reduce((a, s) => a + s.price, 0) };
  };
  const getAppt = async (q, aid) => mapAppt(await q.get('SELECT * FROM appointments WHERE id = ?', aid));

  add('GET', '/api/app/bootstrap', async (ctx) => {
    const t = await member(ctx, 'any'), brand = t.brand, tid = t.id, T = t.T;
    // CORREÇÃO (04/12/2026, lote 2): o bootstrap não baixa mais o banco
    // inteiro. Agendamentos e despesas vêm numa janela de 90 dias para trás
    // e 60 para frente (agenda, início e financeiro do mês cabem nela);
    // clientes vêm paginados (200 por vez, com o total); avaliações, no
    // máximo 50. O histórico mais antigo é carregado sob demanda pelo
    // endpoint /api/app/history (o financeiro puxa 6 meses ao abrir).
    const apptsFrom = addD(T, -90), apptsTo = addD(T, 60);
    const page = Math.max(1, parseInt(ctx.query.get('clientsPage') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(ctx.query.get('clientsLimit') || '200', 10) || 200));
    const [plan, services, staff, clientsTotal, clients, appts, blocks, expenses, reviews] = await Promise.all([
      t.plan_id ? db.get('SELECT name, price FROM plans WHERE id = ?', t.plan_id) : null,
      db.all('SELECT * FROM services WHERE tenant_id = ? ORDER BY id', tid),
      staffList(tid),
      db.get('SELECT COUNT(*) n FROM clients WHERE tenant_id = ?', tid),
      db.all('SELECT * FROM clients WHERE tenant_id = ? ORDER BY name LIMIT ? OFFSET ?', tid, limit, (page - 1) * limit),
      db.all('SELECT * FROM appointments WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY date, start', tid, apptsFrom, apptsTo),
      db.all('SELECT * FROM blocks WHERE tenant_id = ? AND date >= ?', tid, addD(T, -60)),
      db.all('SELECT * FROM expenses WHERE tenant_id = ? AND date >= ?', tid, addD(T, -90)),
      db.all('SELECT * FROM reviews WHERE tenant_id = ? ORDER BY date DESC LIMIT 50', tid),
    ]);
    // v1.3.2 (lote 2): cada papel recebe só o que pode ver. Recepção: sem
    // despesas, comissões nem recebimentos do período. Profissional: só os
    // próprios agendamentos e os clientes deles.
    const isOwner = t.role === 'owner', isPro = t.role === 'profissional';
    let apptRows = appts, clientRows = clients, total = clientsTotal.n;
    if (isPro) {
      apptRows = appts.filter((a) => String(a.staff_id) === String(t.myStaffId));
      const ids = [...new Set(apptRows.map((a) => a.client_id))];
      clientRows = ids.length ? await db.all(`SELECT * FROM clients WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY name`, tid, ...ids) : [];
      total = clientRows.length;
    }
    const payments = isOwner ? await db.all('SELECT * FROM payments WHERE tenant_id = ? AND date >= ? ORDER BY id', tid, addD(T, -90)) : [];
    return {
      brand: { name: brand.name, domain: brand.domain },
      owner: { email: ctx.user.email, name: ctx.user.name, emailVerified: !!ctx.user.email_verified },
      me: { role: t.role, staffId: t.myStaffId ? String(t.myStaffId) : null, name: ctx.user.name, email: ctx.user.email, totp: !!ctx.user.totp_enabled_at },
      tenant: { status: t.status, trialLeft: trialLeft(t, brand), planName: plan?.name || null, planPrice: plan ? toReais(plan.price) : null },
      siteUrl: siteUrl(ctx, t.slug), shop: isOwner ? mapShopPrivate(t) : mapShop(t),
      services: services.map(mapService), staff: isOwner ? staff : staff.map(({ commission, ...x }) => x), clients: clientRows.map(mapClient), today: T,
      clientsTotal: total, clientsPage: isPro ? 1 : page, clientsPages: isPro ? 1 : Math.max(1, Math.ceil(total / limit)),
      appts: apptRows.map(mapAppt), apptsFrom, apptsTo,
      blocks: blocks.filter((b) => !isPro || b.staff_id == null || String(b.staff_id) === String(t.myStaffId)).map(mapBlock),
      expenses: isOwner ? expenses.map(mapExpense) : [], reviews: isOwner ? reviews.map(mapReview) : [], payments: payments.map(mapPayment),
      flags: { linkCopied: !!t.link_copied },
    };
  });

  // Lista de clientes paginada, com busca por nome ou telefone. O painel
  // carrega a primeira página no bootstrap e busca as demais no botão
  // "Carregar mais clientes".
  add('GET', '/api/app/clients', async (ctx) => {
    const t = await member(ctx, 'clientes');
    const page = Math.max(1, parseInt(ctx.query.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(ctx.query.get('limit') || '200', 10) || 200));
    const q = (ctx.query.get('q') || '').trim();
    const dq = digits(q);
    // Busca por nome sempre; por telefone só quando a busca tem dígitos,
    // sem isso, LIKE '%%' casaria com todos os clientes.
    let where = q ? (dq ? 'AND (name LIKE ? OR phone_digits LIKE ?)' : 'AND name LIKE ?') : '';
    const args = q ? (dq ? [t.id, `%${q}%`, `%${dq}%`] : [t.id, `%${q}%`]) : [t.id];
    // v1.3.3: filtro por etiqueta (lista inteligente).
    const tag = (ctx.query.get('tag') || '').trim();
    if (tag) { where += " AND EXISTS (SELECT 1 FROM json_each(clients.tags) j WHERE LOWER(j.value) = LOWER(?))"; args.push(tag); }
    const [total, rows] = await Promise.all([
      db.get(`SELECT COUNT(*) n FROM clients WHERE tenant_id = ? ${where}`, ...args),
      db.all(`SELECT * FROM clients WHERE tenant_id = ? ${where} ORDER BY name LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit),
    ]);
    return { clients: rows.map(mapClient), total: total.n, page, pages: Math.max(1, Math.ceil(total.n / limit)) };
  });

  // Histórico sob demanda: agendamentos e despesas de um intervalo, para o
  // financeiro abrir 6 meses sem o bootstrap carregar tudo de saída.
  add('GET', '/api/app/history', async (ctx) => {
    const t = await member(ctx, 'any'), T = t.T;
    const from = isDate(ctx.query.get('from')) ? ctx.query.get('from') : addD(T, -180);
    const to = isDate(ctx.query.get('to')) ? ctx.query.get('to') : addD(T, 30);
    if (from > to) throw bad('O início do período precisa ser antes do fim.');
    if (addD(from, 400) < to) throw bad('O período é grande demais. Peça no máximo 400 dias por vez.');
    const [appts, expenses] = await Promise.all([
      db.all('SELECT * FROM appointments WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY date, start', t.id, from, to),
      db.all('SELECT * FROM expenses WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY date', t.id, from, to),
    ]);
    const mine = t.role === 'profissional' ? appts.filter((a) => String(a.staff_id) === String(t.myStaffId)) : appts;
    const pays = t.role === 'owner' ? await db.all('SELECT * FROM payments WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY id', t.id, from, to) : [];
    return { from, to, appts: mine.map(mapAppt), expenses: t.role === 'owner' ? expenses.map(mapExpense) : [], payments: pays.map(mapPayment) };
  });

  // ---------- agendamentos ----------
  add('POST', '/api/app/appointments', async (ctx) => {
    const t = await member(ctx, 'agenda'), b = ctx.body;
    if (t.role === 'profissional') b.staffId = t.myStaffId;
    const st = await staffOf(t.id, b.staffId, { requireActive: true });
    const { svcs, dur, price } = await servicesOf(t.id, b.serviceIds);
    const walkin = !!b.walkin;
    let date = b.date, start;
    if (walkin) { date = t.T; start = Math.floor(nowMin(t.R.timezone) / 5) * 5; }
    else {
      if (!isDate(date)) throw bad('Escolha a data.');
      // P2/M13 + v1.3.1: as mesmas regras do site (de hoje até o horizonte
      // da conta), no fuso do estabelecimento.
      dateWindow(t, date);
      start = int(b.start, 'horário', { min: 0, max: 1439 });
    }
    let client = null;
    if (b.clientId) client = await own('clients', b.clientId, t.id);
    // Agendar a partir da lista de espera (Onda 1): a entrada precisa ser
    // da mesma barbearia e ainda estar aguardando ou com vaga oferecida; o
    // cliente vem da entrada, e ela vira 'agendado' junto com o agendamento.
    let wl = null;
    if (b.waitlistId) {
      wl = await db.get('SELECT * FROM waitlist WHERE id = ? AND tenant_id = ?', id(b.waitlistId), t.id);
      if (!wl) throw bad('Essa entrada da lista de espera não existe mais.');
      if (!['aguardando', 'oferecido'].includes(wl.status)) throw bad('Essa entrada da lista de espera já foi atendida.');
      if (!client) client = await db.get('SELECT * FROM clients WHERE id = ?', wl.client_id);
    }
    const newName = client ? null : str(b.name, 'o nome do cliente', { min: 2, max: 80 });
    const newPhone = client ? null : optStr(b.phone, 'o WhatsApp', 30);
    // Encaixe explícito (04/12/2026, C1): só o painel manda overbook=true, e só
    // quando o dono marcou a caixa "Permitir sobreposição". O site público não
    // tem esse campo e continua sempre barrado em conflito.
    const overbookAsked = !!b.overbook;
    const result = await db.tx(async (q) => {
      // CORREÇÃO (04/12/2026): o walk-in ("encaixe") também passa pela checagem
      // de conflito, dentro da mesma transação. Antes ele pulava o check e
      // criava um atendimento sobreposto ao agendamento confirmado do mesmo
      // profissional no mesmo horário. skipHours: o walk-in registra algo que
      // já aconteceu, então o horário de funcionamento não se aplica, mas
      // sobreposição e bloqueio continuam valendo.
      const sids = svcs.map((x) => x.id);
      const err = await sched.check(q, t, date, start, dur, st.id, 0, st.name, { skipHours: walkin, skipBusy: overbookAsked, serviceIds: sids });
      if (err) throw conflict(err);
      // overbook só vira 1 se havia conflito de verdade: se o horário estava
      // livre, o agendamento é normal mesmo com a caixa marcada.
      const isOverbook = overbookAsked && (await sched.check(q, t, date, start, dur, st.id, 0, st.name, { skipHours: walkin })) !== null;
      const c = client || await findOrCreateClient(q, t.id, newName, newPhone, { source: walkin ? 'balcao' : 'painel' });
      // v1.3.3: sessão de pacote. O serviço do pacote sai do preço do
      // agendamento e a sessão fica reservada (consome ao concluir ou faltar).
      let cpId = null, priceNow = price;
      if (b.clientPackageId) {
        const cp = await q.get("SELECT * FROM client_packages WHERE id = ? AND tenant_id = ? AND client_id = ? AND status = 'ativo'", id(b.clientPackageId), t.id, c.id);
        if (!cp) throw bad('Esse pacote não é deste cliente ou não está ativo.');
        if (cp.expires_on < (walkin ? t.T : date)) throw bad('Esse pacote venceu em ' + cp.expires_on.split('-').reverse().join('/') + '.');
        if (!svcs.some((x) => x.id === cp.service_id)) throw bad('O serviço do pacote não está neste agendamento.');
        if ((await packageBalance(q, cp)).left < 1) throw bad('Esse pacote não tem mais sessões disponíveis.');
        cpId = cp.id; priceNow = Math.max(0, price - svcs.find((x) => x.id === cp.service_id).price);
      }
      const r = await q.run(`INSERT INTO appointments (tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, source, created_at, overbook, manage_token, status_at, commission_pct, checked_in_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, t.id, date, start, dur, st.id, c.id, JSON.stringify(svcs.map((s) => s.id)), priceNow,
        walkin ? 'concluido' : 'confirmado', walkin ? 'balcao' : 'painel', new Date().toISOString(), isOverbook ? 1 : 0, newManageToken(), walkin ? new Date().toISOString() : null,
        walkin ? st.commission : null, walkin ? new Date().toISOString() : null);
      if (cpId) await q.run('UPDATE appointments SET client_package_id = ? WHERE id = ?', cpId, Number(r.lastInsertRowid));
      const appt = await getAppt(q, Number(r.lastInsertRowid));
      // Onda 1: walk-in já nasce concluído, então não há o que lembrar, mas
      // o pedido de avaliação sai do mesmo jeito (CORREÇÃO 06/12/2026, P1/M9:
      // antes o atendimento de balcão ficava fora da régua e nunca gerava
      // pedido). Os demais agendamentos ganham os lembretes da régua vigente.
      if (walkin) await createReviewRequest(q, t.id, appt, publicOrigin(ctx));
      else await scheduleRemindersForAppt(q, t.id, appt, t.R.timezone);
      if (wl) await q.run("UPDATE waitlist SET status = 'agendado' WHERE id = ?", wl.id);
      return { appointment: appt, client: mapClient(c) };
    });
    return result;
  });

  // Janela para desfazer um encerramento por engano (04/12/2026, C2): 15 min.
  // Marcar "concluído" no cliente errado é erro de um clique; depois de 15 min
  // o encerramento é definitivo, para o financeiro não mudar retroativamente.
  const UNDO_WINDOW_MS = 15 * 60 * 1000;
  add('PATCH', '/api/app/appointments/:id', async (ctx) => {
    const t = await member(ctx, 'agenda'), a = await own('appointments', ctx.params.id, t.id), b = ctx.body;
    mustOwnStaff(t, a.staff_id);
    // v1.3.2 (lote 2): chegada do cliente (recepção marca "Chegou").
    if (b.arrived !== undefined) {
      if (a.status !== 'confirmado') throw bad('Só dá para marcar a chegada de um agendamento ativo.');
      await db.run('UPDATE appointments SET checked_in_at = ? WHERE id = ?', b.arrived ? new Date().toISOString() : null, a.id);
      return { appointment: await getAppt(db, a.id), waitlist: [], reviewRequest: false };
    }
    // Onda 1: ao cancelar, a resposta traz quem espera por essa vaga.
    let freed = [], reviewCreated = false;
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) throw bad('Situação inválida.');
      // CORREÇÃO (04/12/2026): atendimento encerrado só reabre em dois casos:
      // cancelado → confirmado (sempre, com checagem de conflito) e
      // concluido/faltou → confirmado dentro de 15 min da mudança de status
      // (status_at). Fora da janela, ou para qualquer outro destino, dá 400.
      // Antes, qualquer mudança era aceita e ressuscitava o atendimento.
      const ended = a.status === 'concluido' || a.status === 'faltou';
      if (b.status === 'confirmado' && ended) {
        const changedAt = a.status_at ? Date.parse(a.status_at) : NaN;
        if (!Number.isFinite(changedAt) || Date.now() - changedAt > UNDO_WINDOW_MS) {
          throw bad('Esse atendimento foi encerrado há mais de 15 minutos e não pode mais ser desfeito. Crie um novo agendamento.');
        }
      } else if (ended && b.status !== a.status) {
        throw bad('Esse atendimento já foi encerrado e não pode mudar de situação.');
      }
      await db.tx(async (q) => {
        // Encaixe (overbook=1) reabre sem checagem de conflito: ele já nasceu
        // sobreposto de propósito, então o conflito com o outro agendamento é
        // esperado, não um erro. Sem overbook, a checagem vale normalmente.
        if (b.status === 'confirmado' && a.status !== 'confirmado' && !a.overbook) {
          const err = await sched.check(q, t, a.date, a.start, a.dur, a.staff_id, a.id, 'O profissional', { skipHours: a.source === 'balcao' });
          if (err) throw conflict('Não dá para reabrir: ' + err.charAt(0).toLowerCase() + err.slice(1));
        }
        // status_at registra quando o status mudou, é a base da janela de 15 min.
        // Só atualiza quando o status muda de verdade: repetir o mesmo status
        // não pode reiniciar a janela.
        if (b.status !== a.status) {
          // v1.3.2: a comissão fica congelada no atendimento concluído (mudar
          // o percentual do profissional depois não altera meses passados).
          const pct = b.status === 'concluido' ? ((await q.get('SELECT commission FROM staff WHERE id = ?', a.staff_id))?.commission ?? null) : null;
          await q.run('UPDATE appointments SET status = ?, status_at = ?, commission_pct = ? WHERE id = ?', b.status, new Date().toISOString(), pct, a.id);
          await audit(q, ctx, 'agendamento.situacao', { tenantId: t.id, target: 'appointments:' + a.id, meta: { de: a.status, para: b.status } });
          // Onda 1: concluir cria o pedido de avaliação (se a regra estiver
          // ligada); sair de concluído cancela o pedido ainda não enviado.
          if (b.status === 'concluido') { const rr = await createReviewRequest(q, t.id, a, publicOrigin(ctx)); if (rr) reviewCreated = true; }
          if (a.status === 'concluido') await cancelReviewRequest(q, t.id, a.id);
        }
      });
      if (b.status === 'cancelado') {
        // Onda 1: cancelar apaga os lembretes pendentes e devolve quem
        // espera por uma vaga nesse dia/serviço, para o dono oferecer a vaga.
        await cancelReminders(db, t.id, a.id);
        freed = await waitlistMatches(db, t.id, a);
        await notify('agendamento.cancelado', { barbearia: { slug: t.slug }, agendamento: { id: String(a.id), data: a.date, hora: hm(a.start) } });
      }
    } else {
      // CORREÇÃO (04/12/2026): só agendamento confirmado pode ser remarcado.
      if (a.status !== 'confirmado') throw bad('Só dá para remarcar um agendamento confirmado.');
      if (!isDate(b.date)) throw bad('Escolha uma data de hoje em diante.');
      dateWindow(t, b.date);
      const start = int(b.start, 'horário', { min: 0, max: 1439 });
      const st = await staffOf(t.id, t.role === 'profissional' ? t.myStaffId : (b.staffId ?? a.staff_id), { requireActive: true });
      const overbookAsked = !!b.overbook;
      await db.tx(async (q) => {
        const sids = JSON.parse(a.service_ids || '[]').map(Number);
        const err = await sched.check(q, t, b.date, start, a.dur, st.id, a.id, st.name, overbookAsked ? { skipBusy: true, serviceIds: sids } : { serviceIds: sids });
        if (err) throw conflict(err);
        const isOverbook = overbookAsked && (await sched.check(q, t, b.date, start, a.dur, st.id, a.id, st.name)) !== null;
        await q.run("UPDATE appointments SET date = ?, start = ?, staff_id = ?, status = 'confirmado', overbook = ?, confirmed_at = NULL WHERE id = ?", b.date, start, st.id, isOverbook ? 1 : 0, a.id);
        await audit(q, ctx, 'agendamento.remarcar', { tenantId: t.id, target: 'appointments:' + a.id, meta: { de: `${a.date} ${hm(a.start)}`, para: `${b.date} ${hm(start)}` } });
        // Onda 1: remarcar reagenda os lembretes pendentes na data nova.
        await rescheduleReminders(q, t.id, { id: a.id, date: b.date, start }, t.R.timezone);
      });
    }
    return { appointment: await getAppt(db, a.id), waitlist: freed, reviewRequest: reviewCreated };
  });

  // ---------- bloqueios ----------
  add('POST', '/api/app/blocks', async (ctx) => {
    const t = await member(ctx, 'agenda'), b = ctx.body;
    if (!isDate(b.date)) throw bad('Escolha a data.');
    if (t.role === 'profissional') b.staffId = t.myStaffId; // profissional só bloqueia a própria agenda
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
    const t = await member(ctx, 'agenda'), bl = await own('blocks', ctx.params.id, t.id);
    if (t.role === 'profissional' && String(bl.staff_id) !== String(t.myStaffId)) throw forbidden('Você só pode remover bloqueios da sua própria agenda.');
    await db.run('DELETE FROM blocks WHERE id = ?', bl.id);
    return { ok: true };
  });

  // ---------- clientes ----------
  // CORREÇÃO (04/12/2026, lote 2): o cliente agora pode ser editado e
  // excluído (LGPD). Excluir com histórico não apaga os agendamentos: o
  // cadastro é anonimizado (nome e telefone viram "Cliente removido") e o
  // histórico continua. Sem nenhum agendamento, a exclusão é definitiva.
  add('PUT', '/api/app/clients/:id', async (ctx) => {
    const t = await member(ctx, 'clientes'), c = await own('clients', ctx.params.id, t.id), b = ctx.body;
    const name = str(b.name, 'o nome do cliente', { min: 2, max: 80 });
    const phone = optStr(b.phone, 'o WhatsApp', 30) || '';
    const d = digits(phone);
    if (d) {
      const other = await db.get('SELECT id FROM clients WHERE tenant_id = ? AND phone_digits = ? AND id != ?', t.id, d, c.id);
      if (other) throw conflict('Esse WhatsApp já pertence a outro cliente.');
    }
    const tags = b.tags !== undefined ? cleanTags(b.tags) : JSON.parse(c.tags || '[]');
    await db.run('UPDATE clients SET name = ?, phone = ?, phone_digits = ?, tags = ? WHERE id = ?', name, phone, d, JSON.stringify(tags), c.id);
    const changed = [name !== c.name ? 'nome' : null, d !== c.phone_digits ? 'telefone' : null].filter(Boolean);
    if (changed.length) await audit(db, ctx, 'cliente.editar', { tenantId: t.id, target: 'clients:' + c.id, meta: { campos: changed } });
    return { client: mapClient(await db.get('SELECT * FROM clients WHERE id = ?', c.id)) };
  });
  add('DELETE', '/api/app/clients/:id', async (ctx) => {
    const t = await owner(ctx), c = await own('clients', ctx.params.id, t.id);
    const hasHistory = await db.get('SELECT id FROM appointments WHERE client_id = ? LIMIT 1', c.id);
    if (hasHistory) {
      await db.run("UPDATE clients SET name = 'Cliente removido', phone = '', phone_digits = '' WHERE id = ?", c.id);
      await audit(db, ctx, 'cliente.anonimizar', { tenantId: t.id, target: 'clients:' + c.id });
      return { client: mapClient(await db.get('SELECT * FROM clients WHERE id = ?', c.id)), anonymized: true };
    }
    // Onda 1: a entrada na lista de espera guarda nome e telefone próprios,
    // então sobrevive sem o cadastro, só perde o vínculo com o cliente.
    await db.run('UPDATE waitlist SET client_id = NULL WHERE client_id = ?', c.id);
    await db.run('DELETE FROM clients WHERE id = ?', c.id);
    await audit(db, ctx, 'cliente.excluir', { tenantId: t.id, target: 'clients:' + c.id });
    return { ok: true, anonymized: false };
  });

  // ---------- avaliações ----------
  // v1.3.0/P0-5: o que o dono cadastra aqui é DEPOIMENTO (source = 'dono'):
  // aparece na página com essa identificação, separado das avaliações de
  // clientes, e não entra na nota média. Avaliação de cliente só chega pelo
  // link único do atendimento (POST /api/public/review/:token).
  add('POST', '/api/app/reviews', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    const r = await db.run("INSERT INTO reviews (tenant_id, name, date, stars, text, source) VALUES (?,?,?,?,?, 'dono')",
      t.id, str(b.name, 'o nome', { min: 2, max: 60 }), isDate(b.date) ? b.date : t.T, int(b.stars, 'a nota', { min: 1, max: 5 }), str(b.text, 'o depoimento', { min: 2, max: 500 }));
    const review = mapReview(await db.get('SELECT * FROM reviews WHERE id = ?', Number(r.lastInsertRowid)));
    return { review };
  });
  add('DELETE', '/api/app/reviews/:id', async (ctx) => {
    const t = await owner(ctx);
    const r = await db.get('SELECT * FROM reviews WHERE id = ? AND tenant_id = ?', id(ctx.params.id), t.id);
    if (!r) throw notFound('Essa avaliação não existe mais.');
    // Onda 1 (CORREÇÃO 06/12/2026, P1/M11): um pedido de avaliação pode
    // apontar para esta avaliação; ao excluí-la, o pedido volta para o
    // status que tinha antes de virar 'respondido' (ou 'pendente', se não
    // houver registro), não incondicionalmente para 'enviado'.
    await db.run("UPDATE review_requests SET review_id = NULL, status = COALESCE(prev_status, 'pendente'), prev_status = NULL WHERE review_id = ?", r.id);
    await db.run('DELETE FROM reviews WHERE id = ?', r.id);
    await audit(db, ctx, 'avaliacao.excluir', { tenantId: t.id, target: 'reviews:' + r.id, meta: { origem: r.source === 'cliente' ? 'cliente' : 'dono', nota: r.stars } });
    return { ok: true };
  });

  // Paginação (P2): mesmo padrão da lista de clientes (v1.2.3), page/limit
  // + totais. O padrão aqui é 100 por vez, no máximo 200.
  const pageOf = (ctx, def = 100) => {
    const page = Math.max(1, parseInt(ctx.query.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(ctx.query.get('limit') || String(def), 10) || def));
    return { page, limit, offset: (page - 1) * limit };
  };
  const pagesOf = (total, limit) => Math.max(1, Math.ceil(total / limit));

  // ---------- lembretes automáticos (Onda 1) ----------
  // A régua é por barbearia: confirmação imediata, véspera às 18:00 pedindo
  // confirmação, 2h antes e pedido de avaliação ao concluir. Os envios são
  // agendados a partir dos agendamentos e entregues pelo webhook existente
  // (NOTIFY_WEBHOOK_URL); sem canal, ficam 'sem_canal', nunca fingem envio.
  const sendRows = async (tid, where, args) => {
    const rows = await db.all(`SELECT rs.*, a.date, a.start, a.service_ids, c.name AS client_name, c.phone AS client_phone, s.name AS staff_name
      FROM reminder_sends rs JOIN appointments a ON a.id = rs.appointment_id JOIN clients c ON c.id = a.client_id
      LEFT JOIN staff s ON s.id = a.staff_id WHERE rs.tenant_id = ? ${where}`, tid, ...args);
    const svcs = await db.all('SELECT id, name FROM services WHERE tenant_id = ?', tid);
    const svcName = (id) => (svcs.find((s) => String(s.id) === String(id)) || {}).name || 'Serviço';
    return rows.map((r) => mapReminderSend({ ...r, services: JSON.parse(r.service_ids || '[]').map(svcName).join(' + ') }));
  };
  const processNow = async () => {
    try { await processDue(db, notify, !!webhookUrl, { deliver: messenger.deliver, base: process.env.PUBLIC_URL || '' }); }
    catch (e) { console.error('[lembretes] falha ao processar envios:', e.message); }
  };
  add('GET', '/api/app/reminders/rules', async (ctx) => {
    const t = await member(ctx, 'lembretes');
    return { rules: await getRules(db, t.id), webhookConfigured: await messenger.hasChannel(t.id) };
  });
  add('PUT', '/api/app/reminders/rules', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    for (const k of ['confirmNow', 'dayBefore', 'twoHours', 'reviewRequest']) {
      if (b[k] !== undefined && typeof b[k] !== 'boolean') throw bad('As regras de lembrete são liga/desliga.');
    }
    const current = await getRules(db, t.id);
    const rules = await setRules(db, t.id, { ...current, ...b });
    return { rules, webhookConfigured: await messenger.hasChannel(t.id) };
  });
  add('GET', '/api/app/reminders/upcoming', async (ctx) => {
    const t = await member(ctx, 'lembretes');
    await processNow();
    return { upcoming: await sendRows(t.id, "AND rs.status = 'agendado' AND a.date >= ? ORDER BY rs.scheduled_for LIMIT 100", [t.T]) };
  });
  add('GET', '/api/app/reminders/log', async (ctx) => {
    const t = await member(ctx, 'lembretes');
    await processNow();
    const { page, limit, offset } = pageOf(ctx);
    const total = (await db.get("SELECT COUNT(*) n FROM reminder_sends WHERE tenant_id = ? AND status IN ('enviado','falhou','sem_canal')", t.id)).n;
    return {
      log: await sendRows(t.id, "AND rs.status IN ('enviado','falhou','sem_canal') ORDER BY COALESCE(rs.sent_at, rs.created_at) DESC LIMIT ? OFFSET ?", [limit, offset]),
      total, page, pages: pagesOf(total, limit),
    };
  });
  add('POST', '/api/app/reminders/:id/resend', async (ctx) => {
    const t = await member(ctx, 'lembretes');
    // CORREÇÃO (06/12/2026, P2/M14): reenviar sem limite deixava o dono
    // (ou um script com a sessão dele) martelar o canal de entrega.
    // 30/h por barbearia, folgado para reenvio manual, barato de manter.
    if (!(await allow(db, 'rem-resend:' + t.id, 30, 3600e3))) throw new HttpError(429, 'Muitos reenvios seguidos. Tente de novo mais tarde.');
    const r = await db.get("SELECT * FROM reminder_sends WHERE id = ? AND tenant_id = ? AND status IN ('falhou','sem_canal')", id(ctx.params.id), t.id);
    if (!r) throw notFound('Esse envio não pode ser reenviado.');
    await db.run("UPDATE reminder_sends SET status = 'agendado', scheduled_for = ?, error = NULL WHERE id = ?", localIso(), r.id);
    return { send: mapReminderSend(await db.get('SELECT * FROM reminder_sends WHERE id = ?', r.id)) };
  });

  // ---------- lista de espera (Onda 1) ----------
  const waitlistRow = async (wid) => db.get(`SELECT w.*, s.name AS service_name, st.name AS staff_name
    FROM waitlist w LEFT JOIN services s ON s.id = w.service_id LEFT JOIN staff st ON st.id = w.staff_id WHERE w.id = ?`, wid);
  add('GET', '/api/app/waitlist', async (ctx) => {
    const t = await member(ctx, 'espera');
    await expireWaitlistOffers(db, t.id);
    const status = ctx.query.get('status') || 'aguardando';
    if (!['aguardando', 'oferecido', 'agendado', 'cancelado', 'todos'].includes(status)) throw bad('Status inválido.');
    const { page, limit, offset } = pageOf(ctx);
    const where = status === 'todos' ? '' : 'AND w.status = ?';
    const args = status === 'todos' ? [t.id] : [t.id, status];
    const total = (await db.get(`SELECT COUNT(*) n FROM waitlist w WHERE w.tenant_id = ? ${where}`, ...args)).n;
    const rows = await db.all(`SELECT w.*, s.name AS service_name, st.name AS staff_name FROM waitlist w
      LEFT JOIN services s ON s.id = w.service_id LEFT JOIN staff st ON st.id = w.staff_id
      WHERE w.tenant_id = ? ${where} ORDER BY w.date, w.created_at LIMIT ? OFFSET ?`,
      ...args, limit, offset);
    return { waitlist: rows.map(mapWaitlist), total, page, pages: pagesOf(total, limit) };
  });
  add('POST', '/api/app/waitlist', async (ctx) => {
    const t = await member(ctx, 'espera'), b = ctx.body;
    if (!isDate(b.date)) throw bad('Escolha a data.');
    if (b.date < t.T) throw bad('Escolha uma data de hoje em diante.');
    const serviceId = b.serviceId ? (await db.get('SELECT id FROM services WHERE id = ? AND tenant_id = ?', id(b.serviceId), t.id))?.id || null : null;
    const staffId = b.staffId ? (await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ?', id(b.staffId), t.id))?.id || null : null;
    let client = null;
    if (b.clientId) client = await own('clients', b.clientId, t.id);
    const name = client ? client.name : str(b.name, 'o nome', { min: 2, max: 80 });
    const phone = client ? client.phone : optStr(b.phone, 'o WhatsApp', 30);
    if (digits(phone).length < 10) throw bad('Digite o WhatsApp com DDD, por exemplo (27) 99999-9999.');
    // CORREÇÃO (06/12/2026, P2/M21): o mesmo telefone não entra duas vezes
    // no mesmo dia, vale para o painel também, não só para o site. Quem
    // já espera volta como duplicata, em vez de ganhar outra entrada.
    const dg = digits(phone);
    const existing = await db.get("SELECT id FROM waitlist WHERE tenant_id = ? AND date = ? AND phone_digits = ? AND status IN ('aguardando','oferecido')", t.id, b.date, dg);
    if (existing) return { entry: mapWaitlist(await waitlistRow(existing.id)), duplicate: true };
    if (!client) client = await findOrCreateClient(db, t.id, name, phone);
    let r;
    try {
      r = await db.run('INSERT INTO waitlist (tenant_id, date, service_id, staff_id, client_id, name, phone, phone_digits, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        t.id, b.date, serviceId, staffId, client.id, name, phone, dg, new Date().toISOString());
    } catch (e) {
      // Corrida: dois pedidos ao mesmo tempo passam na checagem e o
      // índice único barra o segundo. Reaproveita a entrada que venceu.
      if (String(e.message || '').includes('UNIQUE constraint failed')) {
        const dup = await db.get("SELECT id FROM waitlist WHERE tenant_id = ? AND date = ? AND phone_digits = ? AND status IN ('aguardando','oferecido')", t.id, b.date, dg);
        if (dup) return { entry: mapWaitlist(await waitlistRow(dup.id)), duplicate: true };
      }
      throw e;
    }
    return { entry: mapWaitlist(await waitlistRow(Number(r.lastInsertRowid))) };
  });
  add('POST', '/api/app/waitlist/:id/offer', async (ctx) => {
    const t = await member(ctx, 'espera');
    await expireWaitlistOffers(db, t.id);
    const w = await db.get('SELECT * FROM waitlist WHERE id = ? AND tenant_id = ?', id(ctx.params.id), t.id);
    if (!w) throw notFound('Essa entrada não existe mais.');
    if (w.status !== 'aguardando') throw bad('Essa entrada já foi atendida ou cancelada.');
    const svc = w.service_id ? await db.get('SELECT name FROM services WHERE id = ?', w.service_id) : null;
    const stfRow = w.staff_id ? await db.get('SELECT name FROM staff WHERE id = ?', w.staff_id) : null;
    // CORREÇÃO (06/12/2026, P1/M8): a entrada só vira 'oferecido' quando a
    // entrega teve sucesso. Antes o retorno do notify era ignorado e a
    // entrada ficava 'oferecido' para sempre mesmo sem ninguém avisar o
    // cliente. Sem canal, a entrega falha e a entrada continua 'aguardando':
    // o painel mostra a mensagem para o dono enviar à mão e, quando ele
    // confirma o envio manual (manual: true), aí sim a entrada é marcada.
    // A oferta expira em 24h sem resposta (ver expireWaitlistOffers).
    const manual = !!ctx.body.manual;
    let delivered = false;
    if (!manual) {
      const res = await messenger.deliver(t.id, 'lista_espera', {
        clientId: w.client_id, phone: w.phone, vars: varsFor({ clientName: w.name, shopName: t.name, date: w.date, link: siteUrl(ctx, t.slug) }),
        legacyEvent: 'lista_espera.vaga',
        legacyPayload: { barbearia: { slug: t.slug, nome: t.name }, espera: { data: w.date, servico: svc?.name || null, profissional: stfRow?.name || null, link: siteUrl(ctx, t.slug) }, cliente: { nome: w.name, telefone: w.phone } },
      });
      delivered = res.ok;
      if (!delivered) return { entry: mapWaitlist(await waitlistRow(w.id)), delivered: false };
    }
    await db.run("UPDATE waitlist SET status = 'oferecido', offered_at = ? WHERE id = ?", new Date().toISOString(), w.id);
    return { entry: mapWaitlist(await waitlistRow(w.id)), delivered: manual ? 'manual' : true };
  });
  add('PATCH', '/api/app/waitlist/:id', async (ctx) => {
    const t = await member(ctx, 'espera'), b = ctx.body;
    const w = await db.get('SELECT * FROM waitlist WHERE id = ? AND tenant_id = ?', id(ctx.params.id), t.id);
    if (!w) throw notFound('Essa entrada não existe mais.');
    if (b.status !== 'cancelado') throw bad('Só dá para cancelar uma entrada da lista de espera.');
    if (w.status === 'agendado') throw bad('Essa entrada já virou agendamento.');
    await db.run("UPDATE waitlist SET status = 'cancelado' WHERE id = ?", w.id);
    return { entry: mapWaitlist(await waitlistRow(w.id)) };
  });

  // ---------- pedidos de avaliação (Onda 1) ----------
  add('GET', '/api/app/review-requests', async (ctx) => {
    const t = await member(ctx, 'lembretes');
    const { page, limit, offset } = pageOf(ctx);
    const total = (await db.get('SELECT COUNT(*) n FROM review_requests WHERE tenant_id = ?', t.id)).n;
    const rows = await db.all(`SELECT rr.*, c.name AS client_name, a.date, a.start FROM review_requests rr
      JOIN clients c ON c.id = rr.client_id JOIN appointments a ON a.id = rr.appointment_id
      WHERE rr.tenant_id = ? ORDER BY rr.created_at DESC LIMIT ? OFFSET ?`, t.id, limit, offset);
    return { requests: rows.map(mapReviewRequest), total, page, pages: pagesOf(total, limit) };
  });
  // CORREÇÃO (06/12/2026, P1/M12): o pedido falhado ('falhou') ou sem canal
  // pode ser reenviado à mão, volta para 'pendente' com as tentativas
  // zeradas e tenta de novo na próxima rodada do processDue.
  add('POST', '/api/app/review-requests/:id/resend', async (ctx) => {
    const t = await member(ctx, 'lembretes');
    // CORREÇÃO (06/12/2026, P2/M14): mesmo limite do reenvio de lembrete
    // (30/h por barbearia).
    if (!(await allow(db, 'req-resend:' + t.id, 30, 3600e3))) throw new HttpError(429, 'Muitos reenvios seguidos. Tente de novo mais tarde.');
    const r = await db.get("SELECT * FROM review_requests WHERE id = ? AND tenant_id = ? AND status IN ('falhou','sem_canal')", id(ctx.params.id), t.id);
    if (!r) throw notFound('Esse pedido não pode ser reenviado.');
    await db.run("UPDATE review_requests SET status = 'pendente', attempts = 0, error = NULL, next_try_at = NULL, claimed_at = NULL WHERE id = ?", r.id);
    return { request: mapReviewRequest(await db.get('SELECT * FROM review_requests WHERE id = ?', r.id)) };
  });

  // ---------- relatórios de no-show (Onda 1) ----------
  // ---------- radar de retorno (v1.3.1, lote 1) ----------
  // Para cada serviço com ciclo de retorno (services.return_days), o último
  // atendimento concluído de cada cliente. Quem passou (ou está a até 7 dias)
  // da data prevista e não tem horário marcado entra na lista, do mais
  // atrasado para o menos.
  add('GET', '/api/app/reports/return', async (ctx) => {
    const t = await owner(ctx), T = t.T;
    const svcs = await db.all('SELECT id, name, return_days FROM services WHERE tenant_id = ? AND return_days IS NOT NULL AND return_days > 0', t.id);
    if (!svcs.length) return { configured: false, list: [] };
    const cycle = new Map(svcs.map((x) => [Number(x.id), x]));
    const rows = await db.all("SELECT client_id, date, status, service_ids FROM appointments WHERE tenant_id = ? AND status IN ('concluido','confirmado') AND date >= ?", t.id, addD(T, -800));
    const last = new Map(), future = new Set();
    for (const a of rows) {
      if (a.status === 'confirmado' && a.date >= T) { future.add(a.client_id); continue; }
      if (a.status !== 'concluido') continue;
      for (const sid of JSON.parse(a.service_ids || '[]').map(Number)) {
        if (!cycle.has(sid)) continue;
        const k = a.client_id + ':' + sid;
        if (!last.has(k) || a.date > last.get(k).date) last.set(k, { clientId: a.client_id, serviceId: sid, date: a.date });
      }
    }
    const clients = new Map((await db.all('SELECT id, name, phone FROM clients WHERE tenant_id = ?', t.id)).map((c) => [c.id, c]));
    const best = new Map();
    for (const e of last.values()) {
      if (future.has(e.clientId)) continue;
      const due = addD(e.date, cycle.get(e.serviceId).return_days);
      const late = diffD(T, due);
      if (late < -7) continue;
      const prev = best.get(e.clientId);
      if (!prev || late > prev.late) best.set(e.clientId, { e, due, late });
    }
    const list = [...best.values()].map(({ e, due, late }) => {
      const c = clients.get(e.clientId) || {};
      return { clientId: String(e.clientId), name: c.name || 'Cliente removido', phone: c.phone || '', service: cycle.get(e.serviceId).name, lastVisit: e.date, due, daysLate: late };
    }).filter((x) => x.phone).sort((a, b) => b.daysLate - a.daysLate);
    return { configured: true, list: list.slice(0, 200), total: list.length };
  });

  add('GET', '/api/app/reports/noshow', async (ctx) => {
    const t = await owner(ctx), T = t.T;
    const from = isDate(ctx.query.get('from')) ? ctx.query.get('from') : addD(T, -90);
    const to = isDate(ctx.query.get('to')) ? ctx.query.get('to') : T;
    if (from > to) throw bad('O início do período precisa ser antes do fim.');
    if (addD(from, 400) < to) throw bad('O período é grande demais. Peça no máximo 400 dias por vez.');
    return noshowReport(db, t.id, from, to);
  });

  // ---------- serviços ----------
  const serviceBody = (b) => ({
    name: str(b.name, 'o nome do serviço', { max: 60 }), dur: int(b.dur, 'duração', { min: 5, max: 600 }),
    price: toCents(num(b.price, 'preço', { min: 0, max: 100000 })), desc: optStr(b.desc, 'a descrição', 120),
    // v1.3.1: ciclo de retorno em dias (vazio = sem retorno previsto).
    returnDays: b.returnDays === '' || b.returnDays == null ? null : int(b.returnDays, 'retorno em dias', { min: 1, max: 730 }),
  });
  add('POST', '/api/app/services', async (ctx) => {
    const t = await owner(ctx), v = serviceBody(ctx.body);
    const r = await db.run('INSERT INTO services (tenant_id, name, dur, price, descr, active, return_days) VALUES (?,?,?,?,?,1,?)', t.id, v.name, v.dur, v.price, v.desc, v.returnDays);
    await db.run('UPDATE tenants SET starter_services = 0 WHERE id = ?', t.id);
    return { service: mapService(await db.get('SELECT * FROM services WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('POST', '/api/app/services/suggested', async (ctx) => {
    const t = await owner(ctx);
    // v1.3.7: sugestões do ramo da conta (antes eram sempre de barbearia).
    const list = (NICHES[t.niche] || NICHES.outro).services;
    await db.tx(async (q) => { for (const [n, d, p] of list) await q.run('INSERT INTO services (tenant_id, name, dur, price, descr, active) VALUES (?,?,?,?,?,1)', t.id, n, d, p, ''); });
    return { services: (await db.all('SELECT * FROM services WHERE tenant_id = ? ORDER BY id', t.id)).map(mapService) };
  });
  add('PUT', '/api/app/services/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('services', ctx.params.id, t.id), b = ctx.body;
    if (Object.keys(b).length === 1 && 'active' in b) await db.run('UPDATE services SET active = ? WHERE id = ?', b.active ? 1 : 0, s.id);
    else { const v = serviceBody(b); await db.run('UPDATE services SET name = ?, dur = ?, price = ?, descr = ?, return_days = ? WHERE id = ?', v.name, v.dur, v.price, v.desc, v.returnDays, s.id); }
    await db.run('UPDATE tenants SET starter_services = 0 WHERE id = ?', t.id);
    return { service: mapService(await db.get('SELECT * FROM services WHERE id = ?', s.id)) };
  });
  // v1.3.7: o dono confirma que revisou os serviços sugeridos sem mudar nada.
  add('POST', '/api/app/services/reviewed', async (ctx) => {
    const t = await owner(ctx);
    await db.run('UPDATE tenants SET starter_services = 0 WHERE id = ?', t.id);
    return { ok: true };
  });
  add('DELETE', '/api/app/services/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('services', ctx.params.id, t.id);
    // Procura o id dentro da lista JSON de serviços de cada atendimento.
    const used = await db.get("SELECT a.id FROM appointments a, json_each(a.service_ids) j WHERE a.tenant_id = ? AND j.value = ? LIMIT 1", t.id, s.id);
    if (used) throw conflict('Esse serviço já foi usado em atendimentos. Pause o serviço em vez de excluir, para manter o histórico.');
    // CORREÇÃO (05/12/2026, P0/H4): a lista de espera referencia o serviço
    // sem ON DELETE, excluir com entrada na lista dava 500 (FK). A entrada
    // sobrevive sem o serviço (vira "Qualquer serviço"), como já acontecia
    // com o cliente excluído.
    await db.tx(async (q) => {
      await q.run('UPDATE waitlist SET service_id = NULL WHERE service_id = ?', s.id);
      await q.run('DELETE FROM staff_services WHERE service_id = ?', s.id);
      await q.run('DELETE FROM services WHERE id = ?', s.id);
      await audit(q, ctx, 'servico.excluir', { tenantId: t.id, target: 'services:' + s.id });
    });
    return { ok: true };
  });

  // ---------- equipe ----------
  const staffBody = (b) => {
    let hours = null;
    // v1.3.1: expediente próprio (null = segue o horário do estabelecimento).
    try { hours = sched.normalizeStaffHours(b.hours ?? null); } catch (e) { throw bad(e.message); }
    return {
      name: str(b.name, 'o nome', { max: 60 }), role: optStr(b.role, 'a especialidade', 60),
      commission: num(b.commission, 'comissão', { min: 0, max: 100 }), active: b.active ? 1 : 0,
      hours: hours ? JSON.stringify(hours) : null,
      serviceIds: Array.isArray(b.serviceIds) ? [...new Set(b.serviceIds.map((x) => id(x)))] : null,
    };
  };
  // Grava quais serviços o profissional faz (lista vazia = todos).
  const saveStaffServices = async (q, tid, staffId, ids) => {
    if (ids == null) return;
    if (ids.length) {
      const ok = await q.all(`SELECT id FROM services WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`, tid, ...ids);
      if (ok.length !== ids.length) throw bad('Um dos serviços escolhidos não existe mais.');
    }
    await q.run('DELETE FROM staff_services WHERE staff_id = ?', staffId);
    for (const sid of ids) await q.run('INSERT INTO staff_services (tenant_id, staff_id, service_id) VALUES (?,?,?)', tid, staffId, sid);
  };
  const oneStaff = async (tid, sid) => (await staffList(tid)).find((x) => x.id === String(sid));
  add('POST', '/api/app/staff', async (ctx) => {
    const t = await owner(ctx), v = staffBody(ctx.body);
    // CORREÇÃO (04/12/2026, C7): o limite do plano passa a valer. "units" do
    // plano = número máximo de profissionais ATIVOS (Essencial 1, Equipe 2,
    // Rede 5). Antes o campo só aparecia na vitrine e nunca era verificado,
    // a demo já tinha 3 profissionais num plano de 2. Contas antigas acima
    // do limite não perdem ninguém (regra só trava a criação de novos);
    // profissional afastado não ocupa vaga, então criar um afastado é livre.
    if (v.active && t.plan_id) {
      const plan = await db.get('SELECT units FROM plans WHERE id = ?', t.plan_id);
      if (plan) {
        const n = (await db.get('SELECT COUNT(*) n FROM staff WHERE tenant_id = ? AND active = 1', t.id)).n;
        if (n >= plan.units) throw conflict(`Seu plano permite até ${plan.units} ${plan.units === 1 ? 'profissional ativo' : 'profissionais ativos'}. Afaste alguém ou mude de plano para adicionar outro.`);
      }
    }
    const newId = await db.tx(async (q) => {
      const r = await q.run('INSERT INTO staff (tenant_id, name, role, commission, active, hours) VALUES (?,?,?,?,?,?)', t.id, v.name, v.role, v.commission, v.active, v.hours);
      await saveStaffServices(q, t.id, Number(r.lastInsertRowid), v.serviceIds);
      return Number(r.lastInsertRowid);
    });
    return { staff: await oneStaff(t.id, newId) };
  });
  add('PUT', '/api/app/staff/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('staff', ctx.params.id, t.id), v = staffBody(ctx.body);
    // Sem limite do plano aqui de propósito (C7): reativar restaura uma vaga
    // que já existia, não cria uma nova. Contas antigas acima do limite (a
    // demo tem 3 profissionais num plano de 2) continuam podendo reativar.
    // AVISO (04/12/2026, C3): ao afastar um profissional, a resposta traz
    // quantos agendamentos confirmados ele ainda tem daqui pra frente, o
    // painel mostra o aviso antes de salvar e depois, no toast. Afastar não
    // cancela nada sozinho: os agendamentos continuam lá, sem profissional.
    const deactivating = v.active === 0 && s.active === 1;
    const futureAppointments = deactivating
      ? (await db.get("SELECT COUNT(*) n FROM appointments WHERE staff_id = ? AND status = 'confirmado' AND date >= ?", s.id, t.T)).n
      : 0;
    await db.tx(async (q) => {
      await q.run('UPDATE staff SET name = ?, role = ?, commission = ?, active = ?, hours = ? WHERE id = ?', v.name, v.role, v.commission, v.active, v.hours, s.id);
      await saveStaffServices(q, t.id, s.id, v.serviceIds);
    });
    if (v.commission !== s.commission || v.active !== s.active) await audit(db, ctx, 'profissional.editar', { tenantId: t.id, target: 'staff:' + s.id, meta: { comissao: v.commission !== s.commission ? [s.commission, v.commission] : undefined, ativo: v.active !== s.active ? [!!s.active, !!v.active] : undefined } });
    return { staff: await oneStaff(t.id, s.id), futureAppointments };
  });
  add('DELETE', '/api/app/staff/:id', async (ctx) => {
    const t = await owner(ctx), s = await own('staff', ctx.params.id, t.id);
    if (await db.get('SELECT id FROM appointments WHERE staff_id = ? LIMIT 1', s.id)) throw conflict('Esse profissional tem atendimentos no histórico. Marque como afastado em vez de excluir.');
    // CORREÇÃO (05/12/2026, P0/H4): a lista de espera também referencia o
    // profissional, desvincula antes de excluir, como no serviço acima.
    await db.tx(async (q) => { await q.run('UPDATE waitlist SET staff_id = NULL WHERE staff_id = ?', s.id); await q.run('DELETE FROM blocks WHERE staff_id = ?', s.id); await q.run('DELETE FROM staff_services WHERE staff_id = ?', s.id); await q.run('DELETE FROM staff WHERE id = ?', s.id); await audit(q, ctx, 'profissional.excluir', { tenantId: t.id, target: 'staff:' + s.id }); });
    return { ok: true };
  });

  // ---------- financeiro ----------
  add('POST', '/api/app/expenses', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    if (!isDate(b.date)) throw bad('Escolha a data.');
    const cat = CATS.includes(b.cat) ? b.cat : 'Outros';
    const amount = toCents(num(b.amount, 'valor', { min: 0.01, max: 10000000 }));
    const r = await db.run('INSERT INTO expenses (tenant_id, date, descr, amount, cat, fixed) VALUES (?,?,?,?,?,?)',
      t.id, b.date, str(b.desc, 'a descrição', { max: 80 }), amount, cat, b.fixed ? 1 : 0);
    return { expense: mapExpense(await db.get('SELECT * FROM expenses WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('DELETE', '/api/app/expenses/:id', async (ctx) => {
    const t = await owner(ctx), e = await own('expenses', ctx.params.id, t.id);
    await db.run('DELETE FROM expenses WHERE id = ?', e.id);
    await audit(db, ctx, 'despesa.excluir', { tenantId: t.id, target: 'expenses:' + e.id, meta: { data: e.date, valor: toReais(e.amount) } });
    return { ok: true };
  });

  // ---------- site ----------
  add('PUT', '/api/app/shop', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    const slug = slugify(str(b.slug, 'o endereço do link', { min: 3, max: 40 }));
    if (slug.length < 3 || RESERVED_SLUGS.has(slug)) throw bad('Escolha outro endereço para o link.');
    if (await db.get('SELECT id FROM tenants WHERE slug = ? AND id != ?', slug, t.id)) throw conflict('Esse endereço de link já está em uso por outro estabelecimento. Escolha outro.');
    // v1.3.0/P0-5: link opcional para o cliente avaliar também no Google,
    // mostrado depois que ele envia a avaliação pelo link do atendimento.
    const google = optStr(b.googleReviewUrl, 'o link de avaliação no Google', 300);
    if (google && !/^https:\/\/[^\s]+$/i.test(google)) throw bad('O link do Google precisa começar com https://');
    await db.run('UPDATE tenants SET name = ?, slug = ?, phone = ?, address = ?, city = ?, tagline = ?, google_review_url = ? WHERE id = ?',
      str(b.name, 'o nome', { min: 2, max: 60 }), slug, optStr(b.phone, 'o telefone', 30), optStr(b.address, 'o endereço', 120),
      optStr(b.city, 'a cidade', 60), optStr(b.tagline, 'a frase de apresentação', 200), google, t.id);
    const nt = await db.get('SELECT * FROM tenants WHERE id = ?', t.id);
    if (nt.slug !== t.slug) await audit(db, ctx, 'pagina.trocar_link', { tenantId: t.id, meta: { de: t.slug, para: nt.slug } });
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
  // ---------- exportação dos dados da conta (v1.3.0/P0-6) ----------
  // Portabilidade: tudo o que pertence ao estabelecimento, num JSON só. Não
  // inclui senhas, sessões, tokens nem o registro de auditoria. Limite de
  // 5 por hora por conta, e cada exportação fica registrada.
  add('GET', '/api/app/export', async (ctx) => {
    const t = await owner(ctx);
    if (!(await allow(db, 'export:' + t.id, 5, 3600e3))) throw new HttpError(429, 'Muitas exportações seguidas. Tente de novo mais tarde.');
    const all = (sql) => db.all(sql, t.id);
    const [users, services, staff, clients, appts, blocks, expenses, reviews, waitlist, rules, sends, requests] = await Promise.all([
      all('SELECT id, name, email, role, created_at, email_verified, terms_version, terms_accepted_at FROM users WHERE tenant_id = ?'),
      all('SELECT * FROM services WHERE tenant_id = ? ORDER BY id'), all('SELECT * FROM staff WHERE tenant_id = ? ORDER BY id'),
      all('SELECT * FROM clients WHERE tenant_id = ? ORDER BY id'), all('SELECT * FROM appointments WHERE tenant_id = ? ORDER BY date, start'),
      all('SELECT * FROM blocks WHERE tenant_id = ? ORDER BY date'), all('SELECT * FROM expenses WHERE tenant_id = ? ORDER BY date'),
      all('SELECT * FROM reviews WHERE tenant_id = ? ORDER BY date'), all('SELECT * FROM waitlist WHERE tenant_id = ? ORDER BY id'),
      all('SELECT * FROM reminder_rules WHERE tenant_id = ?'),
      all('SELECT id, appointment_id, kind, scheduled_for, status, sent_at, error, created_at FROM reminder_sends WHERE tenant_id = ? ORDER BY id'),
      all('SELECT id, appointment_id, client_id, status, created_at, sent_at, review_id FROM review_requests WHERE tenant_id = ? ORDER BY id'),
    ]);
    await audit(db, ctx, 'conta.exportar', { tenantId: t.id });
    return {
      exportedAt: new Date().toISOString(), format: 'agendai-export/1', note: 'Valores em dinheiro em reais. Horários em minutos desde a meia-noite (start, dur).',
      account: { ...mapShop(t), status: t.status, createdAt: t.created_at },
      users, services: services.map(mapService), staff: staff.map((r) => mapStaff(r)), clients: clients.map((c) => ({ ...mapClient(c) })),
      appointments: appts.map(mapAppt), blocks: blocks.map(mapBlock), expenses: expenses.map(mapExpense), reviews: reviews.map(mapReview),
      waitlist: waitlist.map(mapWaitlist), reminderRules: rules, reminderSends: sends, reviewRequests: requests,
    };
  });
  // ---------- equipe com login (v1.3.2, lote 2) ----------
  // O dono cria acessos de recepção e de profissional. Cada acesso nasce com
  // senha provisória (troca obrigatória) e aceita os termos no 1º acesso.
  // Profissional fica ligado a um profissional da equipe (um acesso por
  // profissional). Desativar derruba as sessões na hora.
  const mapMember = (u) => ({ id: String(u.id), name: u.name, email: u.email, role: u.role, staffId: u.staff_id ? String(u.staff_id) : null, active: !!u.active, mustChange: !!u.must_change, createdAt: u.created_at });
  const ROLES = ['recepcao', 'profissional'];
  const teamStaff = async (t, role, staffId, ignoreUser = 0) => {
    if (role !== 'profissional') return null;
    const st = await staffOf(t.id, staffId);
    if (await db.get('SELECT id FROM users WHERE tenant_id = ? AND staff_id = ? AND id != ? AND active = 1', t.id, st.id, ignoreUser)) throw conflict(`${st.name} já tem um acesso. Desative o outro antes.`);
    return st.id;
  };
  add('GET', '/api/app/team', async (ctx) => {
    const t = await owner(ctx);
    return { team: (await db.all('SELECT * FROM users WHERE tenant_id = ? ORDER BY role, name', t.id)).map(mapMember) };
  });
  add('POST', '/api/app/team', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    if (!ROLES.includes(b.role)) throw bad('Escolha o tipo de acesso: recepção ou profissional.');
    const name = str(b.name, 'o nome', { min: 2, max: 60 }), em = vEmail(b.email);
    if (await db.get('SELECT id FROM users WHERE email = ?', em)) throw conflict('Esse e-mail já tem uma conta. Use outro.');
    const staffId = await teamStaff(t, b.role, b.staffId);
    const temp = randomPassword();
    const r = await db.run('INSERT INTO users (tenant_id, name, email, pass_hash, role, created_at, must_change, staff_id, active) VALUES (?,?,?,?,?,?,1,?,1)',
      t.id, name, em, hashPassword(temp), b.role, t.T, staffId);
    await audit(db, ctx, 'equipe.criar_acesso', { tenantId: t.id, target: 'users:' + r.lastInsertRowid, meta: { papel: b.role } });
    return { member: mapMember(await db.get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid))), tempPassword: temp };
  });
  add('PATCH', '/api/app/team/:id', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    const u = await db.get("SELECT * FROM users WHERE id = ? AND tenant_id = ? AND role != 'owner'", id(ctx.params.id), t.id);
    if (!u) throw notFound('Esse acesso não existe mais.');
    const role = b.role !== undefined ? b.role : u.role;
    if (!ROLES.includes(role)) throw bad('Tipo de acesso inválido.');
    const active = b.active !== undefined ? (b.active ? 1 : 0) : u.active;
    const staffId = role === 'profissional' ? (active ? await teamStaff(t, role, b.staffId ?? u.staff_id, u.id) : u.staff_id) : null;
    await db.tx(async (q) => {
      await q.run('UPDATE users SET role = ?, staff_id = ?, active = ? WHERE id = ?', role, staffId, active, u.id);
      if (!active || role !== u.role) await q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      await audit(q, ctx, 'equipe.alterar_acesso', { tenantId: t.id, target: 'users:' + u.id, meta: { papel: role !== u.role ? [u.role, role] : undefined, ativo: active !== u.active ? [!!u.active, !!active] : undefined } });
    });
    return { member: mapMember(await db.get('SELECT * FROM users WHERE id = ?', u.id)) };
  });
  add('POST', '/api/app/team/:id/reset-password', async (ctx) => {
    const t = await owner(ctx);
    const u = await db.get("SELECT * FROM users WHERE id = ? AND tenant_id = ? AND role != 'owner'", id(ctx.params.id), t.id);
    if (!u) throw notFound('Esse acesso não existe mais.');
    const temp = randomPassword();
    await db.tx(async (q) => {
      await q.run('UPDATE users SET pass_hash = ?, must_change = 1 WHERE id = ?', hashPassword(temp), u.id);
      await q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      await audit(q, ctx, 'equipe.senha_provisoria', { tenantId: t.id, target: 'users:' + u.id });
    });
    return { tempPassword: temp };
  });

  // ---------- caixa e Pix (v1.3.2, lote 2) ----------
  // Recebimentos por forma (Pix, dinheiro com troco, débito, crédito). O Pix
  // é copia e cola gerado com a chave do estabelecimento, sem intermediário:
  // o dinheiro cai direto na conta e a recepção confirma que caiu. Estorno
  // não apaga: marca o recebimento como estornado, com o motivo.
  const METHODS = ['pix', 'dinheiro', 'debito', 'credito', 'outro'];
  const paidOf = async (q, apptId) => (await q.get('SELECT COALESCE(SUM(amount), 0) n FROM payments WHERE appointment_id = ? AND voided_at IS NULL', apptId)).n;
  add('GET', '/api/app/cash', async (ctx) => {
    const t = await member(ctx, 'caixa');
    const date = isDate(ctx.query.get('date')) ? ctx.query.get('date') : t.T;
    const [pays, appts] = await Promise.all([
      db.all('SELECT * FROM payments WHERE tenant_id = ? AND date = ? ORDER BY id', t.id, date),
      db.all("SELECT * FROM appointments WHERE tenant_id = ? AND date = ? AND status != 'cancelado' ORDER BY start", t.id, date),
    ]);
    const ids = appts.map((a) => a.id);
    const paidRows = ids.length ? await db.all(`SELECT appointment_id, SUM(amount) n FROM payments WHERE voided_at IS NULL AND appointment_id IN (${ids.map(() => '?').join(',')}) GROUP BY appointment_id`, ...ids) : [];
    const paid = new Map(paidRows.map((r) => [r.appointment_id, r.n]));
    const totals = { pix: 0, dinheiro: 0, debito: 0, credito: 0, outro: 0 };
    for (const p of pays) if (!p.voided_at) totals[p.method] += p.amount;
    return {
      date, payments: pays.map(mapPayment),
      totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, toReais(v)])), total: toReais(Object.values(totals).reduce((a, b) => a + b, 0)),
      queue: appts.map((a) => ({ ...mapAppt(a), paid: toReais(paid.get(a.id) || 0), balance: toReais(Math.max(0, a.price - (paid.get(a.id) || 0))) })),
      pixReady: !!t.pix_key,
    };
  });
  add('POST', '/api/app/payments', async (ctx) => {
    const t = await member(ctx, 'caixa'), b = ctx.body;
    if (!METHODS.includes(b.method)) throw bad('Escolha a forma de pagamento.');
    const amount = toCents(num(b.amount, 'valor', { min: 0.01, max: 100000 }));
    const kind = ['sinal', 'atendimento', 'avulso'].includes(b.kind) ? b.kind : (b.appointmentId ? 'atendimento' : 'avulso');
    let cashGiven = null;
    if (b.method === 'dinheiro' && b.cashGiven != null && b.cashGiven !== '') {
      cashGiven = toCents(num(b.cashGiven, 'valor entregue', { min: 0, max: 100000 }));
      if (cashGiven < amount) throw bad('O valor entregue é menor que o valor a receber.');
    }
    const note = optStr(b.note, 'a observação', 120);
    const row = await db.tx(async (q) => {
      let appt = null;
      if (b.appointmentId) {
        appt = await q.get('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', id(b.appointmentId), t.id);
        if (!appt) throw bad('Esse agendamento não existe mais.');
        if (appt.status === 'cancelado') throw bad('Esse agendamento foi cancelado.');
        const balance = appt.price - (await paidOf(q, appt.id));
        if (amount > balance) throw bad(`O valor passa do que falta receber (${toReais(balance).toFixed(2).replace('.', ',')}).`);
      }
      // v1.3.3: recebimento de pacote vendido ou de orçamento aprovado.
      let cpId = null, quoteId = null, clientId = appt ? appt.client_id : null;
      if (!appt && b.clientPackageId) { const cp = await q.get('SELECT * FROM client_packages WHERE id = ? AND tenant_id = ?', id(b.clientPackageId), t.id); if (!cp) throw bad('Pacote não encontrado.'); cpId = cp.id; clientId = cp.client_id; }
      if (!appt && b.quoteId) { const qt = await q.get("SELECT * FROM quotes WHERE id = ? AND tenant_id = ? AND status = 'aprovado'", id(b.quoteId), t.id); if (!qt) throw bad('Só dá para receber de orçamento aprovado.'); quoteId = qt.id; clientId = qt.client_id; }
      const r = await q.run(`INSERT INTO payments (tenant_id, appointment_id, client_id, amount, method, kind, cash_given, note, received_at, date, user_id, client_package_id, quote_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, t.id, appt ? appt.id : null, clientId, amount, b.method, kind, cashGiven, note, new Date().toISOString(), t.T, ctx.user.id, cpId, quoteId);
      if (appt && kind === 'sinal') await q.run("UPDATE appointments SET deposit_status = 'pago' WHERE id = ?", appt.id);
      await audit(q, ctx, 'caixa.receber', { tenantId: t.id, target: 'payments:' + r.lastInsertRowid, meta: { valor: toReais(amount), forma: b.method, tipo: kind, agendamento: appt ? appt.id : undefined } });
      return q.get('SELECT * FROM payments WHERE id = ?', Number(r.lastInsertRowid));
    });
    return { payment: mapPayment(row) };
  });
  add('POST', '/api/app/payments/:id/void', async (ctx) => {
    const t = await member(ctx, 'caixa');
    const reason = str(ctx.body.reason, 'o motivo do estorno', { min: 3, max: 120 });
    const p = await db.get('SELECT * FROM payments WHERE id = ? AND tenant_id = ?', id(ctx.params.id), t.id);
    if (!p) throw notFound('Esse recebimento não existe.');
    if (p.voided_at) throw bad('Esse recebimento já foi estornado.');
    if (t.role !== 'owner' && p.date !== t.T) throw forbidden('A recepção só estorna recebimentos do dia. Fale com o responsável.');
    await db.tx(async (q) => {
      await q.run('UPDATE payments SET voided_at = ?, void_reason = ? WHERE id = ?', new Date().toISOString(), reason, p.id);
      if (p.kind === 'sinal' && p.appointment_id) await q.run("UPDATE appointments SET deposit_status = 'pendente' WHERE id = ? AND deposit_cents > 0", p.appointment_id);
      await audit(q, ctx, 'caixa.estornar', { tenantId: t.id, target: 'payments:' + p.id, meta: { valor: toReais(p.amount), forma: p.method } });
    });
    return { payment: mapPayment(await db.get('SELECT * FROM payments WHERE id = ?', p.id)) };
  });
  add('POST', '/api/app/pix', async (ctx) => {
    const t = await member(ctx, 'caixa'), b = ctx.body;
    const amount = num(b.amount, 'valor', { min: 0.01, max: 100000 });
    try { return { payload: pixPayload({ key: t.pix_key, name: t.pix_name || t.name, city: t.pix_city || t.city, amount, txid: b.appointmentId ? 'AG' + id(b.appointmentId) : 'CAIXA' }) }; }
    catch (e) { throw bad(e.message); }
  });
  add('PUT', '/api/app/payment-settings', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    let key = '';
    if (b.pixKey) {
      if (!PIX_KEY_TYPES.includes(b.pixKeyType)) throw bad('Escolha o tipo da chave Pix.');
      try { key = normalizePixKey(b.pixKey, b.pixKeyType); } catch (e) { throw bad(e.message); }
    }
    const mode = ['nenhum', 'percentual', 'fixo'].includes(b.depositMode) ? b.depositMode : 'nenhum';
    const value = mode === 'percentual' ? int(b.depositValue, 'percentual do sinal', { min: 1, max: 100 }) : mode === 'fixo' ? toCents(num(b.depositValue, 'valor do sinal', { min: 1, max: 100000 })) : 0;
    if (mode !== 'nenhum' && !key) throw bad('Para pedir sinal, cadastre a chave Pix.');
    await db.run('UPDATE tenants SET pix_key = ?, pix_key_type = ?, pix_name = ?, pix_city = ?, deposit_mode = ?, deposit_value = ?, deposit_policy = ? WHERE id = ?',
      key, key ? b.pixKeyType : '', optStr(b.pixName, 'o nome do recebedor', 25), optStr(b.pixCity, 'a cidade do recebedor', 15), mode, value, optStr(b.depositPolicy, 'a política do sinal', 300), t.id);
    if (key !== (t.pix_key || '')) await audit(db, ctx, 'pagamento.trocar_chave_pix', { tenantId: t.id, meta: { tipo: key ? b.pixKeyType : 'removida' } });
    return { shop: mapShopPrivate(await db.get('SELECT * FROM tenants WHERE id = ?', t.id)) };
  });

  // ---------- pacotes de sessões (v1.3.3, lote 3) ----------
  const pkgBody = async (t, b) => {
    const svc = await db.get('SELECT * FROM services WHERE id = ? AND tenant_id = ?', id(b.serviceId), t.id);
    if (!svc) throw bad('Escolha o serviço do pacote.');
    return { name: str(b.name, 'o nome do pacote', { min: 2, max: 60 }), serviceId: svc.id, sessions: int(b.sessions, 'sessões', { min: 2, max: 100 }),
      price: toCents(num(b.price, 'preço', { min: 0, max: 100000 })), validDays: int(b.validDays, 'validade (dias)', { min: 7, max: 730 }) };
  };
  add('GET', '/api/app/packages', async (ctx) => {
    const t = await member(ctx, 'caixa');
    return { packages: (await db.all('SELECT * FROM packages WHERE tenant_id = ? ORDER BY active DESC, name', t.id)).map(mapPackage) };
  });
  add('POST', '/api/app/packages', async (ctx) => {
    const t = await owner(ctx), v = await pkgBody(t, ctx.body);
    const r = await db.run('INSERT INTO packages (tenant_id, name, service_id, sessions, price, valid_days, active) VALUES (?,?,?,?,?,?,1)', t.id, v.name, v.serviceId, v.sessions, v.price, v.validDays);
    return { package: mapPackage(await db.get('SELECT * FROM packages WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('PUT', '/api/app/packages/:id', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    const p0 = await db.get('SELECT * FROM packages WHERE id = ? AND tenant_id = ?', id(ctx.params.id), t.id);
    if (!p0) throw notFound('Esse pacote não existe mais.');
    if (Object.keys(b).length === 1 && 'active' in b) await db.run('UPDATE packages SET active = ? WHERE id = ?', b.active ? 1 : 0, p0.id);
    else { const v = await pkgBody(t, b); await db.run('UPDATE packages SET name = ?, service_id = ?, sessions = ?, price = ?, valid_days = ? WHERE id = ?', v.name, v.serviceId, v.sessions, v.price, v.validDays, p0.id); }
    return { package: mapPackage(await db.get('SELECT * FROM packages WHERE id = ?', p0.id)) };
  });
  add('GET', '/api/app/clients/:id/packages', async (ctx) => {
    const t = await member(ctx, 'clientes'), c = await own('clients', ctx.params.id, t.id);
    const rows = await db.all('SELECT * FROM client_packages WHERE tenant_id = ? AND client_id = ? ORDER BY id DESC', t.id, c.id);
    const out = [];
    for (const r of rows) out.push(mapClientPackage(r, await packageBalance(db, r)));
    return { packages: out };
  });
  // Venda: o preço e as sessões ficam congelados no pacote do cliente.
  add('POST', '/api/app/client-packages', async (ctx) => {
    const t = await member(ctx, 'caixa'), b = ctx.body;
    const c = await own('clients', b.clientId, t.id);
    const pk = await db.get('SELECT * FROM packages WHERE id = ? AND tenant_id = ? AND active = 1', id(b.packageId), t.id);
    if (!pk) throw bad('Escolha um pacote ativo.');
    const r = await db.run(`INSERT INTO client_packages (tenant_id, client_id, package_id, name, service_id, sessions, price, sold_on, expires_on, status, created_at)
      VALUES (?,?,?,?,?,?,?,?,?, 'ativo', ?)`, t.id, c.id, pk.id, pk.name, pk.service_id, pk.sessions, pk.price, t.T, addD(t.T, pk.valid_days), new Date().toISOString());
    await audit(db, ctx, 'pacote.vender', { tenantId: t.id, target: 'client_packages:' + r.lastInsertRowid, meta: { pacote: pk.id, valor: toReais(pk.price) } });
    const row = await db.get('SELECT * FROM client_packages WHERE id = ?', Number(r.lastInsertRowid));
    return { clientPackage: mapClientPackage(row, await packageBalance(db, row)) };
  });
  add('POST', '/api/app/client-packages/:id/cancel', async (ctx) => {
    const t = await owner(ctx);
    const cp = await db.get("SELECT * FROM client_packages WHERE id = ? AND tenant_id = ? AND status = 'ativo'", id(ctx.params.id), t.id);
    if (!cp) throw notFound('Esse pacote não existe ou já foi cancelado.');
    if ((await packageBalance(db, cp)).reserved) throw conflict('Há sessões agendadas com esse pacote. Cancele ou remarque antes.');
    await db.run("UPDATE client_packages SET status = 'cancelado' WHERE id = ?", cp.id);
    await audit(db, ctx, 'pacote.cancelar', { tenantId: t.id, target: 'client_packages:' + cp.id });
    return { ok: true };
  });

  // ---------- orçamentos com aprovação online (v1.3.3, lote 3) ----------
  add('GET', '/api/app/quotes', async (ctx) => {
    const t = await member(ctx, 'clientes');
    const rows = await db.all('SELECT * FROM quotes WHERE tenant_id = ? ORDER BY id DESC LIMIT 200', t.id);
    return { quotes: rows.map((r) => ({ ...mapQuote(r), url: `${publicOrigin(ctx)}/o/${r.token}` })) };
  });
  add('POST', '/api/app/quotes', async (ctx) => {
    const t = await member(ctx, 'clientes'), b = ctx.body;
    const c = await own('clients', b.clientId, t.id);
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).map((i) => ({
      desc: str(i?.desc, 'a descrição do item', { min: 2, max: 80 }), qty: int(i?.qty ?? 1, 'quantidade', { min: 1, max: 100 }), price: toCents(num(i?.price, 'valor do item', { min: 0, max: 100000 })),
    }));
    if (!items.length) throw bad('Inclua pelo menos um item no orçamento.');
    const total = items.reduce((a, i) => a + i.qty * i.price, 0);
    const token = newManageToken();
    const r = await db.run(`INSERT INTO quotes (tenant_id, client_id, items, total, notes, token, status, valid_until, created_at, user_id) VALUES (?,?,?,?,?,?, 'enviado', ?, ?, ?)`,
      t.id, c.id, JSON.stringify(items), total, optStr(b.notes, 'as observações', 500), token, addD(t.T, int(b.validDays ?? 15, 'validade (dias)', { min: 1, max: 90 })), new Date().toISOString(), ctx.user.id);
    await audit(db, ctx, 'orcamento.criar', { tenantId: t.id, target: 'quotes:' + r.lastInsertRowid, meta: { total: toReais(total) } });
    return { quote: { ...mapQuote(await db.get('SELECT * FROM quotes WHERE id = ?', Number(r.lastInsertRowid))), url: `${publicOrigin(ctx)}/o/${token}` } };
  });
  add('POST', '/api/app/quotes/:id/cancel', async (ctx) => {
    const t = await member(ctx, 'clientes');
    const qt = await db.get("SELECT * FROM quotes WHERE id = ? AND tenant_id = ? AND status = 'enviado'", id(ctx.params.id), t.id);
    if (!qt) throw bad('Só dá para cancelar orçamento que ainda não foi respondido.');
    await db.run("UPDATE quotes SET status = 'cancelado', decided_at = ? WHERE id = ?", new Date().toISOString(), qt.id);
    return { ok: true };
  });

  // ---------- importação de clientes (v1.3.3, lote 3) ----------
  // Até 2.000 linhas por vez. Telefone já cadastrado não duplica nem altera
  // o cadastro existente (só soma etiquetas novas).
  add('POST', '/api/app/clients/import', async (ctx) => {
    const t = await owner(ctx);
    const rows = Array.isArray(ctx.body.rows) ? ctx.body.rows : [];
    if (!rows.length) throw bad('Nenhuma linha para importar.');
    if (rows.length > 2000) throw bad('Importe no máximo 2.000 clientes por vez.');
    const out = { created: 0, merged: 0, skipped: 0, errors: [] };
    await db.tx(async (q) => {
      for (const [i, r] of rows.entries()) {
        const name = String(r?.name || '').trim().slice(0, 80), phone = String(r?.phone || '').trim().slice(0, 30), dg = digits(phone);
        if (name.length < 2) { out.skipped++; if (out.errors.length < 20) out.errors.push(`Linha ${i + 1}: sem nome.`); continue; }
        if (dg && dg.length < 10) { out.skipped++; if (out.errors.length < 20) out.errors.push(`Linha ${i + 1}: telefone sem DDD (${phone}).`); continue; }
        const tags = cleanTags(Array.isArray(r.tags) ? r.tags : String(r.tags || '').split(/[;,|]/));
        const ex = dg ? await q.get('SELECT * FROM clients WHERE tenant_id = ? AND phone_digits = ?', t.id, dg) : null;
        if (ex) { const merged = cleanTags([...JSON.parse(ex.tags || '[]'), ...tags]); await q.run('UPDATE clients SET tags = ? WHERE id = ?', JSON.stringify(merged), ex.id); out.merged++; continue; }
        await q.run("INSERT INTO clients (tenant_id, name, phone, phone_digits, since, tags, source) VALUES (?,?,?,?,?,?, 'importacao')", t.id, name, phone, dg, t.T, JSON.stringify(tags));
        out.created++;
      }
      await audit(q, ctx, 'clientes.importar', { tenantId: t.id, meta: { criados: out.created, mesclados: out.merged, ignorados: out.skipped } });
    });
    return out;
  });

  // ---------- origem dos clientes (v1.3.3, lote 3) ----------
  add('GET', '/api/app/reports/origins', async (ctx) => {
    const t = await owner(ctx);
    const from = isDate(ctx.query.get('from')) ? ctx.query.get('from') : addD(t.T, -90);
    const rows = await db.all(`SELECT c.source, c.utm_source, COUNT(*) n,
        SUM(CASE WHEN EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = c.id AND a.status = 'concluido') THEN 1 ELSE 0 END) atendidos
      FROM clients c WHERE c.tenant_id = ? AND c.since >= ? GROUP BY c.source, c.utm_source ORDER BY n DESC`, t.id, from);
    return { from, origins: rows.map((r) => ({ source: r.source || 'sem origem', utmSource: r.utm_source || '', clients: r.n, served: r.atendidos })) };
  });

  // ---------- perguntas antes do atendimento (v1.3.3, lote 3) ----------
  add('PUT', '/api/app/questions', async (ctx) => {
    const t = await owner(ctx);
    const qs = cleanQuestions(ctx.body.questions);
    await db.run('UPDATE tenants SET questions = ? WHERE id = ?', JSON.stringify(qs), t.id);
    return { questions: qs };
  });

  // ---------- WhatsApp da conta (v1.3.4, lote 4) ----------
  // As credenciais nunca voltam para o painel: só aparecem os 4 últimos
  // caracteres. Campo vazio ao salvar mantém o valor guardado.
  const mask = (v) => (v ? '••••' + String(v).slice(-4) : '');
  const waView = async (ctx, t) => {
    const row = await db.get('SELECT * FROM wa_configs WHERE tenant_id = ?', t.id);
    const creds = decryptJson(row?.config_enc, secret);
    let tpl = {}, meta = {}; try { tpl = JSON.parse(row?.templates || '{}'); meta = JSON.parse(row?.meta_templates || '{}'); } catch { /* vazio */ }
    return {
      provider: row?.provider || 'desligado', serverWebhook: !!webhookUrl, channel: await messenger.hasChannel(t.id),
      evolution: { baseUrl: creds.baseUrl || '', instance: creds.instance || '', apiKey: mask(creds.apiKey) },
      zapi: { instanceId: creds.instanceId || '', token: mask(creds.token), clientToken: mask(creds.clientToken) },
      meta: { phoneNumberId: creds.phoneNumberId || '', accessToken: mask(creds.accessToken), verifyToken: creds.verifyToken || '', templates: meta, language: row?.meta_language || 'pt_BR' },
      templates: { ...DEFAULT_TEMPLATES, ...tpl }, defaults: DEFAULT_TEMPLATES,
      inboundUrl: creds.inboundToken ? `${publicOrigin(ctx)}/api/wa/in/${creds.inboundToken}` : null,
      lastOkAt: row?.last_ok_at || null, lastError: row?.last_error || null,
    };
  };
  add('GET', '/api/app/whatsapp', async (ctx) => { const t = await owner(ctx); return waView(ctx, t); });
  add('PUT', '/api/app/whatsapp', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    if (!PROVIDERS.includes(b.provider)) throw bad('Escolha como as mensagens vão sair.');
    const row = await db.get('SELECT * FROM wa_configs WHERE tenant_id = ?', t.id);
    const creds = decryptJson(row?.config_enc, secret);
    const keep = (k, v, max = 300) => { const x = String(v ?? '').trim(); if (x && !x.startsWith('••••')) creds[k] = x.slice(0, max); };
    if (b.provider === 'evolution') {
      const e = b.evolution || {};
      if (e.baseUrl) { try { await assertPublicUrl(String(e.baseUrl)); } catch (err) { throw bad('Endereço da Evolution: ' + err.message); } creds.baseUrl = String(e.baseUrl).trim().replace(/\/+$/, '').slice(0, 200); }
      keep('instance', e.instance, 80); keep('apiKey', e.apiKey);
      if (!creds.baseUrl || !creds.instance || !creds.apiKey) throw bad('Preencha endereço, instância e chave da Evolution.');
    }
    if (b.provider === 'zapi') {
      const z = b.zapi || {}; keep('instanceId', z.instanceId, 80); keep('token', z.token); keep('clientToken', z.clientToken);
      if (!creds.instanceId || !creds.token) throw bad('Preencha a instância e o token da Z-API.');
    }
    if (b.provider === 'meta') {
      const m = b.meta || {}; keep('phoneNumberId', m.phoneNumberId, 40); keep('accessToken', m.accessToken, 600);
      if (!creds.phoneNumberId || !creds.accessToken) throw bad('Preencha o ID do número e o token de acesso da Meta.');
      if (!creds.verifyToken) creds.verifyToken = crypto.randomBytes(12).toString('base64url');
    }
    if (!creds.inboundToken) creds.inboundToken = crypto.randomBytes(24).toString('base64url');
    const templates = {};
    for (const k of KINDS) { const v = String(b.templates?.[k] ?? '').trim(); if (v && v !== DEFAULT_TEMPLATES[k]) templates[k] = v.slice(0, 1000); }
    const metaT = {};
    for (const k of KINDS) { const v = String(b.meta?.templates?.[k] ?? '').trim(); if (v) { if (!/^[a-z0-9_]{1,512}$/.test(v)) throw bad(`Nome de modelo da Meta inválido em "${k}" (só letras minúsculas, números e _).`); metaT[k] = v; } }
    const lang = /^[a-z]{2}(_[A-Z]{2})?$/.test(String(b.meta?.language || '')) ? b.meta.language : 'pt_BR';
    await db.run(`INSERT INTO wa_configs (tenant_id, provider, config_enc, templates, meta_templates, meta_language, inbound_hash, updated_at) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(tenant_id) DO UPDATE SET provider = excluded.provider, config_enc = excluded.config_enc, templates = excluded.templates, meta_templates = excluded.meta_templates,
      meta_language = excluded.meta_language, inbound_hash = excluded.inbound_hash, updated_at = excluded.updated_at, last_error = NULL`,
      t.id, b.provider, encryptJson(creds, secret), JSON.stringify(templates), JSON.stringify(metaT), lang, hashToken(creds.inboundToken), new Date().toISOString());
    await audit(db, ctx, 'whatsapp.configurar', { tenantId: t.id, meta: { conector: b.provider } });
    return waView(ctx, t);
  });
  add('POST', '/api/app/whatsapp/test', async (ctx) => {
    const t = await owner(ctx);
    if (!(await allow(db, 'wa-test:' + t.id, 10, 3600e3))) throw new HttpError(429, 'Muitos testes seguidos. Tente de novo mais tarde.');
    const phone = str(ctx.body.phone, 'o WhatsApp para o teste', { max: 30 });
    if (digits(phone).length < 10) throw bad('Digite o WhatsApp com DDD.');
    const r = await messenger.deliver(t.id, 'confirmacao', { phone, vars: varsFor({ clientName: 'Teste', shopName: t.name, date: addD(t.T, 1), start: 600, services: ['Serviço de teste'], staffName: 'Equipe', link: siteUrl(ctx, t.slug) }),
      legacyEvent: 'lembrete.enviar', legacyPayload: { tipo: 'teste', barbearia: { slug: t.slug, nome: t.name }, cliente: { nome: 'Teste', telefone: phone } } });
    if (r.noChannel) throw bad('Nenhum canal ligado. Escolha um conector e salve.');
    if (!r.ok) throw bad('O envio de teste falhou: ' + (r.error || 'erro desconhecido'));
    return { ok: true, channel: r.channel };
  });

  // ---------- conversas (v1.3.4, lote 4) ----------
  add('GET', '/api/app/conversations', async (ctx) => {
    const t = await member(ctx, 'conversas');
    const rows = await db.all(`SELECT m.phone_key, MAX(m.id) last_id, SUM(CASE WHEN m.direction = 'in' AND m.read_at IS NULL THEN 1 ELSE 0 END) unread
      FROM wa_messages m WHERE m.tenant_id = ? GROUP BY m.phone_key ORDER BY last_id DESC LIMIT 100`, t.id);
    const out = [];
    for (const r of rows) {
      const last = await db.get('SELECT * FROM wa_messages WHERE id = ?', r.last_id);
      const c = last.client_id ? await db.get('SELECT id, name, wa_opt_out FROM clients WHERE id = ?', last.client_id) : null;
      out.push({ key: r.phone_key, phone: last.phone, clientId: c ? String(c.id) : null, name: c ? c.name : null, optOut: !!c?.wa_opt_out, unread: r.unread || 0,
        last: { body: last.body.slice(0, 120), direction: last.direction, at: last.created_at, status: last.status } });
    }
    return { conversations: out, channel: (await messenger.cfgOf(t.id)).provider };
  });
  add('GET', '/api/app/conversations/:key', async (ctx) => {
    const t = await member(ctx, 'conversas'), key = String(ctx.params.key).replace(/\D/g, '');
    const rows = await db.all('SELECT * FROM wa_messages WHERE tenant_id = ? AND phone_key = ? ORDER BY id DESC LIMIT 200', t.id, key);
    await db.run("UPDATE wa_messages SET read_at = ? WHERE tenant_id = ? AND phone_key = ? AND direction = 'in' AND read_at IS NULL", new Date().toISOString(), t.id, key);
    return { messages: rows.reverse().map((m) => ({ id: String(m.id), direction: m.direction, body: m.body, kind: m.kind, status: m.status, error: m.error, at: m.created_at })) };
  });
  add('POST', '/api/app/conversations/:key', async (ctx) => {
    const t = await member(ctx, 'conversas'), key = String(ctx.params.key).replace(/\D/g, '');
    if (!(await allow(db, 'wa-send:' + t.id, 120, 3600e3))) throw new HttpError(429, 'Muitas mensagens seguidas. Tente de novo mais tarde.');
    const text = str(ctx.body.text, 'a mensagem', { min: 1, max: 2000 });
    const last = await db.get('SELECT * FROM wa_messages WHERE tenant_id = ? AND phone_key = ? ORDER BY id DESC LIMIT 1', t.id, key);
    if (!last) throw notFound('Conversa não encontrada.');
    try { await messenger.sendText(t.id, { clientId: last.client_id, phone: last.phone, text, userId: ctx.user.id }); }
    catch (e) { throw bad(e.message); }
    return { ok: true };
  });

  // ---------- regras da agenda (v1.3.1, lote 1) ----------
  add('PUT', '/api/app/schedule-settings', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    const tz = String(b.timezone || '');
    if (!isTimeZone(tz)) throw bad('Fuso horário inválido.');
    const v = {
      slot_step: int(b.slotStep, 'intervalo entre horários', { min: 5, max: 120 }),
      buffer_min: int(b.bufferMin, 'folga entre atendimentos', { min: 0, max: 120 }),
      min_notice_min: int(b.minNoticeMin, 'antecedência mínima', { min: 0, max: 10080 }),
      max_days: int(b.maxDays, 'agenda aberta (dias)', { min: 1, max: 365 }),
      cancel_hours: int(b.cancelHours, 'prazo para o cliente cancelar', { min: 0, max: 168 }),
    };
    if (![5, 10, 15, 20, 30, 45, 60, 90, 120].includes(v.slot_step)) throw bad('Escolha um intervalo entre horários da lista.');
    await db.run('UPDATE tenants SET timezone = ?, slot_step = ?, buffer_min = ?, min_notice_min = ?, max_days = ?, cancel_hours = ? WHERE id = ?',
      tz, v.slot_step, v.buffer_min, v.min_notice_min, v.max_days, v.cancel_hours, t.id);
    if (tz !== t.R.timezone) await audit(db, ctx, 'agenda.trocar_fuso', { tenantId: t.id, meta: { de: t.R.timezone, para: tz } });
    return { shop: mapShop(await db.get('SELECT * FROM tenants WHERE id = ?', t.id)) };
  });
  add('POST', '/api/app/link-copied', async (ctx) => {
    const t = await owner(ctx);
    await db.run('UPDATE tenants SET link_copied = 1 WHERE id = ?', t.id);
    return { ok: true };
  });
  // v1.3.5 (lote 5): as rotas da plataforma (platform.js) usam as mesmas
  // checagens de acesso.
  return { member, owner, mustOwnStaff };
}
