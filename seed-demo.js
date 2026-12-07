// Cria uma barbearia de demonstração com 6 meses de histórico e algumas contas de exemplo no admin.
// Funciona com o banco local e com o Turso (se TURSO_DATABASE_URL estiver no .env ou no ambiente).
// Uso: npm run demo            (cria se ainda não existir)
//      npm run demo -- --reset (apaga a demo anterior e recria)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './env.js';
import { openDb } from './db.js';
import { createTenant, deleteTenant } from './model.js';
import { TERMS_VERSION } from './legal.js';
import { today, addD, pd, ymd, digits, randomFromSeed } from './seed-util.js';
import { toCents } from './util.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(ROOT, '.env'));
process.env.TZ ||= 'America/Sao_Paulo';
const db = await openDb({ tursoUrl: process.env.TURSO_DATABASE_URL, tursoToken: process.env.TURSO_AUTH_TOKEN, file: process.env.DATABASE_FILE || path.join(ROOT, 'data', 'agendai.db') });
const RESET = process.argv.includes('--reset');
const DEMO_EMAIL = 'dono@barbearia.com.br', DEMO_PASS = 'demo1234';
const SAMPLE_DOMAIN = 'exemplo.agendai';

const existing = await db.get('SELECT tenant_id FROM users WHERE email = ?', DEMO_EMAIL);
if (existing && !RESET) {
  console.log('A barbearia de demonstração já existe. Use "npm run demo -- --reset" para recriar.');
  process.exit(0);
}
if (existing) await deleteTenant(db, existing.tenant_id);
for (const r of await db.all('SELECT tenant_id FROM users WHERE email LIKE ?', `%@${SAMPLE_DOMAIN}`)) await deleteTenant(db, r.tenant_id);
console.log(`Criando a demonstração no banco ${db.kind === 'turso' ? 'Turso' : 'local'}…`);

const r = randomFromSeed(20261129), pick = (a) => a[Math.floor(r() * a.length)], T = today();
const plans = await db.all('SELECT id, price FROM plans ORDER BY price');
const P = (i) => plans[Math.min(i, plans.length - 1)].id;

// Monta várias linhas num único INSERT, para ir rápido também pela internet.
async function insertMany(q, table, cols, rows, size = 200) {
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const ph = chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',');
    await q.run(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${ph}`, ...chunk.flat());
  }
}

// ---------- barbearia de demonstração ----------
const { tenantId: tid } = await createTenant(db, { name: 'Barbearia Ponto Certo', slug: 'ponto-certo', email: DEMO_EMAIL, password: DEMO_PASS, ownerName: 'Caio Mendes', planId: P(1), status: 'ativo', createdAt: addD(T, -200), termsVersion: TERMS_VERSION });
// CORREÇÃO (06/12/2026, P2/M6): a conta de demonstração já nasce com o
// e-mail confirmado, o banner de verificação não aparece na demo.
await db.run('UPDATE users SET email_verified = 1 WHERE email = ?', DEMO_EMAIL);
await db.run('UPDATE tenants SET paid_since = ?, tagline = ?, address = ?, city = ?, phone = ? WHERE id = ?', addD(T, -193),
  'Corte no horário marcado, toalha quente e navalha. Três cadeiras, três barbeiros e nada de fila.', 'Rua Sete de Setembro, 210, Centro', 'Vitória - ES', '(27) 99812-4410', tid);

const services = [];
for (const [name, dur, price, descr] of [
  ['Corte', 30, 45, 'Tesoura ou máquina, com acabamento na navalha.'], ['Barba', 20, 35, 'Toalha quente, navalha e balm.'],
  ['Corte + Barba', 45, 70, 'O combo mais pedido da casa.'], ['Pezinho', 15, 15, 'Contorno entre um corte e outro.'],
  ['Sobrancelha', 15, 20, 'Na navalha ou na pinça.'], ['Corte infantil', 30, 35, 'Até 12 anos.'],
  ['Hidratação', 30, 40, 'Para cabelo e barba ressecados.'], ['Luzes', 90, 110, 'Descoloração com matização.'],
]) services.push({ id: Number((await db.run('INSERT INTO services (tenant_id, name, dur, price, descr) VALUES (?,?,?,?,?)', tid, name, dur, toCents(price), descr)).lastInsertRowid), dur, price });
const staff = [];
for (const [name, role, c] of [['Caio Mendes', 'Degradê e desenho', 40], ['Lucas Prado', 'Barba e navalha', 35], ['Tiago Rocha', 'Corte clássico e infantil', 35]]) {
  staff.push(Number((await db.run('INSERT INTO staff (tenant_id, name, role, commission) VALUES (?,?,?,?)', tid, name, role, c)).lastInsertRowid));
}
const first = ['Rafael', 'Bruno', 'Diego', 'Mateus', 'Gustavo', 'Pedro', 'Henrique', 'Felipe', 'Leonardo', 'Thiago', 'Vinícius', 'Eduardo', 'André', 'Rodrigo', 'Marcelo', 'Igor', 'Danilo', 'Samuel', 'Renan', 'Otávio', 'Murilo', 'Júlio', 'Fábio', 'Alexandre', 'Wesley', 'Rogério', 'Paulo', 'Hugo', 'Luan', 'Davi', 'Enzo', 'Breno', 'Kauã', 'Nícolas', 'Sérgio', 'Victor', 'Emerson', 'Jonas', 'Ícaro', 'Ramon'];
const last = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Esteves', 'Freitas', 'Gomes', 'Lima', 'Moreira', 'Nunes', 'Oliveira', 'Pereira', 'Ribeiro', 'Santos', 'Teixeira', 'Vieira'];
await insertMany(db, 'clients', ['tenant_id', 'name', 'phone', 'phone_digits', 'since'], first.map((f, i) => {
  const phone = '(27) 9' + (8100 + i * 37) + '-' + String(1000 + (i * 917) % 9000).padStart(4, '0');
  return [tid, `${f} ${last[(i * 7) % last.length]}`, phone, digits(phone), addD(T, -200 + i)];
}));
const clients = (await db.all('SELECT id FROM clients WHERE tenant_id = ? ORDER BY id', tid)).map((c) => c.id);

const hours = [null, [540, 1140], [540, 1140], [540, 1140], [540, 1140], [540, 1140], [480, 1020]];
const now = new Date().getHours() * 60 + new Date().getMinutes();
const weights = [2, 2, 2, 0, 0, 0, 0, 1, 1, 3, 4, 5, 6, 7];
const appts = [], created = new Date().toISOString();
for (let d = -180; d <= 12; d++) {
  const date = addD(T, d), h = hours[pd(date).getDay()]; if (!h) continue;
  const busy = d <= 0 ? 0.72 + 0.28 * (d + 180) / 180 : Math.max(0.12, 0.75 - d * 0.06);
  for (const s of staff) {
    let t = h[0];
    for (;;) {
      t += pick([0, 0, 15, 30, 45, 60, 90]);
      const ids = [pick(weights)]; if (ids[0] === 0 && r() < 0.15) ids.push(4);
      const sv = ids.map((i) => services[i]), dur = sv.reduce((a, x) => a + x.dur, 0), price = sv.reduce((a, x) => a + x.price, 0);
      if (t + dur > h[1]) break;
      if (r() < busy) {
        const c = d < -50 && r() < 0.25 ? clients[30 + Math.floor(r() * 10)] : clients[Math.floor(r() * 30)];
        let status = 'confirmado';
        if (d < 0 || (d === 0 && t + dur <= now)) { const x = r(); status = x < 0.065 ? 'faltou' : x < 0.09 ? 'cancelado' : 'concluido'; }
        appts.push([tid, date, t, dur, s, c, JSON.stringify(sv.map((x) => x.id)), price, status, 'painel', created]);
      }
      t += dur;
    }
  }
}
await insertMany(db, 'appointments', ['tenant_id', 'date', 'start', 'dur', 'staff_id', 'client_id', 'service_ids', 'price', 'status', 'source', 'created_at'], appts.map((a) => { const c = [...a]; c[7] = toCents(c[7]); return c; }), 80);

const exps = [];
for (let m = -5; m <= 0; m++) {
  const b = new Date(pd(T).getFullYear(), pd(T).getMonth() + m, 1);
  const at = (day) => ymd(new Date(b.getFullYear(), b.getMonth(), day));
  for (const [desc, amount, day, cat, fixed] of [['Aluguel', 1800, 5, 'Estrutura', 1], ['Energia', Math.round(260 + r() * 90), 10, 'Contas', 1], ['Água', 88, 10, 'Contas', 1], ['Internet', 109.9, 12, 'Contas', 1], ['Produtos (reposição)', Math.round(300 + r() * 260), 15, 'Produtos', 0], ['Manutenção das máquinas', m % 2 ? 140 : 0, 20, 'Equipamentos', 0]]) {
    const date = at(day); if (amount > 0 && date <= T) exps.push([tid, date, desc, toCents(amount), cat, fixed]);
  }
}
await insertMany(db, 'expenses', ['tenant_id', 'date', 'descr', 'amount', 'cat', 'fixed'], exps);
await db.run('INSERT INTO blocks (tenant_id, date, staff_id, from_min, to_min, reason) VALUES (?,?,?,?,?,?)', tid, addD(T, 3), staff[1], 780, 900, 'Consulta médica');
await insertMany(db, 'reviews', ['tenant_id', 'name', 'date', 'stars', 'text'], [
  [tid, 'Bruno Almeida', addD(T, -4), 5, 'Cheguei no horário e já sentei na cadeira. O degradê do Caio é o melhor da região.'],
  [tid, 'Felipe Moreira', addD(T, -11), 5, 'Marquei pelo link em dois minutos e recebi a confirmação na hora.'],
  [tid, 'Igor Ribeiro', addD(T, -19), 4, 'Barba impecável com toalha quente. Só achei o sábado concorrido.'],
]);

// Onda 1 (v1.2.5): lista de espera e um pedido de avaliação na demo, para
// as telas novas não abrirem vazias. A lista é para um dia futuro cheio
// (a demo lota a agenda); o pedido é de um atendimento concluído recente.
const wlClient = (await db.all('SELECT id, name, phone, phone_digits FROM clients WHERE tenant_id = ? ORDER BY id LIMIT 2', tid));
const wlDate = addD(T, 2);
for (const [i, c] of wlClient.entries()) {
  await db.run(`INSERT INTO waitlist (tenant_id, date, service_id, staff_id, client_id, name, phone, phone_digits, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`, tid, wlDate, services[2].id, staff[0], c.id, c.name, c.phone, c.phone_digits, new Date().toISOString());
}
const doneAppt = await db.get(`SELECT a.* FROM appointments a WHERE a.tenant_id = ? AND a.status = 'concluido' AND a.date >= ? ORDER BY a.date DESC LIMIT 1`, tid, addD(T, -7));
if (doneAppt) {
  await db.run(`INSERT OR IGNORE INTO review_requests (tenant_id, appointment_id, client_id, link, created_at) VALUES (?,?,?,?,?)`,
    tid, doneAppt.id, doneAppt.client_id, `${process.env.PUBLIC_URL || 'http://localhost:3000'}/s/ponto-certo`, new Date().toISOString());
}

// ---------- contas de exemplo no admin (sem dados dentro) ----------
const A = [['Barbearia Dom Corte', 1, 340, 'ativo'], ['Navalha de Ouro', 2, 300, 'ativo'], ['Corte & Prosa', 1, 270, 'ativo'], ['Barbearia do Bairro', 0, 200, 'ativo'], ['Clube do Bigode', 1, 180, 'ativo'], ['Barber 027', 0, 150, 'vencido'], ['Tesoura Fina', 1, 95, 'ativo'], ['Barbearia Central', 0, 80, 'cancelado', 20], ['Lâmina Barber Club', 1, 60, 'ativo'], ['Barbearia Raiz', 1, 30, 'ativo'], ['Barbearia Nova Era', 1, 5, 'trial'], ['Bigodaria Capixaba', 0, 3, 'trial']];
for (const [i, [name, pi, age, status, cancelAgo]] of A.entries()) {
  const createdAt = addD(T, -age);
  const { tenantId } = await createTenant(db, { name, email: `conta${i}@${SAMPLE_DOMAIN}`, password: Math.random().toString(36), planId: P(pi), status, createdAt, termsVersion: TERMS_VERSION });
  if (status !== 'trial') await db.run('UPDATE tenants SET paid_since = ?, cancelled_at = ?, last_access = ? WHERE id = ?', addD(createdAt, 7), status === 'cancelado' ? addD(T, -cancelAgo) : null, addD(T, -Math.floor(r() * 6)), tenantId);
}

console.log(`Demo criada: ${appts.length} agendamentos.`);
console.log(`Painel: /app, e-mail ${DEMO_EMAIL}, senha ${DEMO_PASS}`);
console.log('Site:   /s/ponto-certo');
db.close();
