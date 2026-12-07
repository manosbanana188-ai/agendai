// Servidor que imita a API HTTP do Turso (/v2/pipeline) usando um SQLite local.
// Serve para testar o motor Turso sem internet: TURSO_DATABASE_URL=http://localhost:PORTA
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.argv[2] || 3950);
const TOKEN = process.argv[3] || 'token-teste';
const db = new DatabaseSync(process.argv[4] || ':memory:');
// Como no Turso de verdade, as chaves estrangeiras são impostas.
db.exec('PRAGMA foreign_keys = ON');
let batonSeq = 0, openBaton = null;

const decArg = (a) => {
  if (!a || a.type === 'null') return null;
  if (a.type === 'integer') return Number(a.value);
  if (a.type === 'float') return Number(a.value);
  if (a.type === 'blob') return Buffer.from(a.base64, 'base64');
  return a.value;
};
const encCell = (v) => {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'bigint') return { type: 'integer', value: v.toString() };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (v instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(v).toString('base64') };
  return { type: 'text', value: String(v) };
};

function execute(stmt) {
  const st = db.prepare(stmt.sql);
  const args = (stmt.args || []).map(decArg);
  const isRead = /^\s*(SELECT|WITH|PRAGMA)\b/i.test(stmt.sql);
  if (isRead) {
    const rows = st.all(...args);
    const cols = st.columns ? st.columns().map((c) => ({ name: c.name })) : Object.keys(rows[0] || {}).map((name) => ({ name }));
    return { cols, rows: rows.map((r) => cols.map((c) => encCell(r[c.name]))), affected_row_count: 0, last_insert_rowid: null };
  }
  const r = st.run(...args);
  return { cols: [], rows: [], affected_row_count: Number(r.changes), last_insert_rowid: String(r.lastInsertRowid) };
}

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url !== '/v2/pipeline' || req.method !== 'POST') { res.writeHead(404); return res.end(); }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401); return res.end('unauthorized'); }
    const { baton, requests } = JSON.parse(body);
    // Uma transação aberta trava as outras conexões, como no SQLite de verdade.
    const writes = requests.some((rq) => rq.type === 'execute' && !/^\s*(SELECT|WITH|PRAGMA)\b/i.test(rq.stmt.sql));
    if (openBaton && baton !== openBaton && writes) { res.writeHead(503); return res.end('database is locked'); }
    let current = baton || null;
    const results = requests.map((rq) => {
      if (rq.type === 'close') { current = null; return { type: 'ok', response: { type: 'close' } }; }
      try {
        const result = execute(rq.stmt);
        if (/^\s*BEGIN/i.test(rq.stmt.sql)) { current = 'b' + (++batonSeq); openBaton = current; }
        if (/^\s*(COMMIT|ROLLBACK)/i.test(rq.stmt.sql)) openBaton = null;
        return { type: 'ok', response: { type: 'execute', result } };
      } catch (e) {
        return { type: 'error', error: { message: e.message } };
      }
    });
    if (current === null && openBaton === baton) openBaton = null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ baton: current, base_url: null, results }));
  });
}).listen(PORT, () => console.log(`turso-mock ouvindo em ${PORT}`));
