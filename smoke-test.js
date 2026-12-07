// Teste de ponta a ponta: sobe o servidor num banco temporário e exercita os fluxos principais.
// Uso: npm test                  (banco local)
//      npm test -- --vercel      (como na Vercel: banco Turso simulado)
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VERCEL = process.argv.includes('--vercel');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agendai-test-'));
const PORT = 3900 + Math.floor(Math.random() * 40), MOCK_PORT = PORT + 50;
const env = { ...process.env, PORT: String(PORT), DATABASE_FILE: path.join(dir, 'test.db'), ADMIN_EMAIL: 'admin@teste.com', ADMIN_PASSWORD: 'admin12345', NODE_ENV: 'test', PUBLIC_URL: '', BASE_DOMAIN: '', SESSION_SECRET: 'teste', NOTIFY_WEBHOOK_URL: '', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '',
  // P2/M4+M6: catcher local dos tokens de senha e de verificação de e-mail
  // (RESET_DELIVERY_URL). Checa a assinatura HMAC do deliverSecretToken.
  RESET_DELIVERY_URL: `http://127.0.0.1:${PORT + 60}/entrega`,
  WEBHOOK_SECRET: 'segredo-teste',
  CRON_SECRET: 'cron-teste',
  // v1.3.4 (lote 4): provedores de WhatsApp simulados num servidor local.
  WA_ALLOW_PRIVATE: '1', DOMAIN_VERIFY_FAKE: 'agenda.studioum.com.br', ZAPI_BASE_URL: `http://127.0.0.1:${PORT + 70}/zapi`, META_GRAPH_URL: `http://127.0.0.1:${PORT + 70}/meta`,
};
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
const children = [];

// P2/M4+M6: catcher local dos tokens (RESET_DELIVERY_URL). Registra cada
// entrega e confere a assinatura HMAC no ato. Sobe antes do servidor.
const deliveries = [];
const catcher = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let parsed = null; try { parsed = JSON.parse(body); } catch { /* não JSON */ }
    const ts = req.headers['x-agendai-timestamp'] || '';
    const sig = req.headers['x-agendai-signature'] || '';
    let sigOk = false;
    if (ts && sig) {
      const expected = 'sha256=' + crypto.createHmac('sha256', 'segredo-teste').update(ts + '.' + body).digest('hex');
      sigOk = sig === expected;
    }
    deliveries.push({ path: req.url, body: parsed, sigOk, hasTs: !!ts });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
});
await new Promise((r) => catcher.listen(PORT + 60, '127.0.0.1', r));
children.push(catcher);
// v1.3.4: provedor de WhatsApp falso (Evolution, Z-API e Meta).
const waSent = [];
const waMock = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => { let parsed = null; try { parsed = JSON.parse(body); } catch { /* */ } waSent.push({ path: req.url, headers: req.headers, body: parsed, raw: body }); if (req.url.startsWith('/fail')) { res.writeHead(500); return res.end('erro'); } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ key: { id: 'evo1' }, messageId: 'z1', messages: [{ id: 'wamid.1' }] })); });
});
await new Promise((r) => waMock.listen(PORT + 70, '127.0.0.1', r));
children.push(waMock);
const waitFor = (proc, text) => new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes(text)) res(); }); setTimeout(() => rej(new Error(`não subiu: ${text}`)), 10000); });

if (VERCEL) {
  console.log('Modo Vercel: server.js + Turso simulado');
  Object.assign(env, { TURSO_DATABASE_URL: `http://localhost:${MOCK_PORT}`, TURSO_AUTH_TOKEN: 'token-teste', VERCEL: '1', TZ: ':UTC' }); // a Vercel de verdade traz TZ=":UTC"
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

const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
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
  // Desfazer com janela de 15 min (04/12/2026, C2): dentro da janela reabre,
  // fora dela não. Simula a janela expirada voltando o status_at no banco.
  const undoIn = await owner.req('PATCH', '/api/app/appointments/' + mine.id, { status: 'confirmado' });
  ok(undoIn.status === 200 && undoIn.data.appointment.status === 'confirmado', 'desfazer concluído dentro de 15 min');
  ok((await owner.req('PATCH', '/api/app/appointments/' + mine.id, { status: 'concluido' })).status === 200, 'concluir de novo');
  ok((await owner.req('PATCH', '/api/app/appointments/' + mine.id, { date, start: slots[0].t, staffId: slots[0].staffId })).status === 400, 'concluído não pode ser remarcado');
  ok((await owner.req('PATCH', '/api/app/appointments/' + mine.id, { status: 'cancelado' })).status === 400, 'concluído não vira cancelado');
  const directDb = new DatabaseSync(path.join(dir, VERCEL ? 'turso.db' : 'test.db'));
  directDb.exec('PRAGMA busy_timeout = 5000');
  directDb.prepare('UPDATE appointments SET status_at = ? WHERE id = ?').run(new Date(Date.now() - 3600e3).toISOString(), mine.id);
  directDb.close();
  ok((await owner.req('PATCH', '/api/app/appointments/' + mine.id, { status: 'confirmado' })).status === 400, 'desfazer concluído depois de 15 min é recusado');
  // Regressão (correções 04/12/2026): walk-in não sobrepõe agendamento confirmado.
  // A agenda de hoje na demo é quase toda ocupada, então o horário do walk-in
  // (agora, arredondado para 15 min) quase sempre já tem alguém: usa esse
  // agendamento existente; só cria um novo se nenhum cobrir o horário.
  const nowD = new Date(), walkStart = Math.floor((nowD.getHours() * 60 + nowD.getMinutes()) / 15) * 15;
  const todayDs = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;
  const walkDur = bs.data.services[1].dur;
  let busyStaff = (bs.data.appts.find((a) => a.date === todayDs && a.status === 'confirmado' && a.start < walkStart + walkDur && walkStart < a.start + a.dur) || {}).staffId;
  if (!busyStaff) {
    // Perto do fechamento o walkStart + 30 min passa do horário, então tenta
    // também 15/30/45 min antes (ainda sobrepõe o horário do walk-in).
    for (const s0 of [walkStart, walkStart - 15, walkStart - 30, walkStart - 45]) {
      if (busyStaff || s0 < 0) break;
      for (const st of bs.data.staff) {
        const r = await owner.req('POST', '/api/app/appointments', { name: 'Hoje Painel', phone: '', staffId: st.id, serviceIds: [bs.data.services[0].id], date: todayDs, start: s0 });
        if (r.status === 200) { busyStaff = st.id; break; }
      }
    }
  }
  if (busyStaff) {
    const walkClash = await owner.req('POST', '/api/app/appointments', { name: 'Avulso Sobreposto', phone: '', staffId: busyStaff, serviceIds: [bs.data.services[1].id], walkin: true });
    ok(walkClash.status === 409, 'walk-in sobre horário ocupado é recusado (409)');
  } else if (!bs.data.shop.hours[new Date().getDay()]) {
    // Dia fechado (domingo na demo): não há agendamento hoje para sobrepor,
    // então o cenário do conflito não pode ser montado. É o mesmo falso
    // positivo conhecido do fechamento às 19:00, não é regressão.
    console.log('  (dia fechado: sem agendamento hoje para testar o conflito do walk-in)');
  } else if ((() => { const h = bs.data.shop.hours[new Date().getDay()], n = new Date().getHours() * 60 + new Date().getMinutes(); return n < h[0] || n + 30 > h[1]; })()) {
    // v1.3.1: fora do horário de hoje (antes de abrir ou perto de fechar) não
    // dá para criar o agendamento que o walk-in sobreporia. Era o "falso
    // positivo conhecido do walk-in após o fechamento": agora vira aviso.
    console.log('  (fora do horário de hoje: sem como montar o conflito do walk-in)');
  } else ok(false, 'não consegui achar nem criar um agendamento de hoje para testar o walk-in');
  // Encaixe livre: tenta cada profissional até achar um livre agora (a agenda de hoje é cheia).
  let walk = null;
  for (const st of bs.data.staff) {
    const r = await owner.req('POST', '/api/app/appointments', { name: 'Avulso', phone: '', staffId: st.id, serviceIds: [bs.data.services[1].id], walkin: true });
    if (r.status === 200) { walk = r; break; }
  }
  // Depende da hora em que o teste roda: com a agenda de hoje cheia ou fora do
  // expediente, ninguém está livre agora e o teste vira aviso.
  if (walk) ok(walk.data.appointment.status === 'concluido', 'encaixe de quem chegou sem horário');
  else console.log('  (ninguém livre agora: sem como testar o encaixe de quem chegou sem horário)');
  // Encaixe explícito (04/12/2026, C1): sobrepor só com overbook=true no painel,
  // e o agendamento fica marcado. O site público ignora o campo e continua barrado.
  const clashPanel = await owner.req('POST', '/api/app/appointments', { name: 'Sem Encaixe', phone: '', staffId: slot.staffId, serviceIds: [bs.data.services[0].id], date, start: slot.t });
  ok(clashPanel.status === 409, 'painel barra horário ocupado sem overbook');
  const over = await owner.req('POST', '/api/app/appointments', { name: 'Com Encaixe', phone: '', staffId: slot.staffId, serviceIds: [bs.data.services[0].id], date, start: slot.t, overbook: true });
  ok(over.status === 200 && over.data.appointment.overbook === true, 'painel permite sobreposição explícita e marca o encaixe');
  ok((await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[2].id], staffId: slot.staffId, date, start: slot.t, name: 'Outro', phone: '(27) 99999-0002', overbook: true })).status === 409, 'site público ignora overbook e continua barrado');
  // Regressão (correções 04/12/2026): painel não agenda profissional afastado.
  // Ao afastar, a API avisa quantos agendamentos futuros confirmados ficam sem profissional.
  const off = bs.data.staff[2];
  const freshBs = await owner.req('GET', '/api/app/bootstrap');
  const expectedFuture = freshBs.data.appts.filter((a) => a.staffId === off.id && a.status === 'confirmado' && a.date >= todayDs).length;
  const offRes = await owner.req('PUT', '/api/app/staff/' + off.id, { name: off.name, role: off.role || '', commission: off.commission, active: false });
  ok(offRes.status === 200 && offRes.data.futureAppointments === expectedFuture, `afastar avisa ${expectedFuture} agendamento(s) futuro(s) sem profissional`);
  ok((await owner.req('POST', '/api/app/appointments', { name: 'Teste Inativo', phone: '', staffId: off.id, serviceIds: [bs.data.services[0].id], date, start: slots[0].t })).status === 400, 'painel barra profissional afastado (400)');
  ok((await owner.req('PUT', '/api/app/staff/' + off.id, { name: off.name, role: off.role || '', commission: off.commission, active: true })).status === 200, 'reativar profissional');
  const sv = await owner.req('POST', '/api/app/services', { name: 'Platinado', dur: 90, price: 120, desc: '' });
  ok(sv.status === 200, 'criar serviço');
  // Regressão (correções 04/12/2026): serviço pausado não entra em novo agendamento.
  ok((await owner.req('PUT', '/api/app/services/' + sv.data.service.id, { active: false })).status === 200, 'pausar serviço');
  ok((await owner.req('POST', '/api/app/appointments', { name: 'Teste Pausado', phone: '', staffId: bs.data.staff[0].id, serviceIds: [sv.data.service.id], date, start: slots[0].t })).status === 400, 'painel barra serviço pausado (400)');
  ok((await owner.req('PUT', '/api/app/services/' + sv.data.service.id, { active: true })).status === 200, 'reativar serviço');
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
  const su = await other.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Barbearia Teste', ownerName: 'Ana Souza', email: 'ana@teste.com', password: 'senha12345' });
  ok(su.status === 200, 'cadastro cria conta em teste');
  ok((await other.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Outra', ownerName: 'Ana', email: 'ana@teste.com', password: 'senha12345' })).status === 409, 'e-mail repetido é recusado');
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

  console.log('\nRecuperação de senha e limite do plano (correções 04/12/2026)');
  const weak = new Client();
  ok((await weak.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Fraca', ownerName: 'Ana Souza', email: 'fraca@teste.com', password: '12345678' })).status === 400, 'senha fraca (12345678) é recusada');
  ok((await anon.req('POST', '/api/auth/forgot', { email: 'ana@teste.com' })).status === 200, 'esqueci a senha responde ok');
  ok((await anon.req('POST', '/api/auth/forgot', { email: 'ninguem@teste.com' })).status === 200, 'esqueci a senha não revela se o e-mail existe');
  ok((await anon.req('POST', '/api/auth/reset', { email: 'ana@teste.com', token: 'token-invalido', next: 'NovaSenha2026' })).status === 400, 'reset com token inválido é recusado');
  const reset = await admin.req('POST', '/api/admin/accounts/' + ana.id + '/reset-password');
  ok(reset.status === 200 && reset.data.tempPassword.length >= 10, 'admin gera senha provisória');
  ok((await other.req('GET', '/api/app/bootstrap')).status === 401, 'senha antiga deixa de valer após o reset do admin');
  const anaNew = new Client();
  const anaLogin = await anaNew.req('POST', '/api/auth/login', { email: 'ana@teste.com', password: reset.data.tempPassword });
  ok(anaLogin.status === 200 && anaLogin.data.mustChangePassword === true, 'login com provisória exige troca de senha');
  ok((await anaNew.req('PUT', '/api/auth/password', { current: reset.data.tempPassword, next: 'AnaNovaSenha2026' })).status === 200, 'trocar a senha provisória');
  ok((await anaNew.req('POST', '/api/auth/login', { email: 'ana@teste.com', password: 'AnaNovaSenha2026' })).status === 200, 'login com a senha nova');
  // Limite do plano: conta nova cai no plano Equipe (destaque), com 2 profissionais ativos.
  const lim = new Client();
  ok((await lim.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Limite Teste', ownerName: 'Leo Lima', email: 'limite@teste.com', password: 'SenhaLimite2026' })).status === 200, 'cadastro para testar limite do plano');
  ok((await lim.req('POST', '/api/app/staff', { name: 'Prof 1', role: '', commission: 0, active: true })).status === 200, '1º profissional');
  ok((await lim.req('POST', '/api/app/staff', { name: 'Prof 2', role: '', commission: 0, active: true })).status === 200, '2º profissional');
  ok((await lim.req('POST', '/api/app/staff', { name: 'Prof 3', role: '', commission: 0, active: true })).status === 409, '3º profissional é barrado pelo plano (409)');
  ok((await lim.req('POST', '/api/app/staff', { name: 'Prof Afastado', role: '', commission: 0, active: false })).status === 200, 'profissional afastado não ocupa vaga do plano');

  console.log('\nLote 2: paginação, centavos, clientes, avaliações, histórico, request id');
  ok(bs.data.clientsTotal >= 40 && bs.data.clientsTotal === bs.data.clients.length, 'bootstrap traz o total de clientes');
  const cliPage = await owner.req('GET', '/api/app/clients?page=1&limit=10');
  ok(cliPage.status === 200 && cliPage.data.clients.length === 10 && cliPage.data.total >= 40 && cliPage.data.pages >= 4, 'clientes paginados (10 por vez)');
  const cliSearch = await owner.req('GET', '/api/app/clients?q=Rafael');
  ok(cliSearch.status === 200 && cliSearch.data.clients.length >= 1 && cliSearch.data.clients.every((c) => c.name.includes('Rafael')), 'busca de cliente por nome');
  const histFrom = (() => { const d = new Date(); d.setDate(d.getDate() - 200); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const histTo = (() => { const d = new Date(); d.setDate(d.getDate() + 30); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const hist = await owner.req('GET', `/api/app/history?from=${histFrom}&to=${histTo}`);
  ok(hist.status === 200 && hist.data.appts.length > bs.data.appts.length, 'histórico sob demanda traz mais que a janela do bootstrap');
  ok((await owner.req('GET', `/api/app/history?from=${histTo}&to=${histFrom}`)).status === 400, 'histórico com período invertido é recusado');
  // Centavos: o preço volta exato e é inteiro no banco (45,50 → 4550).
  // O directDb da seção anterior foi fechado; abre uma conexão nova.
  const db2 = new DatabaseSync(path.join(dir, VERCEL ? 'turso.db' : 'test.db'));
  db2.exec('PRAGMA busy_timeout = 5000');
  const svc2 = await owner.req('POST', '/api/app/services', { name: 'Centavos', dur: 30, price: 45.5, desc: '' });
  ok(svc2.status === 200 && svc2.data.service.price === 45.5, 'preço R$ 45,50 volta exato da API');
  const svcRow = db2.prepare('SELECT price FROM services WHERE id = ?').get(Number(svc2.data.service.id));
  ok(svcRow && svcRow.price === 4550, 'preço guardado em centavos inteiros (4550)');
  const planRow = db2.prepare('SELECT price FROM plans ORDER BY price LIMIT 1').get();
  ok(planRow && planRow.price === 4990, 'plano Essencial guardado como 4990 centavos');
  // Cliente: editar, telefone duplicado, excluir com e sem histórico.
  const cli0 = bs.data.clients[0], cli1 = bs.data.clients[1];
  const editCli = await owner.req('PUT', '/api/app/clients/' + cli0.id, { name: 'Rafael Editado', phone: cli0.phone });
  ok(editCli.status === 200 && editCli.data.client.name === 'Rafael Editado', 'editar cliente');
  ok((await owner.req('PUT', '/api/app/clients/' + cli1.id, { name: cli1.name, phone: cli0.phone })).status === 409, 'telefone duplicado é recusado na edição');
  ok((await anaNew.req('PUT', '/api/app/clients/' + cli0.id, { name: 'Invasor', phone: '' })).status === 404, 'não edita cliente de outra barbearia');
  const delHist = await owner.req('DELETE', '/api/app/clients/' + cli0.id);
  ok(delHist.status === 200 && delHist.data.anonymized === true && delHist.data.client.name === 'Cliente removido', 'excluir cliente com histórico anonimiza (LGPD)');
  const demoTid = db2.prepare('SELECT tenant_id FROM users WHERE email = ?').get('dono@barbearia.com.br').tenant_id;
  db2.prepare("INSERT INTO clients (tenant_id, name, phone, phone_digits, since) VALUES (?, 'Sem Histórico', '(27) 99999-8888', '27999998888', '2026-12-04')").run(demoTid);
  const ghost = db2.prepare("SELECT id FROM clients WHERE phone_digits = '27999998888'").get();
  db2.close();
  const delNew = await owner.req('DELETE', '/api/app/clients/' + ghost.id);
  ok(delNew.status === 200 && delNew.data.anonymized === false, 'excluir cliente sem histórico apaga de vez');
  // Avaliação: criar, nota inválida, excluir.
  const rev = await owner.req('POST', '/api/app/reviews', { name: 'Cliente Feliz', stars: 5, text: 'Melhor corte da cidade!' });
  ok(rev.status === 200 && rev.data.review.id, 'criar avaliação');
  ok((await owner.req('POST', '/api/app/reviews', { name: 'X Y', stars: 6, text: 'ok' })).status === 400, 'nota acima de 5 é recusada');
  ok((await owner.req('DELETE', '/api/app/reviews/' + rev.data.review.id)).status === 200, 'excluir avaliação');
  // Mesmo telefone, nome diferente: um só cliente, e o nome novo passa a valer.
  // Usa dias depois de `date`: o dia de `date` foi bloqueado por inteiro no
  // teste de bloqueio, então os horários dele não existem mais.
  let dupSlots = [], dupDate = null;
  for (let i = 1; i <= 4 && dupSlots.length < 2; i++) {
    const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = await anon.req('GET', `/api/public/ponto-certo/slots?date=${ds}&services=${pub.data.services[2].id}&staff=any`);
    if ((r.data.slots || []).length >= 2) { dupSlots = r.data.slots; dupDate = ds; }
  }
  if (dupSlots.length >= 2) {
    // Os horários vêm de 15 em 15 min: o segundo precisa começar depois
    // que o primeiro termina (45 min), senão sobrepõe o mesmo profissional.
    const first = dupSlots[0], second = dupSlots.find((s) => s.t >= first.t + 45);
    if (!second) { ok(false, 'sem dois horários sem sobreposição no mesmo dia'); }
    else {
      const bookA = await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[2].id], staffId: first.staffId, date: dupDate, start: first.t, name: 'Nome Um', phone: '(27) 99999-7777' });
      ok(bookA.status === 200, 'primeiro agendamento com o telefone novo');
      const bookB = await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[2].id], staffId: second.staffId, date: dupDate, start: second.t, name: 'Nome Dois', phone: '(27) 99999-7777' });
      // v1.3.0/P0-3: o site público NÃO altera o cadastro. A resposta devolve
      // o que a pessoa digitou (não revela o nome cadastrado) e o nome
      // diferente fica no agendamento (bookedName) para o dono conferir.
      ok(bookB.status === 200 && bookB.data.appointment.client.name === 'Nome Dois', 'P0-3: a resposta devolve o nome digitado, não o cadastrado');
      const afterDup = await owner.req('GET', '/api/app/clients?q=999997777');
      ok(afterDup.data.clients.length === 1 && afterDup.data.clients[0].name === 'Nome Um', 'P0-3: um só cliente para o telefone, e o site não trocou o nome dele');
      const histDup = await owner.req('GET', `/api/app/history?from=${dupDate}&to=${dupDate}`);
      const apB = (histDup.data.appts || []).find((a) => a.id === bookB.data.appointment.id);
      const apA = (histDup.data.appts || []).find((a) => a.id === bookA.data.appointment.id);
      ok(apB && apB.bookedName === 'Nome Dois' && apA && apA.bookedName === null, 'P0-3: o nome diferente fica no agendamento (bookedName) para o painel mostrar');
      const ownerSame = await owner.req('POST', '/api/app/appointments', { name: 'Nome Um Atualizado', phone: '(27) 99999-7777', staffId: pub.data.staff[0].id, date: dupDate, start: 1100, serviceIds: [pub.data.services[0].id], overbook: true });
      const afterOwner = await owner.req('GET', '/api/app/clients?q=999997777');
      ok(ownerSame.status === 200 && afterOwner.data.clients[0].name === 'Nome Um Atualizado', 'P0-3: pelo painel (dono logado) o nome continua podendo ser atualizado');
      if (ownerSame.status === 200) await owner.req('PATCH', '/api/app/appointments/' + ownerSame.data.appointment.id, { status: 'cancelado' });
    }
  } else ok(false, 'sem dois horários livres nos dias seguintes para testar o telefone duplicado');
  console.log('\nOnda 1 (v1.2.5): lembretes, lista de espera, avaliações e relatórios');
  // Regras: padrão é tudo ligado e sem canal de envio no teste (sem webhook).
  const rules0 = await owner.req('GET', '/api/app/reminders/rules');
  ok(rules0.status === 200 && rules0.data.rules.confirmNow && rules0.data.rules.dayBefore && rules0.data.rules.twoHours && rules0.data.rules.reviewRequest && rules0.data.webhookConfigured === false, 'regras de lembrete: padrão tudo ligado, sem canal configurado');
  ok((await owner.req('PUT', '/api/app/reminders/rules', { dayBefore: 'sim' })).status === 400, 'regra com valor inválido é recusada');
  ok((await anaNew.req('GET', '/api/app/reminders/rules')).status === 200, 'outra barbearia tem as próprias regras (padrão)');
  const rulesOff = await owner.req('PUT', '/api/app/reminders/rules', { dayBefore: false });
  ok(rulesOff.status === 200 && rulesOff.data.rules.dayBefore === false && rulesOff.data.rules.confirmNow === true, 'desligar o lembrete da véspera');
  // Agendamento novo com a véspera desligada: nasce confirmação + 2h antes,
  // sem véspera. A confirmação (vencida na hora) vira 'sem_canal' ao abrir
  // os próximos envios, porque não há webhook configurado no teste.
  let w1Date = null, w1Slots = [];
  // v1.3.0: começa em 2 dias, a véspera de amanhã já passou se o teste roda depois das 18h.
  for (let i = 2; i <= 7 && !w1Slots.length; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = await anon.req('GET', `/api/public/ponto-certo/slots?date=${ds}&services=${pub.data.services[2].id}&staff=any`);
    if ((r.data.slots || []).length) { w1Date = ds; w1Slots = r.data.slots; }
  }
  ok(w1Slots.length > 0, `há horários livres para o teste da onda 1 (${w1Slots.length} em ${w1Date})`);
  const w1 = await anon.req('POST', '/api/public/ponto-certo/book', { serviceIds: [pub.data.services[2].id], staffId: w1Slots[0].staffId, date: w1Date, start: w1Slots[0].t, name: 'Onda Um', phone: '(27) 99999-1111' });
  ok(w1.status === 200 && w1.data.appointment.reminders.length === 2 && w1.data.appointment.reminders.every((x) => x.kind !== 'vespera'), 'agendamento pelo site já volta com os lembretes agendados (sem véspera, desligada)');
  const up = await owner.req('GET', '/api/app/reminders/upcoming');
  const mineSends = (up.data.upcoming || []).filter((x) => x.appointmentId === w1.data.appointment.id);
  const kinds = mineSends.map((x) => x.kind).sort();
  ok(kinds.join(',') === 'duas_horas', `só o lembrete de 2h antes fica agendado (${kinds.join(',')}), a confirmação vencida vira sem_canal`);
  const log = await owner.req('GET', '/api/app/reminders/log');
  const confLog = (log.data.log || []).find((x) => x.appointmentId === w1.data.appointment.id && x.kind === 'confirmacao');
  ok(confLog && confLog.status === 'sem_canal' && /canal/i.test(confLog.error || ''), 'confirmação sem webhook fica sem_canal, com o motivo explicado');
  ok((await owner.req('POST', '/api/app/reminders/' + confLog.id + '/resend')).data.send.status === 'agendado', 'reenviar volta o envio para agendado');
  // Religar a véspera agenda o que faltava nos agendamentos confirmados.
  ok((await owner.req('PUT', '/api/app/reminders/rules', { dayBefore: true })).data.rules.dayBefore === true, 'religar o lembrete da véspera');
  const up2 = await owner.req('GET', '/api/app/reminders/upcoming');
  const log2 = await owner.req('GET', '/api/app/reminders/log');
  const vespera = [...(up2.data.upcoming || []), ...(log2.data.log || [])].find((x) => x.appointmentId === w1.data.appointment.id && x.kind === 'vespera');
  ok(!!vespera, 'ao religar, a véspera é agendada para o agendamento confirmado');
  // Avaliação automática: concluir cria o pedido; cadastrar a avaliação
  // com o nome do cliente marca o pedido como respondido.
  const conc = await owner.req('PATCH', '/api/app/appointments/' + w1.data.appointment.id, { status: 'concluido' });
  ok(conc.status === 200 && conc.data.reviewRequest === true, 'concluir cria o pedido de avaliação');
  const reqs = await owner.req('GET', '/api/app/review-requests');
  const req1 = (reqs.data.requests || []).find((x) => x.appointmentId === w1.data.appointment.id);
  ok(req1 && req1.status === 'pendente', 'pedido de avaliação pendente após concluir');
  ok((await owner.req('PATCH', '/api/app/appointments/' + w1.data.appointment.id, { status: 'concluido' })).status === 200, 'concluir de novo não duplica o pedido');
  const reqs2 = await owner.req('GET', '/api/app/review-requests');
  ok((reqs2.data.requests || []).filter((x) => x.appointmentId === w1.data.appointment.id).length === 1, 'um só pedido por atendimento');
  // v1.3.0/P0-5: avaliação só pelo link único do atendimento. Depoimento
  // digitado pelo dono não marca o pedido como respondido.
  ok(/\/avaliar\/[A-Za-z0-9_-]{20,}$/.test(req1.link), 'P0-5: o pedido traz o link único de avaliação (/avaliar/<token>)');
  const revTok = req1.link.split('/avaliar/')[1];
  ok((await fetch(`http://localhost:${PORT}/avaliar/${revTok}`)).status === 200, 'P0-5: a página de avaliação abre');
  const testimonial = await owner.req('POST', '/api/app/reviews', { name: 'Onda Um', stars: 5, text: 'Depoimento digitado pelo dono.' });
  ok(testimonial.status === 200 && testimonial.data.review.source === 'dono', 'P0-5: o que o dono cadastra é depoimento (source dono)');
  const reqsT = await owner.req('GET', '/api/app/review-requests');
  ok((reqsT.data.requests || []).find((x) => x.appointmentId === w1.data.appointment.id)?.status !== 'respondido', 'P0-5: depoimento do dono não marca o pedido como respondido');
  const rvGet = await anon.req('GET', '/api/public/review/' + revTok);
  ok(rvGet.status === 200 && rvGet.data.open === true && rvGet.data.suggestedName === 'Onda U.' && rvGet.data.shop.slug === 'ponto-certo', 'P0-5: o link mostra o atendimento e sugere "Primeiro nome + inicial"');
  ok((await anon.req('GET', '/api/public/review/token-que-nao-existe-123456')).status === 404, 'P0-5: token inexistente dá 404');
  ok((await anon.req('POST', '/api/public/review/' + revTok, { stars: 6, text: 'ok ok', name: 'Onda U.' })).status === 400, 'P0-5: nota acima de 5 é recusada');
  const rvPost = await anon.req('POST', '/api/public/review/' + revTok, { stars: 4, text: 'Gostei muito do atendimento.', name: 'Onda U.' });
  ok(rvPost.status === 200, 'P0-5: o cliente envia a avaliação pelo link');
  ok((await anon.req('POST', '/api/public/review/' + revTok, { stars: 5, text: 'De novo', name: 'Onda U.' })).status === 409, 'P0-5: o mesmo link não avalia duas vezes');
  const reqs3 = await owner.req('GET', '/api/app/review-requests');
  ok((reqs3.data.requests || []).find((x) => x.appointmentId === w1.data.appointment.id)?.status === 'respondido', 'P0-5: pedido vira respondido quando o cliente avalia');
  const pubRev = await anon.req('GET', '/api/public/ponto-certo');
  const mineRev = (pubRev.data.reviews || []).find((r) => r.id === rvPost.data.reviewId);
  ok(mineRev && mineRev.source === 'cliente' && (pubRev.data.testimonials || []).some((r) => r.id === testimonial.data.review.id) && !(pubRev.data.reviews || []).some((r) => r.id === testimonial.data.review.id), 'P0-5: a página separa avaliações de clientes e depoimentos do dono');
  ok(pubRev.data.rating.count >= 1 && pubRev.data.rating.avg != null, `P0-5: a nota da página conta só avaliações de clientes (${pubRev.data.rating.count})`);
  ok((await owner.req('DELETE', '/api/app/reviews/' + testimonial.data.review.id)).status === 200, 'limpar o depoimento do teste');
  const revW1 = { data: { review: { id: rvPost.data.reviewId } } };
  ok((await owner.req('DELETE', '/api/app/reviews/' + revW1.data.review.id)).status === 200, 'limpar a avaliação do teste');
  // Lista de espera: entrar pelo site, ver no painel, cancelar libera a
  // vaga, oferecer e agendar a partir da lista.
  let wlDate = null, wlSlots = [];
  for (let i = 1; i <= 6 && !wlSlots.length; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (ds === w1Date) continue;
    const r = await anon.req('GET', `/api/public/ponto-certo/slots?date=${ds}&services=${pub.data.services[2].id}&staff=any`);
    if ((r.data.slots || []).length) { wlDate = ds; wlSlots = r.data.slots; }
  }
  ok(wlSlots.length > 0, `há horários livres para o teste da lista de espera (${wlSlots.length} em ${wlDate})`);
  ok((await anon.req('POST', '/api/public/ponto-certo/waitlist', { date: wlDate, serviceIds: [pub.data.services[2].id], staffId: 'any', name: 'Espera Teste', phone: '123' })).status === 400, 'lista de espera exige WhatsApp com DDD');
  ok((await anon.req('POST', '/api/public/ponto-certo/waitlist', { date: '2020-01-01', serviceIds: [pub.data.services[2].id], name: 'Espera Teste', phone: '(27) 99999-6666' })).status === 400, 'lista de espera recusa data no passado');
  const join = await anon.req('POST', '/api/public/ponto-certo/waitlist', { date: wlDate, serviceIds: [pub.data.services[2].id], staffId: 'any', name: 'Espera Teste', phone: '(27) 99999-6666' });
  ok(join.status === 200 && join.data.entry.position >= 1, 'entrar na lista de espera pelo site');
  const wlList = await owner.req('GET', '/api/app/waitlist');
  const entry = (wlList.data.waitlist || []).find((x) => x.id === join.data.entry.id);
  ok(entry && entry.status === 'aguardando' && entry.serviceName === 'Corte + Barba', 'entrada aparece no painel, aguardando');
  ok((await anaNew.req('GET', '/api/app/waitlist')).data.waitlist.length === 0, 'outra barbearia não vê a lista de espera');
  ok((await anaNew.req('POST', '/api/app/waitlist/' + entry.id + '/offer')).status === 404, 'outra barbearia não oferece a vaga');
  const wlAppt = await owner.req('POST', '/api/app/appointments', { clientId: bs.data.clients[2].id, staffId: wlSlots[0].staffId, date: wlDate, start: wlSlots[0].t, serviceIds: [pub.data.services[2].id] });
  ok(wlAppt.status === 200, 'agendamento no dia da lista de espera');
  const cancelWl = await owner.req('PATCH', '/api/app/appointments/' + wlAppt.data.appointment.id, { status: 'cancelado' });
  ok(cancelWl.status === 200 && (cancelWl.data.waitlist || []).some((x) => x.id === entry.id), 'cancelar devolve quem espera por essa vaga');
  // P1/M8: sem canal, oferecer não marca a vaga, o dono envia a mensagem
  // à mão e confirma; só aí a entrada vira 'oferecido'.
  const offer = await owner.req('POST', '/api/app/waitlist/' + entry.id + '/offer');
  ok(offer.status === 200 && offer.data.delivered === false && offer.data.entry.status === 'aguardando', 'sem canal, oferecer não marca a vaga (continua aguardando)');
  const offerManual = await owner.req('POST', '/api/app/waitlist/' + entry.id + '/offer', { manual: true });
  ok(offerManual.status === 200 && offerManual.data.delivered === 'manual' && offerManual.data.entry.status === 'oferecido', 'oferecer a vaga para quem espera (confirmação manual)');
  const bookWl = await owner.req('POST', '/api/app/appointments', { waitlistId: entry.id, staffId: wlSlots[0].staffId, date: wlDate, start: wlSlots[0].t, serviceIds: [pub.data.services[2].id] });
  ok(bookWl.status === 200 && bookWl.data.appointment.status === 'confirmado', 'agendar a partir da lista de espera (cliente vem da entrada)');
  const wlDone = await owner.req('GET', '/api/app/waitlist?status=agendado');
  ok((wlDone.data.waitlist || []).some((x) => x.id === entry.id), 'entrada da lista vira agendada');
  ok((await owner.req('POST', '/api/app/appointments', { waitlistId: entry.id, staffId: wlSlots[0].staffId, date: wlDate, start: wlSlots[0].t + 60, serviceIds: [pub.data.services[2].id] })).status === 400, 'entrada já atendida não agenda de novo');
  // Relatórios de no-show: taxa coerente com os próprios números.
  const rep = await owner.req('GET', '/api/app/reports/noshow');
  ok(rep.status === 200 && typeof rep.data.taxaFalta === 'number' && rep.data.byStaff.length === 3 && rep.data.byService.length > 0 && Array.isArray(rep.data.quemMaisFalta), 'relatório de no-show com cortes por profissional e serviço');
  const denom = rep.data.concluidos + rep.data.faltas;
  ok(denom === 0 || Math.abs(rep.data.taxaFalta - (rep.data.faltas / denom) * 100) < 0.15, `taxa de falta coerente (${rep.data.taxaFalta}% = ${rep.data.faltas}/${denom})`);
  ok(rep.data.retornaram >= 0 && rep.data.ativos >= 0 && rep.data.sumidos.count >= 0, 'relatório traz retornaram, ativos e sumidos');
  ok((await owner.req('GET', '/api/app/reports/noshow?from=2027-01-10&to=2027-01-01')).status === 400, 'relatório com período invertido é recusado');

  // Erro da API traz requestId para achar no log.
  const badLogin = await anon.req('POST', '/api/auth/login', { email: 'x@teste.com', password: 'errada' });
  ok(badLogin.status === 401 && typeof badLogin.data.requestId === 'string' && badLogin.data.requestId.length > 10, 'erro da API traz requestId');
  ok((await fetch(`http://localhost:${PORT}/health`)).status === 200, '/health responde ok com o banco no ar');

  console.log('\nP0 (v1.2.6): lista de espera, sessões e migração de centavos');
  // H4, excluir serviço/profissional com entrada na lista de espera
  // desvincula a entrada, em vez de dar 500 (FK).
  const svcWl = await owner.req('POST', '/api/app/services', { name: 'Serviço Lista', dur: 30, price: 30, desc: '' });
  ok(svcWl.status === 200, 'criar serviço para o teste da lista');
  const wlSvc = await owner.req('POST', '/api/app/waitlist', { date: wlDate, serviceId: svcWl.data.service.id, name: 'Espera Serviço', phone: '(27) 99999-5555' });
  ok(wlSvc.status === 200 && wlSvc.data.entry.id, 'entrada na lista para o serviço');
  ok((await owner.req('DELETE', '/api/app/services/' + svcWl.data.service.id)).status === 200, 'excluir serviço com entrada na lista (antes: 500)');
  const wlAfterSvc = await owner.req('GET', '/api/app/waitlist?status=todos');
  const keptSvc = (wlAfterSvc.data.waitlist || []).find((x) => x.id === wlSvc.data.entry.id);
  ok(keptSvc && keptSvc.serviceId === null && keptSvc.serviceName === null, 'entrada sobrevive sem o serviço');
  const stfWl = await owner.req('POST', '/api/app/staff', { name: 'Prof Lista', role: '', commission: 0, active: false });
  ok(stfWl.status === 200, 'criar profissional para o teste da lista');
  const wlStf = await owner.req('POST', '/api/app/waitlist', { date: wlDate, staffId: stfWl.data.staff.id, name: 'Espera Prof', phone: '(27) 99999-4444' });
  ok(wlStf.status === 200, 'entrada na lista para o profissional');
  ok((await owner.req('DELETE', '/api/app/staff/' + stfWl.data.staff.id)).status === 200, 'excluir profissional com entrada na lista (antes: 500)');
  const wlAfterStf = await owner.req('GET', '/api/app/waitlist?status=todos');
  const keptStf = (wlAfterStf.data.waitlist || []).find((x) => x.id === wlStf.data.entry.id);
  ok(keptStf && keptStf.staffId === null && keptStf.staffName === null, 'entrada sobrevive sem o profissional');
  // H6, logout invalida a sessão no servidor. Usa o próprio `owner` (não
  // há mais uso dele depois daqui) para não gastar o limite de login (10/15 min).
  ok((await owner.req('POST', '/api/auth/logout')).status === 200, 'logout');
  ok((await owner.req('GET', '/api/app/bootstrap')).status === 401, 'sessão encerrada não vale mais (antes: valia 30 dias)');
  // Duas sessões do mesmo dono: trocar a senha derruba a outra (rotação) e
  // "sair de todos" derruba as duas.
  const s1 = new Client(), s2 = new Client();
  ok((await s1.req('POST', '/api/auth/login', { email: 'dono@barbearia.com.br', password: 'demo1234' })).status === 200, 'login da 1ª sessão');
  ok((await s2.req('POST', '/api/auth/login', { email: 'dono@barbearia.com.br', password: 'demo1234' })).status === 200, 'login da 2ª sessão');
  ok((await s1.req('GET', '/api/app/bootstrap')).status === 200 && (await s2.req('GET', '/api/app/bootstrap')).status === 200, 'duas sessões simultâneas valem');
  ok((await s1.req('PUT', '/api/auth/password', { current: 'demo1234', next: 'demo1234nova' })).status === 200, 'trocar senha da demo');
  ok((await s1.req('GET', '/api/app/bootstrap')).status === 200, 'sessão atual continua após trocar a senha');
  ok((await s2.req('GET', '/api/app/bootstrap')).status === 401, 'outra sessão morre ao trocar a senha');
  // Não há volta para a senha da demo ('demo1234' tem 8 caracteres e a API
  // exige no mínimo 10 para senha nova), não faz falta: o banco do teste é
  // temporário e é descartado no fim.
  ok((await s1.req('POST', '/api/auth/logout-all')).status === 200, 'sair de todos os dispositivos');
  ok((await s1.req('GET', '/api/app/bootstrap')).status === 401, 'sessão morre no sair de todos');
  // M5, senha provisória bloqueia o painel até a troca.
  const tmp = await admin.req('POST', '/api/admin/accounts', { name: 'Provisória Teste', email: 'provisoria@teste.com', planId: ab.data.plans[0].id });
  ok(tmp.status === 200 && tmp.data.tempPassword, 'admin cria conta com provisória');
  const pv = new Client();
  const pvLogin = await pv.req('POST', '/api/auth/login', { email: 'provisoria@teste.com', password: tmp.data.tempPassword });
  ok(pvLogin.status === 200 && pvLogin.data.mustChangePassword === true, 'login com provisória avisa a troca');
  ok((await pv.req('GET', '/api/app/bootstrap')).status === 403, 'painel bloqueado com senha provisória (antes: liberado)');
  ok((await pv.req('PUT', '/api/auth/password', { current: tmp.data.tempPassword, next: 'ProvisoriaNova2026' })).status === 200, 'trocar a provisória');
  // v1.3.0/P0-6: conta criada pelo admin ainda não aceitou os termos; o
  // painel responde 403 com code 'terms' até o aceite.
  const pvTerms = await pv.req('GET', '/api/app/bootstrap');
  ok(pvTerms.status === 403 && pvTerms.data.code === 'terms', 'P0-6: após a troca, o painel pede o aceite dos termos (403 terms)');
  ok((await pv.req('POST', '/api/auth/accept-terms', { accept: false })).status === 400, 'P0-6: aceite sem marcar a caixa é recusado');
  ok((await pv.req('POST', '/api/auth/accept-terms', { accept: true })).status === 200, 'P0-6: aceitar os termos');
  ok((await pv.req('GET', '/api/app/bootstrap')).status === 200, 'painel libera após a troca e o aceite');
  ok((await admin.req('DELETE', '/api/admin/accounts/' + tmp.data.account.id)).status === 200, 'limpar a conta provisória');
  // H8, migração de centavos: banco antigo (valores em reais, sem flag)
  // migra ×100 e marca a flag; segundo boot não multiplica de novo.
  const OLD_SCHEMA = `
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE plans (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL, units INTEGER NOT NULL DEFAULT 1, features TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, highlight INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE tenants (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, niche TEXT NOT NULL DEFAULT 'barbearia', plan_id INTEGER REFERENCES plans(id), status TEXT NOT NULL DEFAULT 'trial', created_at TEXT NOT NULL, paid_since TEXT, cancelled_at TEXT, last_access TEXT, tagline TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL, link_copied INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE users (id INTEGER PRIMARY KEY, tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','admin')), created_at TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE services (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL, dur INTEGER NOT NULL, price REAL NOT NULL, descr TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE staff (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', commission REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE clients (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', phone_digits TEXT NOT NULL DEFAULT '', since TEXT NOT NULL);
    CREATE TABLE appointments (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, date TEXT NOT NULL, start INTEGER NOT NULL, dur INTEGER NOT NULL, staff_id INTEGER NOT NULL REFERENCES staff(id), client_id INTEGER NOT NULL REFERENCES clients(id), service_ids TEXT NOT NULL, price REAL NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'painel', created_at TEXT NOT NULL, status_at TEXT, overbook INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE blocks (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, date TEXT NOT NULL, staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE, from_min INTEGER NOT NULL, to_min INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '');
    CREATE TABLE expenses (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, date TEXT NOT NULL, descr TEXT NOT NULL, amount REAL NOT NULL, cat TEXT NOT NULL DEFAULT 'Outros', fixed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE reviews (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name TEXT NOT NULL, date TEXT NOT NULL, stars INTEGER NOT NULL, text TEXT NOT NULL);
    CREATE TABLE reminder_sends (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE, kind TEXT NOT NULL, scheduled_for TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'agendado', sent_at TEXT, error TEXT, created_at TEXT NOT NULL, UNIQUE (tenant_id, appointment_id, kind));
    CREATE TABLE review_requests (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE, client_id INTEGER NOT NULL REFERENCES clients(id), status TEXT NOT NULL DEFAULT 'pendente', link TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, sent_at TEXT, review_id INTEGER REFERENCES reviews(id), UNIQUE (tenant_id, appointment_id));`;
  const migFile = path.join(dir, 'mig-old.db');
  {
    const m = new DatabaseSync(migFile);
    m.exec(OLD_SCHEMA);
    m.prepare("INSERT INTO plans (id, name, price, units) VALUES (1, 'Essencial', 49.9, 1)").run();
    m.prepare("INSERT INTO tenants (id, slug, name, created_at, hours) VALUES (1, 'teste', 'Teste', '2026-01-01T00:00:00.000Z', '{}')").run();
    m.prepare("INSERT INTO services (id, tenant_id, name, dur, price) VALUES (1, 1, 'Corte', 30, 45.0)").run();
    m.prepare("INSERT INTO expenses (id, tenant_id, date, descr, amount) VALUES (1, 1, '2026-12-01', 'Luz', 210.5)").run();
    m.prepare("INSERT INTO staff (id, tenant_id, name) VALUES (1, 1, 'Barbeiro')").run();
    m.prepare("INSERT INTO clients (id, tenant_id, name, since) VALUES (1, 1, 'Cliente Antigo', '2026-01-01')").run();
    m.prepare("INSERT INTO appointments (id, tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, created_at) VALUES (1, 1, '2026-12-01', 540, 30, 1, 1, '[1]', 45.0, 'concluido', '2026-12-01T00:00:00.000Z')").run();
    m.prepare("INSERT INTO appointments (id, tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, created_at) VALUES (2, 1, '2026-12-02', 540, 30, 1, 1, '[1]', 45.0, 'concluido', '2026-12-02T00:00:00.000Z')").run();
    m.prepare("INSERT INTO review_requests (id, tenant_id, appointment_id, client_id, status, link, created_at) VALUES (1, 1, 1, 1, 'pendente', '', '2026-12-01T00:00:00.000Z')").run();
    m.prepare("INSERT INTO reminder_sends (id, tenant_id, appointment_id, kind, scheduled_for, status, created_at) VALUES (1, 1, 1, 'confirmacao', '2026-12-01T09:00', 'agendado', '2026-12-01T00:00:00.000Z')").run();
    m.close();
  }
  const migDb = await openDb({ file: migFile });
  ok((await migDb.get('SELECT price FROM plans WHERE id = 1')).price === 4990, 'migração multiplica o plano (49,9 → 4990)');
  ok((await migDb.get('SELECT price FROM services WHERE id = 1')).price === 4500, 'migração multiplica o serviço (45 → 4500)');
  ok((await migDb.get('SELECT amount FROM expenses WHERE id = 1')).amount === 21050, 'migração multiplica a despesa (210,5 → 21050)');
  ok((await migDb.get("SELECT value FROM settings WHERE key = 'money_cents'")).value === '"1"', 'flag money_cents marcada após migrar');
  // P1/M12 + H9, migração das tabelas da onda 1: o pedido antigo é
  // preservado e a tabela reconstruída aceita 'falhou'; reminder_sends
  // ganha a coluna claimed_at do claim atômico.
  ok((await migDb.get('SELECT status FROM review_requests WHERE id = 1')).status === 'pendente', 'migração preserva o pedido de avaliação antigo');
  await migDb.run("INSERT INTO review_requests (tenant_id, appointment_id, client_id, status, link, created_at) VALUES (1, 2, 1, 'falhou', '', '2026-12-02T00:00:00.000Z')");
  ok((await migDb.get("SELECT COUNT(*) n FROM review_requests WHERE status = 'falhou'")).n === 1, 'pedido de avaliação agora aceita o estado falhou');
  const rrCols = await migDb.all('PRAGMA table_info(review_requests)');
  ok(rrCols.some((c) => c.name === 'prev_status') && rrCols.some((c) => c.name === 'attempts') && rrCols.some((c) => c.name === 'next_try_at'), 'review_requests ganhou prev_status, attempts e next_try_at');
  const rsCols = await migDb.all('PRAGMA table_info(reminder_sends)');
  ok(rsCols.some((c) => c.name === 'claimed_at'), 'reminder_sends ganhou a coluna claimed_at (claim atômico)');
  // P2/M17, dinheiro REAL → INTEGER no rebuild, sem perder valores nem
  // apagar os filhos (o rebuild troca a tabela; a cascata não pode levar
  // os lembretes e os pedidos junto).
  const moneyCols = await migDb.all("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('plans','services','appointments','expenses')");
  ok(moneyCols.length === 4 && moneyCols.every((r) => /price INTEGER NOT NULL/.test(r.sql) || /amount INTEGER NOT NULL/.test(r.sql)), 'colunas de dinheiro viraram INTEGER no banco antigo');
  ok((await migDb.get('SELECT price FROM appointments WHERE id = 1')).price === 4500, 'preço do agendamento preservado no rebuild (4500)');
  ok((await migDb.get('SELECT COUNT(*) n FROM reminder_sends')).n === 1, 'rebuild não apaga os lembretes (filhos preservados)');
  ok((await migDb.get('SELECT COUNT(*) n FROM review_requests')).n === 2, 'rebuild não apaga os pedidos de avaliação (filhos preservados)');
  ok((await migDb.get("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'index' AND name = 'appts_day'")).n === 1, 'índice do dia recriado após o rebuild');
  ok(/commission REAL/.test((await migDb.get("SELECT sql FROM sqlite_master WHERE name = 'staff'")).sql), 'comissão continua REAL (percentual) no banco antigo');
  migDb.close();
  const migDb2 = await openDb({ file: migFile });
  ok((await migDb2.get('SELECT price FROM plans WHERE id = 1')).price === 4990, 'segundo boot não multiplica o plano de novo (idempotente)');
  ok((await migDb2.get('SELECT price FROM services WHERE id = 1')).price === 4500, 'segundo boot não multiplica o serviço de novo');
  ok((await migDb2.get('SELECT COUNT(*) n FROM reminder_sends')).n === 1, 'segundo boot não apaga os lembretes');
  ok((await migDb2.get("SELECT sql FROM sqlite_master WHERE name = 'services'")).sql.includes('price INTEGER'), 'segundo boot mantém o tipo INTEGER');
  migDb2.close();
  // Atomicidade: se a migração falha no meio (coluna price sumiu de
  // services), nada do que já migrou fica multiplicado e a flag não é marcada.
  const badFile = path.join(dir, 'mig-bad.db');
  {
    const m = new DatabaseSync(badFile);
    m.exec(OLD_SCHEMA.replace('price REAL NOT NULL, descr', 'descr'));
    m.prepare("INSERT INTO plans (id, name, price, units) VALUES (1, 'Essencial', 49.9, 1)").run();
    m.close();
  }
  let migThrew = false;
  try { const b = await openDb({ file: badFile }); b.close(); } catch { migThrew = true; }
  ok(migThrew, 'migração com erro no meio falha o boot (não abre corrompido)');
  {
    const chk = new DatabaseSync(badFile);
    chk.exec('PRAGMA busy_timeout = 5000');
    ok(chk.prepare('SELECT price FROM plans WHERE id = 1').get().price === 49.9, 'falha no meio não multiplica o que já tinha migrado (atômico)');
    ok(chk.prepare("SELECT value FROM settings WHERE key = 'money_cents'").get() === undefined, 'flag não é marcada quando a migração falha');
    chk.close();
  }
  console.log('\nP1 (v1.2.7): rate limit, claim atômico, onda 1 (estados e cobertura)');
  // O limite de login por IP já está quase cheio pelas seções anteriores
  // (10/15 min), limpa só os baldes por IP para testar os P1 isolados.
  // (Os baldes por conta, 'login-email:*', ficam, são o objeto do teste.)
  const clearIpLimits = () => {
    const d = new DatabaseSync(path.join(dir, VERCEL ? 'turso.db' : 'test.db'));
    d.exec('PRAGMA busy_timeout = 5000');
    d.prepare("DELETE FROM rate_limits WHERE key LIKE 'login:%' AND key NOT LIKE 'login-email:%'").run();
    d.close();
  };
  clearIpLimits();
  const p1 = new Client();
  ok((await p1.req('POST', '/api/auth/login', { email: 'dono@barbearia.com.br', password: 'demo1234nova' })).status === 200, 'login do dono com a senha trocada no P0');
  // M15, tempo igual para e-mail inexistente: a verificação de senha roda
  // contra um hash falso, então o tempo é o mesmo de uma senha errada para
  // um e-mail que existe (antes, inexistente respondia bem mais rápido).
  const timeLogin = async (email, password) => { const t0 = Date.now(); const r = await anon.req('POST', '/api/auth/login', { email, password }); return { ms: Date.now() - t0, status: r.status }; };
  const tNoUser = await timeLogin('nao-existe@teste.com', 'qualquer12345');
  const tWrong = await timeLogin('dono@barbearia.com.br', 'errada12345');
  ok(tNoUser.status === 401 && tWrong.status === 401, 'login com e-mail inexistente e com senha errada dão 401');
  // v1.3.0: o limite era 40 ms, mas em máquina rápida o scrypt leva ~30 ms.
  // O que importa é a verificação rodar nos dois casos (sem ela, ~1–5 ms).
  ok(tNoUser.ms >= 15 && tWrong.ms >= 15, `verificação de senha leva tempo nos dois casos (${tNoUser.ms}ms inexistente, ${tWrong.ms}ms senha errada)`);
  ok(tNoUser.ms >= tWrong.ms * 0.3, `e-mail inexistente não responde bem mais rápido (${tNoUser.ms}ms vs ${tWrong.ms}ms)`);
  // M15, limite por conta: 10 tentativas com o mesmo e-mail, e a 11ª é
  // barrada mesmo com o balde por IP limpo (prova que o limite é por conta).
  clearIpLimits();
  for (let i = 0; i < 10; i++) {
    const r = await anon.req('POST', '/api/auth/login', { email: 'limite-conta@teste.com', password: 'errada12345' });
    if (r.status !== 401) ok(false, `tentativa ${i + 1} para a conta deveria ser 401, veio ${r.status}`);
  }
  clearIpLimits(); // balde por IP zerado; só o balde da conta continua cheio
  const acc11 = await anon.req('POST', '/api/auth/login', { email: 'limite-conta@teste.com', password: 'errada12345' });
  ok(acc11.status === 429, '11ª tentativa para a mesma conta é barrada (429) mesmo com o IP limpo');
  const accOther = await anon.req('POST', '/api/auth/login', { email: 'outra-conta@teste.com', password: 'errada12345' });
  ok(accOther.status === 401, 'outra conta no mesmo IP continua podendo tentar (o limite é por conta)');
  // H7, X-Forwarded-For: só o ÚLTIMO valor vale. (Só na Vercel: no modo
  // local o cabeçalho é ignorado e vale o IP da conexão.)
  if (VERCEL) {
    clearIpLimits();
    for (let i = 0; i < 10; i++) {
      const r = await anon.req('POST', '/api/auth/login', { email: `xff${i}@teste.com`, password: 'errada12345' }, { 'x-forwarded-for': '1.1.1.1, 9.9.9.9' });
      if (r.status !== 401) ok(false, `tentativa XFF ${i + 1} deveria ser 401, veio ${r.status}`);
    }
    const xff11 = await anon.req('POST', '/api/auth/login', { email: 'xff10@teste.com', password: 'errada12345' }, { 'x-forwarded-for': '2.2.2.2, 9.9.9.9' });
    ok(xff11.status === 429, 'mesmo último salto (9.9.9.9) com primeiro diferente continua no mesmo balde (429)');
    const xffOther = await anon.req('POST', '/api/auth/login', { email: 'xff11@teste.com', password: 'errada12345' }, { 'x-forwarded-for': '9.9.9.9, 3.3.3.3' });
    ok(xffOther.status === 401, 'último salto diferente (3.3.3.3) é outro balde (401)');
  } else console.log('  (X-Forwarded-For só é testado no modo --vercel)');
  // M9, walk-in gera pedido de avaliação.
  if (walk) {
    const reqsW = await p1.req('GET', '/api/app/review-requests');
    const walkReq = (reqsW.data.requests || []).find((x) => x.appointmentId === walk.data.appointment.id);
    ok(walkReq && ['pendente', 'sem_canal'].includes(walkReq.status), 'walk-in gerou pedido de avaliação (antes: ficava fora da régua)');
  } else console.log('  (walk-in não criado, falso positivo conhecido após o fechamento; M9 não verificado aqui)');
  // M8, oferta da lista de espera: sem entrega, não marca 'oferecido'.
  const offerEntry = await p1.req('POST', '/api/app/waitlist', { date: wlDate, name: 'Oferta Teste', phone: '(27) 99999-3333' });
  ok(offerEntry.status === 200 && offerEntry.data.entry.id, 'entrada na lista para o teste da oferta');
  const offerNoChannel = await p1.req('POST', '/api/app/waitlist/' + offerEntry.data.entry.id + '/offer');
  ok(offerNoChannel.status === 200 && offerNoChannel.data.delivered === false && offerNoChannel.data.entry.status === 'aguardando', 'sem canal, a oferta não é marcada (continua aguardando)');
  const offerManualP1 = await p1.req('POST', '/api/app/waitlist/' + offerEntry.data.entry.id + '/offer', { manual: true });
  ok(offerManualP1.status === 200 && offerManualP1.data.delivered === 'manual' && offerManualP1.data.entry.status === 'oferecido', 'confirmação manual marca a oferta');
  // M8, expiração em 24h: oferta com 25h volta para aguardando ao abrir a
  // lista; com 23h continua oferecida.
  const setOfferedAt = (hoursAgo) => {
    const d = new DatabaseSync(path.join(dir, VERCEL ? 'turso.db' : 'test.db'));
    d.exec('PRAGMA busy_timeout = 5000');
    d.prepare('UPDATE waitlist SET offered_at = ? WHERE id = ?').run(new Date(Date.now() - hoursAgo * 3600e3).toISOString(), offerEntry.data.entry.id);
    d.close();
  };
  setOfferedAt(25);
  const wlAfterExp = await p1.req('GET', '/api/app/waitlist?status=todos');
  const expEntry = (wlAfterExp.data.waitlist || []).find((x) => x.id === offerEntry.data.entry.id);
  ok(expEntry && expEntry.status === 'aguardando' && expEntry.offeredAt === null, 'oferta com 25h expira e volta para aguardando');
  const offerAgain = await p1.req('POST', '/api/app/waitlist/' + offerEntry.data.entry.id + '/offer', { manual: true });
  ok(offerAgain.status === 200 && offerAgain.data.entry.status === 'oferecido', 'oferta expirada pode ser oferecida de novo');
  setOfferedAt(23);
  const wlAfter23 = await p1.req('GET', '/api/app/waitlist?status=oferecido');
  ok((wlAfter23.data.waitlist || []).some((x) => x.id === offerEntry.data.entry.id), 'oferta com 23h ainda vale (expira só com 24h)');
  // M12, reenvio do pedido sem canal: volta para pendente, com as
  // tentativas zeradas; pendente não pode ser reenviado de novo.
  const reqsAll = await p1.req('GET', '/api/app/review-requests');
  const noChannelReq = (reqsAll.data.requests || []).find((x) => x.status === 'sem_canal');
  if (noChannelReq) {
    const rs = await p1.req('POST', '/api/app/review-requests/' + noChannelReq.id + '/resend');
    ok(rs.status === 200 && rs.data.request.status === 'pendente' && rs.data.request.attempts === 0, 'reenviar pedido sem canal volta para pendente com tentativas zeradas');
    ok((await p1.req('POST', '/api/app/review-requests/' + noChannelReq.id + '/resend')).status === 404, 'pedido pendente não pode ser reenviado de novo');
  } else console.log('  (nenhum pedido sem_canal para testar o reenvio)');
  // M11, excluir a avaliação volta o pedido para o status anterior.
  // O pedido do w1 já passou por isso na seção da onda 1 (foi respondido e
  // a avaliação foi excluída): confere que não foi para 'enviado'.
  const reqsPre = await p1.req('GET', '/api/app/review-requests');
  const w1Req = (reqsPre.data.requests || []).find((x) => x.appointmentId === w1.data.appointment.id);
  ok(w1Req && w1Req.status !== 'enviado', 'pedido voltou para o status anterior após excluir a avaliação (antes: ia para enviado)');
  if (w1Req && w1Req.status === 'sem_canal') {
    ok((await p1.req('POST', '/api/app/review-requests/' + w1Req.id + '/resend')).data.request.status === 'pendente', 'reenvio normaliza o pedido para pendente');
  }
  // v1.3.0/P0-5: o cliente avalia de novo pelo mesmo link depois que a
  // avaliação foi excluída; excluir de novo volta o pedido ao status anterior.
  const revAgain = await anon.req('POST', '/api/public/review/' + revTok, { stars: 4, text: 'Voltei e gostei de novo.', name: 'Onda U.' });
  ok(revAgain.status === 200, 'o cliente avalia de novo pelo link depois da exclusão');
  const reqsResp = await p1.req('GET', '/api/app/review-requests');
  ok((reqsResp.data.requests || []).find((x) => x.appointmentId === w1.data.appointment.id)?.status === 'respondido', 'pedido vira respondido de novo');
  ok((await p1.req('DELETE', '/api/app/reviews/' + revAgain.data.reviewId)).status === 200, 'excluir a avaliação de novo');
  const reqsBack = await p1.req('GET', '/api/app/review-requests');
  ok((reqsBack.data.requests || []).find((x) => x.appointmentId === w1.data.appointment.id)?.status === 'pendente', 'pedido volta para pendente na segunda exclusão (prev_status)');


  console.log('\nP2 (v1.2.8): senha, validação do painel, dados e infra');
  // Acesso direto ao banco do teste (mesmo padrão do clearIpLimits do P1).
  const openTestDb = () => { const d = new DatabaseSync(path.join(dir, VERCEL ? 'turso.db' : 'test.db')); d.exec('PRAGMA busy_timeout = 5000'); return d; };
  // M16, CSP sem unsafe-inline e Permissions-Policy no cabeçalho.
  const homeRes = await fetch(`http://localhost:${PORT}/`);
  const csp = homeRes.headers.get('content-security-policy') || '';
  ok(csp && !csp.includes("'unsafe-inline'") && csp.includes("style-src 'self'"), 'CSP sem unsafe-inline (style-src self)');
  ok((homeRes.headers.get('permissions-policy') || '').includes('camera=()'), 'Permissions-Policy presente (camera/microfone/geolocalização bloqueados)');
  // M23, cadastro exige 10 caracteres (antes: o formulário dizia 8).
  // O cadastro tem limite de 5/h por IP: limpa o bucket para o teste não
  // esbarrar nos cadastros das seções anteriores (mesmo IP, 127.0.0.1).
  { const d = openTestDb(); d.prepare("DELETE FROM rate_limits WHERE key LIKE 'signup:%'").run(); d.close(); }
  ok((await anon.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Senha Curta', ownerName: 'Curto', email: 'curto-p2@teste.com', password: '12345678' })).status === 400, 'cadastro com 8 caracteres é recusado');
  const verSignup = await anon.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Verifica P2', ownerName: 'Vera', email: 'verifica-p2@teste.com', password: 'SenhaVerifica2026' });
  ok(verSignup.status === 200, 'cadastro com 10+ caracteres passa');
  // M6, verificação de e-mail: o cadastro gera um token entregue no canal.
  const verDelivery = deliveries.find((d) => d.body && d.body.email === 'verifica-p2@teste.com' && d.body.kind === 'verify-email');
  ok(!!verDelivery && typeof verDelivery.body.token === 'string', 'cadastro gera token de verificação entregue no canal');
  const verToken = verDelivery?.body?.token || 'sem-token-1234567890';
  ok((await anon.req('POST', '/api/auth/verify-email', { email: 'verifica-p2@teste.com', token: 'token-errado-1234567890' })).status === 400, 'código errado é recusado');
  ok((await anon.req('POST', '/api/auth/verify-email', { email: 'verifica-p2@teste.com', token: verToken })).status === 200, 'código certo confirma o e-mail');
  ok((await anon.req('POST', '/api/auth/verify-email', { email: 'verifica-p2@teste.com', token: verToken })).status === 400, 'código usado não vale de novo');
  const verClient = new Client();
  ok((await verClient.req('POST', '/api/auth/login', { email: 'verifica-p2@teste.com', password: 'SenhaVerifica2026' })).data.emailVerified === true, 'login mostra e-mail confirmado');
  ok((await verClient.req('GET', '/api/app/bootstrap')).data.owner.emailVerified === true, 'bootstrap mostra e-mail confirmado');
  // M6, reenvio gera um segundo token para quem ainda não confirmou.
  await anon.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Reenvio P2', ownerName: 'Rê', email: 'reenvio-p2@teste.com', password: 'SenhaReenvio2026' });
  ok((await anon.req('POST', '/api/auth/resend-verification', { email: 'reenvio-p2@teste.com' })).status === 200, 'reenvio responde ok');
  ok(deliveries.filter((d) => d.body && d.body.email === 'reenvio-p2@teste.com' && d.body.kind === 'verify-email').length === 2, 'reenvio gera um segundo token de verificação');
  // M4, o token de reset chega assinado (a assinatura foi conferida no
  // catcher; aqui só confirma que a entrega do teste anterior foi válida).
  const resetDelivery = deliveries.find((d) => d.body && d.body.email === 'ana@teste.com' && d.body.kind === 'reset');
  ok(!!resetDelivery && resetDelivery.sigOk && resetDelivery.hasTs, 'token de reset entregue com assinatura HMAC válida');
  // M6, limite por e-mail no forgot: o bucket do IP é limpo no banco para
  // isolar o do e-mail; 5 pedidos passam, o 6º para o mesmo e-mail é 429.
  {
    const d = openTestDb();
    ok((d.prepare("SELECT COUNT(*) n FROM rate_limits WHERE key LIKE 'forgot-email:%'").get().n ?? 0) >= 1, 'limite por e-mail do forgot já existe no banco');
    d.prepare("DELETE FROM rate_limits WHERE key LIKE 'forgot:%'").run();
    d.close();
  }
  let forgot429 = false;
  for (let i = 0; i < 5; i++) { const r = await anon.req('POST', '/api/auth/forgot', { email: 'ana@teste.com' }); if (r.status === 429) forgot429 = true; }
  ok(forgot429, '6º pedido de reset para o mesmo e-mail em 1h é 429 (limite por e-mail, não só por IP)');
  // M13, o painel barra data passada e além de 60 dias, na criação e na
  // remarcação (antes, só o site público barrava).
  ok((await p1.req('POST', '/api/app/appointments', { name: 'Passado', phone: '(27) 99999-0001', staffId: bs.data.staff[0].id, serviceIds: [bs.data.services[0].id], date: '2020-01-01', start: 600 })).status === 400, 'painel: data passada é recusada');
  const d61 = new Date(); d61.setDate(d61.getDate() + 61);
  const ds61 = `${d61.getFullYear()}-${String(d61.getMonth() + 1).padStart(2, '0')}-${String(d61.getDate()).padStart(2, '0')}`;
  ok((await p1.req('POST', '/api/app/appointments', { name: 'Longe', phone: '(27) 99999-0002', staffId: bs.data.staff[0].id, serviceIds: [bs.data.services[0].id], date: ds61, start: 600 })).status === 400, 'painel: além de 60 dias é recusado');
  let m13Date = null, m13Slots = [];
  for (let i = 28; i <= 32 && !m13Slots.length; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = await anon.req('GET', `/api/public/ponto-certo/slots?date=${ds}&services=${bs.data.services[0].id}&staff=any`);
    if ((r.data.slots || []).length) { m13Date = ds; m13Slots = r.data.slots; }
  }
  const m13 = await p1.req('POST', '/api/app/appointments', { name: 'Dentro do Prazo', phone: '(27) 99999-0003', staffId: m13Slots[0].staffId, serviceIds: [bs.data.services[0].id], date: m13Date, start: m13Slots[0].t });
  ok(m13.status === 200 && m13.data.appointment.id, 'painel: data dentro de 60 dias passa');
  if (m13.data.appointment) {
    ok((await p1.req('PATCH', '/api/app/appointments/' + m13.data.appointment.id, { date: ds61, start: m13Slots[0].t })).status === 400, 'painel: remarcar para além de 60 dias é recusado');
    ok((await p1.req('PATCH', '/api/app/appointments/' + m13.data.appointment.id, { date: '2020-01-01', start: m13Slots[0].t })).status === 400, 'painel: remarcar para data passada é recusado');
  } else console.log('  (criação M13 falhou, remarcação não testada)');
  // M21, dedup da lista de espera: mesmo telefone, mesmo dia, uma entrada.
  const dupPub1 = await anon.req('POST', '/api/public/ponto-certo/waitlist', { date: wlDate, serviceIds: [pub.data.services[2].id], staffId: 'any', name: 'Dedup Teste', phone: '(27) 99999-7777' });
  const dupPub2 = await anon.req('POST', '/api/public/ponto-certo/waitlist', { date: wlDate, serviceIds: [pub.data.services[2].id], staffId: 'any', name: 'Dedup Teste', phone: '(27) 99999-7777' });
  ok(dupPub1.status === 200 && dupPub2.status === 200 && dupPub2.data.entry.id === dupPub1.data.entry.id && dupPub2.data.duplicate === true && dupPub2.data.position === dupPub1.data.position, 'site: o mesmo telefone não entra 2× no mesmo dia (devolve a posição existente)');
  const dupPan1 = await p1.req('POST', '/api/app/waitlist', { date: wlDate, name: 'Dedup Painel', phone: '(27) 99999-8888' });
  const dupPan2 = await p1.req('POST', '/api/app/waitlist', { date: wlDate, name: 'Dedup Painel', phone: '(27) 99999-8888' });
  ok(dupPan1.status === 200 && dupPan2.status === 200 && dupPan2.data.entry.id === dupPan1.data.entry.id && dupPan2.data.duplicate === true, 'painel: o mesmo telefone não entra 2× no mesmo dia');
  {
    const d = openTestDb();
    ok(d.prepare("SELECT COUNT(*) n FROM waitlist WHERE date = ? AND phone_digits = '27999997777'").get(wlDate).n === 1, 'banco tem 1 linha só para o telefone duplicado no site');
    d.close();
  }
  // Paginação (P2): log de lembretes, lista de espera e pedidos de avaliação.
  const wlP1 = await p1.req('GET', '/api/app/waitlist?status=todos&limit=2&page=1');
  ok(wlP1.status === 200 && (wlP1.data.waitlist || []).length <= 2 && wlP1.data.total >= 2 && wlP1.data.pages >= 1 && wlP1.data.page === 1, 'lista de espera pagina (page/limit/total/pages)');
  const wlP2 = await p1.req('GET', '/api/app/waitlist?status=todos&limit=2&page=2');
  ok(wlP2.status === 200 && (wlP2.data.waitlist || [])[0]?.id !== (wlP1.data.waitlist || [])[0]?.id, 'página 2 da lista traz outras entradas');
  const logP1 = await p1.req('GET', '/api/app/reminders/log?limit=1');
  ok(logP1.status === 200 && (logP1.data.log || []).length === 1 && logP1.data.total >= 1 && logP1.data.pages >= 1, 'log de lembretes pagina (limit=1 traz 1 linha e o total)');
  const reqP1 = await p1.req('GET', '/api/app/review-requests?limit=1');
  ok(reqP1.status === 200 && (reqP1.data.requests || []).length === 1 && reqP1.data.total >= 1, 'pedidos de avaliação paginam');
  // M17, colunas de dinheiro INTEGER no banco (staff.commission continua REAL).
  {
    const d = openTestDb();
    const money = d.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('plans','services','appointments','expenses')").all();
    ok(money.length === 4 && money.every((r) => /price INTEGER NOT NULL/.test(r.sql) || /amount INTEGER NOT NULL/.test(r.sql)), 'colunas de dinheiro são INTEGER no banco');
    ok(/commission REAL/.test(d.prepare("SELECT sql FROM sqlite_master WHERE name = 'staff'").get().sql), 'comissão continua REAL (percentual)');
    d.close();
  }
  // M14, rate limit em slots, troca de senha e reenvio de lembrete.
  let slots429 = 0, slotsFirst = null;
  for (let i = 0; i < 125; i++) {
    const r = await anon.req('GET', `/api/public/ponto-certo/slots?date=${w1Date}&services=${pub.data.services[2].id}&staff=any`);
    if (i === 0) slotsFirst = r.status;
    if (r.status === 429) slots429++;
  }
  ok(slotsFirst === 200 && slots429 >= 1, 'slots: depois de 120/min, volta 429');
  let pass429 = 0, passFirst = null;
  for (let i = 0; i < 11; i++) {
    const r = await p1.req('PUT', '/api/auth/password', { current: 'errada12345', new: 'NovaSenha12345' });
    if (i === 0) passFirst = r.status;
    if (r.status === 429) pass429++;
  }
  ok(passFirst === 400 && pass429 >= 1, 'troca de senha: 11 tentativas com senha errada travam em 429');
  {
    const d = openTestDb();
    const tenantId = d.prepare("SELECT tenant_id FROM users WHERE email = 'dono@barbearia.com.br'").get().tenant_id;
    const apptIds = d.prepare("SELECT id FROM appointments WHERE tenant_id = ? AND NOT EXISTS (SELECT 1 FROM reminder_sends WHERE reminder_sends.appointment_id = appointments.id AND kind = 'confirmacao') ORDER BY id LIMIT 31").all(tenantId).map((r) => r.id);
    const now = new Date().toISOString();
    const ins = d.prepare("INSERT INTO reminder_sends (tenant_id, appointment_id, kind, scheduled_for, status, created_at) VALUES (?, ?, 'confirmacao', ?, 'sem_canal', ?)");
    const sendIds = apptIds.map((aid) => Number(ins.run(tenantId, aid, now, now).lastInsertRowid));
    d.close();
    let resend429 = 0, resendFirst = null;
    for (let i = 0; i < sendIds.length; i++) {
      const r = await p1.req('POST', '/api/app/reminders/' + sendIds[i] + '/resend');
      if (i === 0) resendFirst = r.status;
      if (r.status === 429) resend429++;
    }
    ok(sendIds.length === 31 && resendFirst === 200 && resend429 >= 1, 'reenvio de lembrete: 31 envios distintos, o 31º é 429 (30/h por barbearia)');
  }
  // Design top 3 (v1.2.9): D1 (barras), D2/D3/D9 (contrastes e tokens) e
  // D5/D4 (confirmações e estados de erro), conferidos no JS/CSS servido.
  console.log('\nDesign top 3 (v1.2.9)');
  {
    const js = await (await fetch(`http://localhost:${PORT}/assets/app.js`)).text();
    const css = await (await fetch(`http://localhost:${PORT}/assets/app.css`)).text();
    ok(js.includes('class="${w5(') && !js.includes('w${w5('), 'D1: barras usam a classe completa (sem "ww25")');
    ok(!css.includes(':root[data-theme="dark"] {'), 'D9: sem bloco duplicado de tokens escuros');
    ok(!/#d97706[;!]/.test(css) && css.includes('--ok-solid'), 'D2/D9: sem cor hardcoded, com --ok-solid');
    ok(!js.includes("'Confirmar?'") && js.includes('Excluir cliente') && js.includes('apagados (LGPD)'), 'D5: confirmações nomeiam ação e consequência');
    ok(js.includes('errBox') && js.includes('Tentar de novo') && js.includes('rem-retry'), 'D4: estado de erro com retry no JS servido');
  }

  // ---------- v1.3.0: correções P0 da análise de 06/12/2026 ----------
  console.log('\nP0 (v1.3.0): lembretes, cadastro, planos, avaliações e LGPD');
  {
    const ad = new Client();
    { const d = openTestDb(); d.prepare("DELETE FROM rate_limits").run(); d.close(); }
    ok((await ad.req('POST', '/api/auth/login', { email: 'admin@teste.com', password: 'admin12345' })).status === 200, 'login do admin para a seção P0');
    // P0-1: rota de cron da Vercel só com o segredo certo.
    ok((await fetch(`http://localhost:${PORT}/api/cron/tick`)).status === 404, 'P0-1: /api/cron/tick sem segredo não existe (404)');
    ok((await fetch(`http://localhost:${PORT}/api/cron/tick`, { headers: { authorization: 'Bearer errado' } })).status === 404, 'P0-1: segredo errado dá 404');
    const cron = await fetch(`http://localhost:${PORT}/api/cron/tick`, { headers: { authorization: 'Bearer cron-teste' } });
    const cronBody = await cron.json().catch(() => ({}));
    ok(cron.status === 200 && cronBody.skipped === false && cronBody.reminders, 'P0-1: com o segredo certo, o tick processa as tarefas');
    // P0-4: planos sem promessas que o sistema não entrega.
    const plat = await anon.req('GET', '/api/platform');
    const feats = (plat.data.plans || []).flatMap((p) => p.features).join(' | ');
    ok(!/dom[ií]nio pr[oó]prio/i.test(feats) && !/unidades?/i.test(feats) && !/lembretes no whatsapp/i.test(feats), 'P0-4: planos sem "Domínio próprio", "unidades" e "Lembretes no WhatsApp"');
    ok(/Até 5 profissionais/.test(feats), 'P0-4: o limite do plano aparece como profissionais');
    // P0-6: textos legais, aceite no cadastro, exportação, auditoria e carência.
    for (const pth of ['/termos', '/privacidade']) ok((await fetch(`http://localhost:${PORT}${pth}`)).status === 200, `P0-6: GET ${pth} → 200`);
    ok(plat.data.legal && plat.data.legal.termsVersion, 'P0-6: /api/platform informa a versão dos termos');
    { const d = openTestDb(); d.prepare("DELETE FROM rate_limits WHERE key LIKE 'signup:%'").run(); d.close(); }
    const noTerms = await new Client().req('POST', '/api/auth/signup', { business: 'Sem Aceite', ownerName: 'Sem Aceite', email: 'sem-aceite@teste.com', password: 'SenhaSemAceite2026' });
    ok(noTerms.status === 400, 'P0-6: cadastro sem aceitar os termos é recusado');
    const own2 = new Client();
    const lg = await own2.req('POST', '/api/auth/login', { email: 'dono@barbearia.com.br', password: 'demo1234nova' });
    ok(lg.status === 200 && lg.data.termsPending === false, 'P0-6: dono da demo já aceitou os termos (termsPending false)');
    const ex = await own2.req('GET', '/api/app/export');
    ok(ex.status === 200 && Array.isArray(ex.data.clients) && ex.data.clients.length > 0 && Array.isArray(ex.data.appointments) && ex.data.account.slug === 'ponto-certo', `P0-6: exportação traz os dados da conta (${ex.data.clients?.length} clientes, ${ex.data.appointments?.length} agendamentos)`);
    ok(!JSON.stringify(ex.data).includes('pass_hash') && !JSON.stringify(ex.data).includes('scrypt$'), 'P0-6: exportação não leva senha');
    const au = await ad.req('GET', '/api/admin/audit');
    const actions = (au.data.entries || []).map((e) => e.action);
    ok(au.status === 200 && actions.includes('conta.exportar') && actions.includes('login'), 'P0-6: auditoria registra login e exportação');
    ok((await own2.req('GET', '/api/admin/audit')).status === 403, 'P0-6: dono não lê a auditoria da plataforma');
    { const d = openTestDb();
      let upd = false, del = false;
      try { d.prepare("UPDATE audit_log SET action = 'x'").run(); } catch { upd = true; }
      try { d.prepare('DELETE FROM audit_log').run(); } catch { del = true; }
      d.close();
      ok(upd && del, 'P0-6: o banco recusa alterar ou apagar o registro de auditoria'); }
    // Carência: conta com dados só é apagada 30 dias depois de cancelada.
    const tmp3 = await ad.req('POST', '/api/admin/accounts', { name: 'Carencia Teste', email: 'carencia@teste.com', planId: plat.data.plans[0].id });
    const tid3 = Number(tmp3.data.account.id);
    { const d = openTestDb(); d.prepare("INSERT INTO clients (tenant_id, name, phone, phone_digits, since) VALUES (?, 'Cliente Carência', '', '', '2026-01-01')").run(tid3); d.close(); }
    const del1 = await ad.req('DELETE', '/api/admin/accounts/' + tid3);
    ok(del1.status === 409 && /Cancele/.test(del1.data.error), 'P0-6: conta com dados e ativa não pode ser apagada');
    await ad.req('PATCH', '/api/admin/accounts/' + tid3, { status: 'cancelado' });
    const del2 = await ad.req('DELETE', '/api/admin/accounts/' + tid3);
    ok(del2.status === 409 && /a partir de/.test(del2.data.error), 'P0-6: recém-cancelada, o apagamento espera a carência');
    { const d = openTestDb(); const old = new Date(Date.now() - 31 * 864e5); const ds = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-${String(old.getDate()).padStart(2, '0')}`; d.prepare('UPDATE tenants SET cancelled_at = ? WHERE id = ?').run(ds, tid3); d.close(); }
    ok((await ad.req('DELETE', '/api/admin/accounts/' + tid3)).status === 200, 'P0-6: cancelada há mais de 30 dias, a conta pode ser apagada');
    const au2 = await ad.req('GET', '/api/admin/audit?tenantId=' + tid3);
    ok((au2.data.entries || []).some((e) => e.action === 'admin.conta.apagar'), 'P0-6: o registro sobrevive à exclusão da conta');
  }

  // ---------- v1.3.1, lote 1: fundações da agenda e autoatendimento ----------
  console.log('\nLote 1 (v1.3.1): fuso, expediente, serviços por profissional, regras, link do cliente e retorno');
  {
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    const L = new Client(), pubC = new Client();
    ok((await L.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Studio Lote Um', ownerName: 'Lia Lote', email: 'lote1@teste.com', password: 'SenhaLoteUm2026', slug: 'studio-lote-um' })).status === 200, 'L1: conta nova para o lote 1');
    // Abre todos os dias, 08:00–20:00, para o teste não depender do dia da semana.
    await L.req('PUT', '/api/app/hours', { hours: [[480, 1200], [480, 1200], [480, 1200], [480, 1200], [480, 1200], [480, 1200], [480, 1200]] });
    const sA = (await L.req('POST', '/api/app/services', { name: 'Corte', dur: 30, price: 50, returnDays: 1 })).data.service;
    const sB = (await L.req('POST', '/api/app/services', { name: 'Manicure', dur: 60, price: 40 })).data.service;
    ok(sA.returnDays === 1 && sB.returnDays === null, 'L1: serviço guarda o retorno previsto');
    // Plano do cadastro tem 1 profissional: sobe para o maior para o teste.
    { const d = openTestDb(); d.prepare("UPDATE tenants SET plan_id = (SELECT id FROM plans ORDER BY units DESC LIMIT 1) WHERE slug = 'studio-lote-um'").run(); d.close(); }
    const wk = (i) => [[540, 720], [780, 1080]];
    const hoursLunch = [0, 1, 2, 3, 4, 5, 6].map(wk);
    const pX = await L.req('POST', '/api/app/staff', { name: 'Ana Cortes', role: 'Corte', commission: 40, active: true, serviceIds: [sA.id], hours: hoursLunch });
    ok(pX.status === 200 && pX.data.staff.serviceIds.join() === sA.id && pX.data.staff.hours[1].length === 2, 'L1: profissional com serviços próprios e expediente com pausa');
    const pY = await L.req('POST', '/api/app/staff', { name: 'Bia Unhas', role: 'Manicure', commission: 40, active: true, serviceIds: [sB.id] });
    ok(pY.status === 200 && pY.data.staff.hours === null, 'L1: profissional sem expediente próprio segue o da casa');
    ok((await L.req('POST', '/api/app/staff', { name: 'Ruim', role: '', commission: 10, active: false, hours: [[[600, 500]], null, null, null, null, null, null] })).status === 400, 'L1: expediente com intervalo invertido é recusado');
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const D = day(3);
    const slX = (await pubC.req('GET', `/api/public/studio-lote-um/slots?date=${D}&services=${sA.id}&staff=${pX.data.staff.id}`)).data.slots || [];
    ok(slX.length > 0 && slX.every((x) => (x.t >= 540 && x.t + 30 <= 720) || (x.t >= 780 && x.t + 30 <= 1080)), `L1: horários respeitam expediente e pausa do almoço (${slX.length} horários)`);
    const slXB = (await pubC.req('GET', `/api/public/studio-lote-um/slots?date=${D}&services=${sB.id}&staff=${pX.data.staff.id}`)).data.slots || [];
    ok(slXB.length === 0, 'L1: profissional não aparece para serviço que não faz');
    const slAnyB = (await pubC.req('GET', `/api/public/studio-lote-um/slots?date=${D}&services=${sB.id}&staff=any`)).data.slots || [];
    ok(slAnyB.length > 0 && slAnyB.every((x) => x.staffId === pY.data.staff.id), 'L1: "qualquer profissional" escolhe só quem faz o serviço');
    const wrongStaff = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sB.id], staffId: pX.data.staff.id, date: D, start: 600, name: 'Cliente Errado', phone: '(27) 98888-0001' });
    ok(wrongStaff.status === 409 && /não faz/.test(wrongStaff.data.error), 'L1: agendar serviço com quem não faz é recusado');
    const pub1 = await pubC.req('GET', '/api/public/studio-lote-um');
    ok(pub1.data.staff.find((x) => x.id === pX.data.staff.id).serviceIds.join() === sA.id && pub1.data.staff.every((x) => x.hours === undefined && x.commission === undefined), 'L1: página pública mostra os serviços de cada profissional, sem expediente nem comissão');
    // Regras: passo de 30, folga de 15.
    ok((await L.req('PUT', '/api/app/schedule-settings', { timezone: 'Lua/Base', slotStep: 30, bufferMin: 15, minNoticeMin: 60, maxDays: 30, cancelHours: 2 })).status === 400, 'L1: fuso inválido é recusado');
    const rs = await L.req('PUT', '/api/app/schedule-settings', { timezone: 'America/Sao_Paulo', slotStep: 30, bufferMin: 15, minNoticeMin: 60, maxDays: 30, cancelHours: 2 });
    ok(rs.status === 200 && rs.data.shop.rules.slotStep === 30 && rs.data.shop.rules.bufferMin === 15, 'L1: salvar as regras da agenda');
    const sl30 = (await pubC.req('GET', `/api/public/studio-lote-um/slots?date=${D}&services=${sA.id}&staff=${pX.data.staff.id}`)).data.slots || [];
    ok(sl30.length && sl30.every((x) => x.t % 30 === 0), 'L1: horários de 30 em 30 min');
    ok((await pubC.req('GET', `/api/public/studio-lote-um/slots?date=${day(40)}&services=${sA.id}&staff=any`)).status === 400, 'L1: agenda aberta só até o horizonte da conta (30 dias)');
    const bk = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: D, start: 540, name: 'Carla Link', phone: '(27) 98888-0002' });
    ok(bk.status === 200 && /\/a\/[A-Za-z0-9_-]{20,}$/.test(bk.data.appointment.manageUrl) && bk.data.appointment.icsUrl, 'L1: agendamento devolve o link do cliente e o convite .ics');
    const sl2 = (await pubC.req('GET', `/api/public/studio-lote-um/slots?date=${D}&services=${sA.id}&staff=${pX.data.staff.id}`)).data.slots || [];
    ok(!sl2.some((x) => x.t === 570), 'L1: folga de 15 min depois do atendimento (09:30 não aparece)');
    ok(sl2.some((x) => x.t === 600), 'L1: 10:00 continua livre');
    const tok = bk.data.appointment.manageUrl.split('/a/')[1];
    ok((await fetch(`http://localhost:${PORT}/a/${tok}`)).status === 200, 'L1: a página do cliente abre');
    const g1 = await pubC.req('GET', '/api/public/appt/' + tok);
    ok(g1.status === 200 && g1.data.canChange === true && g1.data.appt.services[0] === 'Corte' && g1.data.appt.confirmed === false, 'L1: o link mostra o agendamento e permite mudar');
    const ics = await fetch(`http://localhost:${PORT}/api/public/appt/${tok}/ics`);
    const icsTxt = await ics.text();
    ok(ics.status === 200 && /text\/calendar/.test(ics.headers.get('content-type')) && icsTxt.includes('BEGIN:VCALENDAR') && icsTxt.includes('TZID=America/Sao_Paulo'), 'L1: convite .ics com o fuso do estabelecimento');
    const cf = await pubC.req('POST', `/api/public/appt/${tok}/confirm`);
    ok(cf.status === 200 && cf.data.appt.confirmed === true, 'L1: cliente confirma presença pelo link');
    const bsL = await L.req('GET', '/api/app/bootstrap');
    ok((bsL.data.appts || []).find((a) => a.id === bk.data.appointment.id)?.confirmedAt, 'L1: o painel vê que o cliente confirmou');
    const mv = await pubC.req('POST', `/api/public/appt/${tok}/reschedule`, { date: day(4), start: 600, staffId: pX.data.staff.id });
    ok(mv.status === 200 && mv.data.appt.date === day(4) && mv.data.appt.start === 600 && mv.data.appt.confirmed === false, 'L1: cliente remarca pelo link (a confirmação volta a ser pedida)');
    ok((await pubC.req('POST', `/api/public/appt/${tok}/reschedule`, { date: day(4), start: 750, staffId: pX.data.staff.id })).status === 409, 'L1: remarcar para a pausa do almoço é recusado');
    const cc = await pubC.req('POST', `/api/public/appt/${tok}/cancel`);
    ok(cc.status === 200 && cc.data.appt.status === 'cancelado', 'L1: cliente cancela pelo link');
    ok((await pubC.req('POST', `/api/public/appt/${tok}/cancel`)).status === 400, 'L1: cancelar de novo é recusado');
    ok((await pubC.req('GET', '/api/public/appt/tokeninexistente12345678')).status === 404, 'L1: link inexistente dá 404');
    // Prazo de cancelamento: com 168h, um horário daqui a 3 dias não pode mais ser cancelado pelo link.
    await L.req('PUT', '/api/app/schedule-settings', { timezone: 'America/Sao_Paulo', slotStep: 30, bufferMin: 15, minNoticeMin: 60, maxDays: 30, cancelHours: 168 });
    const bk2 = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: D, start: 840, name: 'Davi Prazo', phone: '(27) 98888-0003' });
    const tok2 = bk2.data.appointment.manageUrl.split('/a/')[1];
    const g2 = await pubC.req('GET', '/api/public/appt/' + tok2);
    ok(g2.data.canChange === false && (await pubC.req('POST', `/api/public/appt/${tok2}/cancel`)).status === 400, 'L1: fora do prazo, o link não cancela (fala com o estabelecimento)');
    // Fuso: trocar fica registrado na auditoria.
    const tzr = await L.req('PUT', '/api/app/schedule-settings', { timezone: 'America/Rio_Branco', slotStep: 30, bufferMin: 15, minNoticeMin: 60, maxDays: 30, cancelHours: 2 });
    ok(tzr.status === 200 && tzr.data.shop.rules.timezone === 'America/Rio_Branco', 'L1: fuso do Acre salvo');
    const ics2 = await (await fetch(`http://localhost:${PORT}/api/public/appt/${tok2}/ics`)).text();
    ok(ics2.includes('TZID=America/Rio_Branco'), 'L1: o convite passa a usar o novo fuso');
    await L.req('PUT', '/api/app/schedule-settings', { timezone: 'America/Sao_Paulo', slotStep: 30, bufferMin: 15, minNoticeMin: 60, maxDays: 30, cancelHours: 2 });
    // Radar de retorno: atendimento concluído há 3 dias, retorno de 1 dia.
    const past = await L.req('POST', '/api/app/appointments', { name: 'Eva Retorno', phone: '(27) 98888-0004', staffId: pX.data.staff.id, serviceIds: [sA.id], walkin: true });
    { const d = openTestDb(); d.prepare('UPDATE appointments SET date = ? WHERE id = ?').run(day(-3), Number(past.data.appointment.id)); d.close(); }
    const ret = await L.req('GET', '/api/app/reports/return');
    const eva = (ret.data.list || []).find((x) => x.name === 'Eva Retorno');
    ok(ret.status === 200 && ret.data.configured && eva && eva.daysLate === 2 && eva.service === 'Corte', `L1: radar de retorno lista quem passou do prazo (${eva ? eva.daysLate + 'd' : 'ninguém'})`);

    // ---------- v1.3.2, lote 2: equipe com login, recepção, caixa e Pix ----------
    console.log('\nLote 2 (v1.3.2): papéis da equipe, chegada, caixa, Pix e sinal');
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    const mkMember = await L.req('POST', '/api/app/team', { name: 'Rita Recepção', email: 'rita@teste.com', role: 'recepcao' });
    ok(mkMember.status === 200 && mkMember.data.tempPassword && mkMember.data.member.role === 'recepcao', 'L2: dono cria acesso de recepção com senha provisória');
    const mkPro = await L.req('POST', '/api/app/team', { name: 'Ana Cortes', email: 'ana.cortes@teste.com', role: 'profissional', staffId: pX.data.staff.id });
    ok(mkPro.status === 200 && mkPro.data.member.staffId === pX.data.staff.id, 'L2: acesso de profissional ligado ao profissional da equipe');
    ok((await L.req('POST', '/api/app/team', { name: 'Outra', email: 'outra@teste.com', role: 'profissional', staffId: pX.data.staff.id })).status === 409, 'L2: um acesso por profissional');
    ok((await L.req('POST', '/api/app/team', { name: 'Sem Papel', email: 'sem@teste.com', role: 'owner' })).status === 400, 'L2: não dá para criar outro dono');
    const enter = async (email, temp, next) => {
      const c = new Client();
      await c.req('POST', '/api/auth/login', { email, password: temp });
      await c.req('PUT', '/api/auth/password', { current: temp, next });
      await c.req('POST', '/api/auth/accept-terms', { accept: true });
      return c;
    };
    const rec = await enter('rita@teste.com', mkMember.data.tempPassword, 'RitaRecepcao2026');
    const pro = await enter('ana.cortes@teste.com', mkPro.data.tempPassword, 'AnaCortes20266');
    const bR = await rec.req('GET', '/api/app/bootstrap');
    ok(bR.status === 200 && bR.data.me.role === 'recepcao' && bR.data.expenses.length === 0 && bR.data.staff.every((x) => x.commission === undefined) && bR.data.shop.payment === undefined, 'L2: recepção entra sem despesas, comissões nem dados de recebimento');
    ok((await rec.req('GET', '/api/app/reports/noshow')).status === 403 && (await rec.req('POST', '/api/app/services', { name: 'X', dur: 30, price: 1 })).status === 403 && (await rec.req('GET', '/api/app/export')).status === 403 && (await rec.req('GET', '/api/app/team')).status === 403, 'L2: recepção não vê relatórios, serviços, exportação nem equipe');
    ok((await rec.req('GET', '/api/app/cash')).status === 200 && (await rec.req('GET', '/api/app/waitlist')).status === 200, 'L2: recepção usa caixa e lista de espera');
    const bP = await pro.req('GET', '/api/app/bootstrap');
    ok(bP.status === 200 && bP.data.me.role === 'profissional' && bP.data.appts.every((a) => a.staffId === pX.data.staff.id), `L2: profissional vê só a própria agenda (${bP.data.appts.length} agendamentos)`);
    ok((await pro.req('GET', '/api/app/cash')).status === 403 && (await pro.req('GET', '/api/app/clients')).status === 403, 'L2: profissional não vê caixa nem a lista de clientes');
    const otherAppt = await L.req('POST', '/api/app/appointments', { name: 'Fábio Unhas', phone: '(27) 98888-0010', staffId: pY.data.staff.id, serviceIds: [sB.id], date: day(5), start: 600 });
    ok(otherAppt.status === 200, 'L2: agendamento de outra profissional');
    ok((await pro.req('PATCH', '/api/app/appointments/' + otherAppt.data.appointment.id, { status: 'cancelado' })).status === 403, 'L2: profissional não mexe na agenda de outra pessoa');
    const proAppt = await pro.req('POST', '/api/app/appointments', { name: 'Gil Próprio', phone: '(27) 98888-0011', staffId: pY.data.staff.id, serviceIds: [sA.id], date: day(5), start: 900 });
    ok(proAppt.status === 200 && proAppt.data.appointment.staffId === pX.data.staff.id, 'L2: agendamento criado pelo profissional fica sempre na agenda dele');
    // Chegada e comissão congelada.
    ok((await rec.req('PATCH', '/api/app/appointments/' + proAppt.data.appointment.id, { arrived: true })).data.appointment.checkedInAt, 'L2: recepção marca a chegada do cliente');
    const done2 = await pro.req('PATCH', '/api/app/appointments/' + proAppt.data.appointment.id, { status: 'concluido' });
    ok(done2.status === 200 && done2.data.appointment.commissionPct === 40, 'L2: a comissão fica congelada no atendimento concluído (40%)');
    await L.req('PUT', '/api/app/staff/' + pX.data.staff.id, { name: 'Ana Cortes', role: 'Corte', commission: 55, active: true, serviceIds: [sA.id], hours: hoursLunch });
    const h2 = await L.req('GET', `/api/app/history?from=${day(5)}&to=${day(5)}`);
    ok(h2.data.appts.find((a) => a.id === proAppt.data.appointment.id).commissionPct === 40, 'L2: mudar a comissão depois não altera o atendimento já concluído');
    // Pix e sinal.
    ok((await L.req('PUT', '/api/app/payment-settings', { pixKeyType: 'cpf', pixKey: '123', depositMode: 'nenhum' })).status === 400, 'L2: chave Pix inválida é recusada');
    ok((await L.req('PUT', '/api/app/payment-settings', { depositMode: 'percentual', depositValue: 50 })).status === 400, 'L2: sinal sem chave Pix é recusado');
    const ps = await L.req('PUT', '/api/app/payment-settings', { pixKeyType: 'aleatoria', pixKey: '123e4567-e12b-12d1-a456-426655440000', pixName: 'Studio Lote Um', pixCity: 'Vitória', depositMode: 'percentual', depositValue: 50, depositPolicy: 'Sinal abatido no atendimento.' });
    ok(ps.status === 200 && ps.data.shop.payment.depositMode === 'percentual', 'L2: chave Pix e sinal de 50% salvos');
    const pubD = await pubC.req('GET', '/api/public/studio-lote-um');
    ok(pubD.data.shop.deposit && pubD.data.shop.deposit.value === 50 && pubD.data.shop.payment === undefined, 'L2: a página pública informa o sinal, sem expor a configuração de recebimento');
    const bkD = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: day(6), start: 600, name: 'Helena Sinal', phone: '(27) 98888-0012' });
    const dep = bkD.data.appointment.deposit;
    ok(bkD.status === 200 && dep && dep.amount === 25 && dep.pix.startsWith('000201') && dep.pix.includes('br.gov.bcb.pix') && dep.pix.includes('540525.00'), 'L2: agendamento com sinal devolve o Pix copia e cola de R$ 25,00');
    const tokD = bkD.data.appointment.manageUrl.split('/a/')[1];
    const gD = await pubC.req('GET', '/api/public/appt/' + tokD);
    ok(gD.data.deposit && gD.data.deposit.status === 'pendente' && gD.data.deposit.pix, 'L2: o link do cliente mostra o Pix do sinal pendente');
    const aid = bkD.data.appointment.id;
    const sinal = await rec.req('POST', '/api/app/payments', { appointmentId: aid, amount: 25, method: 'pix', kind: 'sinal' });
    ok(sinal.status === 200 && (await pubC.req('GET', '/api/public/appt/' + tokD)).data.deposit.status === 'pago', 'L2: recepção confirma o Pix do sinal');
    ok((await rec.req('POST', '/api/app/payments', { appointmentId: aid, amount: 30, method: 'dinheiro' })).status === 400, 'L2: receber mais do que falta é recusado');
    ok((await rec.req('POST', '/api/app/payments', { appointmentId: aid, amount: 25, method: 'dinheiro', cashGiven: 20 })).status === 400, 'L2: dinheiro entregue menor que o valor é recusado');
    const rest = await rec.req('POST', '/api/app/payments', { appointmentId: aid, amount: 25, method: 'dinheiro', cashGiven: 50 });
    ok(rest.status === 200 && rest.data.payment.change === 25, 'L2: dinheiro com troco calculado (R$ 25,00)');
    const pixQ = await rec.req('POST', '/api/app/pix', { amount: 12.5 });
    ok(pixQ.status === 200 && pixQ.data.payload.includes('540512.50'), 'L2: recepção gera Pix copia e cola de qualquer valor');
    const cash = await rec.req('GET', '/api/app/cash?date=' + todayLocal());
    ok(cash.status === 200 && cash.data.totals.pix === 25 && cash.data.totals.dinheiro === 25 && cash.data.total === 50, 'L2: caixa do dia separado por forma');
    ok((await rec.req('POST', '/api/app/payments/' + sinal.data.payment.id + '/void', { reason: 'x' })).status === 400, 'L2: estorno exige motivo');
    const vd = await rec.req('POST', '/api/app/payments/' + sinal.data.payment.id + '/void', { reason: 'Pix não caiu' });
    ok(vd.status === 200 && vd.data.payment.voidedAt && (await pubC.req('GET', '/api/public/appt/' + tokD)).data.deposit.status === 'pendente', 'L2: estornar o sinal volta para pendente');
    const cash2 = await rec.req('GET', '/api/app/cash?date=' + todayLocal());
    ok(cash2.data.totals.pix === 0 && cash2.data.payments.length === 2, 'L2: estorno sai do total, mas o registro continua');
    const ad2 = new Client(); await ad2.req('POST', '/api/auth/login', { email: 'admin@teste.com', password: 'admin12345' });
    const auL = await ad2.req('GET', '/api/admin/audit');
    ok((auL.data.entries || []).some((e) => e.action === 'caixa.estornar') && (auL.data.entries || []).some((e) => e.action === 'equipe.criar_acesso'), 'L2: caixa e equipe ficam na auditoria');
    // Desativar acesso derruba a sessão.
    ok((await L.req('PATCH', '/api/app/team/' + mkPro.data.member.id, { active: false })).status === 200, 'L2: desativar o acesso da profissional');
    ok((await pro.req('GET', '/api/app/bootstrap')).status === 401, 'L2: sessão do acesso desativado cai na hora');
    const proAgain = await new Client().req('POST', '/api/auth/login', { email: 'ana.cortes@teste.com', password: 'AnaCortes20266' });
    ok(proAgain.status === 401 && /desativado/.test(proAgain.data.error), 'L2: acesso desativado não entra');
    await L.req('PUT', '/api/app/payment-settings', { depositMode: 'nenhum' });

    // ---------- v1.3.3, lote 3: vendas e retenção ----------
    console.log('\nLote 3 (v1.3.3): pacotes, orçamentos, etiquetas, origem, importação e perguntas');
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    // Perguntas antes do atendimento.
    const qs = await L.req('PUT', '/api/app/questions', { questions: [{ label: 'Tem alguma alergia a produtos?', type: 'sim_nao', required: true }, { label: 'Como prefere o acabamento?', type: 'opcoes', options: 'Navalha\nMáquina' }, { label: '', type: 'texto' }] });
    ok(qs.status === 200 && qs.data.questions.length === 2, 'L3: perguntas salvas (pergunta vazia descartada)');
    const qid = qs.data.questions;
    const bkNoAns = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: day(7), start: 600, name: 'Igor Pergunta', phone: '(27) 98888-0020' });
    ok(bkNoAns.status === 400 && /alergia/.test(bkNoAns.data.error), 'L3: pergunta obrigatória sem resposta é recusada');
    const bkAns = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: day(7), start: 600, name: 'Igor Pergunta', phone: '(27) 98888-0020', answers: { [qid[0].id]: 'não', [qid[1].id]: 'Navalha' }, utmSource: 'instagram', utmCampaign: 'dezembro' });
    ok(bkAns.status === 200, 'L3: agendamento com respostas e origem (UTM)');
    const hA = await L.req('GET', `/api/app/history?from=${day(7)}&to=${day(7)}`);
    const apA = hA.data.appts.find((a) => a.id === bkAns.data.appointment.id);
    ok(apA && apA.answers && apA.answers.length === 2 && apA.answers[1].value === 'Navalha', 'L3: o painel vê as respostas no agendamento');
    const igor = (await L.req('GET', '/api/app/clients?q=Igor')).data.clients[0];
    ok(igor && igor.source === 'site' && igor.utmSource === 'instagram' && igor.utmCampaign === 'dezembro', 'L3: cliente novo guarda a origem e a campanha');
    const orig = await L.req('GET', '/api/app/reports/origins');
    ok(orig.status === 200 && orig.data.origins.some((o) => o.utmSource === 'instagram'), 'L3: relatório de origem dos clientes');
    // Etiquetas.
    const tg = await L.req('PUT', '/api/app/clients/' + igor.id, { name: igor.name, phone: igor.phone, tags: ['VIP', 'vip', 'Coloração', ''] });
    ok(tg.status === 200 && tg.data.client.tags.join() === 'VIP,Coloração', 'L3: etiquetas sem duplicar nem vazias');
    const byTag = await L.req('GET', '/api/app/clients?tag=vip');
    ok(byTag.data.clients.length === 1 && byTag.data.clients[0].id === igor.id, 'L3: lista inteligente por etiqueta');
    // Importação.
    const imp = await L.req('POST', '/api/app/clients/import', { rows: [{ name: 'Joana Import', phone: '(27) 98888-0030', tags: 'Planilha;VIP' }, { name: 'Igor Outro Nome', phone: '(27) 98888-0020', tags: 'Antigo' }, { name: 'X', phone: '' }, { name: 'Sem DDD', phone: '9888-0000' }] });
    ok(imp.status === 200 && imp.data.created === 1 && imp.data.merged === 1 && imp.data.skipped === 2 && imp.data.errors.length === 2, 'L3: importação cria, mescla pelo telefone e explica o que ignorou');
    const igor2 = (await L.req('GET', '/api/app/clients?q=Igor')).data.clients[0];
    ok(igor2.name === 'Igor Pergunta' && igor2.tags.includes('Antigo'), 'L3: telefone já cadastrado não troca o nome, só soma etiquetas');
    ok((await rec.req('POST', '/api/app/clients/import', { rows: [{ name: 'Y Y', phone: '' }] })).status === 403, 'L3: só o dono importa');
    // Pacotes.
    const pk = await L.req('POST', '/api/app/packages', { name: '4 cortes', serviceId: sA.id, sessions: 4, price: 160, validDays: 60 });
    ok(pk.status === 200 && pk.data.package.sessions === 4, 'L3: pacote cadastrado no catálogo');
    ok((await rec.req('POST', '/api/app/packages', { name: 'X', serviceId: sA.id, sessions: 2, price: 1, validDays: 30 })).status === 403, 'L3: recepção não mexe no catálogo');
    const sold = await rec.req('POST', '/api/app/client-packages', { clientId: igor.id, packageId: pk.data.package.id });
    ok(sold.status === 200 && sold.data.clientPackage.left === 4 && sold.data.clientPackage.price === 160, 'L3: recepção vende o pacote para o cliente');
    const payPk = await rec.req('POST', '/api/app/payments', { clientPackageId: sold.data.clientPackage.id, amount: 160, method: 'pix', kind: 'avulso' });
    ok(payPk.status === 200 && payPk.data.payment.clientId === igor.id, 'L3: recebimento do pacote ligado ao cliente');
    const usePk = await L.req('POST', '/api/app/appointments', { clientId: igor.id, staffId: pX.data.staff.id, serviceIds: [sA.id], date: day(8), start: 600, clientPackageId: sold.data.clientPackage.id });
    ok(usePk.status === 200 && usePk.data.appointment.price === 0 && usePk.data.appointment.clientPackageId === sold.data.clientPackage.id, 'L3: sessão do pacote sai do preço do agendamento');
    let cps = (await L.req('GET', '/api/app/clients/' + igor.id + '/packages')).data.packages[0];
    ok(cps.reserved === 1 && cps.left === 3, 'L3: sessão agendada fica reservada (3 livres)');
    await L.req('PATCH', '/api/app/appointments/' + usePk.data.appointment.id, { status: 'cancelado' });
    cps = (await L.req('GET', '/api/app/clients/' + igor.id + '/packages')).data.packages[0];
    ok(cps.left === 4, 'L3: cancelar devolve a sessão');
    const other = await L.req('POST', '/api/app/appointments', { clientId: tg.data.client.id === igor.id ? (await L.req('GET', '/api/app/clients?q=Joana')).data.clients[0].id : igor.id, staffId: pX.data.staff.id, serviceIds: [sA.id], date: day(8), start: 660, clientPackageId: sold.data.clientPackage.id });
    ok(other.status === 400, 'L3: pacote de um cliente não vale para outro');
    // Orçamentos.
    const qt = await rec.req('POST', '/api/app/quotes', { clientId: igor.id, items: [{ desc: 'Coloração completa', qty: 1, price: 180 }, { desc: 'Hidratação', qty: 2, price: 40 }], notes: 'Inclui produto.', validDays: 10 });
    ok(qt.status === 200 && qt.data.quote.total === 260 && /\/o\/[A-Za-z0-9_-]{20,}$/.test(qt.data.quote.url), 'L3: orçamento com total e link de aprovação');
    const qtok = qt.data.quote.url.split('/o/')[1];
    ok((await fetch(`http://localhost:${PORT}/o/${qtok}`)).status === 200, 'L3: a página do orçamento abre');
    const qv = await pubC.req('GET', '/api/public/quote/' + qtok);
    ok(qv.status === 200 && qv.data.total === 260 && qv.data.status === 'enviado' && qv.data.client === 'Igor' && qv.data.pix === null, 'L3: o cliente vê o orçamento (sem Pix antes de aprovar)');
    const ap = await pubC.req('POST', `/api/public/quote/${qtok}/aprovar`);
    ok(ap.status === 200 && ap.data.status === 'aprovado', 'L3: cliente aprova o orçamento pelo link');
    ok((await pubC.req('POST', `/api/public/quote/${qtok}/recusar`)).status === 409, 'L3: orçamento respondido não muda mais');
    const qList = await L.req('GET', '/api/app/quotes');
    ok(qList.data.quotes.find((x) => x.id === qt.data.quote.id).status === 'aprovado', 'L3: o painel vê o orçamento aprovado');
    const qPay = await rec.req('POST', '/api/app/payments', { quoteId: qt.data.quote.id, amount: 260, method: 'credito', kind: 'avulso' });
    ok(qPay.status === 200 && qPay.data.payment.clientId === igor.id, 'L3: recebimento do orçamento aprovado');

    // ---------- v1.3.4, lote 4: WhatsApp ----------
    console.log('\nLote 4 (v1.3.4): conectores de WhatsApp, respostas, descadastro e conversas');
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    const W = `http://127.0.0.1:${PORT + 70}`;
    const w0 = await L.req('GET', '/api/app/whatsapp');
    ok(w0.status === 200 && w0.data.provider === 'desligado' && w0.data.channel === false, 'L4: sem conector e sem webhook, não há canal');
    ok((await L.req('PUT', '/api/app/whatsapp', { provider: 'evolution', evolution: { baseUrl: W + '/evo' } })).status === 400, 'L4: Evolution sem instância e chave é recusada');
    const wE = await L.req('PUT', '/api/app/whatsapp', { provider: 'evolution', evolution: { baseUrl: W + '/evo', instance: 'loja1', apiKey: 'chave-secreta-evo-1234' }, templates: { duas_horas: 'Oi {nome}, hoje às {hora} na {estabelecimento}.' } });
    ok(wE.status === 200 && wE.data.evolution.apiKey === '••••1234' && !JSON.stringify(wE.data).includes('chave-secreta') && /\/api\/wa\/in\/[A-Za-z0-9_-]{20,}$/.test(wE.data.inboundUrl), 'L4: Evolution salva, chave mascarada e URL de entrada gerada');
    ok((await rec.req('GET', '/api/app/whatsapp')).status === 403, 'L4: só o dono configura o WhatsApp');
    waSent.length = 0;
    const tst = await L.req('POST', '/api/app/whatsapp/test', { phone: '(27) 98888-0099' });
    const sentT = waSent.find((x) => x.path === '/evo/message/sendText/loja1');
    ok(tst.status === 200 && sentT && sentT.headers.apikey === 'chave-secreta-evo-1234' && sentT.body.number === '5527988880099' && /Teste/.test(sentT.body.text), 'L4: mensagem de teste sai pela Evolution');
    // Lembrete real pela Evolution.
    waSent.length = 0;
    const bkW = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: day(9), start: 600, name: 'Karla Whats', phone: '(27) 98888-0040', answers: { [qid[0].id]: 'não' } });
    await L.req('GET', '/api/app/reminders/upcoming');
    const conf = waSent.find((x) => x.body && x.body.number === '5527988880040');
    ok(bkW.status === 200 && conf && /Karla/.test(conf.body.text) && /SAIR/.test(conf.body.text), 'L4: confirmação do agendamento sai pelo WhatsApp da conta');
    const rl = await L.req('GET', '/api/app/reminders/rules');
    ok(rl.data.webhookConfigured === true, 'L4: a régua de lembretes reconhece o canal da conta');
    const inUrl = wE.data.inboundUrl.replace(/^https?:\/\/[^/]+/, '');
    const evoIn = (text) => ({ event: 'messages.upsert', data: { key: { remoteJid: '5527988880040@s.whatsapp.net', fromMe: false, id: 'm' + Math.random() }, message: { conversation: text } } });
    waSent.length = 0;
    ok((await pubC.req('POST', '/api/wa/in/tokeninexistente123456789', evoIn('SIM'))).status === 404, 'L4: URL de entrada com token errado dá 404');
    ok((await pubC.req('POST', inUrl, evoIn('Sim!'))).status === 200, 'L4: entrada recebe a mensagem do cliente');
    const gK = await pubC.req('GET', '/api/public/appt/' + bkW.data.appointment.manageUrl.split('/a/')[1]);
    ok(gK.data.appt.confirmed === true, 'L4: responder SIM confirma a presença no próximo horário');
    ok(waSent.some((x) => /Presença confirmada/.test(x.body?.text || '')), 'L4: o cliente recebe a resposta automática');
    waSent.length = 0;
    await pubC.req('POST', inUrl, evoIn('2'));
    ok(waSent.some((x) => /remarcar/.test(x.body?.text || '') && /\/a\//.test(x.body?.text || '')), 'L4: responder 2 manda o link para remarcar');
    await pubC.req('POST', inUrl, evoIn('SAIR'));
    const karla = (await L.req('GET', '/api/app/clients?q=Karla')).data.clients[0];
    ok(karla.waOptOut === true, 'L4: SAIR descadastra o cliente das mensagens automáticas');
    waSent.length = 0;
    const bkW2 = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: day(9), start: 840, name: 'Karla Whats', phone: '(27) 98888-0040', answers: { [qid[0].id]: 'não' } });
    await L.req('GET', '/api/app/reminders/upcoming');
    const logK = await L.req('GET', '/api/app/reminders/log');
    ok(bkW2.status === 200 && !waSent.some((x) => x.body?.number === '5527988880040') , 'L4: cliente descadastrado não recebe lembrete');
    await pubC.req('POST', inUrl, evoIn('voltar'));
    ok((await L.req('GET', '/api/app/clients?q=Karla')).data.clients[0].waOptOut === false, 'L4: VOLTAR recadastra');
    // Conversas.
    const cv = await rec.req('GET', '/api/app/conversations');
    const ck = cv.data.conversations.find((x) => x.name === 'Karla Whats');
    ok(cv.status === 200 && ck && ck.unread >= 4, `L4: recepção vê a conversa com mensagens não lidas (${ck ? ck.unread : 0})`);
    const th = await rec.req('GET', '/api/app/conversations/' + ck.key);
    ok(th.data.messages.some((m) => m.direction === 'in' && m.body === 'SAIR') && th.data.messages.some((m) => m.direction === 'out'), 'L4: a conversa mostra o que entrou e o que saiu');
    ok((await rec.req('GET', '/api/app/conversations')).data.conversations.find((x) => x.key === ck.key).unread === 0, 'L4: abrir a conversa marca como lida');
    waSent.length = 0;
    ok((await rec.req('POST', '/api/app/conversations/' + ck.key, { text: 'Oi Karla, tudo certo para amanhã?' })).status === 200 && waSent.some((x) => x.body?.text === 'Oi Karla, tudo certo para amanhã?'), 'L4: recepção responde pelo painel');
    // Z-API.
    const wZ = await L.req('PUT', '/api/app/whatsapp', { provider: 'zapi', zapi: { instanceId: 'INST', token: 'TKN', clientToken: 'CT' } });
    waSent.length = 0;
    await L.req('POST', '/api/app/whatsapp/test', { phone: '(27) 98888-0099' });
    ok(wZ.status === 200 && waSent.some((x) => x.path === '/zapi/instances/INST/token/TKN/send-text' && x.headers['client-token'] === 'CT' && x.body.phone === '5527988880099'), 'L4: Z-API manda pela instância com o Client-Token');
    // Meta (API oficial): modelos aprovados e verificação do webhook.
    ok((await L.req('PUT', '/api/app/whatsapp', { provider: 'meta', meta: { phoneNumberId: '123', accessToken: 'EAAtoken', templates: { confirmacao: 'Nome Invalido' } } })).status === 400, 'L4: nome de modelo da Meta inválido é recusado');
    const wM = await L.req('PUT', '/api/app/whatsapp', { provider: 'meta', meta: { phoneNumberId: '123', accessToken: 'EAAtoken', templates: { confirmacao: 'confirmacao_horario' } } });
    ok(wM.status === 200 && wM.data.meta.verifyToken && wM.data.meta.accessToken === '••••oken', 'L4: Meta salva com token de verificação');
    const inM = wM.data.inboundUrl.replace(/^https?:\/\/[^/]+/, '');
    const ver = await fetch(`http://localhost:${PORT}${inM}?hub.mode=subscribe&hub.verify_token=${wM.data.meta.verifyToken}&hub.challenge=abc123`);
    ok(ver.status === 200 && (await ver.text()) === 'abc123', 'L4: verificação do webhook da Meta devolve o challenge');
    ok((await fetch(`http://localhost:${PORT}${inM}?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=x`)).status === 403, 'L4: verificação com token errado é recusada');
    waSent.length = 0;
    await L.req('POST', '/api/app/whatsapp/test', { phone: '(27) 98888-0099' });
    const mt = waSent.find((x) => x.path === '/meta/123/messages');
    ok(mt && mt.headers.authorization === 'Bearer EAAtoken' && mt.body.type === 'template' && mt.body.template.name === 'confirmacao_horario' && mt.body.template.components[0].parameters.length === 5, 'L4: Meta envia modelo aprovado com as variáveis na ordem');
    const cvT = (await rec.req('GET', '/api/app/conversations')).data.conversations.find((x) => x.phone.endsWith('988880099'));
    ok(cvT && (await rec.req('POST', '/api/app/conversations/' + cvT.key, { text: 'Mensagem livre' })).status === 400, 'L4: na Meta, mensagem livre para quem não escreveu nas últimas 24h é recusada');
    await pubC.req('POST', inM, { entry: [{ changes: [{ value: { messages: [{ from: '5527988880040', type: 'text', text: { body: 'Olá!' }, id: 'wamid.in' }] } }] }] });
    ok((await rec.req('POST', '/api/app/conversations/' + ck.key, { text: 'Oi! Pode falar.' })).status === 200, 'L4: dentro da janela de 24h, a mensagem livre sai');
    await L.req('PUT', '/api/app/whatsapp', { provider: 'desligado' });

    // ---------- v1.3.5, lote 5: plataforma ----------
    console.log('\nLote 5 (v1.3.5): página, domínio, TV, webhooks, API, 2FA, indicações e suporte');
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    const { totp } = await import('./totp.js');
    const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return fn(); };
    // Personalização da página.
    const sty = await L.req('PUT', '/api/app/site-style', { color: 'verde', hero: 'escuro', instagram: '@studio.um', about: 'Estúdio desde 2015.', showPrices: false, bookLabel: 'Quero agendar' });
    const pubSite = await pubC.req('GET', '/api/public/studio-lote-um');
    ok(sty.status === 200 && pubSite.data.shop.site.color === 'verde' && pubSite.data.shop.site.instagram === 'studio.um' && pubSite.data.shop.site.showPrices === false && pubSite.data.shop.site.hero === 'escuro', 'L5: personalização da página chega ao site público');
    await L.req('PUT', '/api/app/site-style', { color: '#ff0000;background:url(x)', instagram: 'javascript:alert(1)' });
    const pubSite2 = await pubC.req('GET', '/api/public/studio-lote-um');
    ok(pubSite2.data.shop.site.color === 'azul' && pubSite2.data.shop.site.instagram === '', 'L5: cor fora da lista e Instagram inválido são descartados');
    ok((await rec.req('PUT', '/api/app/site-style', { color: 'roxo' })).status === 403, 'L5: só o dono personaliza a página');
    // Domínio próprio e HTTPS automático.
    ok((await L.req('PUT', '/api/app/domain', { domain: 'não é domínio' })).status === 400, 'L5: domínio inválido é recusado');
    const dm = await L.req('PUT', '/api/app/domain', { domain: 'https://Agenda.StudioUm.com.br/' });
    ok(dm.status === 200 && dm.data.domain.value === 'agenda.studioum.com.br' && dm.data.domain.verified === false, 'L5: domínio próprio é salvo normalizado e ainda sem verificação');
    ok((await pubC.req('GET', '/api/tls/permitido?domain=agenda.studioum.com.br')).status === 404, 'L5: sem verificação, o Caddy não recebe permissão para o certificado');
    const dv = await L.req('POST', '/api/app/domain/verify');
    ok(dv.status === 200 && dv.data.domain.verified === true, 'L5: domínio verificado');
    ok((await pubC.req('GET', '/api/tls/permitido?domain=agenda.studioum.com.br')).status === 200 && (await pubC.req('GET', '/api/tls/permitido?domain=qualquer.coisa.com')).status === 404, 'L5: permissão de certificado só para domínio verificado');
    const viaDomain = await new Promise((resolve) => { http.get({ host: '127.0.0.1', port: PORT, path: '/', headers: { host: 'agenda.studioum.com.br' } }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => resolve({ status: r.statusCode, body: b })); }).on('error', () => resolve({ status: 0, body: '' })); });
    ok(viaDomain.status === 200 && viaDomain.body.includes('studio-lote-um'), 'L5: o domínio próprio abre a página do estabelecimento');
    const L2c = new Client();
    await L2c.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Outra Loja', ownerName: 'Otto', email: 'outra@teste.com', password: 'SenhaOutra2026x' });
    ok((await L2c.req('PUT', '/api/app/domain', { domain: 'agenda.studioum.com.br' })).status === 409, 'L5: o mesmo domínio não liga em duas contas');
    // TV de chamada.
    const tvOn = await L.req('POST', '/api/app/tv');
    const tvTok = tvOn.data.tvUrl.split('/tv/')[1];
    const tvPage = await fetch(`http://localhost:${PORT}/tv/${tvTok}`);
    ok(tvOn.status === 200 && tvPage.status === 200, 'L5: link da TV gerado e a página abre');
    const bootL = await L.req('GET', '/api/app/bootstrap');
    const tvDay = bootL.data.today;
    { const d = openTestDb(); const tid = d.prepare("SELECT id FROM tenants WHERE slug = 'studio-lote-um'").get().id;
      const cid = d.prepare("INSERT INTO clients (tenant_id, name, phone, phone_digits, since) VALUES (?, 'Teodoro Tavares Silva', '', '', ?)").run(tid, tvDay).lastInsertRowid;
      d.prepare("INSERT INTO appointments (tenant_id, date, start, dur, staff_id, client_id, service_ids, price, status, source, created_at) VALUES (?,?,1380,30,?,?,?,5000,'confirmado','painel',?)").run(tid, tvDay, Number(pX.data.staff.id), cid, JSON.stringify([Number(sA.id)]), new Date().toISOString());
      d.close(); }
    const tv1 = await pubC.req('GET', '/api/public/tv/' + tvTok);
    const inQueue = tv1.data.queue.find((x) => x.name === 'Teodoro S.');
    ok(tv1.status === 200 && inQueue && !JSON.stringify(tv1.data).includes('Tavares'), 'L5: TV mostra a fila só com primeiro nome e inicial');
    const apTv = (await L.req('GET', '/api/v1/agendamentos')).status;
    const apIdTv = (await L.req('GET', '/api/app/bootstrap')).data.appts.find((a) => a.date === tvDay && a.start === 1380).id;
    ok((await rec.req('POST', `/api/app/appointments/${apIdTv}/call`)).status === 200, 'L5: recepção chama o cliente');
    const tv2 = await pubC.req('GET', '/api/public/tv/' + tvTok);
    ok(tv2.data.calling[0]?.name === 'Teodoro S.' && !tv2.data.queue.some((x) => x.name === 'Teodoro S.'), 'L5: chamado aparece em destaque e sai da fila');
    await L.req('DELETE', '/api/app/tv');
    ok((await pubC.req('GET', '/api/public/tv/' + tvTok)).status === 404 && apTv === 401, 'L5: TV desligada para de responder (e a API não aceita sessão do painel)');
    // Webhooks da conta.
    ok((await L.req('POST', '/api/app/webhooks', { url: 'ftp://x.com/a' })).status === 400, 'L5: webhook com endereço inválido é recusado');
    ok((await rec.req('POST', '/api/app/webhooks', { url: W + '/hook' })).status === 403, 'L5: só o dono cria webhooks');
    const wh = await L.req('POST', '/api/app/webhooks', { url: W + '/hook', events: ['*'] });
    ok(wh.status === 200 && /^whsec_/.test(wh.data.secret), 'L5: webhook criado com segredo de assinatura');
    const checkSig = (x) => x && x.headers['x-agendai-signature'] === 'sha256=' + crypto.createHmac('sha256', wh.data.secret).update(x.headers['x-agendai-timestamp'] + '.' + x.raw).digest('hex');
    waSent.length = 0;
    const whT = await L.req('POST', `/api/app/webhooks/${wh.data.webhook.id}/test`);
    ok(whT.status === 200 && checkSig(waSent.find((x) => x.path === '/hook' && x.body.evento === 'teste')), 'L5: teste do webhook chega assinado (HMAC confere)');
    waSent.length = 0;
    const bkH = await pubC.req('POST', '/api/public/studio-lote-um/book', { serviceIds: [sA.id], staffId: pX.data.staff.id, date: day(11), start: 600, name: 'Hugo Hook', phone: '(27) 98888-0071', answers: { [qid[0].id]: 'não' } });
    const evC = await waitFor(() => waSent.find((x) => x.path === '/hook' && x.body.evento === 'agendamento.criado'));
    ok(bkH.status === 200 && evC && checkSig(evC) && evC.body.dados.agendamento.cliente.nome === 'Hugo Hook' && evC.body.dados.agendamento.inicio === '10:00' && evC.body.conta.slug === 'studio-lote-um', 'L5: agendamento pela página dispara agendamento.criado com os dados');
    await L.req('PATCH', '/api/app/webhooks/' + wh.data.webhook.id, { events: ['pagamento.registrado'] });
    waSent.length = 0;
    await L.req('PATCH', '/api/app/appointments/' + bkH.data.appointment.id, { status: 'cancelado' });
    await new Promise((r) => setTimeout(r, 300));
    ok(!waSent.some((x) => x.path === '/hook'), 'L5: evento fora da lista assinada não é enviado');
    await L.req('PATCH', '/api/app/webhooks/' + wh.data.webhook.id, { events: ['*'] });
    const whF = await L.req('POST', '/api/app/webhooks', { url: W + '/fail' });
    ok((await L.req('POST', `/api/app/webhooks/${whF.data.webhook.id}/test`)).status === 400, 'L5: teste mostra a falha quando o endereço responde erro');
    // API por chave.
    const kR = await L.req('POST', '/api/app/api-keys', { name: 'Leitura BI', scope: 'leitura' });
    const kW = await L.req('POST', '/api/app/api-keys', { name: 'Integração site', scope: 'escrita' });
    const intg = await L.req('GET', '/api/app/integrations');
    ok(kR.status === 200 && /^agk_/.test(kR.data.key) && !JSON.stringify(intg.data).includes(kR.data.key) && intg.data.keys.length === 2, 'L5: chave criada e mostrada uma vez só');
    const api = (key) => async (method, url, body) => { const r = await fetch(`http://localhost:${PORT}${url}`, { method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let data = null; try { data = await r.json(); } catch { /* */ } return { status: r.status, data }; };
    const AR = api(kR.data.key), AW = api(kW.data.key);
    ok((await api('agk_' + 'x'.repeat(40))('GET', '/api/v1/conta')).status === 401 && (await fetch(`http://localhost:${PORT}/api/v1/conta`)).status === 401, 'L5: sem chave válida, 401');
    const vc = await AR('GET', '/api/v1/conta'), vs = await AR('GET', '/api/v1/servicos');
    ok(vc.status === 200 && vc.data.conta.slug === 'studio-lote-um' && vs.data.servicos.some((x) => x.nome === 'Corte'), 'L5: API lê a conta e os serviços');
    const hr = await AR('GET', `/api/v1/horarios?data=${day(12)}&servicos=${sA.id}`);
    ok(hr.status === 200 && hr.data.horarios.length > 0 && /^\d{2}:\d{2}$/.test(hr.data.horarios[0].inicio), 'L5: API consulta horários livres');
    ok((await AR('POST', '/api/v1/agendamentos', { servicos: [sA.id], profissional: pX.data.staff.id, data: day(12), inicio: '11:00', cliente: { nome: 'Ana Api', telefone: '(27) 98888-0072' } })).status === 403, 'L5: chave de leitura não cria agendamento');
    waSent.length = 0;
    const cr = await AW('POST', '/api/v1/agendamentos', { servicos: [sA.id], profissional: pX.data.staff.id, data: day(12), inicio: '11:00', cliente: { nome: 'Ana Api', telefone: '(27) 98888-0072' } });
    ok(cr.status === 200 && cr.data.agendamento.inicio === '11:00' && cr.data.agendamento.cliente.nome === 'Ana Api', 'L5: chave de escrita cria agendamento');
    ok((await AW('POST', '/api/v1/agendamentos', { servicos: [sA.id], profissional: pX.data.staff.id, data: day(12), inicio: '11:00', cliente: { nome: 'Bia Api', telefone: '(27) 98888-0073' } })).status === 409, 'L5: API respeita conflito de horário como o painel');
    ok(await waitFor(() => waSent.find((x) => x.path === '/hook' && x.body.evento === 'agendamento.criado' && x.body.dados.agendamento.cliente.nome === 'Ana Api')), 'L5: agendamento pela API também dispara o webhook');
    const ls = await AR('GET', `/api/v1/agendamentos?de=${day(12)}&ate=${day(12)}`);
    ok(ls.status === 200 && ls.data.agendamentos.some((a) => a.id === cr.data.agendamento.id), 'L5: API lista agendamentos do período');
    const cn = await AW('PATCH', '/api/v1/agendamentos/' + cr.data.agendamento.id, { status: 'cancelado' });
    ok(cn.status === 200 && cn.data.agendamento.status === 'cancelado', 'L5: API cancela agendamento');
    ok((await AR('GET', `/api/v1/agendamentos?de=${day(1)}&ate=${day(200)}`)).status === 400, 'L5: período maior que 93 dias é recusado');
    ok((await AR('GET', '/api/v1/clientes?busca=Ana')).data.clientes.some((c) => c.nome === 'Ana Api'), 'L5: API busca clientes');
    await L.req('DELETE', '/api/app/api-keys/' + kR.data.apiKey.id);
    ok((await AR('GET', '/api/v1/conta')).status === 401, 'L5: chave revogada para de funcionar');
    const dl = await L.req('GET', `/api/app/webhooks/${wh.data.webhook.id}/deliveries`);
    ok(dl.status === 200 && dl.data.deliveries.some((d) => d.event === 'agendamento.criado' && d.status === 'enviado'), 'L5: histórico de entregas do webhook');
    // Indicações.
    const rf = await L.req('GET', '/api/app/referrals');
    ok(rf.status === 200 && /^[A-Z0-9X]{7}$/.test(rf.data.code) && rf.data.link.endsWith('/cadastro?ref=' + rf.data.code), 'L5: link de indicação da conta');
    const L3c = new Client();
    await L3c.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Indicada Beleza', ownerName: 'Ines', email: 'indicada@teste.com', password: 'SenhaIndicada2026', ref: rf.data.code });
    const rf2 = await L.req('GET', '/api/app/referrals');
    ok(rf2.data.referred.some((r) => r.name === 'Indicada Beleza' && r.status === 'em teste'), 'L5: conta indicada aparece para quem indicou');
    const ad5 = new Client(); await ad5.req('POST', '/api/auth/login', { email: 'admin@teste.com', password: 'admin12345' });
    await ad5.req('PUT', '/api/admin/referrals', { reward: '1 mês grátis por indicação que assinar' });
    const arf = await ad5.req('GET', '/api/admin/referrals');
    ok(arf.data.referrers.some((r) => r.slug === 'studio-lote-um' && r.total === 1) && (await L.req('GET', '/api/app/referrals')).data.reward.startsWith('1 mês'), 'L5: admin vê quem indicou e define a recompensa');
    // Suporte.
    const tk = await L.req('POST', '/api/app/support', { subject: 'Dúvida sobre o Pix', body: 'Como faço para trocar a chave?' });
    ok(tk.status === 200 && (await rec.req('GET', '/api/app/support')).status === 403, 'L5: dono abre chamado (recepção não acessa)');
    const as1 = await ad5.req('GET', '/api/admin/support');
    ok(as1.data.unread >= 1 && as1.data.tickets.some((x) => x.id === tk.data.ticket.id && x.tenantSlug === 'studio-lote-um'), 'L5: admin vê o chamado novo');
    await ad5.req('GET', '/api/admin/support/' + tk.data.ticket.id);
    await ad5.req('POST', '/api/admin/support/' + tk.data.ticket.id, { body: 'Em Minha página, Recebimento.' });
    const ls1 = await L.req('GET', '/api/app/support');
    const th1 = await L.req('GET', '/api/app/support/' + tk.data.ticket.id);
    ok(ls1.data.unread === 1 && ls1.data.tickets[0].status === 'respondido' && th1.data.messages.length === 2 && th1.data.messages[1].author === 'suporte', 'L5: resposta do suporte chega para a conta');
    ok((await L2c.req('GET', '/api/app/support/' + tk.data.ticket.id)).status === 404, 'L5: outra conta não vê o chamado');
    // Verificação em duas etapas.
    ok((await L.req('POST', '/api/auth/2fa/setup', { password: 'errada' })).status === 400, 'L5: configurar 2FA pede a senha');
    const su = await L.req('POST', '/api/auth/2fa/setup', { password: 'SenhaLoteUm2026' });
    ok(su.status === 200 && /^[A-Z2-7]{32}$/.test(su.data.secret) && su.data.uri.startsWith('otpauth://totp/'), 'L5: 2FA gera segredo e link para o app autenticador');
    ok((await L.req('POST', '/api/auth/2fa/enable', { code: '000000' })).status === 400, 'L5: código errado não liga o 2FA');
    const en = await L.req('POST', '/api/auth/2fa/enable', { code: totp(su.data.secret) });
    ok(en.status === 200 && en.data.recoveryCodes.length === 8, 'L5: 2FA ligado com 8 códigos de recuperação');
    const T1 = new Client();
    const lg = await T1.req('POST', '/api/auth/login', { email: 'lote1@teste.com', password: 'SenhaLoteUm2026' });
    ok(lg.status === 200 && lg.data.needTotp && lg.data.ticket && (await T1.req('GET', '/api/app/bootstrap')).status === 401, 'L5: com 2FA, a senha sozinha não abre o painel');
    ok((await T1.req('POST', '/api/auth/2fa/login', { ticket: lg.data.ticket, code: totp(su.data.secret) })).status === 401, 'L5: o mesmo código não vale duas vezes');
    const lgR = await T1.req('POST', '/api/auth/2fa/login', { ticket: lg.data.ticket, code: en.data.recoveryCodes[0] });
    ok(lgR.status === 200 && lgR.data.recoveryLeft === 7 && (await T1.req('GET', '/api/app/bootstrap')).status === 200, 'L5: código de recuperação entra e é gasto');
    const T2 = new Client();
    const lg2 = await T2.req('POST', '/api/auth/login', { email: 'lote1@teste.com', password: 'SenhaLoteUm2026' });
    ok((await T2.req('POST', '/api/auth/2fa/login', { ticket: lg2.data.ticket, code: en.data.recoveryCodes[0] })).status === 401, 'L5: código de recuperação já usado não vale');
    ok((await T2.req('POST', '/api/auth/2fa/login', { ticket: lg2.data.ticket, code: totp(su.data.secret, Date.now() + 30000) })).status === 200, 'L5: código do app autenticador entra');
    ok((await T2.req('POST', '/api/auth/2fa/login', { ticket: 'x.y', code: '123456' })).status === 401, 'L5: ticket inválido é recusado');
    const acc = (await ad5.req('GET', '/api/admin/bootstrap')).data.accounts.find((a) => a.slug === 'studio-lote-um');
    ok((await ad5.req('POST', `/api/admin/accounts/${acc.id}/disable-2fa`)).status === 200 && !(await new Client().req('POST', '/api/auth/login', { email: 'lote1@teste.com', password: 'SenhaLoteUm2026' })).data.needTotp, 'L5: admin desliga o 2FA de quem perdeu o celular');
    // ---------- v1.3.7: ramos de atividade ----------
    console.log('\nv1.3.7: ramo no cadastro e serviços sugeridos');
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    const pf = await pubC.req('GET', '/api/platform');
    ok(pf.data.niches.some((n) => n.id === 'salao') && pf.data.niches.some((n) => n.id === 'outro'), 'v1.3.7: lista de ramos para o cadastro');
    const Sal = new Client();
    await Sal.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Salão Bela Vista', ownerName: 'Bia', email: 'bela@teste.com', password: 'SenhaBela2026x', niche: 'salao' });
    const bs = (await Sal.req('GET', '/api/app/bootstrap')).data;
    ok(bs.shop.niche === 'salao' && bs.shop.starterServices === true && bs.services.some((x) => x.name === 'Escova') && !bs.services.some((x) => x.name === 'Barba'), 'v1.3.7: salão nasce com serviços de salão, marcados para revisão');
    const esc0 = bs.services.find((x) => x.name === 'Escova');
    await Sal.req('PUT', '/api/app/services/' + esc0.id, { name: 'Escova modelada', dur: 50, price: 65, desc: '' });
    ok((await Sal.req('GET', '/api/app/bootstrap')).data.shop.starterServices === false, 'v1.3.7: editar um serviço tira a marca de "sugeridos"');
    const Pet = new Client();
    await Pet.req('POST', '/api/auth/signup', { acceptTerms: true, business: 'Pet Feliz', ownerName: 'Paulo', email: 'pet@teste.com', password: 'SenhaPet2026xx', niche: 'qualquer-coisa' });
    const bp = (await Pet.req('GET', '/api/app/bootstrap')).data;
    ok(bp.shop.niche === 'outro' && bp.services.length >= 1, 'v1.3.7: ramo desconhecido vira "outro ramo" com serviços genéricos');
    ok((await Pet.req('POST', '/api/app/services/reviewed')).status === 200 && (await Pet.req('GET', '/api/app/bootstrap')).data.shop.starterServices === false, 'v1.3.7: "já revisei" tira a marca de sugeridos');
    // ---------- v1.3.8: fotos ----------
    console.log('\nv1.3.8: fotos da página (logo, banner e profissionais)');
    { const d = openTestDb(); d.prepare('DELETE FROM rate_limits').run(); d.close(); }
    // A sessão anterior do dono foi encerrada quando o admin desligou o 2FA: entra de novo.
    const LM = new Client(); await LM.req('POST', '/api/auth/login', { email: 'lote1@teste.com', password: 'SenhaLoteUm2026' });
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    ok((await LM.req('POST', '/api/app/media', { kind: 'logo', data: 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"/>').toString('base64') })).status === 400, 'v1.3.8: SVG é recusado');
    ok((await LM.req('POST', '/api/app/media', { kind: 'logo', data: 'data:image/png;base64,' + Buffer.from('<html>não é imagem</html>').toString('base64') })).status === 400, 'v1.3.8: arquivo que diz ser PNG mas não é, recusado');
    ok((await LM.req('POST', '/api/app/media', { kind: 'staff', staffId: '999999', data: PNG })).status === 404, 'v1.3.8: foto para profissional de outra conta é recusada');
    ok((await rec.req('POST', '/api/app/media', { kind: 'logo', data: PNG })).status === 403, 'v1.3.8: só o dono troca as fotos');
    const big = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(320000)]).toString('base64');
    ok((await LM.req('POST', '/api/app/media', { kind: 'logo', data: big })).status === 413, 'v1.3.8: foto acima do limite é recusada');
    const up = await LM.req('POST', '/api/app/media', { kind: 'logo', data: PNG });
    ok(up.status === 200 && /^\/api\/m\/[A-Za-z0-9_-]+$/.test(up.data.url), 'v1.3.8: logo enviada');
    const img = await fetch(`http://localhost:${PORT}${up.data.url}`);
    const imgBuf = Buffer.from(await img.arrayBuffer());
    ok(img.status === 200 && img.headers.get('content-type') === 'image/png' && /immutable/.test(img.headers.get('cache-control')) && img.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(img.headers.get('content-security-policy')) && imgBuf[0] === 0x89, 'v1.3.8: imagem servida com cache longo e sem execução');
    const cov = await LM.req('POST', '/api/app/media', { kind: 'cover', data: PNG });
    const stPhoto = await LM.req('POST', '/api/app/media', { kind: 'staff', staffId: pX.data.staff.id, data: PNG });
    const pubM = await pubC.req('GET', '/api/public/studio-lote-um');
    ok(pubM.data.shop.logoUrl === up.data.url && pubM.data.shop.coverUrl === cov.data.url && pubM.data.staff.some((x) => x.photoUrl === stPhoto.data.url), 'v1.3.8: página pública recebe logo, banner e foto do profissional');
    const up2 = await LM.req('POST', '/api/app/media', { kind: 'logo', data: PNG });
    ok(up2.data.url !== up.data.url && (await fetch(`http://localhost:${PORT}${up.data.url}`)).status === 404, 'v1.3.8: trocar a foto apaga a antiga');
    ok((await LM.req('DELETE', '/api/app/media/cover')).status === 200 && (await pubC.req('GET', '/api/public/studio-lote-um')).data.shop.coverUrl === null && (await fetch(`http://localhost:${PORT}${cov.data.url}`)).status === 404, 'v1.3.8: remover o banner');
    const auL5 = await ad5.req('GET', '/api/admin/audit');
    ok(['2fa.ligar', '2fa.desligar_pelo_admin', 'api.criar_chave', 'webhook.criar', 'dominio.verificar'].every((a) => (auL5.data.entries || []).some((e) => e.action === a)), 'L5: ações sensíveis ficam na auditoria');
  }


} catch (e) {
  failed++; console.error(e);
} finally {
  // children mistura processos (mock/servidor, com .kill()) e o catcher
  // HTTP da seção P2 (com .close()). Sem o teste, o finally quebra no
  // catcher e o servidor fica órfão segurando a porta e o pipe.
  children.forEach((c) => { try { if (typeof c.kill === 'function') c.kill(); else if (typeof c.close === 'function') c.close(); } catch { /* já tinha morrido */ } });
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }); } catch { /* Windows file lock */ }
}
console.log(`\n${passed} passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
