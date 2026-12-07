import crypto from 'node:crypto';
import { nicheOf, NICHES } from './model.js';
import { mediaUrl } from './media.js';
import { HttpError, bad, notFound, forbidden, conflict, unauthorized, str, optStr, int, id, email as vEmail } from './http.js';
import { hashPassword, verifyPassword, generateResetToken, hashResetToken, verifyResetToken } from './auth.js';
import { allow } from './ratelimit.js';
import { getBrand } from './db.js';
import { today, nowMin, addD, isDate, digits, hm, toReais } from './util.js';
import * as sched from './schedule.js';
import { mapService, mapStaff, mapReview, mapShop, mapPlan, createTenant, refreshStatus, canBook, findOrCreateClient, sameName, staffServiceMap, newManageToken, depositFor } from './model.js';
import { pixPayload } from './pix.js';
import { hashToken, decryptJson } from './wa.js';
import { icsFor } from './ics.js';
import { scheduleRemindersForAppt, cancelReminders, rescheduleReminders, waitlistMatches } from './wave1.js';
import { audit } from './audit.js';
import { TERMS_VERSION, legalInfo } from './legal.js';

// Entrega de token secreto (C4/M4): se RESET_DELIVERY_URL estiver
// configurado (n8n/Make/API de WhatsApp), o token vai para lá por POST.
// Se não estiver, o token fica só no banco (hash) e o caminho operacional
// é o reset pelo admin (senha) ou o reenvio (verificação). O token NUNCA
// vai para log nem para a resposta da API, a resposta de /forgot e de
// /resend-verification é sempre { ok: true }, exista a conta ou não,
// para não revelar quais e-mails estão cadastrados.
// CORREÇÃO (06/12/2026, P2/M4): a entrega agora exige https: (exceto
// localhost, para testes) e assina com HMAC, espelhando o padrão do
// notify.js, X-Agendai-Timestamp + X-Agendai-Signature:
// sha256=<HMAC-SHA256 de "timestamp.body">, chave WEBHOOK_SECRET. URL
// http:// (não-local) é recusada com log claro e o token NÃO é enviado
// em claro. Sem WEBHOOK_SECRET, o envio segue sem assinatura (mesmo
// comportamento do notify.js) e registra o aviso uma vez.
// Devolve true quando o POST foi aceito (2xx) e false em qualquer outro
// caso (sem URL, URL inválida, http recusado, erro de rede, status >= 400).
let warnedNoSecret = false;
export async function deliverSecretToken(email, token, expiresAt, kind) {
  const url = process.env.RESET_DELIVERY_URL || '';
  if (!url) return false;
  let u;
  try { u = new URL(url); } catch { console.error('[senha] RESET_DELIVERY_URL inválida:', url); return false; }
  const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  if (u.protocol !== 'https:' && !isLocal) {
    console.error('[senha] entrega do token recusada: RESET_DELIVERY_URL precisa ser https:// (ou localhost para testes). O token não foi enviado.');
    return false;
  }
  const body = JSON.stringify({ email, token, kind, expiresAt: new Date(expiresAt).toISOString() });
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.WEBHOOK_SECRET || '';
  if (secret) {
    const ts = String(Math.floor(Date.now() / 1000));
    headers['X-Agendai-Timestamp'] = ts;
    headers['X-Agendai-Signature'] = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + body).digest('hex');
  } else if (!warnedNoSecret) {
    warnedNoSecret = true;
    console.error('[senha] entrega do token sem WEBHOOK_SECRET: o token sai sem assinatura. Defina WEBHOOK_SECRET no .env para assinar.');
  }
  try {
    const r = await fetch(url, {
      method: 'POST', headers, body,
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) { console.error('[senha] entrega do token respondeu', r.status); return false; }
    return true;
  } catch (e) { console.error('[senha] falha ao entregar token:', e.message); return false; }
}

export function registerPublic(add, deps) {
  const { db, notify, session, publicOrigin, messenger, secret } = deps;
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
  // v1.3.1 (lote 1): "hoje" no fuso do estabelecimento e horizonte da conta.
  const checkDateRange = (date, t) => {
    const R = sched.rulesOf(t), T = today(R.timezone);
    if (!isDate(date)) throw bad('Data inválida.');
    if (date < T) throw bad('Escolha uma data de hoje em diante.');
    if (date > addD(T, R.maxDays)) throw bad(`Dá para marcar com até ${R.maxDays} dias de antecedência.`);
  };
  // CORREÇÃO (04/12/2026, C4): senha mínima subiu de 8 para 10 caracteres e
  // senhas óbvias são recusadas. '12345678' passava antes; agora não passa.
  const WEAK_PASSWORDS = new Set(['1234567890', '123456789', 'password123', 'qwerty12345', 'abcdefghij']);
  const strongPassword = (v, label) => {
    const s = str(v, label, { min: 10, max: 100 });
    if (WEAK_PASSWORDS.has(s.toLowerCase())) throw bad('Escolha uma senha mais forte, que não seja uma sequência óbvia.');
    return s;
  };
  // CORREÇÃO (06/12/2026, P2/M6): token de verificação de e-mail. Mesmo
  // formato do token de reset (aleatório, só o hash fica no banco), com
  // validade de 24h. A entrega usa o mesmo canal do reset
  // (RESET_DELIVERY_URL); o envio real por e-mail aguarda a decisão do
  // provedor SMTP, sem ele, o dono confirma o e-mail com o código que
  // chegar no canal configurado, ou pede outro em "Reenviar código".
  const sendVerificationToken = async (email) => {
    const token = generateResetToken();
    const expiresAt = Date.now() + 24 * 3600e3; // 24 horas
    await db.run(
      'INSERT INTO email_verifications (email, token_hash, expires_at, created_at) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = excluded.created_at',
      email, hashResetToken(token), expiresAt, new Date().toISOString());
    await deliverSecretToken(email, token, expiresAt, 'verify-email');
  };

  // ---------- plataforma ----------
  add('GET', '/api/platform', async () => {
    const [brand, plans] = await Promise.all([getBrand(db), db.all('SELECT * FROM plans WHERE active = 1 ORDER BY price')]);
    return { brand: { name: brand.name, trialDays: brand.trialDays }, plans: plans.map(mapPlan), legal: legalInfo(process.env), niches: Object.entries(NICHES).map(([id, n]) => ({ id, label: n.label })) };
  });

  // ---------- site público ----------
  add('GET', '/api/public/:slug', async (ctx) => {
    // CORREÇÃO (06/12/2026, P2/M14): a página pública é a porta de entrada
    // do agendamento, sem limite, um robô varre slugs e preços sem custo.
    // 120/min por IP é folgado para uso humano (a página chama 1 vez por
    // abertura) e barato de manter.
    if (!(await allow(db, 'site:' + ctx.ip, 120, 60e3))) throw new HttpError(429, 'Muitas requisições seguidas. Tente de novo em um minuto.');
    const { t, brand } = await tenantBySlug(ctx.params.slug);
    // v1.3.0/P0-5: avaliações de clientes (enviadas pelo link do
    // atendimento) e depoimentos cadastrados pelo dono vêm separados. A nota
    // média e a contagem usam só as avaliações de clientes.
    const [svcRows, staffRows, revRows, testRows, rating] = await Promise.all([
      db.all('SELECT * FROM services WHERE tenant_id = ? AND active = 1 ORDER BY id', t.id),
      db.all('SELECT * FROM staff WHERE tenant_id = ? AND active = 1 ORDER BY id', t.id),
      db.all("SELECT * FROM reviews WHERE tenant_id = ? AND source = 'cliente' ORDER BY date DESC, id DESC LIMIT 6", t.id),
      db.all("SELECT * FROM reviews WHERE tenant_id = ? AND source != 'cliente' ORDER BY date DESC, id DESC LIMIT 6", t.id),
      db.get("SELECT COUNT(*) n, AVG(stars) avg FROM reviews WHERE tenant_id = ? AND source = 'cliente'", t.id),
    ]);
    const services = svcRows.map(mapService);
    const ssm = await staffServiceMap(db, t.id);
    const staff = staffRows.map((r) => mapStaff(r, ssm.get(String(r.id)))).map(({ commission, hours, ...s }) => s);
    return {
      brand: { name: brand.name }, maintenance: !!brand.maintenance,
      bookingOpen: canBook(t) && !brand.maintenance && services.length > 0 && staff.length > 0,
      shop: mapShop(t), services, staff, reviews: revRows.map(mapReview), testimonials: testRows.map(mapReview),
      rating: { count: rating.n || 0, avg: rating.n ? Math.round(Number(rating.avg) * 10) / 10 : null },
    };
  });

  add('GET', '/api/public/:slug/slots', async (ctx) => {
    // CORREÇÃO (06/12/2026, P2/M14): os horários são consultados a cada
    // troca de dia/serviço, 120/min por IP cobre o uso humano com folga
    // e barra a varredura de agenda.
    if (!(await allow(db, 'slots:' + ctx.ip, 120, 60e3))) throw new HttpError(429, 'Muitas consultas seguidas. Tente de novo em um minuto.');
    const t = await bookable(ctx.params.slug), date = ctx.query.get('date');
    checkDateRange(date, t);
    const { svcs, dur } = await pickServices(db, t.id, ctx.query.get('services'));
    const staffParam = ctx.query.get('staff') || 'any';
    let staffId = 'any';
    if (staffParam !== 'any') {
      staffId = id(staffParam);
      if (!(await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ? AND active = 1', staffId, t.id))) throw bad('Profissional indisponível.');
    }
    return { date, dur, slots: await sched.slots(db, t, date, dur, staffId, svcs.map((x) => x.id)) };
  });

  add('POST', '/api/public/:slug/book', async (ctx) => {
    if (!(await allow(db, 'book:' + ctx.ip, 20, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde ou chame no WhatsApp.');
    const t = await bookable(ctx.params.slug), b = ctx.body;
    const name = str(b.name, 'seu nome', { min: 2, max: 80 });
    const phone = str(b.phone, 'o WhatsApp', { max: 30 });
    if (digits(phone).length < 10) throw bad('Digite o WhatsApp com DDD, por exemplo (27) 99999-9999.');
    checkDateRange(b.date, t);
    const start = int(b.start, 'horário', { min: 0, max: 1439 });
    const R = sched.rulesOf(t);
    if (b.date === today(R.timezone) && start < nowMin(R.timezone) + R.minNoticeMin) throw bad('Esse horário já passou ou está perto demais. Escolha outro.');
    const { svcs, dur, price } = await pickServices(db, t.id, b.serviceIds);
    // v1.3.3: respostas às perguntas do estabelecimento (antes do atendimento).
    const answers = checkAnswers(t, b.answers);
    const wanted = b.staffId === 'any' || b.staffId == null ? 'any' : id(b.staffId);
    if (wanted !== 'any' && !(await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ? AND active = 1', wanted, t.id))) throw bad('Profissional indisponível.');

    // Confere e grava dentro da mesma transação: dois clientes não ficam com o mesmo horário.
    const apptCents = await db.tx(async (q) => {
      let staffId = wanted;
      const sids = svcs.map((x) => x.id);
      if (wanted === 'any') {
        const s = (await sched.slots(q, t, b.date, dur, 'any', sids)).find((x) => x.t === start);
        if (!s) throw conflict('Esse horário acabou de ser ocupado. Volte e escolha outro.');
        staffId = Number(s.staffId);
      } else {
        const err = await sched.check(q, t, b.date, start, dur, wanted, 0, 'O profissional', { serviceIds: sids });
        if (err) throw conflict(/não faz|não atende|expediente/.test(err) ? err : 'Esse horário acabou de ser ocupado. Volte e escolha outro.');
      }
      // CORREÇÃO (v1.3.0/P0-3): o site público nunca altera o cadastro de um
      // cliente existente. Se o nome digitado for diferente do cadastrado,
      // ele fica em booked_name para o dono conferir no painel.
      const c = await findOrCreateClient(q, t.id, name, phone, { updateName: false, source: 'site', utmSource: String(b.utmSource || ''), utmCampaign: String(b.utmCampaign || '') });
      const bookedName = sameName(c.name, name) ? null : name;
      const manageToken = newManageToken();
      // v1.3.2 (lote 2): sinal no Pix, se o estabelecimento pede.
      const dep = depositFor(t, price);
      const r = await q.run(`INSERT INTO appointments (tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, source, created_at, booked_name, manage_token, deposit_cents, deposit_status)
        VALUES (?,?,?,?,?,?,?,?, 'confirmado', 'site', ?, ?, ?, ?, ?)`, t.id, b.date, start, dur, staffId, c.id, JSON.stringify(svcs.map((s) => s.id)), price, new Date().toISOString(), bookedName, manageToken, dep, dep ? 'pendente' : 'nao_exigido');
      const st = await q.get('SELECT name FROM staff WHERE id = ?', staffId);
      // Onda 1: os lembretes da régua vigente já nascem agendados para este
      // atendimento; a confirmação mostra quais e quando ao cliente.
      if (answers) await q.run('UPDATE appointments SET answers = ? WHERE id = ?', JSON.stringify(answers), Number(r.lastInsertRowid));
      const reminders = await scheduleRemindersForAppt(q, t.id, { id: Number(r.lastInsertRowid), date: b.date, start }, R.timezone);
      // A resposta devolve o que a pessoa digitou, nunca o nome cadastrado:
      // antes, digitar o telefone de outra pessoa revelava o nome dela.
      return { id: String(r.lastInsertRowid), date: b.date, start, dur, price, staffName: st.name, services: svcs.map((s) => s.name), client: { name, phone }, reminders: reminders.map((x) => ({ kind: x.kind, scheduledFor: x.scheduled_for })),
        manageUrl: `${publicOrigin(ctx)}/a/${manageToken}`, icsUrl: `/api/public/appt/${manageToken}/ics`,
        deposit: dep ? { amount: toReais(dep), pix: pixPayload({ key: t.pix_key, name: t.pix_name || t.name, city: t.pix_city || t.city, amount: toReais(dep), txid: 'AG' + r.lastInsertRowid }), policy: t.deposit_policy || '' } : null };
    });
    // pickServices soma os preços crus do banco, em centavos. O valor só
    // vira reais na saída (abaixo), para o site e o webhook não receberem
    // centavos como se fossem reais.
    const appt = { ...apptCents, price: toReais(apptCents.price) };
    await notify('agendamento.criado', {
      barbearia: { slug: t.slug, nome: t.name, telefone: t.phone },
      agendamento: { data: appt.date, hora: hm(appt.start), servicos: appt.services, profissional: appt.staffName, valor: appt.price, link: appt.manageUrl },
      cliente: appt.client,
    });
    return { appointment: appt };
  });

  // ---------- lista de espera (Onda 1) ----------
  // A página só mostra o formulário quando o dia está sem horários livres,
  // mas a API não exige que o dia esteja cheio: o dono também pode inscrever
  // alguém manualmente no painel. Serviço/profissional são opcionais, sem
  // eles, a entrada vale para qualquer vaga do dia.
  add('POST', '/api/public/:slug/waitlist', async (ctx) => {
    if (!(await allow(db, 'waitlist:' + ctx.ip, 20, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde ou chame no WhatsApp.');
    const t = await bookable(ctx.params.slug), b = ctx.body;
    checkDateRange(b.date, t);
    const name = str(b.name, 'seu nome', { min: 2, max: 80 });
    const phone = str(b.phone, 'o WhatsApp', { max: 30 });
    if (digits(phone).length < 10) throw bad('Digite o WhatsApp com DDD, por exemplo (27) 99999-9999.');
    let serviceId = null, staffId = null;
    const ids = Array.isArray(b.serviceIds) ? b.serviceIds.filter(Boolean) : [];
    if (ids.length) { const { svcs } = await pickServices(db, t.id, ids); serviceId = svcs[0]?.id || null; }
    if (b.staffId && b.staffId !== 'any') {
      staffId = id(b.staffId);
      if (!(await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ? AND active = 1', staffId, t.id))) throw bad('Profissional indisponível.');
    }
    // v1.3.0/P0-3: a lista de espera pública também não altera o cadastro.
    const c = await findOrCreateClient(db, t.id, name, phone, { updateName: false });
    // CORREÇÃO (06/12/2026, P2/M21): o mesmo telefone não entra duas vezes
    // no mesmo dia. Sem isso, cada clique duplo (ou cada reenvio do
    // formulário) criava outra entrada e a fila andava sem ninguém sair
    // dela. Devolve a entrada que já existe, com a posição dela.
    const dg = digits(phone);
    const waitlistPosition = async (entryId) =>
      (await db.get("SELECT COUNT(*) n FROM waitlist WHERE tenant_id = ? AND date = ? AND status = 'aguardando' AND id <= ?", t.id, b.date, entryId)).n;
    const existing = await db.get("SELECT * FROM waitlist WHERE tenant_id = ? AND date = ? AND phone_digits = ? AND status IN ('aguardando','oferecido')", t.id, b.date, dg);
    if (existing) return { entry: { id: String(existing.id), date: existing.date, position: await waitlistPosition(existing.id) }, duplicate: true };
    let r;
    try {
      r = await db.run('INSERT INTO waitlist (tenant_id, date, service_id, staff_id, client_id, name, phone, phone_digits, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        t.id, b.date, serviceId, staffId, c.id, name, phone, dg, new Date().toISOString());
    } catch (e) {
      // Corrida: dois pedidos ao mesmo tempo passam na checagem e o
      // índice único barra o segundo. Reaproveita a entrada que venceu.
      if (String(e.message || '').includes('UNIQUE constraint failed')) {
        const dup = await db.get("SELECT * FROM waitlist WHERE tenant_id = ? AND date = ? AND phone_digits = ? AND status IN ('aguardando','oferecido')", t.id, b.date, dg);
        if (dup) return { entry: { id: String(dup.id), date: dup.date, position: await waitlistPosition(dup.id) }, duplicate: true };
      }
      throw e;
    }
    const count = (await db.get("SELECT COUNT(*) n FROM waitlist WHERE tenant_id = ? AND date = ? AND status = 'aguardando'", t.id, b.date)).n;
    return { entry: { id: String(r.lastInsertRowid), date: b.date, position: count } };
  });

  // v1.3.3: valida as respostas contra as perguntas do estabelecimento.
  function checkAnswers(t, raw) {
    let qs = []; try { qs = JSON.parse(t.questions || '[]'); } catch { qs = []; }
    if (!qs.length) return null;
    const a = raw && typeof raw === 'object' ? raw : {};
    const out = [];
    for (const q of qs) {
      let v = a[q.id];
      v = v == null ? '' : String(v).trim().slice(0, 300);
      if (q.type === 'sim_nao' && v && !['sim', 'não'].includes(v)) throw bad(`Responda "${q.label}" com sim ou não.`);
      if (q.type === 'opcoes' && v && !q.options.includes(v)) throw bad(`Escolha uma das opções em "${q.label}".`);
      if (q.required && !v) throw bad(`Responda: ${q.label}`);
      if (v) out.push({ id: q.id, label: q.label, value: v });
    }
    return out.length ? out : null;
  }

  // ---------- orçamento com aprovação online (v1.3.3, lote 3) ----------
  const quoteByToken = async (token) => {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(String(token || ''))) throw notFound('Esse orçamento não existe.');
    const qt = await db.get('SELECT * FROM quotes WHERE token = ?', token);
    if (!qt) throw notFound('Esse orçamento não existe.');
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', qt.tenant_id);
    const c = await db.get('SELECT name FROM clients WHERE id = ?', qt.client_id);
    const expired = qt.status === 'enviado' && qt.valid_until < today(sched.rulesOf(t).timezone);
    return { qt, t, c, expired };
  };
  const quoteView = (qt, t, c, expired) => ({
    shop: { name: t.name, slug: t.slug, phone: t.phone }, client: (c?.name || '').split(' ')[0],
    items: JSON.parse(qt.items).map((i) => ({ desc: i.desc, qty: i.qty, price: toReais(i.price) })), total: toReais(qt.total), notes: qt.notes,
    status: expired ? 'expirado' : qt.status, validUntil: qt.valid_until,
    pix: qt.status === 'aprovado' && t.pix_key ? pixPayload({ key: t.pix_key, name: t.pix_name || t.name, city: t.pix_city || t.city, amount: toReais(qt.total), txid: 'OR' + qt.id }) : null,
  });
  add('GET', '/api/public/quote/:token', async (ctx) => {
    if (!(await allow(db, 'quote-get:' + ctx.ip, 60, 60e3))) throw new HttpError(429, 'Muitas requisições seguidas. Tente de novo em um minuto.');
    const { qt, t, c, expired } = await quoteByToken(ctx.params.token);
    return quoteView(qt, t, c, expired);
  });
  add('POST', '/api/public/quote/:token/:decision', async (ctx) => {
    if (!(await allow(db, 'quote-post:' + ctx.ip, 20, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde.');
    const decision = ctx.params.decision;
    if (!['aprovar', 'recusar'].includes(decision)) throw notFound();
    const { qt, t, c, expired } = await quoteByToken(ctx.params.token);
    if (qt.status !== 'enviado') throw conflict('Esse orçamento já foi respondido.');
    if (expired) throw bad('Esse orçamento venceu. Peça um novo ao estabelecimento.');
    const status = decision === 'aprovar' ? 'aprovado' : 'recusado';
    const up = await db.run("UPDATE quotes SET status = ?, decided_at = ?, decline_reason = ? WHERE id = ? AND status = 'enviado'", status, new Date().toISOString(), status === 'recusado' ? optStr(ctx.body.reason, 'o motivo', 200) || null : null, qt.id);
    if (!up.changes) throw conflict('Esse orçamento já foi respondido.');
    await audit(db, ctx, 'orcamento.' + (status === 'aprovado' ? 'aprovar' : 'recusar'), { tenantId: t.id, target: 'quotes:' + qt.id });
    await notify('orcamento.' + status, { barbearia: { slug: t.slug, nome: t.name }, orcamento: { id: String(qt.id), total: toReais(qt.total) }, cliente: { nome: c?.name || '' } });
    return quoteView({ ...qt, status }, t, c, false);
  });

  // ---------- entrada de mensagens do WhatsApp (v1.3.4, lote 4) ----------
  // O provedor (Meta, Evolution, Z-API) chama esta URL a cada mensagem. O
  // token da URL identifica a conta (no banco fica só o hash). GET é a
  // verificação da Meta (hub.challenge). Resposta sempre rápida e 200 para
  // token válido, para o provedor não reenviar em loop.
  add('GET', '/api/wa/in/:token', async (ctx) => {
    const row = await db.get('SELECT * FROM wa_configs WHERE inbound_hash = ?', hashToken(ctx.params.token));
    if (!row || ctx.query.get('hub.mode') !== 'subscribe') throw notFound();
    const creds = decryptJson(row.config_enc, secret);
    const expected = creds.verifyToken || '';
    if (!expected || ctx.query.get('hub.verify_token') !== expected) throw forbidden('Token de verificação não confere.');
    return { __raw: { type: 'text/plain; charset=utf-8', body: String(ctx.query.get('hub.challenge') || '') } };
  });
  add('POST', '/api/wa/in/:token', async (ctx) => {
    if (!(await allow(db, 'wa-in:' + ctx.params.token.slice(0, 12), 600, 60e3))) throw new HttpError(429, 'Muitas mensagens seguidas.');
    const r = await messenger.handleInbound(ctx.params.token, ctx.body, publicOrigin(ctx));
    if (!r.found) throw notFound();
    return { ok: true, received: r.received };
  });

  // ---------- autoatendimento do cliente (v1.3.1, lote 1) ----------
  // /a/<token>: o cliente vê o agendamento, confirma presença, cancela ou
  // remarca até `cancel_hours` horas antes, e baixa o convite .ics. O token
  // (18 bytes aleatórios) é criado em todo agendamento, do site e do painel.
  const apptByToken = async (token) => {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(String(token || ''))) throw notFound('Esse link de agendamento não existe.');
    const a = await db.get('SELECT * FROM appointments WHERE manage_token = ?', token);
    if (!a) throw notFound('Esse link de agendamento não existe.');
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', a.tenant_id);
    return { a, t };
  };
  const minutesUntil = (t, a) => {
    const R = sched.rulesOf(t), T = today(R.timezone);
    const days = Math.round((Date.parse(a.date + 'T00:00:00Z') - Date.parse(T + 'T00:00:00Z')) / 864e5);
    return days * 1440 + a.start - nowMin(R.timezone);
  };
  const canChange = (t, a) => a.status === 'confirmado' && minutesUntil(t, a) >= sched.rulesOf(t).cancelHours * 60;
  const apptView = async (a, t) => {
    const ids = JSON.parse(a.service_ids || '[]');
    const svcs = ids.length ? await db.all(`SELECT id, name FROM services WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`, t.id, ...ids) : [];
    const st = await db.get('SELECT name FROM staff WHERE id = ?', a.staff_id);
    return {
      shop: { name: t.name, slug: t.slug, phone: t.phone, address: t.address, city: t.city, logoUrl: mediaUrl(t.logo_media) },
      appt: { date: a.date, start: a.start, dur: a.dur, status: a.status, confirmed: !!a.confirmed_at, services: svcs.map((x) => x.name), serviceIds: ids.map(String), staffName: st ? st.name : '', staffId: String(a.staff_id), price: toReais(a.price) },
      canChange: canChange(t, a), cancelHours: sched.rulesOf(t).cancelHours, maxDays: sched.rulesOf(t).maxDays, timezone: sched.rulesOf(t).timezone,
      bookingOpen: canBook(t),
      deposit: a.deposit_cents > 0 ? { amount: toReais(a.deposit_cents), status: a.deposit_status, policy: t.deposit_policy || '',
        pix: a.deposit_status === 'pendente' && a.status === 'confirmado' && t.pix_key ? pixPayload({ key: t.pix_key, name: t.pix_name || t.name, city: t.pix_city || t.city, amount: toReais(a.deposit_cents), txid: 'AG' + a.id }) : null } : null,
    };
  };
  add('GET', '/api/public/appt/:token', async (ctx) => {
    if (!(await allow(db, 'appt-get:' + ctx.ip, 60, 60e3))) throw new HttpError(429, 'Muitas requisições seguidas. Tente de novo em um minuto.');
    const { a, t } = await apptByToken(ctx.params.token);
    return apptView(a, t);
  });
  add('GET', '/api/public/appt/:token/ics', async (ctx) => {
    const { a, t } = await apptByToken(ctx.params.token);
    const v = await apptView(a, t);
    return { __raw: { type: 'text/calendar; charset=utf-8', filename: 'agendamento.ics', body: icsFor({
      uid: `agendamento-${a.id}@agendai`, date: a.date, start: a.start, dur: a.dur, timezone: v.timezone,
      title: `${v.appt.services.join(' + ') || 'Atendimento'} em ${t.name}`,
      description: `Com ${v.appt.staffName}. Para confirmar, cancelar ou remarcar: ${publicOrigin(ctx)}/a/${a.manage_token}`,
      location: [t.address, t.city].filter(Boolean).join(', '), cancelled: a.status === 'cancelado',
    }) } };
  });
  add('POST', '/api/public/appt/:token/confirm', async (ctx) => {
    if (!(await allow(db, 'appt-post:' + ctx.ip, 30, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde.');
    const { a, t } = await apptByToken(ctx.params.token);
    if (a.status !== 'confirmado') throw bad('Esse agendamento não está mais ativo.');
    if (!a.confirmed_at) {
      await db.run('UPDATE appointments SET confirmed_at = ? WHERE id = ?', new Date().toISOString(), a.id);
      await audit(db, ctx, 'cliente.confirmar_presenca', { tenantId: t.id, target: 'appointments:' + a.id });
    }
    return apptView({ ...a, confirmed_at: a.confirmed_at || new Date().toISOString() }, t);
  });
  add('POST', '/api/public/appt/:token/cancel', async (ctx) => {
    if (!(await allow(db, 'appt-post:' + ctx.ip, 30, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde.');
    const { a, t } = await apptByToken(ctx.params.token);
    if (!canChange(t, a)) throw bad(a.status !== 'confirmado' ? 'Esse agendamento não está mais ativo.' : `Pelo link, dá para cancelar até ${sched.rulesOf(t).cancelHours}h antes. Fale com o estabelecimento.`);
    await db.tx(async (q) => {
      await q.run("UPDATE appointments SET status = 'cancelado', status_at = ? WHERE id = ? AND status = 'confirmado'", new Date().toISOString(), a.id);
      await cancelReminders(q, t.id, a.id);
      await audit(q, ctx, 'cliente.cancelar', { tenantId: t.id, target: 'appointments:' + a.id });
    });
    const freed = await waitlistMatches(db, t.id, a);
    await notify('agendamento.cancelado', { barbearia: { slug: t.slug, nome: t.name }, origem: 'cliente', agendamento: { id: String(a.id), data: a.date, hora: hm(a.start) }, listaDeEspera: freed.length });
    return apptView({ ...a, status: 'cancelado' }, t);
  });
  add('POST', '/api/public/appt/:token/reschedule', async (ctx) => {
    if (!(await allow(db, 'appt-post:' + ctx.ip, 30, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde.');
    const { a, t } = await apptByToken(ctx.params.token);
    if (!canChange(t, a)) throw bad(a.status !== 'confirmado' ? 'Esse agendamento não está mais ativo.' : `Pelo link, dá para remarcar até ${sched.rulesOf(t).cancelHours}h antes. Fale com o estabelecimento.`);
    if (!canBook(t)) throw forbidden('O agendamento online deste estabelecimento está pausado. Chame no WhatsApp.');
    const b = ctx.body, R = sched.rulesOf(t);
    checkDateRange(b.date, t);
    const start = int(b.start, 'horário', { min: 0, max: 1439 });
    if (b.date === today(R.timezone) && start < nowMin(R.timezone) + R.minNoticeMin) throw bad('Esse horário já passou ou está perto demais. Escolha outro.');
    const sids = JSON.parse(a.service_ids || '[]').map(Number);
    const wanted = b.staffId === 'any' || b.staffId == null ? 'any' : id(b.staffId);
    await db.tx(async (q) => {
      let staffId = wanted;
      if (wanted === 'any') {
        const s = (await sched.slots(q, t, b.date, a.dur, 'any', sids)).find((x) => x.t === start);
        if (!s) throw conflict('Esse horário acabou de ser ocupado. Escolha outro.');
        staffId = Number(s.staffId);
      } else {
        const err = await sched.check(q, t, b.date, start, a.dur, wanted, a.id, 'O profissional', { serviceIds: sids });
        if (err) throw conflict('Esse horário não está disponível. Escolha outro.');
      }
      await q.run("UPDATE appointments SET date = ?, start = ?, staff_id = ?, confirmed_at = NULL WHERE id = ?", b.date, start, staffId, a.id);
      await rescheduleReminders(q, t.id, { id: a.id, date: b.date, start }, R.timezone);
      await audit(q, ctx, 'cliente.remarcar', { tenantId: t.id, target: 'appointments:' + a.id, meta: { de: `${a.date} ${hm(a.start)}`, para: `${b.date} ${hm(start)}` } });
    });
    await notify('agendamento.remarcado', { barbearia: { slug: t.slug, nome: t.name }, origem: 'cliente', agendamento: { id: String(a.id), de: `${a.date} ${hm(a.start)}`, para: `${b.date} ${hm(start)}` } });
    return apptView(await db.get('SELECT * FROM appointments WHERE id = ?', a.id), t);
  });

  // ---------- avaliação pelo link do atendimento (v1.3.0/P0-5) ----------
  // O cliente recebe /avaliar/<token> depois de um atendimento concluído. O
  // token é aleatório (24 bytes) e vale para UMA avaliação, por 60 dias. A
  // avaliação nasce com source = 'cliente', ligada ao atendimento e ao
  // cliente, e é a única que entra na nota média da página.
  const REVIEW_TTL_DAYS = 60;
  const reviewByToken = async (token) => {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) throw notFound('Esse link de avaliação não existe.');
    const r = await db.get(`SELECT rr.*, a.date AS appt_date, a.status AS appt_status, a.service_ids, c.name AS client_name,
        t.name AS shop_name, t.slug AS shop_slug, t.google_review_url
      FROM review_requests rr JOIN appointments a ON a.id = rr.appointment_id JOIN clients c ON c.id = rr.client_id
      JOIN tenants t ON t.id = rr.tenant_id WHERE rr.token = ?`, token);
    if (!r) throw notFound('Esse link de avaliação não existe.');
    const ageDays = (Date.now() - Date.parse(r.created_at)) / 864e5;
    return { r, expired: !(ageDays <= REVIEW_TTL_DAYS), answered: r.status === 'respondido' };
  };
  // "Maria S." por padrão: a página pública mostra o primeiro nome e a
  // inicial do sobrenome, e o cliente pode trocar antes de enviar.
  const publicName = (full) => {
    const p = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length || /^cliente removido$/i.test(String(full).trim())) return '';
    return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : p[0];
  };
  add('GET', '/api/public/review/:token', async (ctx) => {
    if (!(await allow(db, 'review-get:' + ctx.ip, 60, 60e3))) throw new HttpError(429, 'Muitas requisições seguidas. Tente de novo em um minuto.');
    const { r, expired, answered } = await reviewByToken(ctx.params.token);
    const ids = JSON.parse(r.service_ids || '[]').map(Number).filter(Number.isInteger);
    const svcs = ids.length ? await db.all(`SELECT id, name FROM services WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`, r.tenant_id, ...ids) : [];
    return {
      shop: { name: r.shop_name, slug: r.shop_slug }, date: r.appt_date, services: svcs.map((x) => x.name),
      suggestedName: publicName(r.client_name), answered, expired, open: !answered && !expired && r.appt_status === 'concluido',
      googleReviewUrl: r.google_review_url || '',
    };
  });
  add('POST', '/api/public/review/:token', async (ctx) => {
    if (!(await allow(db, 'review-post:' + ctx.ip, 10, 3600e3))) throw new HttpError(429, 'Muitas tentativas seguidas. Tente de novo mais tarde.');
    const { r, expired, answered } = await reviewByToken(ctx.params.token);
    if (answered) throw conflict('Este atendimento já foi avaliado. Obrigado!');
    if (expired) throw bad('Este link de avaliação expirou.');
    if (r.appt_status !== 'concluido') throw bad('Este atendimento não está mais marcado como concluído.');
    const b = ctx.body;
    const stars = int(b.stars, 'a nota', { min: 1, max: 5 });
    const text = str(b.text, 'o comentário', { min: 2, max: 500 });
    const name = str(b.name, 'o nome que aparece na página', { min: 2, max: 60 });
    const tz = (await db.get('SELECT timezone FROM tenants WHERE id = ?', r.tenant_id))?.timezone;
    const reviewId = await db.tx(async (q) => {
      const ins = await q.run("INSERT INTO reviews (tenant_id, name, date, stars, text, source, appointment_id, client_id) VALUES (?,?,?,?,?, 'cliente', ?, ?)",
        r.tenant_id, name, today(tz), stars, text, r.appointment_id, r.client_id);
      const id2 = Number(ins.lastInsertRowid);
      const up = await q.run("UPDATE review_requests SET prev_status = status, status = 'respondido', review_id = ? WHERE id = ? AND status != 'respondido'", id2, r.id);
      if (!up.changes) throw conflict('Este atendimento já foi avaliado. Obrigado!');
      return id2;
    });
    return { ok: true, reviewId: String(reviewId), googleReviewUrl: r.google_review_url || '' };
  });

  // ---------- conta ----------
  // CORREÇÃO (06/12/2026, P1/M15): limite por conta no login + tempo igual
  // para e-mail inexistente. Antes, só o IP limitava: um atacante podia
  // tentar a mesma conta de vários IPs. E, sem o usuário, a verificação de
  // senha nem rodava, a resposta era mais rápida e dava para enumerar
  // e-mails por tempo. Agora a verificação sempre roda (contra um hash
  // falso quando não há usuário), então o tempo é o mesmo nos dois casos.
  // O hash falso é um scrypt válido de uma senha que ninguém conhece.
  const DUMMY_HASH = 'scrypt$lpCK1gBIdlr5qffktAQHTQ==$oUse6Zw9qp9F8UEyB8jeqQhaRczI1k88R105u5LRvoTL3K3DlyGChxB2vgOc8/HshNkHT7Pi7Iu0kYHA9ppEYQ==';
  add('POST', '/api/auth/login', async (ctx) => {
    if (!(await allow(db, 'login:' + ctx.ip, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
    const e = String(ctx.body.email || '').trim().toLowerCase();
    if (e && !(await allow(db, 'login-email:' + e, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas para este e-mail. Espere 15 minutos e tente de novo.');
    const u = await db.get('SELECT * FROM users WHERE email = ?', e);
    if (!verifyPassword(String(ctx.body.password || ''), u ? u.pass_hash : DUMMY_HASH) || !u) throw unauthorized('E-mail ou senha não conferem. Confira os dados e tente de novo.');
    if (u.active === 0) throw unauthorized('Esse acesso foi desativado. Fale com o responsável pelo estabelecimento.');
    // v1.3.5 (lote 5): com verificação em duas etapas, a senha certa só
    // devolve um ticket de 5 minutos; a sessão nasce em /api/auth/2fa/login.
    const ticket = deps.twoFactorTicket ? deps.twoFactorTicket(u) : null;
    if (ticket) return { needTotp: true, ticket };
    if (u.tenant_id) await db.run('UPDATE tenants SET last_access = ? WHERE id = ?', today(), u.tenant_id);
    await session.start(ctx, u);
    await audit(db, { ...ctx, user: u }, 'login');
    // mustChangePassword: true quando a senha foi gerada pelo admin e ainda
    // não foi trocada. O painel pode usar isso para pedir a troca no acesso.
    // emailVerified: false enquanto o dono não confirmar o e-mail (P2/M6).
    // termsPending (v1.3.0): o dono ainda não aceitou a versão vigente dos
    // Termos e do Aviso de privacidade.
    return { role: u.role, mustChangePassword: !!u.must_change, emailVerified: !!u.email_verified,
      termsPending: u.role !== 'admin' && u.terms_version !== TERMS_VERSION };
  });

  add('POST', '/api/auth/logout', async (ctx) => { await session.end(ctx); return { ok: true }; });

  // CORREÇÃO (05/12/2026, P0/H6): "sair de todos os dispositivos", apaga
  // todas as sessões do usuário no servidor, inclusive a atual.
  add('POST', '/api/auth/logout-all', async (ctx) => { if (ctx.user) await audit(db, ctx, 'sessoes.encerrar_todas'); await session.endAll(ctx); return { ok: true }; });

  // v1.3.0/P0-6: aceite dos Termos de uso e do Aviso de privacidade. O
  // cadastro já pede o aceite; contas criadas pelo admin, e contas antigas,
  // aceitam aqui no primeiro acesso ao painel (o painel responde 403 com
  // code 'terms' até lá). Fica gravada a versão aceita e quando.
  add('POST', '/api/auth/accept-terms', async (ctx) => {
    if (!ctx.user) throw unauthorized();
    if (ctx.body.accept !== true) throw bad('Para continuar, marque que leu e aceita os Termos de uso e o Aviso de privacidade.');
    await db.run('UPDATE users SET terms_version = ?, terms_accepted_at = ? WHERE id = ?', TERMS_VERSION, new Date().toISOString(), ctx.user.id);
    await audit(db, ctx, 'termos.aceitar', { meta: { versao: TERMS_VERSION } });
    return { ok: true, termsVersion: TERMS_VERSION };
  });

  add('POST', '/api/auth/signup', async (ctx) => {
    if (!(await allow(db, 'signup:' + ctx.ip, 5, 3600e3))) throw new HttpError(429, 'Muitos cadastros seguidos deste endereço. Tente de novo mais tarde.');
    const b = ctx.body;
    const business = str(b.business, 'o nome do negócio', { min: 2, max: 60 });
    const ownerName = str(b.ownerName, 'seu nome', { min: 2, max: 60 });
    const em = vEmail(b.email);
    const password = strongPassword(b.password, 'a senha');
    // v1.3.0/P0-6: aceite explícito (caixa desmarcada por padrão no formulário).
    if (b.acceptTerms !== true) throw bad('Para criar a conta, marque que leu e aceita os Termos de uso e o Aviso de privacidade.');
    const { tenantId } = await createTenant(db, { name: business, slug: b.slug, email: em, password, ownerName, termsVersion: TERMS_VERSION, niche: nicheOf(b.niche), starter: true });
    if (b.ref && deps.applyReferral) await deps.applyReferral(tenantId, b.ref);
    const newUser = await db.get('SELECT * FROM users WHERE tenant_id = ?', tenantId);
    await session.start(ctx, newUser);
    await audit(db, { ...ctx, user: newUser }, 'conta.cadastro', { tenantId, meta: { termos: TERMS_VERSION } });
    // CORREÇÃO (06/12/2026, P2/M6): o cadastro já cria o token de
    // verificação e tenta entregá-lo pelo canal configurado. Sem provedor
    // de e-mail, o código não chega, o painel mostra o aviso e o dono
    // pede outro código em "Reenviar código" quando o canal existir.
    await sendVerificationToken(em);
    return { ok: true };
  });

  // ---------- verificação de e-mail (P2/M6) ----------
  // A verificação não bloqueia nada: é um sinal de confiança, não uma
  // trava, sem provedor SMTP, travar o cadastro deixaria todo mundo
  // para fora. O painel mostra o aviso enquanto o e-mail não for
  // confirmado, e o fluxo inteiro (token, endpoints, flag) já está pronto
  // para o dia em que o SMTP for escolhido.
  add('POST', '/api/auth/verify-email', async (ctx) => {
    if (!(await allow(db, 'verify-email:' + ctx.ip, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
    const email = vEmail(ctx.body.email);
    const token = str(ctx.body.token, 'o código de confirmação', { min: 10, max: 200 });
    const row = await db.get('SELECT * FROM email_verifications WHERE email = ?', email);
    if (!row || row.expires_at < Date.now() || !verifyResetToken(token, row.token_hash)) {
      throw bad('O código expirou ou não é válido. Peça outro código.');
    }
    await db.tx(async (q) => {
      await q.run('UPDATE users SET email_verified = 1 WHERE email = ?', email);
      await q.run('DELETE FROM email_verifications WHERE email = ?', email);
    });
    return { ok: true };
  });

  add('POST', '/api/auth/resend-verification', async (ctx) => {
    if (!(await allow(db, 'resend-verify:' + ctx.ip, 5, 3600e3))) throw new HttpError(429, 'Muitas tentativas. Tente de novo mais tarde.');
    let email = '';
    try { email = vEmail(ctx.body.email); } catch { return { ok: true }; }
    if (!(await allow(db, 'resend-verify-email:' + email, 5, 3600e3))) throw new HttpError(429, 'Muitas tentativas para este e-mail. Tente de novo mais tarde.');
    const u = await db.get('SELECT id FROM users WHERE email = ? AND email_verified = 0', email);
    if (u) await sendVerificationToken(email);
    return { ok: true };
  });

  // ---------- recuperação de senha (C4) ----------
  add('POST', '/api/auth/forgot', async (ctx) => {
    if (!(await allow(db, 'forgot:' + ctx.ip, 5, 3600e3))) throw new HttpError(429, 'Muitas tentativas. Tente de novo mais tarde.');
    let email = '';
    try { email = vEmail(ctx.body.email); } catch { return { ok: true }; }
    // CORREÇÃO (06/12/2026, P2/M6): limite por e-mail, além do por IP.
    // Antes, trocar de IP zerava o limite e o mesmo e-mail recebia
    // tokens sem parar, um jeito de encher a caixa de entrada de alguém
    // ou de forçar o canal de entrega.
    if (!(await allow(db, 'forgot-email:' + email, 5, 3600e3))) throw new HttpError(429, 'Muitas tentativas para este e-mail. Tente de novo mais tarde.');
    const u = await db.get('SELECT id FROM users WHERE email = ?', email);
    if (u) {
      const token = generateResetToken();
      const expiresAt = Date.now() + 3600e3; // 1 hora, uso único
      await db.run(
        'INSERT INTO password_resets (email, token_hash, expires_at, created_at) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = excluded.created_at',
        email, hashResetToken(token), expiresAt, new Date().toISOString());
      await deliverSecretToken(email, token, expiresAt, 'reset');
    }
    return { ok: true };
  });

  add('POST', '/api/auth/reset', async (ctx) => {
    if (!(await allow(db, 'reset:' + ctx.ip, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
    const email = vEmail(ctx.body.email);
    const token = str(ctx.body.token, 'o código de recuperação', { min: 10, max: 200 });
    const next = strongPassword(ctx.body.next, 'a nova senha');
    const row = await db.get('SELECT * FROM password_resets WHERE email = ?', email);
    if (!row || row.expires_at < Date.now() || !verifyResetToken(token, row.token_hash)) {
      throw bad('O link de recuperação expirou ou não é válido. Peça outro em "Esqueci a senha".');
    }
    const u = await db.get('SELECT * FROM users WHERE email = ?', email);
    if (!u) throw bad('O link de recuperação expirou ou não é válido. Peça outro em "Esqueci a senha".');
    await db.tx(async (q) => {
      await q.run('UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?', hashPassword(next), u.id);
      await q.run('DELETE FROM password_resets WHERE email = ?', email);
      // CORREÇÃO (05/12/2026, P0/H6): trocar a senha por recuperação também
      // derruba as sessões ativas.
      await q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      await audit(q, { ...ctx, user: u }, 'senha.recuperar');
    });
    return { ok: true };
  });

  add('PUT', '/api/auth/password', async (ctx) => {
    const u = ctx.user;
    if (!u) throw unauthorized();
    // CORREÇÃO (06/12/2026, P2/M14): trocar a senha sem limite deixava
    // adivinhar a senha atual à força. 10 tentativas a cada 15 min, por IP
    // e por conta, o limite é checado antes de verificar a senha atual,
    // para a tentativa errada contar também.
    if (!(await allow(db, 'password:' + ctx.ip, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
    if (!(await allow(db, 'password-user:' + u.id, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas para esta conta. Espere 15 minutos e tente de novo.');
    if (!verifyPassword(String(ctx.body.current || ''), u.pass_hash)) throw bad('A senha atual não confere.');
    const next = strongPassword(ctx.body.next, 'a nova senha');
    // CORREÇÃO (05/12/2026, P0/H6): trocar a senha é rotação, todas as
    // outras sessões morrem e uma sessão nova nasce aqui. A sessão atual
    // continua porque o cookie é substituído pela nova logo abaixo.
    await db.tx(async (q) => {
      await q.run('UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?', hashPassword(next), u.id);
      await q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      await audit(q, ctx, 'senha.trocar');
    });
    await session.start(ctx, await db.get('SELECT * FROM users WHERE id = ?', u.id));
    return { ok: true };
  });
}
