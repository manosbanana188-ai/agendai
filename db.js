import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { toCents } from './util.js';

// Banco de dados com dois motores e a mesma interface assíncrona:
//   - Turso (SQLite na nuvem, via HTTP), usado na Vercel. Ativado por TURSO_DATABASE_URL.
//   - SQLite local (node:sqlite), usado numa VPS ou no seu computador.
// Interface: db.get(sql, ...args) → linha | undefined, db.all(...) → linhas, db.run(...) → { changes, lastInsertRowid },
//            db.tx(async (t) => {...}) → transação, com t.get/t.all/t.run.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, units INTEGER NOT NULL DEFAULT 1,
    features TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, highlight INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS tenants (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, niche TEXT NOT NULL DEFAULT 'barbearia',
    plan_id INTEGER REFERENCES plans(id), status TEXT NOT NULL DEFAULT 'trial', created_at TEXT NOT NULL,
    paid_since TEXT, cancelled_at TEXT, last_access TEXT, tagline TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL, link_copied INTEGER NOT NULL DEFAULT 0,
    google_review_url TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo', slot_step INTEGER NOT NULL DEFAULT 15, buffer_min INTEGER NOT NULL DEFAULT 0,
    min_notice_min INTEGER NOT NULL DEFAULT 10, max_days INTEGER NOT NULL DEFAULT 60, cancel_hours INTEGER NOT NULL DEFAULT 2,
    pix_key TEXT NOT NULL DEFAULT '', pix_key_type TEXT NOT NULL DEFAULT '', pix_name TEXT NOT NULL DEFAULT '', pix_city TEXT NOT NULL DEFAULT '',
    deposit_mode TEXT NOT NULL DEFAULT 'nenhum', deposit_value INTEGER NOT NULL DEFAULT 0, deposit_policy TEXT NOT NULL DEFAULT '',
    questions TEXT NOT NULL DEFAULT '[]')`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','admin','recepcao','profissional')), created_at TEXT NOT NULL,
    email_verified INTEGER NOT NULL DEFAULT 0, must_change INTEGER NOT NULL DEFAULT 0,
    terms_version TEXT, terms_accepted_at TEXT, staff_id INTEGER, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, dur INTEGER NOT NULL, price INTEGER NOT NULL, descr TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
    return_days INTEGER)`,
  `CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', commission REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    hours TEXT)`,
  // v1.3.1 (lote 1): quais serviços cada profissional faz. Profissional sem
  // nenhuma linha aqui faz todos (compatível com contas antigas).
  `CREATE TABLE IF NOT EXISTS staff_services (
    tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    PRIMARY KEY (staff_id, service_id))`,
  `CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', phone_digits TEXT NOT NULL DEFAULT '', since TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]', source TEXT NOT NULL DEFAULT '', utm_source TEXT NOT NULL DEFAULT '', utm_campaign TEXT NOT NULL DEFAULT '',
    wa_opt_out INTEGER NOT NULL DEFAULT 0, wa_opt_out_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS clients_phone ON clients(tenant_id, phone_digits)`,
  `CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, start INTEGER NOT NULL, dur INTEGER NOT NULL, staff_id INTEGER NOT NULL REFERENCES staff(id),
    client_id INTEGER NOT NULL REFERENCES clients(id), service_ids TEXT NOT NULL, price INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('confirmado','concluido','faltou','cancelado')),
    source TEXT NOT NULL DEFAULT 'painel', created_at TEXT NOT NULL,
    status_at TEXT, overbook INTEGER NOT NULL DEFAULT 0, booked_name TEXT, manage_token TEXT, confirmed_at TEXT,
    checked_in_at TEXT, commission_pct REAL, deposit_cents INTEGER NOT NULL DEFAULT 0, deposit_status TEXT NOT NULL DEFAULT 'nao_exigido',
    client_package_id INTEGER, answers TEXT)`,
  `CREATE INDEX IF NOT EXISTS appts_day ON appointments(tenant_id, date)`,
  `CREATE TABLE IF NOT EXISTS blocks (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE,
    from_min INTEGER NOT NULL, to_min INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS blocks_day ON blocks(tenant_id, date)`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, descr TEXT NOT NULL, amount INTEGER NOT NULL, cat TEXT NOT NULL DEFAULT 'Outros', fixed INTEGER NOT NULL DEFAULT 0)`,
  // v1.3.0/P0-5: source = 'cliente' (enviada pelo próprio cliente pelo link
  // único de um atendimento concluído) ou 'dono' (depoimento cadastrado no
  // painel). Só as de cliente contam na nota média da página pública.
  `CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, date TEXT NOT NULL, stars INTEGER NOT NULL, text TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'dono', appointment_id INTEGER, client_id INTEGER)`,
  // CORREÇÃO (04/12/2026, C4/C5): recuperação de senha e rate limit persistente.
  // password_resets guarda só o hash do token (nunca o token em claro), com expiração.
  // rate_limits guarda o contador por chave, para o limite valer também na Vercel,
  // onde cada invocação serverless é um processo novo e o Map em memória zerava.
  `CREATE TABLE IF NOT EXISTS password_resets (
    email TEXT PRIMARY KEY, token_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  // CORREÇÃO (06/12/2026, P2/M6): verificação de e-mail. Mesmo padrão do
  // password_resets: no banco fica só o hash do token (nunca o token em
  // claro), com expiração. O token vai pelo canal de entrega já existente
  // (RESET_DELIVERY_URL, ver api-public.js); o envio real por e-mail
  // aguarda a decisão do provedor SMTP.
  `CREATE TABLE IF NOT EXISTS email_verifications (
    email TEXT PRIMARY KEY, token_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)`,
  // CORREÇÃO (05/12/2026, P0/H6): sessões com revogação no servidor. Cada
  // login cria uma linha; o token carrega o id da sessão e só vale enquanto
  // a linha existir e não expirar. Logout apaga a linha; "sair de todos os
  // dispositivos" apaga todas do usuário; trocar a senha apaga as outras.
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  // ONDA 1 (05/12/2026): lembretes automáticos, lista de espera e pedidos
  // de avaliação. As regras são por barbearia; os envios são calculados a
  // partir dos agendamentos e entregues pelo webhook existente (notify.js)
  //, não há envio de WhatsApp de verdade neste código.
  `CREATE TABLE IF NOT EXISTS reminder_rules (
    tenant_id INTEGER PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    confirm_now INTEGER NOT NULL DEFAULT 1, day_before INTEGER NOT NULL DEFAULT 1,
    two_hours INTEGER NOT NULL DEFAULT 1, review_request INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reminder_sends (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('confirmacao','vespera','duas_horas')),
    scheduled_for TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'agendado'
      CHECK (status IN ('agendado','enviado','falhou','sem_canal','cancelado')),
    sent_at TEXT, error TEXT, created_at TEXT NOT NULL,
    claimed_at TEXT,
    UNIQUE (tenant_id, appointment_id, kind))`,
  `CREATE INDEX IF NOT EXISTS sends_due ON reminder_sends(tenant_id, status, scheduled_for)`,
  `CREATE TABLE IF NOT EXISTS waitlist (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date TEXT NOT NULL, service_id INTEGER REFERENCES services(id), staff_id INTEGER REFERENCES staff(id),
    client_id INTEGER REFERENCES clients(id), name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
    phone_digits TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando','oferecido','agendado','cancelado')),
    created_at TEXT NOT NULL, offered_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS waitlist_day ON waitlist(tenant_id, date, status)`,
  `CREATE TABLE IF NOT EXISTS review_requests (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    client_id INTEGER NOT NULL REFERENCES clients(id),
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviado','sem_canal','respondido','falhou')),
    link TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, sent_at TEXT, review_id INTEGER REFERENCES reviews(id),
    prev_status TEXT, attempts INTEGER NOT NULL DEFAULT 0, error TEXT, next_try_at TEXT, claimed_at TEXT,
    token TEXT, UNIQUE (tenant_id, appointment_id))`,
  // v1.3.2 (lote 2): caixa. Cada recebimento é uma linha; estorno não apaga,
  // marca voided_at com o motivo (e fica na auditoria). kind = 'sinal'
  // (pago antes, pelo Pix do agendamento), 'atendimento' ou 'avulso'.
  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    appointment_id INTEGER REFERENCES appointments(id), client_id INTEGER REFERENCES clients(id),
    amount INTEGER NOT NULL, method TEXT NOT NULL CHECK (method IN ('pix','dinheiro','debito','credito','outro')),
    kind TEXT NOT NULL DEFAULT 'atendimento' CHECK (kind IN ('sinal','atendimento','avulso')),
    cash_given INTEGER, note TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL, date TEXT NOT NULL,
    user_id INTEGER, voided_at TEXT, void_reason TEXT, client_package_id INTEGER, quote_id INTEGER)`,
  `CREATE INDEX IF NOT EXISTS payments_day ON payments(tenant_id, date)`,
  `CREATE INDEX IF NOT EXISTS payments_appt ON payments(appointment_id)`,
  // v1.3.3 (lote 3): pacotes de sessões. `packages` é o catálogo; um pacote
  // vendido vira `client_packages`. O saldo é calculado pelos agendamentos
  // ligados ao pacote (concluído e falta consomem; confirmado reserva), sem
  // contador para dessincronizar.
  `CREATE TABLE IF NOT EXISTS packages (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, service_id INTEGER NOT NULL REFERENCES services(id), sessions INTEGER NOT NULL, price INTEGER NOT NULL,
    valid_days INTEGER NOT NULL DEFAULT 90, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS client_packages (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id INTEGER NOT NULL REFERENCES clients(id), package_id INTEGER REFERENCES packages(id),
    name TEXT NOT NULL, service_id INTEGER NOT NULL, sessions INTEGER NOT NULL, price INTEGER NOT NULL,
    sold_on TEXT NOT NULL, expires_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','cancelado')),
    created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS client_packages_client ON client_packages(tenant_id, client_id)`,
  // v1.3.3 (lote 3): orçamentos com aprovação online (/o/<token>).
  `CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id INTEGER NOT NULL REFERENCES clients(id), items TEXT NOT NULL, total INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '',
    token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'enviado' CHECK (status IN ('enviado','aprovado','recusado','cancelado')),
    valid_until TEXT NOT NULL, created_at TEXT NOT NULL, decided_at TEXT, decline_reason TEXT, user_id INTEGER)`,
  `CREATE INDEX IF NOT EXISTS quotes_tenant ON quotes(tenant_id, status)`,
  // v1.3.4 (lote 4): WhatsApp por estabelecimento. config_enc guarda as
  // credenciais criptografadas; inbound_hash é o sha256 do token da URL que
  // recebe as mensagens do provedor.
  `CREATE TABLE IF NOT EXISTS wa_configs (
    tenant_id INTEGER PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'desligado', config_enc TEXT NOT NULL DEFAULT '', templates TEXT NOT NULL DEFAULT '{}',
    meta_templates TEXT NOT NULL DEFAULT '{}', meta_language TEXT NOT NULL DEFAULT 'pt_BR', inbound_hash TEXT,
    last_ok_at TEXT, last_error TEXT, updated_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS wa_configs_inbound ON wa_configs(inbound_hash) WHERE inbound_hash IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS wa_messages (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id INTEGER, phone TEXT NOT NULL, phone_key TEXT NOT NULL, direction TEXT NOT NULL CHECK (direction IN ('in','out')),
    body TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'texto', status TEXT NOT NULL DEFAULT 'enviado',
    error TEXT, provider_id TEXT, user_id INTEGER, created_at TEXT NOT NULL, read_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS wa_messages_conv ON wa_messages(tenant_id, phone_key, id)`,
  // v1.3.5 (lote 5): chaves de API, webhooks da conta, suporte.
  `CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, scope TEXT NOT NULL DEFAULT 'leitura' CHECK (scope IN ('leitura','escrita')),
    created_at TEXT NOT NULL, created_by INTEGER, last_used_at TEXT, revoked_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS tenant_webhooks (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    url TEXT NOT NULL, secret_enc TEXT NOT NULL, events TEXT NOT NULL DEFAULT '["*"]', active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL, last_status TEXT, last_at TEXT, fail_streak INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    webhook_id INTEGER NOT NULL REFERENCES tenant_webhooks(id) ON DELETE CASCADE,
    event TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviando','enviado','falhou')),
    attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, last_error TEXT, response_status INTEGER, created_at TEXT NOT NULL, sent_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(status, next_at)`,
  // v1.3.8: fotos da conta (logo, banner, profissionais), em base64.
  `CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, mime TEXT NOT NULL, data TEXT NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS support_tickets (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, user_id INTEGER,
    subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','respondido','fechado')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, unread_admin INTEGER NOT NULL DEFAULT 1, unread_account INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    author TEXT NOT NULL CHECK (author IN ('conta','suporte')), user_id INTEGER, body TEXT NOT NULL, created_at TEXT NOT NULL)`,
  // v1.3.0/P0-6: registro de auditoria. Só aceita inclusão: os gatilhos
  // abaixo recusam UPDATE e DELETE (nem o próprio app consegue apagar).
  // Não tem chave estrangeira para tenants: apagar uma conta não apaga o
  // histórico do que foi feito nela. Guarda ids e ações, nunca dados de
  // clientes (nome, telefone) nem senhas.
  `CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_id INTEGER, actor_email TEXT, actor_role TEXT,
    tenant_id INTEGER, action TEXT NOT NULL, target TEXT, meta TEXT NOT NULL DEFAULT '{}', ip TEXT)`,
  `CREATE INDEX IF NOT EXISTS audit_tenant ON audit_log(tenant_id, id)`,
  `CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log só aceita inclusão'); END`,
  `CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log só aceita inclusão'); END`,
];

export const DEFAULT_BRAND = { name: 'agendaí', domain: 'agendai.com.br', trialDays: 7, maintenance: false };
// v1.3.0/P0-4: só o que o sistema entrega hoje. "units" = profissionais
// ativos. Lembretes: o sistema agenda e dispara, mas a mensagem só chega ao
// WhatsApp com uma integração configurada (webhook para n8n/Make/API).
export const DEFAULT_PLANS = [
  { name: 'Essencial', price: 49.9, units: 1, features: ['1 profissional', 'Agenda e agendamento online', 'Página exclusiva para clientes', 'Cadastro de clientes', 'Financeiro básico'], highlight: 0 },
  { name: 'Equipe', price: 89.9, units: 2, features: ['Tudo do Essencial', 'Até 2 profissionais', 'Comissão por profissional', 'Relatórios completos', 'Lembretes e confirmações no WhatsApp'], highlight: 1 },
  { name: 'Rede', price: 149.9, units: 5, features: ['Tudo do Equipe', 'Até 5 profissionais', 'Suporte prioritário'], highlight: 0 },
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
  // Números com casas decimais vão como texto: o SQLite converte sozinho
  // para a coluna REAL (hoje só staff.commission, percentual, as colunas
  // de dinheiro são INTEGER desde a v1.2.8, P2/M17).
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
  // CORREÇÃO (06/12/2026, P2/M18): o retry cobria só o BEGIN. Um
  // busy/locked no meio da transação (um comando dentro de fn()) virava
  // 500 direto. Agora o corpo inteiro é retentado (com rollback antes):
  // fn() só faz trabalho de banco neste código, então rodar de novo é
  // seguro. O erro de COMMIT não é retentado, o estado dele é
  // desconhecido (pode ter confirmado), então falha de vez.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const retryable = (e) => /busy|locked|503/i.test(e.message || '');
  const db = {
    kind: driver.kind,
    ...wrap((sql, args) => driver.exec(sql, args)),
    // Se o banco estiver ocupado por outra transação, tenta de novo algumas vezes antes de desistir.
    async tx(fn) {
      for (let attempt = 0; ; attempt++) {
        let t;
        try { t = await driver.begin(); }
        catch (e) {
          if (attempt < 6 && retryable(e)) { await sleep(40 * 2 ** attempt + Math.random() * 40); continue; }
          throw e;
        }
        try { const r = await fn(wrap(t.exec)); await t.commit(); return r; }
        catch (e) {
          await t.rollback();
          if (attempt < 6 && retryable(e)) { await sleep(40 * 2 ** attempt + Math.random() * 40); continue; }
          throw e;
        }
      }
    },
    close: () => driver.close(),
  };
  await driver.script(SCHEMA);
  await ensureDefaults(db);
  return db;
}

async function ensureDefaults(db) {
  // CORREÇÃO (04/12/2026, C4): bancos criados antes desta versão não têm a
  // coluna must_change. O ALTER falha com "duplicate column" se ela já existir
  //, o erro é esperado e ignorado. CREATE TABLE IF NOT EXISTS não adiciona
  // coluna em tabela existente, por isso a migração é explícita aqui.
  try { await db.run('ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0'); } catch { /* coluna já existe */ }
  // CORREÇÃO (04/12/2026, C1/C2): status_at = quando o status mudou pela última
  // vez (base da janela de 15 min para desfazer um encerramento); overbook = 1
  // quando o agendamento foi criado com sobreposição explícita do dono.
  try { await db.run('ALTER TABLE appointments ADD COLUMN status_at TEXT'); } catch { /* coluna já existe */ }
  try { await db.run('ALTER TABLE appointments ADD COLUMN overbook INTEGER NOT NULL DEFAULT 0'); } catch { /* coluna já existe */ }
  // CORREÇÃO (06/12/2026, P1/H9): claimed_at = "reserva" de processamento do
  // processDue: a linha é marcada antes de enviar, para duas instâncias não
  // mandarem o mesmo lembrete. Bancos antigos não têm a coluna.
  try { await db.run('ALTER TABLE reminder_sends ADD COLUMN claimed_at TEXT'); } catch { /* coluna já existe */ }
  // CORREÇÃO (06/12/2026, P2/M6): bancos antigos não têm a coluna
  // email_verified nem a tabela email_verifications (que já vem no SCHEMA).
  try { await db.run('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0'); } catch { /* coluna já existe */ }
  // CORREÇÃO (06/12/2026, P2/M21): o mesmo telefone não entra duas vezes
  // no mesmo dia na lista de espera. O índice parcial só cobre entradas
  // ativas (aguardando/oferecido) com telefone preenchido, cancelar ou
  // agendar libera o telefone para entrar de novo. Se o banco já tiver
  // duplicados, a criação falha e o app segue sem o índice: a checagem na
  // aplicação (api-public.js e api-app.js) continua sendo a guarda real, e
  // o dono pode limpar os duplicados.
  try { await db.run(`CREATE UNIQUE INDEX IF NOT EXISTS waitlist_phone_day ON waitlist(tenant_id, date, phone_digits) WHERE status IN ('aguardando','oferecido') AND phone_digits != ''`); }
  catch (e) { console.error('[banco] índice único da lista de espera não criado (entradas duplicadas?):', e.message); }
  // 'falhou' (o enum nem previa), tentativas com backoff, o erro e o status
  // anterior (para voltar quando a avaliação é excluída). O CHECK não muda
  // por ALTER, então bancos antigos têm a tabela reconstruída numa só
  // transação, os pedidos existentes são preservados.
  const rrSql = (await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'review_requests'"))?.sql || '';
  if (rrSql && !rrSql.includes("'falhou'")) {
    await db.tx(async (q) => {
      await q.run(`CREATE TABLE review_requests_new (
        id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
        client_id INTEGER NOT NULL REFERENCES clients(id),
        status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviado','sem_canal','respondido','falhou')),
        link TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, sent_at TEXT, review_id INTEGER REFERENCES reviews(id),
        prev_status TEXT, attempts INTEGER NOT NULL DEFAULT 0, error TEXT, next_try_at TEXT, claimed_at TEXT,
        UNIQUE (tenant_id, appointment_id))`);
      await q.run(`INSERT INTO review_requests_new (id, tenant_id, appointment_id, client_id, status, link, created_at, sent_at, review_id)
        SELECT id, tenant_id, appointment_id, client_id, status, link, created_at, sent_at, review_id FROM review_requests`);
      await q.run('DROP TABLE review_requests');
      await q.run('ALTER TABLE review_requests_new RENAME TO review_requests');
    });
  }
  // v1.3.0 (P0): colunas novas em bancos antigos. Ficam DEPOIS da
  // reconstrução de review_requests acima (que recria a tabela sem token) e
  // ANTES da reconstrução das colunas de dinheiro abaixo (que copia
  // appointments coluna a coluna, booked_name incluída).
  for (const sql of [
    'ALTER TABLE appointments ADD COLUMN booked_name TEXT',
    "ALTER TABLE tenants ADD COLUMN google_review_url TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE users ADD COLUMN terms_version TEXT',
    'ALTER TABLE users ADD COLUMN terms_accepted_at TEXT',
    "ALTER TABLE reviews ADD COLUMN source TEXT NOT NULL DEFAULT 'dono'",
    'ALTER TABLE reviews ADD COLUMN appointment_id INTEGER',
    'ALTER TABLE reviews ADD COLUMN client_id INTEGER',
    'ALTER TABLE review_requests ADD COLUMN token TEXT',
    // v1.3.1 (lote 1)
    "ALTER TABLE tenants ADD COLUMN timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo'",
    'ALTER TABLE tenants ADD COLUMN slot_step INTEGER NOT NULL DEFAULT 15',
    'ALTER TABLE tenants ADD COLUMN buffer_min INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE tenants ADD COLUMN min_notice_min INTEGER NOT NULL DEFAULT 10',
    'ALTER TABLE tenants ADD COLUMN max_days INTEGER NOT NULL DEFAULT 60',
    'ALTER TABLE tenants ADD COLUMN cancel_hours INTEGER NOT NULL DEFAULT 2',
    'ALTER TABLE services ADD COLUMN return_days INTEGER',
    'ALTER TABLE staff ADD COLUMN hours TEXT',
    'ALTER TABLE appointments ADD COLUMN manage_token TEXT',
    'ALTER TABLE appointments ADD COLUMN confirmed_at TEXT',
    // v1.3.2 (lote 2)
    'ALTER TABLE appointments ADD COLUMN checked_in_at TEXT',
    'ALTER TABLE appointments ADD COLUMN commission_pct REAL',
    'ALTER TABLE appointments ADD COLUMN deposit_cents INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE appointments ADD COLUMN deposit_status TEXT NOT NULL DEFAULT 'nao_exigido'",
    "ALTER TABLE tenants ADD COLUMN pix_key TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE tenants ADD COLUMN pix_key_type TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE tenants ADD COLUMN pix_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE tenants ADD COLUMN pix_city TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE tenants ADD COLUMN deposit_mode TEXT NOT NULL DEFAULT 'nenhum'",
    'ALTER TABLE tenants ADD COLUMN deposit_value INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE tenants ADD COLUMN deposit_policy TEXT NOT NULL DEFAULT ''",
    // v1.3.3 (lote 3)
    "ALTER TABLE clients ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE clients ADD COLUMN source TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN utm_source TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE clients ADD COLUMN utm_campaign TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE appointments ADD COLUMN client_package_id INTEGER',
    'ALTER TABLE appointments ADD COLUMN answers TEXT',
    "ALTER TABLE tenants ADD COLUMN questions TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE payments ADD COLUMN client_package_id INTEGER',
    'ALTER TABLE payments ADD COLUMN quote_id INTEGER',
    // v1.3.4 (lote 4)
    'ALTER TABLE clients ADD COLUMN wa_opt_out INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE clients ADD COLUMN wa_opt_out_at TEXT',
  ]) { try { await db.run(sql); } catch { /* coluna já existe */ } }
  // v1.3.2 (lote 2): papéis de equipe. O CHECK de users.role não muda por
  // ALTER, então bancos antigos têm a tabela reconstruída (FKs desligadas
  // fora da transação no SQLite local, como na migração de dinheiro: senão
  // o DROP apagaria as sessões em cascata).
  const usersSql = (await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'"))?.sql || '';
  if (usersSql && !usersSql.includes("'recepcao'")) {
    for (const sql of ['ALTER TABLE users ADD COLUMN staff_id INTEGER', 'ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1']) { try { await db.run(sql); } catch { /* já existe */ } }
    const cols = ['id', 'tenant_id', 'name', 'email', 'pass_hash', 'role', 'created_at', 'email_verified', 'must_change', 'terms_version', 'terms_accepted_at', 'staff_id', 'active'];
    if (db.kind === 'sqlite') await db.run('PRAGMA foreign_keys = OFF');
    try {
      await db.tx(async (q) => {
        await q.run('DROP TABLE IF EXISTS users_new');
        await q.run(`CREATE TABLE users_new (
          id INTEGER PRIMARY KEY, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','admin','recepcao','profissional')), created_at TEXT NOT NULL,
          email_verified INTEGER NOT NULL DEFAULT 0, must_change INTEGER NOT NULL DEFAULT 0,
          terms_version TEXT, terms_accepted_at TEXT, staff_id INTEGER, active INTEGER NOT NULL DEFAULT 1)`);
        await q.run(`INSERT INTO users_new (${cols.join(', ')}) SELECT ${cols.join(', ')} FROM users`);
        await q.run('DROP TABLE users');
        await q.run('ALTER TABLE users_new RENAME TO users');
      });
    } finally { if (db.kind === 'sqlite') await db.run('PRAGMA foreign_keys = ON'); }
  }
  await db.run('CREATE UNIQUE INDEX IF NOT EXISTS appts_manage_token ON appointments(manage_token) WHERE manage_token IS NOT NULL');
  await db.run('CREATE UNIQUE INDEX IF NOT EXISTS review_requests_token ON review_requests(token) WHERE token IS NOT NULL');
  // CORREÇÃO (04/12/2026, lote 2): dinheiro em centavos inteiros. Bancos
  // criados antes desta versão guardam preços em reais (ex.: 45.0); a
  // migração multiplica tudo por 100 uma única vez e marca a flag
  // 'money_cents'. Bancos novos já nascem em centavos (ver o insert dos
  // planos abaixo e o seed), então a migração roda sobre tabelas vazias.
  // CORREÇÃO (05/12/2026, P0/H8): a migração agora é atômica, os 4 UPDATEs
  // e a flag rodam numa só transação. Antes, se o processo morresse no meio,
  // as tabelas já migradas seriam multiplicadas de novo na reabertura
  // (×10.000). A flag só é gravada dentro da mesma transação, então um
  // segundo boot nunca re-multiplica.
  if ((await getSetting(db, 'money_cents')) !== '1') {
    await db.tx(async (q) => {
      for (const [tbl, col] of [['plans', 'price'], ['services', 'price'], ['appointments', 'price'], ['expenses', 'amount']]) {
        await q.run(`UPDATE ${tbl} SET ${col} = CAST(ROUND(${col} * 100) AS INTEGER)`);
      }
      await setSetting(q, 'money_cents', '1');
    });
  }
  // CORREÇÃO (06/12/2026, P2/M17): colunas de dinheiro REAL → INTEGER.
  // Os valores já são centavos inteiros desde a v1.2.3, mas as colunas
  // continuavam REAL, um float guardado como 45.0 podia voltar como
  // 44.999999. O SQLite não muda o tipo da coluna com ALTER: cada tabela
  // é reconstruída (nova tabela + cópia + drop + rename) numa só
  // transação, com CAST(price AS INTEGER) na cópia. Roda DEPOIS da
  // migração de centavos acima, para os valores já estarem em centavos.
  // Idempotência: o CREATE guardado em sqlite_master já diz INTEGER
  // depois da primeira vez (e bancos novos já nascem INTEGER no SCHEMA),
  // então o segundo boot não reconstrói nada.
  // Perigo (medido em probe antes de escrever): appointments é pai de
  // reminder_sends e review_requests (ON DELETE CASCADE). Com as FKs
  // ligadas, o DROP TABLE apaga as linhas filhas em silêncio (probe:
  // reminder_sends 1 → 0). Por isso, no caminho local as FKs vão OFF fora
  // da transação e voltam ON depois, com foreign_key_check no fim, e o
  // boot falha alto se houver violação. No Turso a reconstrução não roda
  // (ver a correção de 07/12/2026 logo abaixo).
  // staff.commission NÃO entra: é percentual e continua REAL.
  const moneyCols = [['plans', 'price'], ['services', 'price'], ['appointments', 'price'], ['expenses', 'amount']];
  const moneyColList = {
    plans: ['id', 'name', 'price', 'units', 'features', 'active', 'highlight'],
    services: ['id', 'tenant_id', 'name', 'dur', 'price', 'descr', 'active', 'return_days'],
    appointments: ['id', 'tenant_id', 'date', 'start', 'dur', 'staff_id', 'client_id', 'service_ids', 'price', 'status', 'source', 'created_at', 'status_at', 'overbook', 'booked_name', 'manage_token', 'confirmed_at', 'checked_in_at', 'commission_pct', 'deposit_cents', 'deposit_status', 'client_package_id', 'answers'],
    expenses: ['id', 'tenant_id', 'date', 'descr', 'amount', 'cat', 'fixed'],
  };
  const needRebuild = [];
  for (const [tbl, col] of moneyCols) {
    const row = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", tbl);
    if (row?.sql?.includes(`${col} REAL`)) needRebuild.push([tbl, col, row.sql]);
  }
  // CORREÇÃO (07/12/2026): no Turso as FKs SÃO impostas (o deploy na
  // Vercel quebrou com "FOREIGN KEY constraint failed (DROP TABLE plans)")
  // e não há como desligá-las na conexão da transação. Lá a reconstrução
  // não roda: os valores já são centavos inteiros desde a migração acima,
  // e um inteiro guardado em coluna REAL é exato (até 2^53), então o tipo
  // da coluna é só cosmético. Assim nenhum DROP de tabela-pai acontece no
  // Turso (o que também apagaria filhos em cascata).
  if (needRebuild.length && db.kind === 'sqlite') {
    await db.run('PRAGMA foreign_keys = OFF');
    try {
      await db.tx(async (q) => {
        for (const [tbl, col, sql] of needRebuild) {
          const cols = moneyColList[tbl];
          const createSql = sql.replace(`${col} REAL`, `${col} INTEGER`).replace(`CREATE TABLE ${tbl}`, `CREATE TABLE ${tbl}_new`);
          await q.run(`DROP TABLE IF EXISTS ${tbl}_new`);
          await q.run(createSql);
          const sel = cols.map((c) => (c === col ? `CAST(${c} AS INTEGER)` : c)).join(', ');
          await q.run(`INSERT INTO ${tbl}_new (${cols.join(', ')}) SELECT ${sel} FROM ${tbl}`);
          await q.run(`DROP TABLE ${tbl}`);
          await q.run(`ALTER TABLE ${tbl}_new RENAME TO ${tbl}`);
        }
        // O índice do dia morre junto com a tabela antiga: recria.
        if (needRebuild.some(([tbl]) => tbl === 'appointments')) {
          await q.run('CREATE INDEX IF NOT EXISTS appts_day ON appointments(tenant_id, date)');
        }
      });
    } finally {
      if (db.kind === 'sqlite') await db.run('PRAGMA foreign_keys = ON');
    }
    if (db.kind === 'sqlite') {
      const violations = await db.all('PRAGMA foreign_key_check');
      if (violations.length) throw new Error(`[banco] foreign_key_check encontrou ${violations.length} violação(ões) após a migração de dinheiro: ` + JSON.stringify(violations.slice(0, 3)));
    }
  }
  // v1.3.5 (lote 5): colunas novas depois das reconstruções de tabela acima
  // (que copiam uma lista fixa de colunas e perderiam o que viesse antes).
  for (const sql of [
    'ALTER TABLE users ADD COLUMN totp_secret_enc TEXT',
    'ALTER TABLE users ADD COLUMN totp_pending_enc TEXT',
    'ALTER TABLE users ADD COLUMN totp_enabled_at TEXT',
    'ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE users ADD COLUMN totp_recovery TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE appointments ADD COLUMN called_at TEXT',
    "ALTER TABLE tenants ADD COLUMN site TEXT NOT NULL DEFAULT '{}'",
    'ALTER TABLE tenants ADD COLUMN custom_domain TEXT',
    'ALTER TABLE tenants ADD COLUMN domain_verified_at TEXT',
    'ALTER TABLE tenants ADD COLUMN tv_token TEXT',
    'ALTER TABLE tenants ADD COLUMN ref_code TEXT',
    'ALTER TABLE tenants ADD COLUMN referred_by INTEGER',
    // v1.3.7: conta criada com serviços sugeridos do ramo, ainda não revisados.
    'ALTER TABLE tenants ADD COLUMN starter_services INTEGER NOT NULL DEFAULT 0',
    // v1.3.8: fotos.
    'ALTER TABLE tenants ADD COLUMN logo_media TEXT',
    'ALTER TABLE tenants ADD COLUMN cover_media TEXT',
    'ALTER TABLE staff ADD COLUMN photo_media TEXT',
  ]) { try { await db.run(sql); } catch { /* coluna já existe */ } }
  for (const sql of ['CREATE UNIQUE INDEX IF NOT EXISTS tenants_custom_domain ON tenants(custom_domain) WHERE custom_domain IS NOT NULL',
    'CREATE UNIQUE INDEX IF NOT EXISTS tenants_ref_code ON tenants(ref_code) WHERE ref_code IS NOT NULL',
    'CREATE UNIQUE INDEX IF NOT EXISTS tenants_tv_token ON tenants(tv_token) WHERE tv_token IS NOT NULL']) { try { await db.run(sql); } catch (e) { console.error('[banco]', e.message); } }
  // v1.3.7: o nome do produto é agendaí. Bancos que ficaram com "Anotaí"
  // (nome antigo) passam a mostrar agendaí; qualquer outro nome escolhido no
  // admin é mantido.
  { const b = await getSetting(db, 'brand'); if (b && typeof b === 'object' && /^anota[ií]$/i.test(String(b.name || '').trim())) await setSetting(db, 'brand', { ...b, name: 'agendaí' }); }
  // CORREÇÃO (04/12/2026, lote 2): um telefone, um cliente por barbearia.
  // O índice parcial só cobre telefones preenchidos (vários clientes sem
  // telefone continuam permitidos). Se o banco já tiver duplicados, a
  // criação falha e o app segue sem o índice, o findOrCreateClient
  // continua resolvendo pela busca, e o dono pode limpar os duplicados.
  try { await db.run(`CREATE UNIQUE INDEX IF NOT EXISTS clients_phone_unique ON clients(tenant_id, phone_digits) WHERE phone_digits != ''`); }
  catch (e) { console.error('[banco] índice único de telefone não criado (clientes duplicados?):', e.message); }
  if (!(await getSetting(db, 'brand'))) await setSetting(db, 'brand', DEFAULT_BRAND);
  if (!(await getSetting(db, 'secret'))) await setSetting(db, 'secret', crypto.randomBytes(32).toString('base64url'));
  if ((await db.get('SELECT COUNT(*) n FROM plans')).n === 0) {
    for (const p of DEFAULT_PLANS) {
      await db.run('INSERT INTO plans (name, price, units, features, highlight) VALUES (?,?,?,?,?)', p.name, toCents(p.price), p.units, JSON.stringify(p.features), p.highlight);
    }
  }
  // v1.3.0/P0-4: textos de plano que prometiam o que o sistema não entrega.
  // Roda uma vez (flag plans_copy_v130) sobre os planos já gravados.
  if ((await getSetting(db, 'plans_copy_v130')) !== '1') {
    await db.tx(async (q) => {
      for (const p of await q.all('SELECT id, features FROM plans')) {
        let f; try { f = JSON.parse(p.features); } catch { continue; }
        if (!Array.isArray(f)) continue;
        const next = fixPlanFeatures(f);
        if (JSON.stringify(next) !== JSON.stringify(f)) await q.run('UPDATE plans SET features = ? WHERE id = ?', JSON.stringify(next), p.id);
      }
      await setSetting(q, 'plans_copy_v130', '1');
    });
  }
}

// v1.3.0/P0-4: "Domínio próprio" não existe (só subdomínio), "unidades" eram
// profissionais (não filiais) e "Lembretes no WhatsApp" depende de uma
// integração externa. Também usado pelo admin ao salvar um plano.
export const MISLEADING_FEATURES = [
  // v1.3.7: o produto atende todos os ramos com hora marcada.
  { re: /^site da barbearia$/i, to: () => 'Página de agendamento própria' },
  { re: /^dom[ií]nio pr[oó]prio$/i, to: null },
  { re: /^at[eé] (\d+) unidades?$/i, to: (m) => `Até ${m[1]} ${m[1] === '1' ? 'profissional' : 'profissionais'}` },
  // v1.3.6: com os conectores de WhatsApp (lote 4) o lembrete sai pelo
  // WhatsApp da própria conta; o texto antigo "via integração" ficou velho.
  { re: /^lembretes (autom[aá]ticos )?(no|pelo|por) whatsapp$/i, to: () => 'Lembretes e confirmações no WhatsApp' },
  { re: /^lembretes autom[aá]ticos via integra[cç][aã]o \(webhook\)$/i, to: () => 'Lembretes e confirmações no WhatsApp' },
];
export function fixPlanFeatures(features) {
  const out = [];
  for (const raw of features) {
    const s = String(raw).trim();
    const rule = MISLEADING_FEATURES.find((r) => r.re.test(s));
    if (!rule) { out.push(s); continue; }
    if (rule.to) out.push(rule.to(s.match(rule.re)));
  }
  return out;
}

export async function getSetting(db, key) {
  const r = await db.get('SELECT value FROM settings WHERE key = ?', key);
  return r ? JSON.parse(r.value) : null;
}
export async function setSetting(db, key, value) {
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
export const getBrand = async (db) => ({ ...DEFAULT_BRAND, ...(await getSetting(db, 'brand')) });
