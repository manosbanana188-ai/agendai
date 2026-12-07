// Núcleo do sistema: recebe uma requisição HTTP e responde.
// Usado pelo server.js, tanto na Vercel quanto numa VPS.
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb, getSetting, getBrand } from './db.js';
import { hashPassword, signToken, readToken, parseCookies, passwordVersion } from './auth.js';
import { HttpError } from './http.js';
import { makeNotifier } from './notify.js';
import { expireTrials } from './model.js';
import { processDue } from './wave1.js';
import { createMessenger } from './messaging.js';
import { registerPublic } from './api-public.js';
import { registerApp } from './api-app.js';
import { registerAdmin } from './api-admin.js';
import { createHooks, hookRoutes, registerPlatform, normalizeHost } from './platform.js';
import { registerMedia } from './media.js';
import { RESERVED_SLUGS, today, isTimeZone } from './util.js';
import { TEMPLATE } from './template.js';
import { ASSETS } from './assets.js';

const SESSION_DAYS = 30;
// CORREÇÃO (06/12/2026, P1/M3): sem CDN em runtime, QR e fontes são
// servidos pelo próprio app (ver template.js e build-assets.mjs). O CSP não
// precisa mais do cdnjs nem do Google Fonts.
// CORREÇÃO (06/12/2026, P2/M16): sem 'unsafe-inline' no CSS, o frontend
// não usa mais style inline (ver src/app.js e src/app.css: classes
// utilitárias cobrem os valores que eram inline). Sem inline, um CSS
// injetado por outro caminho não tem como rodar.
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'",
  "font-src 'self'", "img-src 'self' data:", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function createApp(env = process.env, { root } = {}) {
  // CORREÇÃO (07/12/2026): a Vercel traz TZ=":UTC", que não é um fuso
  // válido para o Intl. Só aceita Região/Cidade; senão, Brasília.
  { const z = String(env.TZ || process.env.TZ || '').replace(/^:/, ''); process.env.TZ = isTimeZone(z) ? z : 'America/Sao_Paulo'; }
  const BASE_DOMAIN = (env.BASE_DOMAIN || '').toLowerCase().trim();
  const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, '');
  const VERSION = env.VERCEL_GIT_COMMIT_SHA ? env.VERCEL_GIT_COMMIT_SHA.slice(0, 8) : String(Date.now()).slice(-8);
  const db = await openDb({
    tursoUrl: env.TURSO_DATABASE_URL || '', tursoToken: env.TURSO_AUTH_TOKEN || '',
    file: env.DATABASE_FILE || path.join(root || process.cwd(), 'data', 'agendai.db'),
  });
  const SECRET = env.SESSION_SECRET || await getSetting(db, 'secret');

  // CORREÇÃO (06/12/2026, P1/H9): throttle persistido no banco. Antes o
  // intervalo era só memória por processo: na Vercel cada instância fria
  // processava os envios de novo na primeira requisição. Agora a decisão de
  // rodar é um compare-and-swap em settings: só quem gravar o novo instante
  // roda; os demais desistem. A memória continua como atalho rápido (evita
  // bater no banco a cada requisição no mesmo processo).
  const claimThrottle = async (key, windowMs) => {
    const now = Date.now();
    const last = (await getSetting(db, key)) || 0;
    if (now - last < windowMs) return false;
    const r = await db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value = ?`,
      key, JSON.stringify(now), JSON.stringify(last));
    return r.changes === 1;
  };
  // Expiração de trials em lote (04/12/2026, lote 2): na inicialização e,
  // depois, no máximo a cada 10 minutos por processo (ver maybeExpireTrials
  // em handle()). Antes, o trial só virava "vencido" quando alguém olhava
  // a conta, quem não entrava no painel continuava "trial" para sempre.
  const maybeExpireTrials = (() => {
    let last = 0;
    return () => {
      const now = Date.now();
      if (now - last < 10 * 60 * 1000) return;
      last = now; // atalho: mesmo que outra instância ganhe, não martela o banco
      claimThrottle('throttle:trials', 10 * 60 * 1000).then((won) => {
        if (!won) return;
        return getBrand(db).then((brand) => expireTrials(db, brand)).then((n) => { if (n) console.log(`[trial] ${n} conta(s) de teste vencida(s).`); });
      }).catch((e) => console.error('[trial] falha ao expirar trials:', e.message));
    };
  })();
  try { const brand0 = await getBrand(db); const n0 = await expireTrials(db, brand0); if (n0) console.log(`[trial] ${n0} conta(s) de teste vencida(s) na inicialização.`); }
  catch (e) { console.error('[trial] falha ao expirar trials na inicialização:', e.message); }

  // Lembretes e pedidos de avaliação vencidos (Onda 1): no máximo a cada
  // 5 min por processo, em segundo plano, sem bloquear a resposta. A tela de
  // Lembretes também processa na hora de abrir. Sem webhook configurado, os
  // envios vencidos viram 'sem_canal', nunca fingem que foram enviados.
  const maybeProcessWave1 = (() => {
    let last = 0;
    return () => {
      const now = Date.now();
      if (now - last < 5 * 60 * 1000) return;
      last = now; // atalho: mesmo que outra instância ganhe, não martela o banco
      claimThrottle('throttle:wave1', 5 * 60 * 1000).then((won) => {
        if (!won) return;
        return processDue(db, deps.notify, !!env.NOTIFY_WEBHOOK_URL, { deliver: deps.messenger.deliver, base: PUBLIC_URL })
          .then((r) => { if (r.reminders.sent || r.reviews.sent) console.log(`[lembretes] ${r.reminders.sent} lembrete(s) e ${r.reviews.sent} pedido(s) de avaliação enviado(s).`); });
      }).catch((e) => console.error('[lembretes] falha ao processar envios:', e.message));
    };
  })();

  // CORREÇÃO (v1.3.0/P0-1): tarefas em segundo plano com agendador próprio.
  // Antes, lembretes e expiração de testes só rodavam quando chegava uma
  // requisição: numa VPS sem acesso de madrugada, o lembrete das 7h ficava
  // parado até o primeiro visitante. Agora o server.js chama tick() a cada
  // minuto (e a Vercel chama /api/cron/tick pelo Vercel Cron). O tick é
  // seguro com várias instâncias: o compare-and-swap do throttle e o claim
  // atômico de cada envio impedem envio duplicado.
  const tick = async ({ force = false } = {}) => {
    if (!force && !(await claimThrottle('throttle:tick', 50e3))) return { skipped: true };
    const brand = await getBrand(db);
    const expired = await expireTrials(db, brand);
    if (expired) console.log(`[trial] ${expired} conta(s) de teste vencida(s).`);
    const r = await processDue(db, deps.notify, !!env.NOTIFY_WEBHOOK_URL, { deliver: deps.messenger.deliver, base: PUBLIC_URL });
    const wh = await hooks.processDue({ limit: 200 }).catch((e) => { console.error('[webhooks]', e.message); return { sent: 0, failed: 0 }; });
    r.webhooks = wh;
    if (r.reminders.sent || r.reviews.sent) console.log(`[lembretes] ${r.reminders.sent} lembrete(s) e ${r.reviews.sent} pedido(s) de avaliação enviado(s).`);
    return { skipped: false, expired, ...r };
  };

  // Cria os administradores da revenda a partir das variáveis de ambiente:
  // ADMIN_EMAIL / ADMIN_PASSWORD, e mais até quatro com ADMIN_EMAIL_2 / ADMIN_PASSWORD_2 ... _5.
  // A senha só vale na criação; depois, cada admin troca a própria em Configurações.
  for (const suffix of ['', '_2', '_3', '_4', '_5']) {
    const rawEmail = env['ADMIN_EMAIL' + suffix], password = env['ADMIN_PASSWORD' + suffix];
    if (!rawEmail || !password) continue;
    const email = rawEmail.trim().toLowerCase();
    const u = await db.get('SELECT * FROM users WHERE email = ?', email);
    if (!u) {
      await db.run("INSERT INTO users (tenant_id, name, email, pass_hash, role, created_at) VALUES (NULL, 'Admin', ?, ?, 'admin', ?)", email, hashPassword(password), today());
      console.log(`Administrador criado: ${email}`);
    } else if (u.role !== 'admin') {
      console.error(`ADMIN_EMAIL${suffix} ${email} já pertence a uma barbearia. Use outro e-mail para o admin.`);
    }
  }

  const isSecure = (req) => PUBLIC_URL.startsWith('https://') || env.COOKIE_SECURE === '1' || String(req.headers['x-forwarded-proto'] || '').startsWith('https');
  // CORREÇÃO (05/12/2026, P0/H6): sessão com rotação e revogação no servidor.
  // Antes o token era stateless e valia 30 dias mesmo após o logout, só a
  // troca de senha o derrubava (via pv). Agora cada login cria uma linha em
  // `sessions` e o token carrega o id dela (sid); o token só vale enquanto a
  // linha existir e não expirar. Logout apaga a linha; "sair de todos os
  // dispositivos" apaga todas do usuário; trocar a senha apaga as outras
  // sessões. Tokens antigos (sem sid) deixam de valer, é preciso entrar de
  // novo uma vez após a atualização.
  const session = {
    async start(ctx, user) {
      const sid = crypto.randomBytes(16).toString('base64url');
      const exp = Date.now() + SESSION_DAYS * 864e5;
      await db.run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?,?,?,?)', sid, user.id, new Date().toISOString(), exp);
      const token = signToken({ uid: user.id, sid, pv: passwordVersion(user.pass_hash), exp }, SECRET);
      ctx.cookies.push(`sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isSecure(ctx.req) ? '; Secure' : ''}`);
    },
    async end(ctx) {
      const p = readToken(parseCookies(ctx.req.headers.cookie).sid, SECRET);
      if (p?.sid) await db.run('DELETE FROM sessions WHERE id = ?', p.sid).catch(() => {});
      ctx.cookies.push(`sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(ctx.req) ? '; Secure' : ''}`);
    },
    async endAll(ctx) {
      const p = readToken(parseCookies(ctx.req.headers.cookie).sid, SECRET);
      if (p?.uid) await db.run('DELETE FROM sessions WHERE user_id = ?', p.uid).catch(() => {});
      ctx.cookies.push(`sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(ctx.req) ? '; Secure' : ''}`);
    },
    async user(req) {
      const p = readToken(parseCookies(req.headers.cookie).sid, SECRET);
      if (!p || !p.sid) return null;
      const u = await db.get('SELECT * FROM users WHERE id = ?', p.uid);
      if (!u || passwordVersion(u.pass_hash) !== p.pv || u.active === 0) return null;
      const s = await db.get('SELECT id FROM sessions WHERE id = ? AND user_id = ? AND expires_at > ?', p.sid, p.uid, Date.now());
      return s ? u : null;
    },
  };
  const origin = (req) => {
    if (PUBLIC_URL) return PUBLIC_URL;
    const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  };
  const siteUrl = (ctx, slug) => (BASE_DOMAIN ? `https://${slug}.${BASE_DOMAIN}` : `${origin(ctx.req)}/s/${slug}`);

  // ---------- rotas da API ----------
  const routes = [];
  // v1.3.5 (lote 5): webhooks por conta. Depois de certas rotas darem certo,
  // o evento correspondente vai para a fila de entregas da conta.
  const hooks = createHooks({ db, secret: SECRET, wait: !!env.VERCEL });
  const after = hookRoutes(db, hooks);
  const add = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    const hook = after[method + ' ' + pattern];
    const h = hook ? async (ctx) => { const r = await handler(ctx); try { await hook(ctx, r); } catch (e) { console.error('[webhooks]', e.message); } return r; } : handler;
    routes.push({ method, re, keys, handler: h });
  };
  // Chama outra rota por dentro (a API /api/v1 reaproveita as regras do painel).
  const callRoute = async (method, pathname, ctx) => {
    for (const r of routes) {
      const m = r.method === method && pathname.match(r.re);
      if (m) return r.handler({ ...ctx, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) });
    }
    throw new HttpError(404, 'Rota não encontrada.');
  };
  const notifier = makeNotifier(env.NOTIFY_WEBHOOK_URL, env.WEBHOOK_SECRET || '');
  const deps = { db, notify: notifier, session, siteUrl, publicOrigin: (ctx) => origin(ctx.req), webhookUrl: env.NOTIFY_WEBHOOK_URL || '', secret: SECRET,
    // v1.3.4 (lote 4): WhatsApp por conta (ou o webhook do servidor).
    messenger: createMessenger({ db, notify: notifier, secret: SECRET, webhookConfigured: !!env.NOTIFY_WEBHOOK_URL, baseUrl: PUBLIC_URL }) };
  Object.assign(deps, { hooks, callRoute, env });
  registerPublic(add, deps);
  const guards = registerApp(add, deps);
  registerAdmin(add, deps);
  registerPlatform(add, deps, guards);
  registerMedia(add, deps, guards);

  // v1.3.5 (lote 5): domínio próprio verificado abre a página da conta.
  const APP_HOST = (() => { try { return new URL(PUBLIC_URL).hostname.toLowerCase(); } catch { return ''; } })();
  const domainCache = new Map();
  async function customDomainSlug(host) {
    if (!host || host === APP_HOST || host === 'localhost' || /^[\d.]+$/.test(host) || (BASE_DOMAIN && (host === BASE_DOMAIN || host.endsWith('.' + BASE_DOMAIN)))) return null;
    const c = domainCache.get(host);
    if (c && c.exp > Date.now()) return c.slug;
    const t = await db.get('SELECT slug FROM tenants WHERE custom_domain = ? AND domain_verified_at IS NOT NULL', normalizeHost(host));
    domainCache.set(host, { slug: t ? t.slug : null, exp: Date.now() + 60e3 });
    if (domainCache.size > 5000) domainCache.clear();
    return t ? t.slug : null;
  }

  async function readBody(req, limit = 100_000) {
    // Na Vercel o corpo pode já vir lido em req.body.
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string') return req.body;
      if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
      return JSON.stringify(req.body);
    }
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Envio grande demais.')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }
  function sendJson(res, status, data, cookies = [], requestId = '') {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (requestId) headers['X-Request-Id'] = requestId;
    if (cookies.length) headers['Set-Cookie'] = cookies;
    res.writeHead(status, headers);
    res.end(JSON.stringify(data));
  }
  async function handleApi(req, res, url) {
    let match = null;
    for (const r of routes) { const m = r.method === req.method && url.pathname.match(r.re); if (m) { match = { r, m }; break; } }
    if (!match) return sendJson(res, 404, { error: 'Rota não encontrada.' });
    // Observabilidade (04/12/2026, lote 2): cada requisição ganha um id
    // (X-Request-Id). Erros de API e de página saem no log com o id, o
    // método, a rota e o tempo, dá para achar no log o erro que um usuário
    // viu na tela, sem varrer o console inteiro.
    const requestId = crypto.randomUUID();
    const started = Date.now();
    // CORREÇÃO (06/12/2026, P1/H7): o IP para o rate limit é o ÚLTIMO valor
    // do X-Forwarded-For, o único que o proxy mais próximo da gente
    // acrescentou. O primeiro valor é escrito pelo cliente e pode ser
    // forjado: bastava trocar o cabeçalho para zerar o limite. Sem proxy
    // confiável (sem TRUST_PROXY nem VERCEL), o cabeçalho é ignorado e
    // vale o IP da conexão.
    let ip = req.socket?.remoteAddress || '?';
    if (env.TRUST_PROXY === '1' || env.VERCEL) {
      const hops = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (hops.length) ip = hops[hops.length - 1];
    }
    const ctx = {
      req, res, cookies: [], query: url.searchParams, body: {}, requestId,
      params: Object.fromEntries(match.r.keys.map((k, i) => [k, decodeURIComponent(match.m[i + 1])])),
      ip,
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        // Exigir JSON bloqueia envios de formulários de outros sites (proteção contra CSRF).
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Envie os dados em JSON.');
        const raw = await readBody(req, url.pathname === '/api/app/media' ? 1_400_000 : 100_000);
        try { ctx.body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'JSON inválido.'); }
        if (typeof ctx.body !== 'object' || ctx.body === null || Array.isArray(ctx.body)) throw new HttpError(400, 'JSON inválido.');
      }
      ctx.user = await session.user(req);
      const result = await match.r.handler(ctx);
      // v1.3.1: rotas que devolvem arquivo (ex.: convite .ics) respondem
      // { __raw: { type, body, filename } } em vez de JSON.
      if (result && result.__raw) {
        const h = { 'Content-Type': result.__raw.type, 'Cache-Control': result.__raw.cache || 'no-store', 'X-Request-Id': requestId, ...(result.__raw.headers || {}) };
        if (result.__raw.filename) h['Content-Disposition'] = `attachment; filename="${result.__raw.filename}"`;
        res.writeHead(200, h); return res.end(result.__raw.body);
      }
      sendJson(res, 200, result ?? { ok: true }, ctx.cookies, requestId);
    } catch (e) {
      const ms = Date.now() - started;
      if (e instanceof HttpError) {
        if (e.status >= 500) console.error(`[req ${requestId}] ${req.method} ${url.pathname} → ${e.status} (${ms}ms)`, e);
        return sendJson(res, e.status, { error: e.message, ...(e.code ? { code: e.code } : {}), requestId }, ctx.cookies, requestId);
      }
      console.error(`[req ${requestId}] ${req.method} ${url.pathname} → 500 (${ms}ms)`, e);
      sendJson(res, 500, { error: 'Algo deu errado do nosso lado. Tente de novo em instantes.', requestId }, [], requestId);
    }
  }

  // ---------- páginas e arquivos ----------
  function serveStatic(res, pathname) {
    const a = ASSETS[pathname.replace(/^\/assets\//, '')];
    if (!a) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': a.type, 'Cache-Control': 'public, max-age=31536000, immutable' });
    // Arquivos binários (fontes woff2) ficam em base64 no ASSETS e são
    // decodificados na hora de servir; texto vai direto como string.
    res.end(a.encoding === 'base64' ? Buffer.from(a.body, 'base64') : a.body);
  }
  function servePage(res, boot, title, status = 200) {
    const html = TEMPLATE.replace('{{TITLE}}', escAttr(title)).replace('{{BOOT}}', escAttr(JSON.stringify(boot))).replaceAll('{{VERSION}}', VERSION);
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  }
  function pageFor(url, host, domainSlug = null) {
    // v1.3.0: páginas que valem em qualquer endereço (principal ou
    // subdomínio do estabelecimento): avaliação pelo link do atendimento e
    // os textos legais.
    const pa = url.pathname.replace(/\/+$/, '');
    const rv = pa.match(/^\/avaliar\/([A-Za-z0-9_-]{20,64})$/);
    if (rv) return { mode: 'avaliar', token: rv[1] };
    const mg = pa.match(/^\/a\/([A-Za-z0-9_-]{20,40})$/);
    if (mg) return { mode: 'gerenciar', token: mg[1] };
    const oq = pa.match(/^\/o\/([A-Za-z0-9_-]{20,40})$/);
    if (oq) return { mode: 'orcamento', token: oq[1] };
    const tv = pa.match(/^\/tv\/([A-Za-z0-9_-]{20,40})$/);
    if (tv) return { mode: 'tv', token: tv[1] };
    if (pa === '/termos') return { mode: 'termos' };
    if (domainSlug) return url.pathname === '/' ? { mode: 'site', slug: domainSlug } : null;
    if (pa === '/privacidade') return { mode: 'privacidade' };
    if (BASE_DOMAIN && host.endsWith('.' + BASE_DOMAIN)) {
      const sub = host.slice(0, -BASE_DOMAIN.length - 1);
      if (!RESERVED_SLUGS.has(sub) && !sub.includes('.')) return url.pathname === '/' ? { mode: 'site', slug: sub } : null;
    }
    const p = url.pathname.replace(/\/+$/, '') || '/';
    if (p === '/') return { mode: 'home' };
    if (p === '/app') return { mode: 'painel' };
    if (p === '/admin') return { mode: 'admin' };
    if (p === '/cadastro') return { mode: 'cadastro' };
    const m = p.match(/^\/s\/([a-z0-9-]{1,40})$/);
    return m ? { mode: 'site', slug: m[1] } : null;
  }

  async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP);
    // CORREÇÃO (06/12/2026, P2/M16): o app não usa câmera, microfone nem
    // geolocalização, nega os três no navegador, para um script injetado
    // não conseguir pedir acesso em nome do usuário.
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (isSecure(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://localhost');
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
      if (url.pathname === '/health') {
        // CORREÇÃO (04/12/2026, lote 2): o healthcheck agora pergunta ao
        // banco. Antes ele respondia "ok" mesmo com o Turso fora do ar, e o
        // Docker achava que estava tudo bem.
        try { await db.get('SELECT 1 AS one'); res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
        catch { res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('banco indisponível'); }
      }
      // Vercel Cron (v1.3.0/P0-1): a Vercel chama esta rota no horário do
      // vercel.json com "Authorization: Bearer <CRON_SECRET>". Sem
      // CRON_SECRET configurado, a rota não existe.
      if (url.pathname === '/api/cron/tick') {
        const secret = env.CRON_SECRET || '';
        const got = String(req.headers.authorization || '');
        const expected = 'Bearer ' + secret;
        const okAuth = secret && got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
        if (!okAuth) return sendJson(res, 404, { error: 'Rota não encontrada.' });
        try { return sendJson(res, 200, await tick({ force: true })); }
        catch (e) { console.error('[cron]', e); return sendJson(res, 500, { error: 'Falha ao processar as tarefas.' }); }
      }
      // O processamento por requisição continua como reserva (por exemplo,
      // na Vercel sem Cron configurado).
      maybeExpireTrials();
      maybeProcessWave1();
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (url.pathname.startsWith('/assets/')) return serveStatic(res, url.pathname);
      const page = pageFor(url, host, await customDomainSlug(host));
      const brand = (await getBrand(db)).name;
      if (!page) return servePage(res, { mode: 'notfound' }, `Página não encontrada, ${brand}`, 404);
      if (page.mode === 'site') {
        const t = await db.get('SELECT name FROM tenants WHERE slug = ?', page.slug);
        return servePage(res, page, t ? t.name : `Página não encontrada, ${brand}`, t ? 200 : 404);
      }
      const titles = { home: brand, painel: `Painel, ${brand}`, admin: `Admin, ${brand}`, cadastro: `Criar conta, ${brand}`, avaliar: `Avaliar atendimento, ${brand}`, gerenciar: `Seu agendamento, ${brand}`, orcamento: `Orçamento, ${brand}`, tv: `Chamada, ${brand}`, termos: `Termos de uso, ${brand}`, privacidade: `Aviso de privacidade, ${brand}` };
      servePage(res, page, titles[page.mode]);
    } catch (e) {
      console.error('[erro]', e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Erro interno');
    }
  }

  return { handle, db, tick, brandName: async () => (await getBrand(db)).name };
}
