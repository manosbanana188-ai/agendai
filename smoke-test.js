// Teste de ponta a ponta: sobe o servidor num banco temporário e exercita os fluxos principais.
// Uso: npm test                  (banco local)
//      npm test -- --vercel      (como na Vercel: banco Turso simulado)
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VERCEL = process.argv.includes('--vercel');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agendai-test-'));
const PORT = 3900 + Math.floor(Math.random() * 40), MOCK_PORT = PORT + 50;
const env = { ...process.env, PORT: String(PORT), DATABASE_FILE: path.join(dir, 'test.db'), ADMIN_EMAIL: 'admin@teste.com', ADMIN_PASSWORD: 'admin12345', NODE_ENV: 'test', PUBLIC_URL: '', BASE_DOMAIN: '', SESSION_SECRET: 'teste', NOTIFY_WEBHOOK_URL: '', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' };
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
const children = [];
const waitFor = (proc, text) => new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes(text)) res(); }); setTimeout(() => rej(new Error(`não subiu: ${text}`)), 10000); });

if (VERCEL) {
  console.log('Modo Vercel: server.js + Turso simulado');
  Object.assign(env, { TURSO_DATABASE_URL: `http://localhost:${MOCK_PORT}`, TURSO_AUTH_TOKEN: 'token-teste', VERCEL: '1' });
  const mock = spawn(NODE[0], [NODE[1], path.join(ROOT, 'turso-mock.js'), String(MOCK_PORT), 'token-teste', path.join(dir, 'turso.db')], { stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(mock);
  await waitFor(mock, 'ouvindo');
}

let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } };

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body, headers = {}) {
    if (body === undefined && method !== 'GET') body = {};
    const h = { ...headers }; if (this.cookie) h.cookie = this.cookie;
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(`http://localhost:${PORT}${url}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    let data = null; try { data = await r.json(); } catch { /* não JSON */ }
    return { status: r.status, data };
  }
}

execFileSync(NODE[0], [NODE[1], path.join(ROOT, 'seed-demo.js')], { env, stdio: 'inherit' });
const srv = spawn(NODE[0], [NODE[1], path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
children.push(srv);
await waitFor(srv, 'rodando');

try {
  const anon = new Client(), owner = new Client(), admin = new Client(), other = new Client();
  console.log('\nPáginas');
  for (const p of ['/', '/app', '/admin', '/cadastro', '/s/ponto-certo']) { const r = await fetch(`http://localhost:${PORT}${p}`); ok(r.status === 200, `GET ${p} → 200`); }
  ok((await fetch(`http://localhost:${PORT}/s/nao-existe`)).status === 404, 'site inexistente → 404');
  ok((await fetch(`http://localhost:${PORT}/assets/../server.js`)).status === 404, 'não serve arquivos fora de /assets');

  console.log('\nSite público e agendamento');
  const pub = await anon.req('GET', '/api/public/ponto-certo');
  ok(pub.status === 200 && pub.data.services.length === 8 && pub.data.bookingOpen, 'carrega serviços e agenda aberta');
  ok(pub.data.staff.every((s) => s.commission === undefined), 'não expõe comissão no site público');
  let date = null, slots = [];
  for (let i = 1; i < 10 && !slots.length; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = await anon.req('GET', `/api/public/ponto-certo/slots?date=${ds}&services=${pub.data.services[2].id}&staff=any`);
    if (r.data.slots?.length) { date = ds; slots = r.data.slots; }
  }
  ok(slots.length > 0, `há horários livres (${slots.length} em ${date})`);
  const slot = slots[0];
  const book = await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[2].id], staffId: slot.staffId, date, start: slot.t, name: 'Cliente Teste', phone: '(27) 99999-0001' });
  ok(book.status === 200 && book.data.appointment.price === 70, 'agenda pelo site');
  const again = await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[2].id], staffId: slot.staffId, date, start: slot.t, name: 'Outro', phone: '(27) 99999-0002' });
  ok(again.status === 409, 'mesmo horário com o mesmo barbeiro é recusado (409)');
  const past = await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[0].id], staffId: 'any', date: '2020-01-01', start: 600, name: 'X Y', phone: '(27) 99999-0003' });
  ok(past.status === 400, 'data no passado é recusada');
  const formPost = await fetch(`http://localhost:${PORT}/api/public/ponto-certo/book`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  ok(formPost.status === 415, 'envio de formulário de outro site é bloqueado (CSRF)');

  console.log('\nPainel do dono');
  ok((await owner.req('GET', '/api/app/bootstrap')).status === 401, 'sem login → 401');
  ok((await owner.req('POST', '/api/auth/login', { email: 'dono@barbearia.com.br', password: 'errada' })).status === 401, 'senha errada → 401');
  ok((await owner.req('POST', '/api/auth/login', { email: 'dono@barbearia.com.br', password: 'demo1234' })).status === 200, 'login do dono');
  const bs = await owner.req('GET', '/api/app/bootstrap');
  ok(bs.status === 200 && bs.data.appts.length > 1000, `carrega ${bs.data.appts?.length} agendamentos`);
  const mine = bs.data.appts.find((a) => a.source === 'site');
  ok(!!mine, 'o agendamento feito pelo site aparece no painel');
  const conflictNew = await owner.req('POST', '/api/app/appointments', { clientId: bs.data.clients[0].id, staffId: mine.staffId, date: mine.date, start: mine.start, serviceIds: [bs.data.services[0].id] });
  ok(conflictNew.status === 409, 'painel também barra horário ocupado');
  const done = await owner.req('PATCH', '/api/app/appointments/' + mine.id, { status: 'concluido' });
  ok(done.data.appointment.status === 'concluido', 'concluir atendimento');
  const walk = await owner.req('POST', '/api/app/appointments', { name: 'Avulso', phone: '', staffId: bs.data.staff[0].id, serviceIds: [bs.data.services[1].id], walkin: true });
  ok(walk.status === 200 && walk.data.appointment.status === 'concluido', 'encaixe de quem chegou sem horário');
  const sv = await owner.req('POST', '/api/app/services', { name: 'Platinado', dur: 90, price: 120, desc: '' });
  ok(sv.status === 200, 'criar serviço');
  ok((await owner.req('DELETE', '/api/app/services/' + bs.data.services[0].id)).status === 409, 'não apaga serviço com histórico');
  ok((await owner.req('DELETE', '/api/app/services/' + sv.data.service.id)).status === 200, 'apaga serviço sem histórico');
  const exp = await owner.req('POST', '/api/app/expenses', { desc: 'Luz', amount: 210.5, date: bs.data.appts[0].date, cat: 'Contas', fixed: true });
  ok(exp.status === 200 && exp.data.expense.amount === 210.5, 'lançar despesa');
  const blk = await owner.req('POST', '/api/app/blocks', { date, staffId: null, from: 0, to: 1440, reason: 'Feriado' });
  ok(blk.status === 200 && blk.data.clash >= 1, 'bloqueio avisa clientes já marcados');
  const afterBlock = await anon.req('GET', `/api/public/ponto-certo/slots?date=${date}&services=${pub.data.services[0].id}&staff=any`);
  ok(afterBlock.data.slots.length === 0, 'dia bloqueado some do site');
  ok((await owner.req('PUT', '/api/app/shop', { name: 'Ponto Certo', slug: 'ponto-certo', phone: '1', address: '', city: '', tagline: '' })).status === 200, 'editar dados do site');
  ok((await owner.req('PUT', '/api/app/hours', { hours: [null, [600, 500], null, null, null, null, null] })).status === 400, 'horário inválido é recusado');
  ok((await owner.req('GET', '/api/admin/bootstrap')).status === 403, 'dono não entra no admin');

  console.log('\nCadastro e isolamento entre barbearias');
  const su = await other.req('POST', '/api/auth/signup', { business: 'Barbearia Teste', ownerName: 'Ana Souza', email: 'ana@teste.com', password: 'senha12345' });
  ok(su.status === 200, 'cadastro cria conta em teste');
  ok((await other.req('POST', '/api/auth/signup', { business: 'Outra', ownerName: 'Ana', email: 'ana@teste.com', password: 'senha12345' })).status === 409, 'e-mail repetido é recusado');
  const obs = await other.req('GET', '/api/app/bootstrap');
  ok(obs.status === 200 && obs.data.tenant.status === 'trial' && obs.data.appts.length === 0, 'conta nova começa vazia e em teste');
  ok((await other.req('PATCH', '/api/app/appointments/' + mine.id, { status: 'cancelado' })).status === 404, 'não mexe em agendamento de outra barbearia');
  ok((await other.req('DELETE', '/api/app/expenses/' + exp.data.expense.id)).status === 404, 'não apaga despesa de outra barbearia');
  const newPub = await anon.req('GET', '/api/public/barbearia-teste');
  ok(newPub.status === 200 && !newPub.data.bookingOpen, 'site novo sem serviços fica sem agendamento');
  ok((await other.req('POST', '/api/app/services/suggested')).data.services.length === 4, 'adicionar serviços sugeridos');

  console.log('\nAdmin da revenda');
  ok((await admin.req('POST', '/api/auth/login', { email: 'admin@teste.com', password: 'admin12345' })).status === 200, 'login do admin');
  const ab = await admin.req('GET', '/api/admin/bootstrap');
  ok(ab.status === 200 && ab.data.accounts.length >= 14, `lista ${ab.data.accounts?.length} contas`);
  const ana = ab.data.accounts.find((a) => a.email === 'ana@teste.com');
  ok(ana && ana.stage === 1, 'funil: conta nova parou em Serviços');
  const act = await admin.req('PATCH', '/api/admin/accounts/' + ana.id, { status: 'ativo' });
  ok(act.data.account.status === 'ativo' && act.data.account.paidSince, 'ativar conta');
  const created = await admin.req('POST', '/api/admin/accounts', { name: 'Criada Pelo Admin', email: 'criada@teste.com', planId: ab.data.plans[0].id });
  ok(created.status === 200 && created.data.tempPassword.length >= 10, 'admin cria conta com senha provisória');
  const login2 = new Client();
  ok((await login2.req('POST', '/api/auth/login', { email: 'criada@teste.com', password: created.data.tempPassword })).status === 200, 'dono entra com a senha provisória');
  ok((await admin.req('DELETE', '/api/admin/plans/' + ab.data.plans[0].id)).status === 409, 'não apaga plano em uso');
  ok((await admin.req('PUT', '/api/admin/settings', { name: 'Minha Marca', trialDays: 14, maintenance: true })).status === 200, 'salvar configurações');
  ok((await anon.req('GET', '/api/public/ponto-certo/slots?date=' + date + '&services=' + pub.data.services[0].id)).status === 503, 'manutenção pausa o agendamento');
  await admin.req('PUT', '/api/admin/settings', { name: 'Minha Marca', trialDays: 14, maintenance: false });
  ok((await admin.req('DELETE', '/api/admin/accounts/' + created.data.account.id)).status === 200, 'excluir conta');
  ok((await login2.req('GET', '/api/app/bootstrap')).status === 401, 'sessão de conta excluída deixa de valer');

  console.log('\nSenha');
  ok((await other.req('PUT', '/api/auth/password', { current: 'senha12345', next: 'nova123456' })).status === 200, 'trocar senha');
  const stale = new Client(); stale.cookie = other.cookie;
  ok((await stale.req('GET', '/api/app/bootstrap')).status === 200, 'sessão atual continua');
} catch (e) {
  failed++; console.error(e);
} finally {
  children.forEach((c) => c.kill());
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }); } catch { /* Windows file lock */ }
}
console.log(`\n${passed} passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
