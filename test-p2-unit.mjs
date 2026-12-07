// Teste unitário dos itens P2 que o smoke test HTTP não alcança (ou alcança
// pior): M4 (entrega assinada do token, com fetch simulado) e M18 (retry do
// corpo da transação). A migração de dinheiro (M17) é coberta no smoke test,
// na seção da migração de banco antigo.
// Uso: node tools/test-p2-unit.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb } from '../db.js';
import { deliverSecretToken } from '../api-public.js';

process.env.NODE_ENV = 'test';
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } };

console.log('\nM4, entrega do token exige https e assina com HMAC');
{
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { calls.push({ url, headers: opts.headers, body: opts.body }); return { ok: true }; };
  try {
    process.env.WEBHOOK_SECRET = 'segredo-teste';
    // http não-local é recusado antes do fetch: nada sai.
    process.env.RESET_DELIVERY_URL = 'http://exemplo.com/entrega';
    ok((await deliverSecretToken('a@teste.com', 'tok123', Date.now() + 3600e3, 'reset')) === false, 'http:// não-local é recusado');
    ok(calls.length === 0, 'nada foi enviado para a URL http');
    // https é aceito, com assinatura válida.
    process.env.RESET_DELIVERY_URL = 'https://exemplo.com/entrega';
    ok((await deliverSecretToken('a@teste.com', 'tok123', Date.now() + 3600e3, 'reset')) === true, 'https:// é aceito');
    ok(calls.length === 1, 'um POST saiu para a URL https');
    const c = calls[0];
    ok(!!(c.headers['X-Agendai-Timestamp'] && c.headers['X-Agendai-Signature']), 'assinatura e timestamp no cabeçalho');
    const expected = 'sha256=' + crypto.createHmac('sha256', 'segredo-teste').update(c.headers['X-Agendai-Timestamp'] + '.' + c.body).digest('hex');
    ok(c.headers['X-Agendai-Signature'] === expected, 'assinatura confere (HMAC do timestamp + corpo)');
    const body = JSON.parse(c.body);
    ok(body.kind === 'reset' && body.token === 'tok123' && body.email === 'a@teste.com', 'corpo leva e-mail, token e tipo');
    // localhost http é aceito (testes), com assinatura.
    process.env.RESET_DELIVERY_URL = 'http://127.0.0.1:9999/entrega';
    ok((await deliverSecretToken('a@teste.com', 'tok123', Date.now() + 3600e3, 'verify-email')) === true, 'http://localhost é aceito para testes');
    ok(JSON.parse(calls[1].body).kind === 'verify-email', 'tipo verify-email no corpo');
    // Sem URL configurada, não envia nada.
    delete process.env.RESET_DELIVERY_URL;
    ok((await deliverSecretToken('a@teste.com', 'tok123', Date.now() + 3600e3, 'reset')) === false, 'sem URL, não envia');
    ok(calls.length === 2, 'nenhum POST a mais sem URL');
    // Sem WEBHOOK_SECRET, envia sem assinatura (mesmo comportamento do notify.js).
    process.env.RESET_DELIVERY_URL = 'https://exemplo.com/entrega';
    delete process.env.WEBHOOK_SECRET;
    ok((await deliverSecretToken('a@teste.com', 'tok123', Date.now() + 3600e3, 'reset')) === true, 'sem secret, envia sem assinatura');
    ok(!calls[2].headers['X-Agendai-Signature'], 'sem secret, sem cabeçalho de assinatura');
    // URL inválida não quebra: devolve false.
    process.env.RESET_DELIVERY_URL = '://quebrado';
    ok((await deliverSecretToken('a@teste.com', 'tok123', Date.now() + 3600e3, 'reset')) === false, 'URL inválida devolve false sem quebrar');
  } finally { globalThis.fetch = realFetch; }
}

console.log('\nM18, retry cobre o corpo da transação, não só o BEGIN');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agendai-p2-'));
  const db = await openDb({ file: path.join(dir, 'tx.db') });
  let tries = 0;
  const r = await db.tx(async (q) => {
    tries++;
    await q.run("INSERT INTO settings (key, value) VALUES ('tx-teste', '1')");
    if (tries === 1) throw new Error('database is locked');
    return 'ok';
  });
  ok(r === 'ok' && tries === 2, 'fn() com busy na 1ª vez é retentada e completa na 2ª');
  ok((await db.get("SELECT value FROM settings WHERE key = 'tx-teste'")).value === '1', 'a escrita da tentativa que vingou está no banco (uma vez só)');
  let tries2 = 0, threw = false;
  try {
    await db.tx(async () => { tries2++; throw new Error('UNIQUE constraint failed: settings.key'); });
  } catch { threw = true; }
  ok(threw && tries2 === 1, 'erro não-retentável falha de vez, sem repetir');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
