// v1.3.5 (lote 5): recursos de plataforma.
//
// - Subdomínio e domínio próprio com HTTPS automático (Caddy on_demand_tls
//   pergunta em /api/tls/permitido se pode emitir o certificado).
// - Personalização da página pública (cor, faixa de topo, sobre, Instagram,
//   seções visíveis).
// - Verificação em duas etapas (TOTP) para qualquer login; obrigatória para
//   o admin da plataforma com ADMIN_REQUIRE_2FA=1.
// - Chaves de API por conta (/api/v1) e webhooks por conta, assinados e com
//   novas tentativas.
// - TV de chamada (/tv/<token>) para a recepção.
// - Indicações (link de cadastro com código) e suporte (chamados).
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { HttpError, bad, notFound, forbidden, unauthorized, conflict, str, optStr, id as vId } from './http.js';
import { allow } from './ratelimit.js';
import { audit } from './audit.js';
import { verifyPassword, signToken, readToken, passwordVersion } from './auth.js';
import { encryptJson, decryptJson, assertPublicUrl } from './wa.js';
import { newTotpSecret, verifyTotp, otpauthUri, newRecoveryCodes, hashRecovery } from './totp.js';
import { getBrand, getSetting, setSetting } from './db.js';
import { cleanSite, mapShop, mapShopPrivate, mapService, refreshStatus, mapPayment } from './model.js';
import { TERMS_VERSION } from './legal.js';
import { today, nowMin, addD, isDate, hm, toReais, RESERVED_SLUGS } from './util.js';
import * as sched from './schedule.js';

// ---------------------------------------------------------------------------
// Webhooks da conta
// ---------------------------------------------------------------------------
export const HOOK_EVENTS = {
  'agendamento.criado': 'Agendamento criado (página, painel ou API)',
  'agendamento.remarcado': 'Agendamento remarcado',
  'agendamento.cancelado': 'Agendamento cancelado',
  'agendamento.confirmado_cliente': 'Cliente confirmou presença',
  'agendamento.chegada': 'Cliente chegou (recepção)',
  'agendamento.chamado': 'Cliente chamado na TV',
  'agendamento.concluido': 'Atendimento concluído',
  'agendamento.falta': 'Cliente faltou',
  'agendamento.reaberto': 'Atendimento reaberto',
  'pagamento.registrado': 'Recebimento registrado no caixa',
  'pagamento.estornado': 'Recebimento estornado',
  'orcamento.aprovado': 'Orçamento aprovado pelo cliente',
  'orcamento.recusado': 'Orçamento recusado pelo cliente',
};
const BACKOFF_S = [60, 300, 1800, 7200, 21600];
const MAX_ATTEMPTS = BACKOFF_S.length + 1;
const DISABLE_AFTER = 20; // falhas seguidas até o webhook ser pausado

// Dados de um agendamento no formato da API e dos webhooks (os mesmos
// campos nos dois lugares).
async function apptPayloads(db, tid, rows) {
  if (!rows.length) return [];
  const [svcs, staff] = await Promise.all([
    db.all('SELECT id, name FROM services WHERE tenant_id = ?', tid),
    db.all('SELECT id, name FROM staff WHERE tenant_id = ?', tid),
  ]);
  const sName = new Map(svcs.map((s) => [s.id, s.name])), stName = new Map(staff.map((s) => [s.id, s.name]));
  const cids = [...new Set(rows.map((r) => r.client_id).filter(Boolean))];
  const clients = cids.length ? await db.all(`SELECT id, name, phone FROM clients WHERE tenant_id = ? AND id IN (${cids.map(() => '?').join(',')})`, tid, ...cids) : [];
  const cMap = new Map(clients.map((c) => [c.id, c]));
  return rows.map((r) => {
    let ids = []; try { ids = JSON.parse(r.service_ids || '[]'); } catch { /* vazio */ }
    const c = cMap.get(r.client_id);
    return {
      id: String(r.id), data: r.date, inicio: hm(r.start), fim: hm(r.start + r.dur), duracaoMin: r.dur, status: r.status, origem: r.source,
      valor: toReais(r.price), sinal: r.deposit_cents ? { valor: toReais(r.deposit_cents), status: r.deposit_status } : null,
      profissional: { id: String(r.staff_id), nome: stName.get(r.staff_id) || '' },
      servicos: ids.map((x) => ({ id: String(x), nome: sName.get(Number(x)) || '' })),
      cliente: c ? { id: String(c.id), nome: c.name, telefone: c.phone || '' } : null,
      criadoEm: r.created_at, confirmadoEm: r.confirmed_at || null, chegouEm: r.checked_in_at || null, chamadoEm: r.called_at || null,
    };
  });
}

export function createHooks({ db, secret, wait = false }) {
  const sign = (whSecret, ts, body) => 'sha256=' + crypto.createHmac('sha256', whSecret).update(ts + '.' + body).digest('hex');

  async function attempt(d) {
    const wh = await db.get('SELECT * FROM tenant_webhooks WHERE id = ?', d.webhook_id);
    if (!wh) { await db.run("UPDATE webhook_deliveries SET status = 'falhou', last_error = 'webhook removido' WHERE id = ?", d.id); return { ok: false }; }
    const creds = decryptJson(wh.secret_enc, secret);
    const ts = String(Math.floor(Date.now() / 1000));
    let status = 0, error = null;
    try {
      await assertPublicUrl(wh.url);
      const r = await fetch(wh.url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: {
        'Content-Type': 'application/json', 'User-Agent': 'Agendai-Webhook/1', 'X-Agendai-Event': d.event, 'X-Agendai-Delivery': String(d.id),
        'X-Agendai-Timestamp': ts, 'X-Agendai-Signature': sign(creds.secret || '', ts, d.payload) }, body: d.payload });
      status = r.status;
      if (!r.ok) error = `O endereço respondeu ${r.status}.`;
    } catch (e) { error = e.name === 'TimeoutError' ? 'Sem resposta em 8 segundos.' : e.message; }
    const attempts = d.attempts + 1, now = new Date().toISOString();
    if (!error) {
      await db.run("UPDATE webhook_deliveries SET status = 'enviado', attempts = ?, response_status = ?, sent_at = ?, last_error = NULL WHERE id = ?", attempts, status, now, d.id);
      await db.run("UPDATE tenant_webhooks SET last_status = 'ok', last_at = ?, fail_streak = 0 WHERE id = ?", now, wh.id);
      return { ok: true, status };
    }
    const done = attempts >= MAX_ATTEMPTS || d.event === 'teste';
    await db.run('UPDATE webhook_deliveries SET status = ?, attempts = ?, response_status = ?, last_error = ?, next_at = ? WHERE id = ?',
      done ? 'falhou' : 'pendente', attempts, status || null, error.slice(0, 300), Date.now() + (BACKOFF_S[attempts - 1] || 0) * 1000, d.id);
    const streak = (wh.fail_streak || 0) + 1;
    await db.run('UPDATE tenant_webhooks SET last_status = ?, last_at = ?, fail_streak = ?, active = ? WHERE id = ?', error.slice(0, 300), now, streak, streak >= DISABLE_AFTER ? 0 : wh.active, wh.id);
    return { ok: false, status, error };
  }

  // Pega uma entrega pendente de forma atômica (várias instâncias não
  // mandam a mesma entrega duas vezes).
  async function claim(d) {
    const r = await db.run("UPDATE webhook_deliveries SET status = 'enviando', next_at = ? WHERE id = ? AND status = 'pendente'", Date.now() + 10 * 60e3, d.id);
    return (r.changes ?? r.rowsAffected ?? 0) > 0;
  }

  async function processDue({ tenantId = null, limit = 50 } = {}) {
    // Entregas presas em "enviando" (instância caiu no meio) voltam à fila.
    await db.run("UPDATE webhook_deliveries SET status = 'pendente' WHERE status = 'enviando' AND next_at < ?", Date.now());
    const rows = tenantId
      ? await db.all("SELECT * FROM webhook_deliveries WHERE status = 'pendente' AND next_at <= ? AND tenant_id = ? ORDER BY id LIMIT ?", Date.now(), tenantId, limit)
      : await db.all("SELECT * FROM webhook_deliveries WHERE status = 'pendente' AND next_at <= ? ORDER BY id LIMIT ?", Date.now(), limit);
    let sent = 0, failed = 0;
    for (const d of rows) {
      if (!(await claim(d))) continue;
      const r = await attempt(d);
      if (r.ok) sent++; else failed++;
    }
    return { sent, failed };
  }

  async function enqueue(tid, event, dados, { onlyWebhookId = null } = {}) {
    const hooks = onlyWebhookId
      ? await db.all('SELECT * FROM tenant_webhooks WHERE id = ? AND tenant_id = ?', onlyWebhookId, tid)
      : await db.all('SELECT * FROM tenant_webhooks WHERE tenant_id = ? AND active = 1', tid);
    const t = await db.get('SELECT slug, name FROM tenants WHERE id = ?', tid);
    const eventId = 'evt_' + crypto.randomBytes(12).toString('base64url');
    const ids = [];
    for (const h of hooks) {
      let evs = ['*']; try { evs = JSON.parse(h.events); } catch { /* todos */ }
      if (!onlyWebhookId && !evs.includes('*') && !evs.includes(event)) continue;
      const payload = JSON.stringify({ id: eventId, evento: event, criadoEm: new Date().toISOString(), conta: { slug: t?.slug, nome: t?.name }, dados });
      const r = await db.run('INSERT INTO webhook_deliveries (tenant_id, webhook_id, event, payload, next_at, created_at) VALUES (?,?,?,?,?,?)', tid, h.id, event, payload, Date.now(), new Date().toISOString());
      ids.push(Number(r.lastInsertRowid));
    }
    return ids;
  }

  async function emit(tid, event, dados) {
    if (!tid) return;
    const ids = await enqueue(tid, event, dados);
    if (!ids.length) return;
    // Primeira tentativa já, sem esperar o próximo ciclo. Na Vercel a função
    // congela depois da resposta, então lá a gente espera.
    const p = processDue({ tenantId: tid, limit: 20 }).catch((e) => console.error('[webhooks]', e.message));
    if (wait) await p;
  }

  async function emitAppt(tid, event, apptId) {
    const row = await db.get('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', Number(apptId), tid);
    if (!row) return;
    const [p] = await apptPayloads(db, tid, [row]);
    await emit(tid, event, { agendamento: p });
  }

  async function test(tid, webhookId) {
    const [did] = await enqueue(tid, 'teste', { mensagem: 'Teste de webhook do Agendaí. Se você recebeu isso, está tudo certo.' }, { onlyWebhookId: webhookId });
    if (!did) return { ok: false, error: 'Webhook não encontrado.' };
    const d = await db.get('SELECT * FROM webhook_deliveries WHERE id = ?', did);
    await claim(d);
    return attempt(d);
  }

  return { emit, emitAppt, processDue, test };
}

// Depois de certas rotas, dispara o evento correspondente. A chave é
// "MÉTODO padrão" da rota, como registrada em add().
export function hookRoutes(db, hooks) {
  const byToken = (token) => db.get('SELECT id, tenant_id FROM appointments WHERE manage_token = ?', token);
  return {
    'POST /api/public/:slug/book': async (ctx, r) => {
      const t = await db.get('SELECT id FROM tenants WHERE slug = ?', ctx.params.slug);
      if (t && r?.appointment?.id) await hooks.emitAppt(t.id, 'agendamento.criado', r.appointment.id);
    },
    'POST /api/app/appointments': async (ctx, r) => { if (r?.appointment?.id) await hooks.emitAppt(ctx.user.tenant_id, 'agendamento.criado', r.appointment.id); },
    'PATCH /api/app/appointments/:id': async (ctx) => {
      const b = ctx.body, map = { cancelado: 'agendamento.cancelado', concluido: 'agendamento.concluido', faltou: 'agendamento.falta', confirmado: 'agendamento.reaberto' };
      const ev = b.arrived !== undefined ? (b.arrived ? 'agendamento.chegada' : null) : b.status !== undefined ? map[b.status] : 'agendamento.remarcado';
      if (ev) await hooks.emitAppt(ctx.user.tenant_id, ev, ctx.params.id);
    },
    'POST /api/app/appointments/:id/call': async (ctx) => hooks.emitAppt(ctx.user.tenant_id, 'agendamento.chamado', ctx.params.id),
    'POST /api/public/appt/:token/confirm': async (ctx) => { const a = await byToken(ctx.params.token); if (a) await hooks.emitAppt(a.tenant_id, 'agendamento.confirmado_cliente', a.id); },
    'POST /api/public/appt/:token/cancel': async (ctx) => { const a = await byToken(ctx.params.token); if (a) await hooks.emitAppt(a.tenant_id, 'agendamento.cancelado', a.id); },
    'POST /api/public/appt/:token/reschedule': async (ctx) => { const a = await byToken(ctx.params.token); if (a) await hooks.emitAppt(a.tenant_id, 'agendamento.remarcado', a.id); },
    'POST /api/app/payments': async (ctx, r) => { if (r?.payment) await hooks.emit(ctx.user.tenant_id, 'pagamento.registrado', { pagamento: r.payment }); },
    'POST /api/app/payments/:id/void': async (ctx, r) => { if (r?.payment) await hooks.emit(ctx.user.tenant_id, 'pagamento.estornado', { pagamento: r.payment }); },
    'POST /api/public/quote/:token/:decision': async (ctx) => {
      const q = await db.get('SELECT * FROM quotes WHERE token = ?', ctx.params.token);
      if (q && ['aprovado', 'recusado'].includes(q.status)) {
        const c = await db.get('SELECT id, name FROM clients WHERE id = ?', q.client_id);
        await hooks.emit(q.tenant_id, 'orcamento.' + q.status, { orcamento: { id: String(q.id), total: toReais(q.total), status: q.status, cliente: c ? { id: String(c.id), nome: c.name } : null } });
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Domínios
// ---------------------------------------------------------------------------
const HOST_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const normalizeHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');

// Confere se o domínio aponta para o servidor: CNAME para o alvo, ou os
// mesmos endereços IP do alvo.
export async function domainPointsTo(domain, target, resolver = dns) {
  const cn = await resolver.resolveCname(domain).catch(() => []);
  if (cn.some((c) => normalizeHost(c) === target)) return true;
  const ips = async (h) => [...(await resolver.resolve4(h).catch(() => [])), ...(await resolver.resolve6(h).catch(() => []))];
  const [a, b] = await Promise.all([ips(domain), ips(target)]);
  return a.length > 0 && a.every((x) => b.includes(x));
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------
export function registerPlatform(add, deps, guards) {
  const { db, session, siteUrl, publicOrigin, secret, notify, hooks, callRoute, env = process.env } = deps;
  const { member, owner, mustOwnStaff } = guards;
  const BASE_DOMAIN = (env.BASE_DOMAIN || '').toLowerCase();
  const APP_HOST = (() => { try { return new URL(env.PUBLIC_URL).hostname.toLowerCase(); } catch { return ''; } })();
  const DOMAIN_TARGET = normalizeHost(env.CUSTOM_DOMAIN_TARGET || APP_HOST);
  const fakeDns = env.NODE_ENV === 'test' && env.DOMAIN_VERIFY_FAKE ? new Set(env.DOMAIN_VERIFY_FAKE.split(',').map(normalizeHost)) : null;

  // ---------- HTTPS automático ----------
  // O Caddy (on_demand_tls) pergunta aqui antes de pedir um certificado.
  // Só libera o endereço do app, subdomínios de contas que existem e
  // domínios próprios já verificados: sem isso, qualquer um apontaria um
  // domínio para o servidor e faria o Caddy pedir certificados à vontade.
  add('GET', '/api/tls/permitido', async (ctx) => {
    const d = normalizeHost(ctx.query.get('domain'));
    let okHost = false;
    if (d && (d === APP_HOST || (BASE_DOMAIN && d === BASE_DOMAIN))) okHost = true;
    else if (d && BASE_DOMAIN && d.endsWith('.' + BASE_DOMAIN)) {
      const sub = d.slice(0, -BASE_DOMAIN.length - 1);
      okHost = !sub.includes('.') && !RESERVED_SLUGS.has(sub) && !!(await db.get('SELECT id FROM tenants WHERE slug = ?', sub));
    } else if (d) okHost = !!(await db.get('SELECT id FROM tenants WHERE custom_domain = ? AND domain_verified_at IS NOT NULL', d));
    if (!okHost) throw notFound('Domínio não atendido.');
    return { ok: true };
  });

  // ---------- página: personalização, domínio, TV ----------
  const extraView = (ctx, t) => ({
    site: mapShop(t).site,
    domain: { value: t.custom_domain || '', verified: !!t.domain_verified_at, verifiedAt: t.domain_verified_at || null, target: DOMAIN_TARGET, subdomain: BASE_DOMAIN ? `${t.slug}.${BASE_DOMAIN}` : null },
    tvUrl: t.tv_token ? `${publicOrigin(ctx)}/tv/${t.tv_token}` : null,
  });
  add('GET', '/api/app/site-extra', async (ctx) => extraView(ctx, await owner(ctx)));
  add('PUT', '/api/app/site-style', async (ctx) => {
    const t = await owner(ctx);
    const site = cleanSite(ctx.body);
    await db.run('UPDATE tenants SET site = ? WHERE id = ?', JSON.stringify(site), t.id);
    return { shop: mapShopPrivate(await db.get('SELECT * FROM tenants WHERE id = ?', t.id)) };
  });
  add('PUT', '/api/app/domain', async (ctx) => {
    const t = await owner(ctx);
    const d = normalizeHost(ctx.body.domain);
    if (!d) {
      await db.run('UPDATE tenants SET custom_domain = NULL, domain_verified_at = NULL WHERE id = ?', t.id);
      await audit(db, ctx, 'dominio.remover', { tenantId: t.id });
      return extraView(ctx, await db.get('SELECT * FROM tenants WHERE id = ?', t.id));
    }
    if (!HOST_RE.test(d)) throw bad('Digite só o domínio, por exemplo: agenda.seusite.com.br');
    if (d === APP_HOST || d === DOMAIN_TARGET || (BASE_DOMAIN && (d === BASE_DOMAIN || d.endsWith('.' + BASE_DOMAIN)))) throw bad('Esse domínio é da plataforma. Use um domínio seu.');
    if (await db.get('SELECT id FROM tenants WHERE custom_domain = ? AND id != ?', d, t.id)) throw conflict('Esse domínio já está ligado a outra conta.');
    if (d !== t.custom_domain) await db.run('UPDATE tenants SET custom_domain = ?, domain_verified_at = NULL WHERE id = ?', d, t.id);
    await audit(db, ctx, 'dominio.definir', { tenantId: t.id, meta: { dominio: d } });
    return extraView(ctx, await db.get('SELECT * FROM tenants WHERE id = ?', t.id));
  });
  add('POST', '/api/app/domain/verify', async (ctx) => {
    const t = await owner(ctx);
    if (!t.custom_domain) throw bad('Defina o domínio primeiro.');
    if (!DOMAIN_TARGET && !fakeDns) throw bad('O servidor não tem PUBLIC_URL nem CUSTOM_DOMAIN_TARGET configurado. Fale com o suporte.');
    if (!(await allow(db, 'domain-verify:' + t.id, 20, 3600e3))) throw new HttpError(429, 'Muitas verificações seguidas. Espere um pouco: a mudança no DNS pode levar algumas horas.');
    const okDns = fakeDns ? fakeDns.has(t.custom_domain) : await domainPointsTo(t.custom_domain, DOMAIN_TARGET);
    if (!okDns) throw bad(`O domínio ${t.custom_domain} ainda não aponta para ${DOMAIN_TARGET}. Crie o registro CNAME no seu provedor de domínio; a mudança pode levar algumas horas.`);
    await db.run('UPDATE tenants SET domain_verified_at = ? WHERE id = ?', new Date().toISOString(), t.id);
    await audit(db, ctx, 'dominio.verificar', { tenantId: t.id, meta: { dominio: t.custom_domain } });
    return extraView(ctx, await db.get('SELECT * FROM tenants WHERE id = ?', t.id));
  });
  add('POST', '/api/app/tv', async (ctx) => {
    const t = await owner(ctx);
    await db.run('UPDATE tenants SET tv_token = ? WHERE id = ?', crypto.randomBytes(18).toString('base64url'), t.id);
    await audit(db, ctx, 'tv.gerar_link', { tenantId: t.id });
    return extraView(ctx, await db.get('SELECT * FROM tenants WHERE id = ?', t.id));
  });
  add('DELETE', '/api/app/tv', async (ctx) => {
    const t = await owner(ctx);
    await db.run('UPDATE tenants SET tv_token = NULL WHERE id = ?', t.id);
    await audit(db, ctx, 'tv.desligar', { tenantId: t.id });
    return extraView(ctx, await db.get('SELECT * FROM tenants WHERE id = ?', t.id));
  });

  // ---------- TV de chamada ----------
  // Na TV aparece só o primeiro nome e a inicial do sobrenome (a tela fica
  // na recepção, à vista de todos).
  const shortName = (n) => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] || 'Cliente'; };
  add('POST', '/api/app/appointments/:id/call', async (ctx) => {
    const t = await member(ctx, 'agenda');
    const a = await db.get('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', vId(ctx.params.id), t.id);
    if (!a) throw notFound('Agendamento não encontrado.');
    mustOwnStaff(t, a.staff_id);
    if (a.status !== 'confirmado') throw bad('Só dá para chamar um agendamento ativo.');
    const now = new Date().toISOString();
    await db.run('UPDATE appointments SET called_at = ?, checked_in_at = COALESCE(checked_in_at, ?) WHERE id = ?', now, now, a.id);
    return { ok: true, calledAt: now };
  });
  add('GET', '/api/public/tv/:token', async (ctx) => {
    if (!(await allow(db, 'tv:' + ctx.ip, 60, 60e3))) throw new HttpError(429, 'Muitas consultas. Tente de novo em um minuto.');
    const t = await db.get('SELECT * FROM tenants WHERE tv_token = ?', String(ctx.params.token));
    if (!t || !t.tv_token) throw notFound('Este link de TV foi desligado ou não existe.');
    const R = sched.rulesOf(t), T = today(R.timezone), now = nowMin(R.timezone);
    const rows = await db.all("SELECT a.*, c.name cname, s.name sname FROM appointments a LEFT JOIN clients c ON c.id = a.client_id LEFT JOIN staff s ON s.id = a.staff_id WHERE a.tenant_id = ? AND a.date = ? AND a.status = 'confirmado' ORDER BY a.start", t.id, T);
    const recent = Date.now() - 10 * 60e3;
    const calling = rows.filter((a) => a.called_at && Date.parse(a.called_at) >= recent).sort((x, y) => y.called_at.localeCompare(x.called_at)).slice(0, 3)
      .map((a) => ({ id: String(a.id), name: shortName(a.booked_name || a.cname), staff: shortName(a.sname).split(' ')[0], at: a.called_at }));
    const queue = rows.filter((a) => !a.called_at && (a.checked_in_at || a.start + a.dur >= now - 30)).slice(0, 10)
      .map((a) => ({ name: shortName(a.booked_name || a.cname), staff: shortName(a.sname).split(' ')[0], start: hm(a.start), arrived: !!a.checked_in_at }));
    return { shop: { name: t.name, color: mapShop(t).site.color }, date: T, now: hm(now), calling, queue };
  });

  // ---------- verificação em duas etapas ----------
  const loginResult = (u) => ({ role: u.role, mustChangePassword: !!u.must_change, emailVerified: !!u.email_verified, termsPending: u.role !== 'admin' && u.terms_version !== TERMS_VERSION });
  const recoveryOf = (u) => { try { return JSON.parse(u.totp_recovery || '[]'); } catch { return []; } };
  // Confere TOTP ou código de recuperação; grava o passo usado (o mesmo
  // código não vale duas vezes) ou gasta o código de recuperação.
  async function checkSecondFactor(u, code) {
    const sec = decryptJson(u.totp_secret_enc, secret).secret;
    const step = verifyTotp(sec, code, { lastStep: u.totp_last_step || 0 });
    if (step != null) { await db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, u.id); return 'totp'; }
    const h = hashRecovery(code), list = recoveryOf(u);
    if (String(code || '').replace(/[^a-z0-9]/gi, '').length === 8 && list.includes(h)) {
      await db.run('UPDATE users SET totp_recovery = ? WHERE id = ?', JSON.stringify(list.filter((x) => x !== h)), u.id);
      return 'recuperacao';
    }
    return null;
  }
  const needUser = (ctx) => { if (!ctx.user) throw unauthorized(); return ctx.user; };
  add('GET', '/api/auth/2fa', async (ctx) => {
    const u = needUser(ctx);
    return { enabled: !!u.totp_enabled_at, enabledAt: u.totp_enabled_at || null, recoveryLeft: recoveryOf(u).length, required: u.role === 'admin' && env.ADMIN_REQUIRE_2FA === '1' };
  });
  add('POST', '/api/auth/2fa/setup', async (ctx) => {
    const u = needUser(ctx);
    if (!(await allow(db, '2fa-setup:' + u.id, 10, 3600e3))) throw new HttpError(429, 'Muitas tentativas. Tente de novo mais tarde.');
    if (u.totp_enabled_at) throw bad('A verificação em duas etapas já está ligada.');
    if (!verifyPassword(String(ctx.body.password || ''), u.pass_hash)) throw bad('Senha atual não confere.');
    const s = newTotpSecret();
    await db.run('UPDATE users SET totp_pending_enc = ? WHERE id = ?', encryptJson({ secret: s }, secret), u.id);
    const brand = (await getBrand(db)).name;
    return { secret: s, uri: otpauthUri(s, u.email, brand) };
  });
  add('POST', '/api/auth/2fa/enable', async (ctx) => {
    const u = needUser(ctx);
    if (!(await allow(db, '2fa-enable:' + u.id, 10, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos.');
    const pend = decryptJson(u.totp_pending_enc, secret).secret;
    if (!pend) throw bad('Comece a configuração de novo.');
    const step = verifyTotp(pend, ctx.body.code);
    if (step == null) throw bad('Código não confere. Confira se o relógio do celular está certo e digite o código atual.');
    const codes = newRecoveryCodes();
    await db.run('UPDATE users SET totp_secret_enc = ?, totp_pending_enc = NULL, totp_enabled_at = ?, totp_last_step = ?, totp_recovery = ? WHERE id = ?',
      encryptJson({ secret: pend }, secret), new Date().toISOString(), step, JSON.stringify(codes.map(hashRecovery)), u.id);
    await audit(db, ctx, '2fa.ligar', { tenantId: u.tenant_id });
    return { ok: true, recoveryCodes: codes };
  });
  add('POST', '/api/auth/2fa/disable', async (ctx) => {
    const u = needUser(ctx);
    if (!u.totp_enabled_at) return { ok: true };
    if (u.role === 'admin' && env.ADMIN_REQUIRE_2FA === '1') throw forbidden('Para o admin a verificação em duas etapas é obrigatória neste servidor.');
    if (!(await allow(db, '2fa-disable:' + u.id, 6, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos.');
    if (!verifyPassword(String(ctx.body.password || ''), u.pass_hash)) throw bad('Senha atual não confere.');
    if (!(await checkSecondFactor(u, ctx.body.code))) throw bad('Código não confere.');
    await db.run("UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_enabled_at = NULL, totp_last_step = 0, totp_recovery = '[]' WHERE id = ?", u.id);
    await audit(db, ctx, '2fa.desligar', { tenantId: u.tenant_id });
    return { ok: true };
  });
  // Segunda etapa do login: /api/auth/login devolve um "ticket" de 5
  // minutos quando a conta tem 2FA; a sessão só nasce aqui.
  add('POST', '/api/auth/2fa/login', async (ctx) => {
    const p = readToken(String(ctx.body.ticket || ''), secret);
    if (!p || p.k !== '2fa') throw unauthorized('O tempo para digitar o código acabou. Entre de novo.');
    if (!(await allow(db, '2fa-login:' + p.uid, 6, 15 * 60e3))) throw new HttpError(429, 'Muitas tentativas. Espere 15 minutos e entre de novo.');
    const u = await db.get('SELECT * FROM users WHERE id = ?', p.uid);
    if (!u || passwordVersion(u.pass_hash) !== p.pv || u.active === 0 || !u.totp_enabled_at) throw unauthorized('Entre de novo.');
    const how = await checkSecondFactor(u, ctx.body.code);
    if (!how) throw unauthorized('Código não confere.');
    if (u.tenant_id) await db.run('UPDATE tenants SET last_access = ? WHERE id = ?', today(), u.tenant_id);
    await session.start(ctx, u);
    await audit(db, { ...ctx, user: u }, 'login', { tenantId: u.tenant_id, meta: { segundaEtapa: how } });
    return { ...loginResult(u), recoveryLeft: how === 'recuperacao' ? recoveryOf(u).length - 1 : undefined };
  });
  // Usado pelo /api/auth/login (api-public.js).
  deps.twoFactorTicket = (u) => (u.totp_enabled_at ? signToken({ uid: u.id, pv: passwordVersion(u.pass_hash), k: '2fa', exp: Date.now() + 5 * 60e3 }, secret) : null);

  // ---------- chaves de API ----------
  const mapKey = (k) => ({ id: String(k.id), name: k.name, prefix: k.prefix, scope: k.scope, createdAt: k.created_at, lastUsedAt: k.last_used_at, revokedAt: k.revoked_at });
  const mapHook = (h) => { let ev = ['*']; try { ev = JSON.parse(h.events); } catch { /* */ } return { id: String(h.id), url: h.url, events: ev, active: !!h.active, lastStatus: h.last_status, lastAt: h.last_at, failStreak: h.fail_streak }; };
  add('GET', '/api/app/integrations', async (ctx) => {
    const t = await owner(ctx);
    const [keys, wh] = await Promise.all([
      db.all('SELECT * FROM api_keys WHERE tenant_id = ? ORDER BY id DESC', t.id),
      db.all('SELECT * FROM tenant_webhooks WHERE tenant_id = ? ORDER BY id', t.id),
    ]);
    return { keys: keys.map(mapKey), webhooks: wh.map(mapHook), events: HOOK_EVENTS, apiBase: `${publicOrigin(ctx)}/api/v1` };
  });
  add('POST', '/api/app/api-keys', async (ctx) => {
    const t = await owner(ctx);
    const name = str(ctx.body.name, 'o nome da chave', { min: 2, max: 60 });
    const scope = ctx.body.scope === 'escrita' ? 'escrita' : 'leitura';
    if ((await db.get('SELECT COUNT(*) n FROM api_keys WHERE tenant_id = ? AND revoked_at IS NULL', t.id)).n >= 10) throw bad('Limite de 10 chaves ativas. Revogue uma que não usa mais.');
    const key = 'agk_' + crypto.randomBytes(30).toString('base64url');
    const r = await db.run('INSERT INTO api_keys (tenant_id, name, prefix, key_hash, scope, created_at, created_by) VALUES (?,?,?,?,?,?,?)',
      t.id, name, key.slice(0, 12), crypto.createHash('sha256').update(key).digest('hex'), scope, new Date().toISOString(), ctx.user.id);
    await audit(db, ctx, 'api.criar_chave', { tenantId: t.id, meta: { nome: name, escopo: scope } });
    // A chave completa aparece só agora; no banco fica só o hash.
    return { key, apiKey: mapKey(await db.get('SELECT * FROM api_keys WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  add('DELETE', '/api/app/api-keys/:id', async (ctx) => {
    const t = await owner(ctx);
    const k = await db.get('SELECT * FROM api_keys WHERE id = ? AND tenant_id = ?', vId(ctx.params.id), t.id);
    if (!k) throw notFound('Chave não encontrada.');
    if (!k.revoked_at) await db.run('UPDATE api_keys SET revoked_at = ? WHERE id = ?', new Date().toISOString(), k.id);
    await audit(db, ctx, 'api.revogar_chave', { tenantId: t.id, meta: { prefixo: k.prefix } });
    return { ok: true };
  });

  // ---------- webhooks da conta ----------
  const cleanEvents = (raw) => {
    const list = Array.isArray(raw) ? raw.filter((e) => e === '*' || HOOK_EVENTS[e]) : [];
    return list.includes('*') || !list.length ? ['*'] : [...new Set(list)];
  };
  add('POST', '/api/app/webhooks', async (ctx) => {
    const t = await owner(ctx);
    const url = str(ctx.body.url, 'o endereço', { min: 8, max: 300 });
    try { await assertPublicUrl(url); } catch (e) { throw bad(e.message); }
    if ((await db.get('SELECT COUNT(*) n FROM tenant_webhooks WHERE tenant_id = ?', t.id)).n >= 5) throw bad('Limite de 5 webhooks por conta.');
    const whSecret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
    const r = await db.run('INSERT INTO tenant_webhooks (tenant_id, url, secret_enc, events, created_at) VALUES (?,?,?,?,?)', t.id, url, encryptJson({ secret: whSecret }, secret), JSON.stringify(cleanEvents(ctx.body.events)), new Date().toISOString());
    await audit(db, ctx, 'webhook.criar', { tenantId: t.id });
    return { secret: whSecret, webhook: mapHook(await db.get('SELECT * FROM tenant_webhooks WHERE id = ?', Number(r.lastInsertRowid))) };
  });
  const ownHook = async (t, hid) => { const h = await db.get('SELECT * FROM tenant_webhooks WHERE id = ? AND tenant_id = ?', vId(hid), t.id); if (!h) throw notFound('Webhook não encontrado.'); return h; };
  add('PATCH', '/api/app/webhooks/:id', async (ctx) => {
    const t = await owner(ctx), h = await ownHook(t, ctx.params.id);
    if (ctx.body.events !== undefined) await db.run('UPDATE tenant_webhooks SET events = ? WHERE id = ?', JSON.stringify(cleanEvents(ctx.body.events)), h.id);
    if (ctx.body.active !== undefined) await db.run('UPDATE tenant_webhooks SET active = ?, fail_streak = 0 WHERE id = ?', ctx.body.active ? 1 : 0, h.id);
    return { webhook: mapHook(await db.get('SELECT * FROM tenant_webhooks WHERE id = ?', h.id)) };
  });
  add('DELETE', '/api/app/webhooks/:id', async (ctx) => {
    const t = await owner(ctx), h = await ownHook(t, ctx.params.id);
    await db.run('DELETE FROM webhook_deliveries WHERE webhook_id = ?', h.id);
    await db.run('DELETE FROM tenant_webhooks WHERE id = ?', h.id);
    await audit(db, ctx, 'webhook.remover', { tenantId: t.id });
    return { ok: true };
  });
  add('POST', '/api/app/webhooks/:id/test', async (ctx) => {
    const t = await owner(ctx), h = await ownHook(t, ctx.params.id);
    if (!(await allow(db, 'wh-test:' + t.id, 20, 3600e3))) throw new HttpError(429, 'Muitos testes seguidos. Tente de novo mais tarde.');
    const r = await hooks.test(t.id, h.id);
    if (!r.ok) throw bad('O teste falhou: ' + (r.error || 'erro desconhecido'));
    return { ok: true, status: r.status };
  });
  add('GET', '/api/app/webhooks/:id/deliveries', async (ctx) => {
    const t = await owner(ctx), h = await ownHook(t, ctx.params.id);
    const rows = await db.all('SELECT id, event, status, attempts, response_status, last_error, created_at, sent_at FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT 30', h.id);
    return { deliveries: rows.map((d) => ({ id: String(d.id), event: d.event, status: d.status, attempts: d.attempts, responseStatus: d.response_status, error: d.last_error, createdAt: d.created_at, sentAt: d.sent_at })) };
  });
  add('POST', '/api/app/webhooks/deliveries/:id/resend', async (ctx) => {
    const t = await owner(ctx);
    const d = await db.get('SELECT * FROM webhook_deliveries WHERE id = ? AND tenant_id = ?', vId(ctx.params.id), t.id);
    if (!d) throw notFound('Entrega não encontrada.');
    if (d.status === 'enviado' || d.status === 'enviando') throw bad('Essa entrega já foi feita ou está em andamento.');
    await db.run("UPDATE webhook_deliveries SET status = 'pendente', next_at = ?, attempts = 0 WHERE id = ?", Date.now(), d.id);
    await hooks.processDue({ tenantId: t.id, limit: 5 });
    const nd = await db.get('SELECT status, last_error FROM webhook_deliveries WHERE id = ?', d.id);
    return { status: nd.status, error: nd.last_error };
  });

  // ---------- API pública por chave (/api/v1) ----------
  // Autenticação: Authorization: Bearer agk_... A chave vale para uma conta
  // só. Escrita (criar e mudar agendamentos) usa as mesmas regras do painel:
  // por baixo, chama as rotas do painel em nome do responsável da conta.
  async function apiAuth(ctx, needWrite = false) {
    const m = String(ctx.req.headers.authorization || '').match(/^Bearer\s+(agk_[A-Za-z0-9_-]{20,80})$/);
    if (!m) throw new HttpError(401, 'Envie a chave no cabeçalho Authorization: Bearer agk_...');
    const k = await db.get('SELECT * FROM api_keys WHERE key_hash = ?', crypto.createHash('sha256').update(m[1]).digest('hex'));
    if (!k || k.revoked_at) throw new HttpError(401, 'Chave inválida ou revogada.');
    if (!(await allow(db, 'api:' + k.id, 600, 3600e3))) throw new HttpError(429, 'Limite de 600 chamadas por hora para esta chave.');
    if (needWrite && k.scope !== 'escrita') throw forbidden('Esta chave é só de leitura.');
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', k.tenant_id);
    if (!t) throw new HttpError(401, 'Chave inválida.');
    await refreshStatus(db, t, await getBrand(db));
    if (['vencido', 'cancelado'].includes(t.status)) throw new HttpError(402, 'A assinatura desta conta não está ativa.');
    if (!k.last_used_at || Date.now() - Date.parse(k.last_used_at) > 60e3) await db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', new Date().toISOString(), k.id);
    t.R = sched.rulesOf(t); t.T = today(t.R.timezone);
    return { t, k };
  }
  const asOwner = async (ctx, t) => {
    const u = await db.get("SELECT * FROM users WHERE tenant_id = ? AND role = 'owner' AND active != 0 ORDER BY id LIMIT 1", t.id);
    if (!u) throw forbidden('A conta não tem responsável ativo.');
    return { ...ctx, user: u, cookies: [] };
  };
  add('GET', '/api/v1/conta', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const sh = mapShop(t);
    return { conta: { nome: sh.name, slug: sh.slug, telefone: sh.phone, endereco: sh.address, cidade: sh.city, fuso: sh.rules.timezone, pagina: siteUrl(ctx, t.slug) } };
  });
  add('GET', '/api/v1/servicos', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const rows = await db.all('SELECT * FROM services WHERE tenant_id = ? AND active = 1 ORDER BY id', t.id);
    return { servicos: rows.map(mapService).map((s) => ({ id: s.id, nome: s.name, duracaoMin: s.dur, valor: s.price, descricao: s.desc || '' })) };
  });
  add('GET', '/api/v1/profissionais', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const rows = await db.all('SELECT id, name, role FROM staff WHERE tenant_id = ? AND active = 1 ORDER BY id', t.id);
    return { profissionais: rows.map((s) => ({ id: String(s.id), nome: s.name, funcao: s.role || '' })) };
  });
  add('GET', '/api/v1/horarios', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const date = ctx.query.get('data'), services = ctx.query.get('servicos') || '', staff = ctx.query.get('profissional') || 'any';
    if (!isDate(date)) throw bad('Informe data=AAAA-MM-DD.');
    const qs = new URLSearchParams({ date, services, staff });
    const r = await callRoute('GET', `/api/public/${t.slug}/slots`, { ...ctx, query: qs, user: null });
    return { data: date, duracaoMin: r.dur, horarios: (r.slots || []).map((s) => ({ inicio: hm(s.t), profissional: s.staffId })) };
  });
  add('GET', '/api/v1/agendamentos', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const from = ctx.query.get('de') || t.T, to = ctx.query.get('ate') || addD(from, 30);
    if (!isDate(from) || !isDate(to) || to < from) throw bad('Use de=AAAA-MM-DD e ate=AAAA-MM-DD.');
    if (addD(from, 93) < to) throw bad('Período máximo de 93 dias por consulta.');
    const rows = await db.all('SELECT * FROM appointments WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY date, start LIMIT 2000', t.id, from, to);
    return { agendamentos: await apptPayloads(db, t.id, rows) };
  });
  add('GET', '/api/v1/agendamentos/:id', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const row = await db.get('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', vId(ctx.params.id), t.id);
    if (!row) throw notFound('Agendamento não encontrado.');
    return { agendamento: (await apptPayloads(db, t.id, [row]))[0] };
  });
  add('POST', '/api/v1/agendamentos', async (ctx) => {
    const { t } = await apiAuth(ctx, true);
    const b = ctx.body;
    const start = typeof b.inicio === 'string' && /^\d{2}:\d{2}$/.test(b.inicio) ? Number(b.inicio.slice(0, 2)) * 60 + Number(b.inicio.slice(3)) : b.inicio;
    const body = { serviceIds: b.servicos, staffId: b.profissional, date: b.data, start, name: b.cliente?.nome, phone: b.cliente?.telefone, clientId: b.cliente?.id };
    const r = await callRoute('POST', '/api/app/appointments', { ...(await asOwner(ctx, t)), body });
    return { agendamento: (await apptPayloads(db, t.id, [await db.get('SELECT * FROM appointments WHERE id = ?', Number(r.appointment.id))]))[0] };
  });
  add('PATCH', '/api/v1/agendamentos/:id', async (ctx) => {
    const { t } = await apiAuth(ctx, true);
    const b = ctx.body, body = {};
    if (b.status !== undefined) body.status = b.status === 'falta' ? 'faltou' : b.status;
    else if (b.data !== undefined) { body.date = b.data; body.start = typeof b.inicio === 'string' && /^\d{2}:\d{2}$/.test(b.inicio) ? Number(b.inicio.slice(0, 2)) * 60 + Number(b.inicio.slice(3)) : b.inicio; if (b.profissional) body.staffId = b.profissional; }
    else throw bad('Envie status (cancelado, concluido, falta) ou data e inicio para remarcar.');
    await callRoute('PATCH', `/api/app/appointments/${encodeURIComponent(ctx.params.id)}`, { ...(await asOwner(ctx, t)), body });
    const row = await db.get('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', vId(ctx.params.id), t.id);
    return { agendamento: (await apptPayloads(db, t.id, [row]))[0] };
  });
  add('GET', '/api/v1/clientes', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const q = String(ctx.query.get('busca') || '').trim().slice(0, 60);
    const limit = Math.min(200, Math.max(1, parseInt(ctx.query.get('limite') || '50', 10) || 50));
    const rows = q
      ? await db.all('SELECT * FROM clients WHERE tenant_id = ? AND (name LIKE ? OR phone_digits LIKE ?) ORDER BY name LIMIT ?', t.id, `%${q}%`, `%${q.replace(/\D/g, '') || '§'}%`, limit)
      : await db.all('SELECT * FROM clients WHERE tenant_id = ? ORDER BY id DESC LIMIT ?', t.id, limit);
    return { clientes: rows.map((c) => ({ id: String(c.id), nome: c.name, telefone: c.phone || '', desde: c.since, origem: c.source || '', semMensagens: !!c.wa_opt_out })) };
  });
  add('GET', '/api/v1/pagamentos', async (ctx) => {
    const { t } = await apiAuth(ctx);
    const from = ctx.query.get('de') || addD(t.T, -30), to = ctx.query.get('ate') || t.T;
    if (!isDate(from) || !isDate(to) || to < from || addD(from, 93) < to) throw bad('Use de e ate (AAAA-MM-DD), até 93 dias.');
    const rows = await db.all('SELECT * FROM payments WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY id', t.id, from, to);
    return { pagamentos: rows.map(mapPayment) };
  });

  // ---------- indicações ----------
  const refLabel = (st) => ({ trial: 'em teste', ativo: 'assinante', cortesia: 'cortesia', vencido: 'teste vencido', cancelado: 'encerrada' }[st] || st);
  add('GET', '/api/app/referrals', async (ctx) => {
    const t = await owner(ctx);
    let code = t.ref_code;
    if (!code) {
      for (let i = 0; i < 5 && !code; i++) {
        const c = crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').slice(0, 7).toUpperCase();
        try { await db.run('UPDATE tenants SET ref_code = ? WHERE id = ? AND ref_code IS NULL', c, t.id); code = (await db.get('SELECT ref_code FROM tenants WHERE id = ?', t.id)).ref_code; } catch { /* colisão: tenta outro */ }
      }
    }
    const rows = await db.all('SELECT name, created_at, status FROM tenants WHERE referred_by = ? ORDER BY id DESC LIMIT 100', t.id);
    const cfg = (await getSetting(db, 'referral')) || {};
    return { code, link: `${publicOrigin(ctx)}/cadastro?ref=${code}`, reward: cfg.reward || '', referred: rows.map((r) => ({ name: r.name, since: r.created_at, status: refLabel(r.status), paying: r.status === 'ativo' })) };
  });
  deps.applyReferral = async (tenantId, code) => {
    const c = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9X]{4,12}$/.test(c)) return;
    const ref = await db.get('SELECT id FROM tenants WHERE ref_code = ?', c);
    if (ref && ref.id !== tenantId) await db.run('UPDATE tenants SET referred_by = ? WHERE id = ? AND referred_by IS NULL', ref.id, tenantId);
  };

  // ---------- suporte (conta) ----------
  const mapTicket = (r) => ({ id: String(r.id), subject: r.subject, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, unread: !!r.unread_account, unreadAdmin: !!r.unread_admin, tenantName: r.tname, tenantSlug: r.tslug });
  const mapMsg = (m) => ({ id: String(m.id), author: m.author, body: m.body, at: m.created_at });
  add('GET', '/api/app/support', async (ctx) => {
    const t = await owner(ctx);
    const rows = await db.all('SELECT * FROM support_tickets WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 50', t.id);
    return { tickets: rows.map(mapTicket), unread: rows.filter((r) => r.unread_account).length };
  });
  add('POST', '/api/app/support', async (ctx) => {
    const t = await owner(ctx);
    if (!(await allow(db, 'support-new:' + t.id, 10, 864e5))) throw new HttpError(429, 'Muitos chamados hoje. Responda num chamado aberto.');
    const subject = str(ctx.body.subject, 'o assunto', { min: 3, max: 120 }), body = str(ctx.body.body, 'a mensagem', { min: 5, max: 4000 });
    const now = new Date().toISOString();
    const r = await db.run('INSERT INTO support_tickets (tenant_id, user_id, subject, created_at, updated_at) VALUES (?,?,?,?,?)', t.id, ctx.user.id, subject, now, now);
    const tid = Number(r.lastInsertRowid);
    await db.run("INSERT INTO support_messages (tenant_id, ticket_id, author, user_id, body, created_at) VALUES (?,?,'conta',?,?,?)", t.id, tid, ctx.user.id, body, now);
    await notify('suporte.chamado', { barbearia: { slug: t.slug, nome: t.name }, chamado: { id: String(tid), assunto: subject } }).catch(() => {});
    return { ticket: mapTicket(await db.get('SELECT * FROM support_tickets WHERE id = ?', tid)) };
  });
  const ownTicket = async (t, tkId) => { const r = await db.get('SELECT * FROM support_tickets WHERE id = ? AND tenant_id = ?', vId(tkId), t.id); if (!r) throw notFound('Chamado não encontrado.'); return r; };
  add('GET', '/api/app/support/:id', async (ctx) => {
    const t = await owner(ctx), tk = await ownTicket(t, ctx.params.id);
    await db.run('UPDATE support_tickets SET unread_account = 0 WHERE id = ?', tk.id);
    const msgs = await db.all('SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY id', tk.id);
    return { ticket: mapTicket({ ...tk, unread_account: 0 }), messages: msgs.map(mapMsg) };
  });
  add('POST', '/api/app/support/:id', async (ctx) => {
    const t = await owner(ctx), tk = await ownTicket(t, ctx.params.id);
    if (!(await allow(db, 'support-msg:' + t.id, 60, 3600e3))) throw new HttpError(429, 'Muitas mensagens seguidas. Tente de novo mais tarde.');
    const body = str(ctx.body.body, 'a mensagem', { min: 1, max: 4000 }), now = new Date().toISOString();
    await db.run("INSERT INTO support_messages (tenant_id, ticket_id, author, user_id, body, created_at) VALUES (?,?,'conta',?,?,?)", t.id, tk.id, ctx.user.id, body, now);
    await db.run("UPDATE support_tickets SET status = 'aberto', updated_at = ?, unread_admin = 1 WHERE id = ?", now, tk.id);
    return { ok: true };
  });
  add('POST', '/api/app/support/:id/close', async (ctx) => {
    const t = await owner(ctx), tk = await ownTicket(t, ctx.params.id);
    await db.run("UPDATE support_tickets SET status = 'fechado', updated_at = ? WHERE id = ?", new Date().toISOString(), tk.id);
    return { ok: true };
  });

  // ---------- admin: suporte, indicações, 2FA de contas ----------
  const admin = (ctx) => {
    if (!ctx.user) throw unauthorized();
    if (ctx.user.role !== 'admin') throw forbidden('Essa conta não é de administrador.');
    if (ctx.user.must_change) throw forbidden('Sua senha é provisória. Troque a senha para continuar.');
    if (env.ADMIN_REQUIRE_2FA === '1' && !ctx.user.totp_enabled_at) throw new HttpError(403, 'Ligue a verificação em duas etapas para usar o admin.', 'totp_required');
  };
  add('GET', '/api/admin/support', async (ctx) => {
    admin(ctx);
    const st = ctx.query.get('status');
    const rows = await db.all(`SELECT k.*, t.name tname, t.slug tslug FROM support_tickets k JOIN tenants t ON t.id = k.tenant_id ${['aberto', 'respondido', 'fechado'].includes(st) ? 'WHERE k.status = ?' : ''} ORDER BY k.unread_admin DESC, k.updated_at DESC LIMIT 200`, ...(['aberto', 'respondido', 'fechado'].includes(st) ? [st] : []));
    return { tickets: rows.map(mapTicket), unread: rows.filter((r) => r.unread_admin).length };
  });
  add('GET', '/api/admin/support/:id', async (ctx) => {
    admin(ctx);
    const tk = await db.get('SELECT k.*, t.name tname, t.slug tslug FROM support_tickets k JOIN tenants t ON t.id = k.tenant_id WHERE k.id = ?', vId(ctx.params.id));
    if (!tk) throw notFound('Chamado não encontrado.');
    await db.run('UPDATE support_tickets SET unread_admin = 0 WHERE id = ?', tk.id);
    const msgs = await db.all('SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY id', tk.id);
    return { ticket: mapTicket({ ...tk, unread_admin: 0 }), messages: msgs.map(mapMsg) };
  });
  add('POST', '/api/admin/support/:id', async (ctx) => {
    admin(ctx);
    const tk = await db.get('SELECT * FROM support_tickets WHERE id = ?', vId(ctx.params.id));
    if (!tk) throw notFound('Chamado não encontrado.');
    const now = new Date().toISOString();
    if (ctx.body.body) {
      const body = str(ctx.body.body, 'a resposta', { min: 1, max: 4000 });
      await db.run("INSERT INTO support_messages (tenant_id, ticket_id, author, user_id, body, created_at) VALUES (?,?,'suporte',?,?,?)", tk.tenant_id, tk.id, ctx.user.id, body, now);
    }
    await db.run('UPDATE support_tickets SET status = ?, updated_at = ?, unread_account = ? WHERE id = ?', ctx.body.close ? 'fechado' : 'respondido', now, ctx.body.body ? 1 : tk.unread_account, tk.id);
    await audit(db, ctx, ctx.body.close ? 'suporte.fechar' : 'suporte.responder', { tenantId: tk.tenant_id, target: 'chamado:' + tk.id });
    return { ok: true };
  });
  add('GET', '/api/admin/referrals', async (ctx) => {
    admin(ctx);
    const rows = await db.all(`SELECT r.id, r.name, r.slug, COUNT(t.id) total, SUM(CASE WHEN t.status = 'ativo' THEN 1 ELSE 0 END) paying
      FROM tenants r JOIN tenants t ON t.referred_by = r.id GROUP BY r.id ORDER BY paying DESC, total DESC LIMIT 200`);
    const cfg = (await getSetting(db, 'referral')) || {};
    return { reward: cfg.reward || '', referrers: rows.map((r) => ({ id: String(r.id), name: r.name, slug: r.slug, total: r.total, paying: r.paying || 0 })) };
  });
  add('PUT', '/api/admin/referrals', async (ctx) => {
    admin(ctx);
    await setSetting(db, 'referral', { reward: optStr(ctx.body.reward, 'a recompensa', 200) });
    return { ok: true };
  });
  add('POST', '/api/admin/accounts/:id/disable-2fa', async (ctx) => {
    admin(ctx);
    const u = await db.get("SELECT * FROM users WHERE tenant_id = ? AND role = 'owner'", vId(ctx.params.id));
    if (!u) throw notFound('Conta não encontrada.');
    await db.run("UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_enabled_at = NULL, totp_last_step = 0, totp_recovery = '[]' WHERE id = ?", u.id);
    await db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
    await audit(db, ctx, '2fa.desligar_pelo_admin', { tenantId: u.tenant_id });
    return { ok: true };
  });
}
