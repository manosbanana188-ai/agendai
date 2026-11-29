// Núcleo do sistema: recebe uma requisição HTTP e responde.
// Usado pelo server.js, tanto na Vercel quanto numa VPS.
import path from 'node:path';
import { openDb, getSetting, getBrand } from './db.js';
import { hashPassword, signToken, readToken, parseCookies, passwordVersion } from './auth.js';
import { HttpError } from './http.js';
import { makeNotifier } from './notify.js';
import { registerPublic } from './api-public.js';
import { registerApp } from './api-app.js';
import { registerAdmin } from './api-admin.js';
import { RESERVED_SLUGS, today } from './util.js';
import { TEMPLATE } from './template.js';
import { ASSETS } from './assets.js';

const SESSION_DAYS = 30;
const CSP = [
  "default-src 'self'", "script-src 'self' https://cdnjs.cloudflare.com", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data:", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function createApp(env = process.env, { root } = {}) {
  process.env.TZ = env.TZ || process.env.TZ || 'America/Sao_Paulo';
  const BASE_DOMAIN = (env.BASE_DOMAIN || '').toLowerCase().trim();
  const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, '');
  const VERSION = env.VERCEL_GIT_COMMIT_SHA ? env.VERCEL_GIT_COMMIT_SHA.slice(0, 8) : String(Date.now()).slice(-8);
  const db = await openDb({
    tursoUrl: env.TURSO_DATABASE_URL || '', tursoToken: env.TURSO_AUTH_TOKEN || '',
    file: env.DATABASE_FILE || path.join(root || process.cwd(), 'data', 'agendai.db'),
  });
  const SECRET = env.SESSION_SECRET || await getSetting(db, 'secret');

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
  const session = {
    start(ctx, user) {
      const token = signToken({ uid: user.id, pv: passwordVersion(user.pass_hash), exp: Date.now() + SESSION_DAYS * 864e5 }, SECRET);
      ctx.cookies.push(`sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isSecure(ctx.req) ? '; Secure' : ''}`);
    },
    end(ctx) { ctx.cookies.push(`sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(ctx.req) ? '; Secure' : ''}`); },
    async user(req) {
      const p = readToken(parseCookies(req.headers.cookie).sid, SECRET);
      if (!p) return null;
      const u = await db.get('SELECT * FROM users WHERE id = ?', p.uid);
      return u && passwordVersion(u.pass_hash) === p.pv ? u : null;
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
  const add = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, re, keys, handler });
  };
  const deps = { db, notify: makeNotifier(env.NOTIFY_WEBHOOK_URL), session, siteUrl };
  registerPublic(add, deps);
  registerApp(add, deps);
  registerAdmin(add, deps);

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
  function sendJson(res, status, data, cookies = []) {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (cookies.length) headers['Set-Cookie'] = cookies;
    res.writeHead(status, headers);
    res.end(JSON.stringify(data));
  }
  async function handleApi(req, res, url) {
    let match = null;
    for (const r of routes) { const m = r.method === req.method && url.pathname.match(r.re); if (m) { match = { r, m }; break; } }
    if (!match) return sendJson(res, 404, { error: 'Rota não encontrada.' });
    const ctx = {
      req, res, cookies: [], query: url.searchParams, body: {},
      params: Object.fromEntries(match.r.keys.map((k, i) => [k, decodeURIComponent(match.m[i + 1])])),
      ip: (env.TRUST_PROXY === '1' || env.VERCEL ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket?.remoteAddress || '?',
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        // Exigir JSON bloqueia envios de formulários de outros sites (proteção contra CSRF).
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Envie os dados em JSON.');
        const raw = await readBody(req);
        try { ctx.body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'JSON inválido.'); }
        if (typeof ctx.body !== 'object' || ctx.body === null || Array.isArray(ctx.body)) throw new HttpError(400, 'JSON inválido.');
      }
      ctx.user = await session.user(req);
      const result = await match.r.handler(ctx);
      sendJson(res, 200, result ?? { ok: true }, ctx.cookies);
    } catch (e) {
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message }, ctx.cookies);
      console.error(`[erro] ${req.method} ${url.pathname}`, e);
      sendJson(res, 500, { error: 'Algo deu errado do nosso lado. Tente de novo em instantes.' });
    }
  }

  // ---------- páginas e arquivos ----------
  function serveStatic(res, pathname) {
    const a = ASSETS[pathname.replace(/^\/assets\//, '')];
    if (!a) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': a.type, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.end(a.body);
  }
  function servePage(res, boot, title, status = 200) {
    const html = TEMPLATE.replace('{{TITLE}}', escAttr(title)).replace('{{BOOT}}', escAttr(JSON.stringify(boot))).replaceAll('{{VERSION}}', VERSION);
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  }
  function pageFor(url, host) {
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
    if (isSecure(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://localhost');
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
      if (url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (url.pathname.startsWith('/assets/')) return serveStatic(res, url.pathname);
      const page = pageFor(url, host);
      const brand = (await getBrand(db)).name;
      if (!page) return servePage(res, { mode: 'notfound' }, `Página não encontrada · ${brand}`, 404);
      if (page.mode === 'site') {
        const t = await db.get('SELECT name FROM tenants WHERE slug = ?', page.slug);
        return servePage(res, page, t ? t.name : `Página não encontrada · ${brand}`, t ? 200 : 404);
      }
      const titles = { home: brand, painel: `Painel · ${brand}`, admin: `Admin · ${brand}`, cadastro: `Criar conta · ${brand}` };
      servePage(res, page, titles[page.mode]);
    } catch (e) {
      console.error('[erro]', e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Erro interno');
    }
  }

  return { handle, db, brandName: async () => (await getBrand(db)).name };
}
