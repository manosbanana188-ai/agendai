import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Banco de dados com dois motores e a mesma interface assíncrona:
//   - Turso (SQLite na nuvem, via HTTP), usado na Vercel. Ativado por TURSO_DATABASE_URL.
//   - SQLite local (node:sqlite), usado numa VPS ou no seu computador.
// Interface: db.get(sql, ...args) → linha | undefined, db.all(...) → linhas, db.run(...) → { changes, lastInsertRowid },
//            db.tx(async (t) => {...}) → transação, com t.get/t.all/t.run.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL, units INTEGER NOT NULL DEFAULT 1,
    features TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, highlight INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS tenants (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, niche TEXT NOT NULL DEFAULT 'barbearia',
    plan_id INTEGER REFERENCES plans(id), status TEXT NOT NULL DEFAULT 'trial', created_at TEXT NOT NULL,
    paid_since TEXT, cancelled_at TEXT, last_access TEXT, tagline TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL, link_copied INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','admin')), created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, dur INTEGER NOT NULL, price REAL NOT NULL, descr TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', commission REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', phone_digits TEXT NOT NULL DEFAULT '', since TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS clients_phone ON clients(tenant_id, phone_digits)`,
  `CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, start INTEGER NOT NULL, dur INTEGER NOT NULL, staff_id INTEGER NOT NULL REFERENCES staff(id),
    client_id INTEGER NOT NULL REFERENCES clients(id), service_ids TEXT NOT NULL, price REAL NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('confirmado','concluido','faltou','cancelado')),
    source TEXT NOT NULL DEFAULT 'painel', created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS appts_day ON appointments(tenant_id, date)`,
  `CREATE TABLE IF NOT EXISTS blocks (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE,
    from_min INTEGER NOT NULL, to_min INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS blocks_day ON blocks(tenant_id, date)`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, descr TEXT NOT NULL, amount REAL NOT NULL, cat TEXT NOT NULL DEFAULT 'Outros', fixed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, date TEXT NOT NULL, stars INTEGER NOT NULL, text TEXT NOT NULL)`,
];

export const DEFAULT_BRAND = { name: 'agendaí', domain: 'agendai.com.br', trialDays: 7, maintenance: false };
export const DEFAULT_PLANS = [
  { name: 'Essencial', price: 49.9, units: 1, features: ['Agenda e agendamento online', 'Página exclusiva para clientes', 'Cadastro de clientes', 'Financeiro básico'], highlight: 0 },
  { name: 'Equipe', price: 89.9, units: 2, features: ['Tudo do Essencial', 'Comissão por profissional', 'Relatórios completos', 'Lembretes no WhatsApp'], highlight: 1 },
  { name: 'Rede', price: 149.9, units: 5, features: ['Tudo do Equipe', 'Domínio próprio', 'Até 5 unidades', 'Suporte prioritário'], highlight: 0 },
];

const isRead = (sql) => /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql);

// ---------- motor local: node:sqlite ----------
async function sqliteDriver(file) {
  const { DatabaseSync } = await import('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const cache = new Map();
  const prep = (sql) => { let s = cache.get(sql); if (!s) { s = raw.prepare(sql); cache.set(sql, s); } return s; };
  const norm = (a) => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : a);
  const execNow = (sql, args = []) => {
    const st = prep(sql), params = args.map(norm);
    if (isRead(sql)) return { rows: st.all(...params), changes: 0, lastInsertRowid: null };
    const r = st.run(...params);
    return { rows: [], changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  };
  // Uma conexão só: enquanto uma transação está aberta, as outras consultas esperam a vez.
  let chain = Promise.resolve();
  return {
    kind: 'sqlite',
    async exec(sql, args) { await chain; return execNow(sql, args); },
    async script(sqls) { await chain; for (const s of sqls) raw.exec(s); },
    async begin() {
      let release; const prev = chain;
      chain = new Promise((r) => { release = r; });
      await prev;
      execNow('BEGIN IMMEDIATE');
      return {
        exec: async (sql, args) => execNow(sql, args),
        commit: async () => { try { execNow('COMMIT'); } finally { release(); } },
        rollback: async () => { try { execNow('ROLLBACK'); } finally { release(); } },
      };
    },
    close() { raw.close(); },
  };
}

// ---------- motor Turso: HTTP /v2/pipeline, sem dependências ----------
function tursoDriver(url, token) {
  const base = url.replace(/^(libsql|turso|wss|ws):\/\//, 'https://').replace(/\/+$/, '');
  // Números com casas decimais vão como texto: a coluna REAL do SQLite converte sozinha.
  const enc = (v) => {
    if (v === null || v === undefined) return { type: 'null' };
    if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
    if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) };
    return { type: 'text', value: String(v) };
  };
  const dec = (c) => {
    if (!c || c.type === 'null') return null;
    if (c.type === 'integer' || c.type === 'float') return Number(c.value);
    if (c.type === 'blob') return c.base64 ?? c.value;
    return c.value;
  };
  async function pipeline(requests, baton, at = base, attempt = 0) {
    const r = await fetch(at + '/v2/pipeline', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ baton: baton || null, requests }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) {
      const text = (await r.text()).slice(0, 300);
      // Banco ocupado por outra gravação: espera um pouco e tenta de novo (fora de transação).
      if (!baton && attempt < 6 && (r.status === 503 || /busy|locked/i.test(text))) {
        await new Promise((ok) => setTimeout(ok, 40 * 2 ** attempt + Math.random() * 40));
        return pipeline(requests, baton, at, attempt + 1);
      }
      throw new Error(`Turso respondeu ${r.status}: ${text}`);
    }
    const out = await r.json();
    const busy = !baton && attempt < 6 && out.results?.find((x) => x.type === 'error' && /busy|locked/i.test(x.error?.message || ''));
    if (busy) { await new Promise((ok) => setTimeout(ok, 40 * 2 ** attempt + Math.random() * 40)); return pipeline(requests, baton, at, attempt + 1); }
    return out;
  }
  const toResult = (res, sql) => {
    if (!res || res.type === 'error') throw new Error(`Erro no banco: ${res?.error?.message || 'desconhecido'} (${sql.slice(0, 80)})`);
    const x = res.response.result;
    const names = x.cols.map((c) => c.name);
    return {
      rows: x.rows.map((row) => Object.fromEntries(row.map((cell, i) => [names[i], dec(cell)]))),
      changes: x.affected_row_count || 0,
      lastInsertRowid: x.last_insert_rowid == null ? null : Number(x.last_insert_rowid),
    };
  };
  const stmt = (sql, args = []) => ({ type: 'execute', stmt: { sql, args: args.map(enc) } });
  return {
    kind: 'turso',
    async exec(sql, args) {
      const out = await pipeline([stmt(sql, args), { type: 'close' }]);
      return toResult(out.results[0], sql);
    },
    async script(sqls) {
      const out = await pipeline([...sqls.map((s) => stmt(s)), { type: 'close' }]);
      sqls.forEach((s, i) => toResult(out.results[i], s));
    },
    async begin() {
      let at = base, baton = null;
      const send = async (requests) => {
        const out = await pipeline(requests, baton, at);
        baton = out.baton; if (out.base_url) at = out.base_url.replace(/\/+$/, '');
        return out;
      };
      toResult((await send([stmt('BEGIN IMMEDIATE')])).results[0], 'BEGIN');
      // O "baton" muda a cada resposta, então os comandos da transação vão um de cada vez.
      let queue = Promise.resolve();
      const serial = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
      return {
        exec: (sql, args) => serial(async () => toResult((await send([stmt(sql, args)])).results[0], sql)),
        commit: async () => { const out = await send([stmt('COMMIT'), { type: 'close' }]); toResult(out.results[0], 'COMMIT'); },
        rollback: async () => { await send([stmt('ROLLBACK'), { type: 'close' }]).catch(() => {}); },
      };
    },
    close() {},
  };
}

function wrap(exec) {
  return {
    get: async (sql, ...args) => (await exec(sql, args)).rows[0],
    all: async (sql, ...args) => (await exec(sql, args)).rows,
    run: async (sql, ...args) => { const r = await exec(sql, args); return { changes: r.changes, lastInsertRowid: r.lastInsertRowid }; },
  };
}

export async function openDb({ file, tursoUrl, tursoToken } = {}) {
  const driver = tursoUrl ? tursoDriver(tursoUrl, tursoToken) : await sqliteDriver(file);
  const db = {
    kind: driver.kind,
    ...wrap((sql, args) => driver.exec(sql, args)),
    // Se o banco estiver ocupado por outra transação, tenta de novo algumas vezes antes de desistir.
    async tx(fn) {
      for (let attempt = 0; ; attempt++) {
        let t;
        try { t = await driver.begin(); }
        catch (e) {
          if (attempt < 6 && /busy|locked|503/i.test(e.message)) { await new Promise((r) => setTimeout(r, 40 * 2 ** attempt + Math.random() * 40)); continue; }
          throw e;
        }
        try { const r = await fn(wrap(t.exec)); await t.commit(); return r; }
        catch (e) { await t.rollback(); throw e; }
      }
    },
    close: () => driver.close(),
  };
  await driver.script(SCHEMA);
  await ensureDefaults(db);
  return db;
}

async function ensureDefaults(db) {
  if (!(await getSetting(db, 'brand'))) await setSetting(db, 'brand', DEFAULT_BRAND);
  if (!(await getSetting(db, 'secret'))) await setSetting(db, 'secret', crypto.randomBytes(32).toString('base64url'));
  if ((await db.get('SELECT COUNT(*) n FROM plans')).n === 0) {
    for (const p of DEFAULT_PLANS) {
      await db.run('INSERT INTO plans (name, price, units, features, highlight) VALUES (?,?,?,?,?)', p.name, p.price, p.units, JSON.stringify(p.features), p.highlight);
    }
  }
}

export async function getSetting(db, key) {
  const r = await db.get('SELECT value FROM settings WHERE key = ?', key);
  return r ? JSON.parse(r.value) : null;
}
export async function setSetting(db, key, value) {
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
export const getBrand = async (db) => ({ ...DEFAULT_BRAND, ...(await getSetting(db, 'brand')) });
