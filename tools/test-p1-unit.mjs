// Teste unitário dos itens P1 que o smoke test HTTP não alcança:
// H9 (claim atômico do processDue + throttle compare-and-swap) e M12
// (falha do pedido de avaliação com backoff e estado 'falhou').
// Uso: node tools/test-p1-unit.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../db.js';
import { processDue } from '../wave1.js';
import { makeNotifier } from '../notify.js';
import { localIso, today, addD } from '../util.js';

process.env.NODE_ENV = 'test';
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } };
const mins = (iso) => { const [d, t] = String(iso).split('T'); const [y, m, dd] = d.split('-').map(Number); const [hh, mm] = t.split(':').map(Number); return Date.UTC(y, m - 1, dd, hh, mm) / 60000; };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agendai-p1-'));
const db = await openDb({ file: path.join(dir, 'test.db') });
// Seed mínimo para o processDue: barbearia, cliente, profissional,
// serviço, um agendamento confirmado, um lembrete vencido e um pedido
// de avaliação pendente.
await db.run("INSERT INTO tenants (id, slug, name, hours, created_at) VALUES (1, 'teste', 'Teste', '{}', '2026-01-01T00:00:00.000Z')");
await db.run("INSERT INTO clients (id, tenant_id, name, phone, phone_digits, since) VALUES (1, 1, 'Cliente Teste', '(27) 99999-0001', '27999990001', '2026-01-01')");
await db.run("INSERT INTO staff (id, tenant_id, name) VALUES (1, 1, 'Barbeiro')");
await db.run("INSERT INTO services (id, tenant_id, name, dur, price) VALUES (1, 1, 'Corte', 30, 4500)");
await db.run("INSERT INTO appointments (id, tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, created_at) VALUES (1, 1, ?, 600, 30, 1, 1, '[1]', 4500, 'confirmado', '2026-01-01T00:00:00.000Z')", addD(today(), 1)); // v1.3.0: amanhã, porque lembrete de atendimento já começado não sai mais
await db.run("INSERT INTO reminder_sends (id, tenant_id, appointment_id, kind, scheduled_for, status, created_at) VALUES (1, 1, 1, 'confirmacao', ?, 'agendado', '2026-01-01T00:00:00.000Z')", localIso());
await db.run("INSERT INTO review_requests (id, tenant_id, appointment_id, client_id, status, link, created_at) VALUES (1, 1, 1, 1, 'pendente', '', '2026-01-01T00:00:00.000Z')");

// Webhook de mentira: conta os eventos e responde 200 ou 500 conforme a flag.
let events = [], failWebhook = false;
const catcher = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => { try { events.push(JSON.parse(body).event); } catch { /* ignora */ } res.writeHead(failWebhook ? 500 : 200, { 'Content-Type': 'application/json' }); res.end('{}'); });
});
await new Promise((r) => catcher.listen(0, '127.0.0.1', r));
const notify = makeNotifier(`http://127.0.0.1:${catcher.address().port}/hook`, 'segredo-teste');

try {
  console.log('\nH9, claim atômico: duas rodadas concorrentes mandam 1 vez só');
  events = [];
  const [o1, o2] = await Promise.all([processDue(db, notify, true), processDue(db, notify, true)]);
  const lembretes = events.filter((e) => e === 'lembrete.enviar').length;
  const avaliacoes = events.filter((e) => e === 'avaliacao.solicitar').length;
  ok(lembretes === 1, `lembrete enviado 1 vez (recebidos: ${lembretes})`);
  ok(avaliacoes === 1, `pedido de avaliação enviado 1 vez (recebidos: ${avaliacoes})`);
  ok(o1.reminders.sent + o2.reminders.sent === 1, 'só uma das rodadas contou o envio');
  ok((await db.get('SELECT status FROM reminder_sends WHERE id = 1')).status === 'enviado', 'lembrete marcado como enviado');
  ok((await db.get('SELECT status FROM review_requests WHERE id = 1')).status === 'enviado', 'pedido marcado como enviado');
  ok((await db.get('SELECT claimed_at FROM reminder_sends WHERE id = 1')).claimed_at === null, 'claim limpo após o envio');

  console.log('\nH9, claim com prazo: marca fresca bloqueia, marca vencida libera');
  await db.run("UPDATE reminder_sends SET status = 'agendado', sent_at = NULL, claimed_at = ? WHERE id = 1", new Date().toISOString());
  events = [];
  await processDue(db, notify, true);
  ok(events.filter((e) => e === 'lembrete.enviar').length === 0, 'marca fresca (agora) não é processada de novo');
  ok((await db.get('SELECT status FROM reminder_sends WHERE id = 1')).status === 'agendado', 'lembrete continua agendado com a marca fresca');
  await db.run("UPDATE reminder_sends SET claimed_at = ? WHERE id = 1", new Date(Date.now() - 11 * 60e3).toISOString());
  events = [];
  await processDue(db, notify, true);
  ok(events.filter((e) => e === 'lembrete.enviar').length === 1, 'marca vencida (11 min) é assumida por outra rodada');
  ok((await db.get('SELECT status FROM reminder_sends WHERE id = 1')).status === 'enviado', 'lembrete enviado após assumir a marca vencida');

  console.log('\nH9, throttle compare-and-swap: só um dos dois concorrentes vence');
  await db.run("INSERT INTO settings (key, value) VALUES ('throttle:test', ?)", JSON.stringify(1000));
  const cas = async (key, last) => {
    const r = await db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value = ?`,
      key, JSON.stringify(Date.now()), JSON.stringify(last));
    return r.changes === 1;
  };
  const [w1, w2] = await Promise.all([cas('throttle:test', 1000), cas('throttle:test', 1000)]);
  ok((w1 && !w2) || (!w1 && w2), 'só um dos dois CAS concorrentes vence');
  const w3 = await cas('throttle:test', 1000);
  ok(w3 === false, 'com o valor já mudado, ninguém mais vence com o valor antigo');

  console.log('\nM12, pedido de avaliação: falha com backoff e vira falhou na 5ª');
  failWebhook = true;
  await db.run("UPDATE review_requests SET status = 'pendente', sent_at = NULL, attempts = 0, error = NULL, next_try_at = NULL, claimed_at = NULL WHERE id = 1");
  const expectedBackoff = [15, 30, 60, 120]; // minutos até a próxima tentativa
  for (let i = 1; i <= 4; i++) {
    events = [];
    const out = await processDue(db, notify, true);
    const row = await db.get('SELECT status, attempts, next_try_at, error FROM review_requests WHERE id = 1');
    ok(out.reviews.failed === 1, `falha ${i}: contada como falha`);
    ok(row.status === 'pendente' && row.attempts === i, `falha ${i}: continua pendente com ${i} tentativa(s)`);
    const delta = mins(row.next_try_at) - mins(localIso());
    ok(Math.abs(delta - expectedBackoff[i - 1]) <= 2, `falha ${i}: próxima tentativa em ~${expectedBackoff[i - 1]}min (medido: ${Math.round(delta)}min)`);
    ok((row.error || '').length > 0, `falha ${i}: erro registrado`);
    // A próxima tentativa só acontece no horário marcado: volta o relógio.
    await db.run('UPDATE review_requests SET next_try_at = ? WHERE id = 1', localIso());
  }
  const out5 = await processDue(db, notify, true);
  const row5 = await db.get('SELECT status, attempts, next_try_at FROM review_requests WHERE id = 1');
  ok(out5.reviews.failed === 1, 'falha 5: contada como falha');
  ok(row5.status === 'falhou' && row5.attempts === 5, 'falha 5: vira falhou com 5 tentativas');
  ok(row5.next_try_at === null, 'falhou não agenda próxima tentativa (espera o reenvio manual)');
  events = [];
  await processDue(db, notify, true);
  ok(events.filter((e) => e === 'avaliacao.solicitar').length === 0, 'pedido falhou não é tentado de novo sozinho');
  failWebhook = false;
} catch (e) {
  failed++; console.error(e);
} finally {
  catcher.close();
  db.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignora */ }
}
console.log(`\n${passed} passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
