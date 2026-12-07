// Testes unitários da v1.3.0 (correções P0): lembretes sem rajada,
// textos de plano e o registro de auditoria só de inclusão.
// Uso: node tools/test-p0-unit.mjs
import { openDb } from '../db.js';
import { fixPlanFeatures } from '../db.js';
import { reminderIsDue, scheduleRemindersForAppt, processDue } from '../wave1.js';
import { createTenant } from '../model.js';
import { localIso, shiftIso, today, hm } from '../util.js';

let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m); } else { failed++; console.log('  ✗ ' + m); } };

console.log('P0-2: lembrete no passado não é criado');
ok(reminderIsDue('confirmacao', '2020-01-01T10:00', '2026-12-06T12:00'), 'confirmação imediata sempre nasce');
ok(!reminderIsDue('vespera', '2026-12-05T18:00', '2026-12-06T12:00'), 'véspera que já passou não nasce');
ok(!reminderIsDue('duas_horas', '2026-12-06T09:00', '2026-12-06T12:00'), '2h antes que já passou não nasce');
ok(reminderIsDue('duas_horas', '2026-12-06T13:00', '2026-12-06T12:00'), '2h antes no futuro nasce');
ok(!reminderIsDue('vespera', null, '2026-12-06T12:00'), 'sem horário calculado, não nasce');

const db = await openDb({ file: ':memory:' });
const { tenantId: tid } = await createTenant(db, { name: 'Unit P0', email: 'unit-p0@teste.com', password: 'SenhaUnit2026' });
const st = await db.run("INSERT INTO staff (tenant_id, name, role, commission, active) VALUES (?, 'Pro', '', 0, 1)", tid);
const sv = await db.run("INSERT INTO services (tenant_id, name, dur, price, descr, active) VALUES (?, 'Corte', 30, 4500, '', 1)", tid);
const cl = await db.run("INSERT INTO clients (tenant_id, name, phone, phone_digits, since) VALUES (?, 'Cli', '(27) 99999-0000', '27999990000', ?)", tid, today());
const mkAppt = async (date, start) => Number((await db.run(`INSERT INTO appointments (tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, source, created_at)
  VALUES (?,?,?,30,?,?,?,4500,'confirmado','site',?)`, tid, date, start, Number(st.lastInsertRowid), Number(cl.lastInsertRowid), JSON.stringify([Number(sv.lastInsertRowid)]), new Date().toISOString())).lastInsertRowid);

// Atendimento daqui a ~1h (hoje): véspera e 2h antes já passaram.
const soon = shiftIso(localIso(), 60);
const [sd, stt] = soon.split('T'); const [sh, sm] = stt.split(':').map(Number);
const a1 = await mkAppt(sd, sh * 60 + sm);
const rows = await scheduleRemindersForAppt(db, tid, { id: a1, date: sd, start: sh * 60 + sm });
ok(rows.map((r) => r.kind).join(',') === 'confirmacao', `agendar para daqui a 1h cria só a confirmação (${rows.map((r) => r.kind).join(',')})`);

console.log('P0-1/P0-2: envio atrasado não sai em rajada');
const sent = [];
const notify = async (ev, p) => { sent.push(p.tipo || ev); return true; };
// Véspera atrasada de um atendimento que começa em 1h: já é hora do 2h antes.
await db.run("INSERT INTO reminder_sends (tenant_id, appointment_id, kind, scheduled_for, created_at) VALUES (?,?,?,?,?)", tid, a1, 'vespera', shiftIso(localIso(), -600), new Date().toISOString());
// Atendimento que já começou: o lembrete de 2h antes não sai mais.
const past = shiftIso(localIso(), -30); const [pd2, pt2] = past.split('T'); const [ph, pm] = pt2.split(':').map(Number);
const a2 = await mkAppt(pd2, ph * 60 + pm);
await db.run("INSERT INTO reminder_sends (tenant_id, appointment_id, kind, scheduled_for, created_at) VALUES (?,?,?,?,?)", tid, a2, 'duas_horas', shiftIso(localIso(), -150), new Date().toISOString());
const out = await processDue(db, notify, true);
const after = await db.all('SELECT appointment_id, kind, status, error FROM reminder_sends WHERE tenant_id = ? ORDER BY id', tid);
const v = after.find((r) => r.appointment_id === a1 && r.kind === 'vespera');
const d2 = after.find((r) => r.appointment_id === a2 && r.kind === 'duas_horas');
const conf = after.find((r) => r.appointment_id === a1 && r.kind === 'confirmacao');
ok(v && v.status === 'cancelado' && /2h antes/.test(v.error || ''), 'véspera atrasada é cancelada quando já é hora do 2h antes');
ok(d2 && d2.status === 'cancelado' && /começado/.test(d2.error || ''), 'lembrete de atendimento já começado não sai');
ok(conf && conf.status === 'enviado' && sent.length === 1 && out.reminders.sent === 1, `só a confirmação foi enviada (${sent.join(',')})`);

console.log('P0-4: textos de plano');
ok(JSON.stringify(fixPlanFeatures(['Tudo do Equipe', 'Domínio próprio', 'Até 5 unidades', 'Suporte prioritário'])) === JSON.stringify(['Tudo do Equipe', 'Até 5 profissionais', 'Suporte prioritário']), 'Rede: tira "Domínio próprio" e troca unidades por profissionais');
ok(fixPlanFeatures(['Lembretes no WhatsApp'])[0] === 'Lembretes e confirmações no WhatsApp' && fixPlanFeatures(['Lembretes automáticos via integração (webhook)'])[0] === 'Lembretes e confirmações no WhatsApp', 'lembretes: texto atual, com o WhatsApp da conta');
ok(fixPlanFeatures(['Até 1 unidade'])[0] === 'Até 1 profissional', 'singular');
const plans = await db.all('SELECT features FROM plans');
ok(plans.every((p) => !/Domínio próprio|unidade/.test(p.features)), 'planos padrão do banco novo já nascem corrigidos');

console.log('P0-6: auditoria só de inclusão');
await db.run("INSERT INTO audit_log (at, action) VALUES (?, 'teste')", new Date().toISOString());
let u = false, d = false;
try { await db.run("UPDATE audit_log SET action = 'x'"); } catch { u = true; }
try { await db.run('DELETE FROM audit_log'); } catch { d = true; }
ok(u && d, 'UPDATE e DELETE em audit_log são recusados pelo banco');

console.log('Lote 4: endereço de provedor de WhatsApp');
const { assertPublicUrl } = await import('../wa.js');
const rejects = async (u) => { try { await assertPublicUrl(u); return false; } catch { return true; } };
ok(await rejects('http://exemplo.com.br'), 'http:// é recusado');
ok(await rejects('https://127.0.0.1/x') && await rejects('https://10.0.0.5') && await rejects('https://192.168.0.10') && await rejects('https://169.254.169.254/latest'), 'endereços internos (loopback, rede local, metadados da nuvem) são recusados');
ok(await rejects('https://[::1]/'), 'IPv6 local é recusado');
ok(!(await rejects('https://8.8.8.8/')), 'IP público com https é aceito');

console.log('Lote 5: TOTP, domínio e personalização');
const T = await import('../totp.js');
const rfc = T.base32Encode(Buffer.from('12345678901234567890'));
ok(rfc === 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'base32 do segredo de teste da RFC 6238');
ok(T.totp(rfc, 59e3) === '287082' && T.totp(rfc, 1111111109e3) === '081804' && T.totp(rfc, 2000000000e3) === '279037', 'TOTP bate com os vetores da RFC 6238');
ok(T.verifyTotp(rfc, '287082', { ms: 59e3 }) === 1 && T.verifyTotp(rfc, '287082', { ms: 59e3, lastStep: 1 }) === null, 'código já usado (mesmo passo) é recusado');
ok(T.verifyTotp(rfc, T.totp(rfc, 1e12 - 30e3), { ms: 1e12 }) !== null && T.verifyTotp(rfc, T.totp(rfc, 1e12 - 90e3), { ms: 1e12 }) === null, 'aceita um passo de tolerância, não três');
const rc = T.newRecoveryCodes();
ok(rc.length === 8 && new Set(rc).size === 8 && rc.every((c) => /^[a-z2-7]{4}-[a-z2-7]{4}$/.test(c)) && T.hashRecovery(rc[0].toUpperCase()) === T.hashRecovery(rc[0].replace('-', '')), 'códigos de recuperação únicos e conferidos sem diferenciar maiúsculas e hífen');
const P = await import('../platform.js');
const fake = { resolveCname: async (h) => (h === 'cname.ok.com' ? ['app.agendai.com.br.'] : []), resolve4: async (h) => ({ 'app.agendai.com.br': ['1.2.3.4'], 'a.ok.com': ['1.2.3.4'], 'a.errado.com': ['9.9.9.9'] }[h] || []), resolve6: async () => [] };
ok(await P.domainPointsTo('cname.ok.com', 'app.agendai.com.br', fake) && await P.domainPointsTo('a.ok.com', 'app.agendai.com.br', fake), 'domínio verificado por CNAME ou pelo mesmo IP');
ok(!(await P.domainPointsTo('a.errado.com', 'app.agendai.com.br', fake)) && !(await P.domainPointsTo('nada.com', 'app.agendai.com.br', fake)), 'domínio apontando para outro lugar não passa');
ok(P.normalizeHost('HTTPS://Agenda.Loja.com.br:443/x') === 'agenda.loja.com.br', 'domínio normalizado');
const M = await import('../model.js');
const cs = M.cleanSite({ color: 'verde', instagram: 'https://instagram.com/loja.top/', about: 'x'.repeat(900), showTeam: false });
ok(cs.color === 'verde' && cs.instagram === 'loja.top' && cs.about.length === 600 && cs.showTeam === false && cs.showPrices === true, 'personalização limpa e com padrões');

console.log('v1.3.7: nome do produto e texto dos planos');
ok(fixPlanFeatures(['Site da barbearia'])[0] === 'Página de agendamento própria', 'plano: "Site da barbearia" vira "Página de agendamento própria"');
{
  const { openDb, getBrand, setSetting } = await import('../db.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-')); const file = path.join(dir, 'b.db');
  let d = await openDb({ file }); await setSetting(d, 'brand', { name: 'Anotaí', domain: 'x', trialDays: 7 }); d.close();
  d = await openDb({ file }); const b1 = await getBrand(d); await setSetting(d, 'brand', { ...b1, name: 'Minha Marca' }); d.close();
  d = await openDb({ file }); const b2 = await getBrand(d); d.close();
  ok(b1.name === 'agendaí' && b2.name === 'Minha Marca', 'nome antigo "Anotaí" vira agendaí; outro nome escolhido no admin é mantido');
}
db.close();
console.log(`\n${passed} passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
