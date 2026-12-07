import { mediaUrl } from './media.js';
import crypto from 'node:crypto';
import { hashPassword } from './auth.js';
import { DEFAULT_HOURS, today, addD, diffD, digits, slugify, RESERVED_SLUGS, toReais } from './util.js';
import { conflict } from './http.js';

// ---------- conversão linha do banco → objeto da API (ids como texto) ----------
// Valores em dinheiro são guardados em centavos inteiros e saem em reais.
const S = (v) => (v == null ? null : String(v));
export const mapService = (r) => ({ id: S(r.id), name: r.name, dur: r.dur, price: toReais(r.price), desc: r.descr, active: !!r.active, returnDays: r.return_days ?? null });
export const mapStaff = (r, serviceIds) => ({ id: S(r.id), name: r.name, role: r.role, commission: r.commission, active: !!r.active, photoUrl: mediaUrl(r.photo_media),
  hours: r.hours ? JSON.parse(r.hours) : null, serviceIds: serviceIds || [] });
// Serviços de cada profissional (lista vazia = faz todos).
export async function staffServiceMap(db, tenantId) {
  const m = new Map();
  for (const l of await db.all('SELECT staff_id, service_id FROM staff_services WHERE tenant_id = ?', tenantId)) {
    const k = String(l.staff_id); if (!m.has(k)) m.set(k, []); m.get(k).push(String(l.service_id));
  }
  return m;
}
// v1.3.2 (lote 2): dados de recebimento, só para o dono no painel.
export const mapShopPrivate = (t) => ({ ...mapShop(t), niche: nicheOf(t.niche), nicheLabel: (NICHES[nicheOf(t.niche)] || {}).label, starterServices: !!t.starter_services, payment: {
  pixKey: t.pix_key || '', pixKeyType: t.pix_key_type || '', pixName: t.pix_name || '', pixCity: t.pix_city || '',
  depositMode: t.deposit_mode || 'nenhum', depositValue: t.deposit_mode === 'fixo' ? toReais(t.deposit_value || 0) : (t.deposit_value || 0), depositPolicy: t.deposit_policy || '',
} });
// Sinal de um agendamento em centavos (0 = sem sinal). Percentual sobre o
// preço ou valor fixo (limitado ao preço). Sem chave Pix, não há sinal.
export function depositFor(t, priceCents) {
  if (!t.pix_key || !priceCents) return 0;
  if (t.deposit_mode === 'percentual') return Math.max(0, Math.min(priceCents, Math.round(priceCents * (Number(t.deposit_value) || 0) / 100)));
  if (t.deposit_mode === 'fixo') return Math.max(0, Math.min(priceCents, Number(t.deposit_value) || 0));
  return 0;
}
// v1.3.1 (lote 1): link de autoatendimento do cliente (/a/<token>).
export const newManageToken = () => crypto.randomBytes(18).toString('base64url');
const tagsOf = (r) => { try { const t = JSON.parse(r.tags || '[]'); return Array.isArray(t) ? t : []; } catch { return []; } };
export const mapClient = (r) => ({ id: S(r.id), name: r.name, phone: r.phone, since: r.since, tags: tagsOf(r), source: r.source || '', utmSource: r.utm_source || '', utmCampaign: r.utm_campaign || '', waOptOut: !!r.wa_opt_out });
// Etiquetas: até 8 por cliente, curtas, sem duplicar (sem diferenciar maiúsculas).
export function cleanTags(raw) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const t = String(x || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (t && !out.some((y) => y.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, 8);
}
// Perguntas antes do atendimento (definidas pelo estabelecimento).
export function cleanQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 8).map((q, i) => {
    const label = String(q?.label || '').trim().slice(0, 120);
    const type = ['texto', 'sim_nao', 'opcoes'].includes(q?.type) ? q.type : 'texto';
    const options = type === 'opcoes' ? (Array.isArray(q.options) ? q.options : String(q.options || '').split('\n')).map((o) => String(o).trim().slice(0, 60)).filter(Boolean).slice(0, 10) : [];
    return { id: String(q?.id || 'q' + (i + 1)).replace(/[^a-z0-9_]/gi, '').slice(0, 12) || 'q' + (i + 1), label, type, options, required: !!q?.required };
  }).filter((q) => q.label && (q.type !== 'opcoes' || q.options.length >= 2));
}
export const mapAppt = (r) => ({
  id: S(r.id), date: r.date, start: r.start, dur: r.dur, staffId: S(r.staff_id), clientId: S(r.client_id),
  serviceIds: JSON.parse(r.service_ids).map(String), price: toReais(r.price), status: r.status, source: r.source,
  statusAt: r.status_at || null, overbook: !!r.overbook, bookedName: r.booked_name || null, confirmedAt: r.confirmed_at || null,
  checkedInAt: r.checked_in_at || null, calledAt: r.called_at || null, commissionPct: r.commission_pct ?? null, deposit: toReais(r.deposit_cents || 0), depositStatus: r.deposit_status || 'nao_exigido',
  clientPackageId: S(r.client_package_id), answers: r.answers ? JSON.parse(r.answers) : null,
});
export const mapPackage = (r) => ({ id: S(r.id), name: r.name, serviceId: S(r.service_id), sessions: r.sessions, price: toReais(r.price), validDays: r.valid_days, active: !!r.active });
export const mapQuote = (r) => ({ id: S(r.id), clientId: S(r.client_id), items: JSON.parse(r.items || '[]').map((i) => ({ ...i, price: toReais(i.price) })), total: toReais(r.total), notes: r.notes || '',
  token: r.token, status: r.status, validUntil: r.valid_until, createdAt: r.created_at, decidedAt: r.decided_at || null, declineReason: r.decline_reason || null });
// Saldo de um pacote vendido: concluído e falta consomem, confirmado reserva.
export async function packageBalance(q, cp) {
  const r = await q.get(`SELECT
      SUM(CASE WHEN status IN ('concluido','faltou') THEN 1 ELSE 0 END) used,
      SUM(CASE WHEN status = 'confirmado' THEN 1 ELSE 0 END) reserved
    FROM appointments WHERE client_package_id = ?`, cp.id);
  const used = r?.used || 0, reserved = r?.reserved || 0;
  return { used, reserved, left: Math.max(0, cp.sessions - used - reserved) };
}
export const mapClientPackage = (r, bal) => ({ id: S(r.id), clientId: S(r.client_id), name: r.name, serviceId: S(r.service_id), sessions: r.sessions, price: toReais(r.price),
  soldOn: r.sold_on, expiresOn: r.expires_on, status: r.status, used: bal?.used ?? 0, reserved: bal?.reserved ?? 0, left: bal?.left ?? r.sessions });
export const mapPayment = (r) => ({ id: S(r.id), appointmentId: S(r.appointment_id), clientId: S(r.client_id), amount: toReais(r.amount), method: r.method, kind: r.kind,
  cashGiven: r.cash_given == null ? null : toReais(r.cash_given), change: r.cash_given == null ? null : toReais(r.cash_given - r.amount), note: r.note || '',
  receivedAt: r.received_at, date: r.date, userId: S(r.user_id), voidedAt: r.voided_at || null, voidReason: r.void_reason || null });
export const mapBlock = (r) => ({ id: S(r.id), date: r.date, staffId: S(r.staff_id), from: r.from_min, to: r.to_min, reason: r.reason });
export const mapExpense = (r) => ({ id: S(r.id), date: r.date, desc: r.descr, amount: toReais(r.amount), cat: r.cat, fixed: !!r.fixed });
export const mapReview = (r) => ({ id: S(r.id), name: r.name, date: r.date, stars: r.stars, text: r.text, source: r.source === 'cliente' ? 'cliente' : 'dono' });
export const mapPlan = (r) => ({ id: S(r.id), name: r.name, price: toReais(r.price), units: r.units, features: JSON.parse(r.features), active: !!r.active, highlight: !!r.highlight });
// v1.3.5 (lote 5): personalização da página pública. Cores vêm de uma
// lista fechada (a CSP não aceita estilo em linha, cada cor é uma classe).
export const SITE_COLORS = ['azul', 'verde', 'roxo', 'rosa', 'laranja', 'vermelho', 'grafite', 'dourado'];
export function cleanSite(raw = {}) {
  const b = raw && typeof raw === 'object' ? raw : {};
  const bool = (v, d) => (v === undefined ? d : !!v);
  const ig = String(b.instagram || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');
  return {
    color: SITE_COLORS.includes(b.color) ? b.color : 'azul',
    hero: b.hero === 'escuro' ? 'escuro' : 'claro',
    about: String(b.about || '').trim().slice(0, 600),
    instagram: /^[A-Za-z0-9._]{1,30}$/.test(ig) ? ig : '',
    bookLabel: String(b.bookLabel || '').trim().slice(0, 30),
    showPrices: bool(b.showPrices, true), showTeam: bool(b.showTeam, true), showReviews: bool(b.showReviews, true), showMap: bool(b.showMap, true),
  };
}
export const siteOf = (t) => { try { return cleanSite(JSON.parse(t.site || '{}')); } catch { return cleanSite({}); } };
export const mapShop = (t) => ({ site: siteOf(t), logoUrl: mediaUrl(t.logo_media), coverUrl: mediaUrl(t.cover_media), name: t.name, slug: t.slug, tagline: t.tagline, address: t.address, city: t.city, phone: t.phone, hours: JSON.parse(t.hours), googleReviewUrl: t.google_review_url || '',
  rules: { timezone: t.timezone || 'America/Sao_Paulo', slotStep: t.slot_step ?? 15, bufferMin: t.buffer_min ?? 0, minNoticeMin: t.min_notice_min ?? 10, maxDays: t.max_days ?? 60, cancelHours: t.cancel_hours ?? 2 },
  deposit: t.pix_key && t.deposit_mode !== 'nenhum' ? { mode: t.deposit_mode, value: t.deposit_mode === 'fixo' ? toReais(t.deposit_value || 0) : (t.deposit_value || 0), policy: t.deposit_policy || '' } : null,
  questions: (() => { try { return JSON.parse(t.questions || '[]'); } catch { return []; } })() });

// Apaga uma barbearia e tudo que é dela, na ordem que respeita as chaves estrangeiras.
// As tabelas da Onda 1 vêm primeiro: reminder_sends e review_requests
// apontam para agendamentos/clientes/avaliações, e a lista de espera aponta
// para clientes, serviços e profissionais, todas precisam sair antes das
// tabelas que referenciam.
export const TENANT_TABLES = ['media', 'support_messages', 'support_tickets', 'webhook_deliveries', 'tenant_webhooks', 'api_keys', 'wa_messages', 'wa_configs', 'reminder_sends', 'review_requests', 'payments', 'quotes', 'waitlist', 'appointments', 'client_packages', 'packages', 'blocks', 'clients', 'expenses', 'reviews', 'staff_services', 'services', 'staff', 'users', 'reminder_rules'];
export async function deleteTenant(db, tid) {
  await db.tx(async (t) => {
    // CORREÇÃO (05/12/2026, P0/H6): as sessões seguem os usuários; apaga
    // antes deles (no caminho Turso as FKs não valem, então o CASCADE não
    // bastaria).
    await t.run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ?)', tid);
    for (const tbl of TENANT_TABLES) await t.run(`DELETE FROM ${tbl} WHERE tenant_id = ?`, tid);
    await t.run('DELETE FROM tenants WHERE id = ?', tid);
  });
}

// ---------- inquilinos (cada barbearia é um inquilino) ----------
export async function uniqueSlug(db, base, ignoreTenantId = 0) {
  let s = slugify(base) || 'meu-negocio';
  if (RESERVED_SLUGS.has(s)) s += '-1';
  let candidate = s, i = 2;
  while (await db.get('SELECT id FROM tenants WHERE slug = ? AND id != ?', candidate, ignoreTenantId)) candidate = `${s}-${i++}`;
  return candidate;
}

// v1.3.7: ramos de atividade. No cadastro a pessoa escolhe o ramo e a conta
// já nasce com serviços sugeridos (nome, duração em minutos e preço em
// centavos), que o dono revisa em Serviços. São só pontos de partida.
export const NICHES = {
  barbearia: { label: 'Barbearia', services: [['Corte masculino', 30, 4500], ['Barba', 30, 3500], ['Corte e barba', 60, 7500], ['Pezinho', 15, 1500], ['Sobrancelha', 15, 1500]] },
  salao: { label: 'Salão de beleza', services: [['Corte feminino', 60, 8000], ['Escova', 45, 6000], ['Coloração', 120, 18000], ['Hidratação', 45, 7000], ['Mechas', 180, 28000]] },
  estetica: { label: 'Estética e depilação', services: [['Limpeza de pele', 60, 15000], ['Drenagem linfática', 60, 12000], ['Massagem modeladora', 60, 13000], ['Depilação com cera (pernas)', 45, 7000], ['Peeling', 45, 18000]] },
  unhas: { label: 'Manicure e pedicure', services: [['Manicure', 40, 3500], ['Pedicure', 50, 4000], ['Mão e pé', 90, 7000], ['Esmaltação em gel', 60, 7000], ['Alongamento em gel', 120, 15000]] },
  sobrancelha: { label: 'Sobrancelha e cílios', services: [['Design de sobrancelha', 30, 4000], ['Design com henna', 45, 5500], ['Extensão de cílios fio a fio', 120, 15000], ['Manutenção de cílios', 60, 9000], ['Lash lifting', 60, 12000]] },
  massoterapia: { label: 'Massoterapia', services: [['Massagem relaxante', 60, 12000], ['Massagem terapêutica', 60, 14000], ['Pedras quentes', 75, 16000], ['Quick massage', 20, 5000]] },
  tatuagem: { label: 'Tatuagem e piercing', services: [['Avaliação e orçamento', 30, 0], ['Sessão de tatuagem (até 2h)', 120, 40000], ['Retoque', 60, 15000], ['Piercing', 30, 8000]] },
  pet: { label: 'Banho e tosa (pet)', services: [['Banho, porte pequeno', 60, 5000], ['Banho e tosa, porte pequeno', 90, 8000], ['Banho, porte médio', 75, 7000], ['Tosa higiênica', 30, 4000], ['Hidratação de pelos', 30, 3500]] },
  aulas: { label: 'Aulas e personal', services: [['Aula experimental', 60, 0], ['Aula individual', 60, 10000], ['Avaliação física', 45, 8000], ['Aula em dupla', 60, 14000]] },
  terapias: { label: 'Terapias e consultório', services: [['Primeira consulta', 60, 20000], ['Sessão', 50, 15000], ['Retorno', 30, 0]] },
  outro: { label: 'Outro ramo', services: [['Atendimento', 60, 10000], ['Avaliação', 30, 0]] },
};
export const nicheOf = (v) => (NICHES[v] ? v : 'outro');

// termsVersion (v1.3.0/P0-6): versão dos Termos/Aviso aceita no cadastro.
// Contas criadas pelo admin nascem sem aceite: o dono aceita no 1º acesso.
export async function createTenant(db, { name, slug, email, password, ownerName = '', planId, status = 'trial', createdAt = today(), niche = 'barbearia', termsVersion = null, starter = false }) {
  if (await db.get('SELECT id FROM users WHERE email = ?', email)) throw conflict('Já existe uma conta com esse e-mail. Entre com ele ou use outro.');
  const finalSlug = await uniqueSlug(db, slug || name);
  const plan = planId || (await db.get('SELECT id FROM plans WHERE active = 1 ORDER BY highlight DESC, price ASC LIMIT 1'))?.id || null;
  const passHash = hashPassword(password);
  try {
    return await db.tx(async (t) => {
      const r = await t.run(`INSERT INTO tenants (slug, name, niche, plan_id, status, created_at, last_access, hours) VALUES (?,?,?,?,?,?,?,?)`,
        finalSlug, name, niche, plan, status, createdAt, createdAt, JSON.stringify(DEFAULT_HOURS));
      const tenantId = Number(r.lastInsertRowid);
      await t.run('INSERT INTO users (tenant_id, name, email, pass_hash, role, created_at, terms_version, terms_accepted_at) VALUES (?,?,?,?,?,?,?,?)',
        tenantId, ownerName, email, passHash, 'owner', createdAt, termsVersion, termsVersion ? new Date().toISOString() : null);
      // v1.3.7: serviços sugeridos pelo ramo (só no cadastro e na criação pelo admin).
      if (starter) {
        for (const [sname, dur, price] of (NICHES[niche] || NICHES.outro).services) {
          await t.run('INSERT INTO services (tenant_id, name, dur, price, descr, active) VALUES (?,?,?,?,?,1)', tenantId, sname, dur, price, '');
        }
        await t.run('UPDATE tenants SET starter_services = 1 WHERE id = ?', tenantId);
      }
      return { tenantId, slug: finalSlug };
    });
  } catch (e) {
    // Dois cadastros com o mesmo e-mail ao mesmo tempo: a checagem acima
    // passa nos dois, e o UNIQUE da tabela barra o segundo. Vira 409,
    // não 500.
    if (String(e.message || '').includes('UNIQUE constraint failed: users.email')) {
      throw conflict('Já existe uma conta com esse e-mail. Entre com ele ou use outro.');
    }
    if (String(e.message || '').includes('UNIQUE constraint failed: tenants.slug')) {
      throw conflict('Esse endereço de link já foi usado. Escolha outro nome para o estabelecimento.');
    }
    throw e;
  }
}

// Teste grátis vencido vira "vencido" na primeira vez que alguém olha.
export async function refreshStatus(db, t, brand) {
  if (t.status === 'trial' && diffD(today(), t.created_at) >= brand.trialDays) {
    await db.run("UPDATE tenants SET status = 'vencido' WHERE id = ?", t.id);
    t.status = 'vencido';
  }
  return t;
}
// Expiração em lote: vira todos os trials vencidos de uma vez, em vez de
// só quando alguém olha a conta. Chamado no boot e, no máximo, a cada
// 10 minutos por processo (ver core.js). Retorna quantas contas venceram.
export async function expireTrials(db, brand) {
  const cutoff = addD(today(), -Number(brand.trialDays || 0));
  const r = await db.run("UPDATE tenants SET status = 'vencido' WHERE status = 'trial' AND created_at <= ?", cutoff);
  return Number(r.changes || 0);
}
export const canBook = (t) => ['trial', 'ativo', 'cortesia'].includes(t.status);
export const trialLeft = (t, brand) => (t.status === 'trial' ? Math.max(0, brand.trialDays - diffD(today(), t.created_at)) : null);

// CORREÇÃO (v1.3.0/P0-3): updateName = false no site público. Antes, quem
// soubesse o telefone de um cliente trocava o nome do cadastro dele pelo
// formulário de agendamento. Agora só o painel (o dono, logado) atualiza o
// cadastro; o nome digitado no site fica guardado no agendamento
// (appointments.booked_name) e o painel mostra a diferença.
export const sameName = (a, b) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b || '').trim().toLowerCase().replace(/\s+/g, ' ');
export async function findOrCreateClient(db, tenantId, name, phone, { updateName = true, source = '', utmSource = '', utmCampaign = '' } = {}) {
  const d = digits(phone);
  if (d) {
    const c = await db.get('SELECT * FROM clients WHERE tenant_id = ? AND phone_digits = ?', tenantId, d);
    if (c) {
      // Painel: o mesmo telefone com nome diferente atualiza o cadastro (o
      // cliente pode ter mudado de nome). Site público: nunca altera.
      if (updateName && name && name !== c.name) {
        await db.run('UPDATE clients SET name = ?, phone = ? WHERE id = ?', name, phone || c.phone, c.id);
        c.name = name; c.phone = phone || c.phone;
      }
      return c;
    }
  }
  try {
    // v1.3.3: origem do cliente (site, painel, balcão, importação) e UTM da
    // página de agendamento, gravadas só na criação.
    const r = await db.run('INSERT INTO clients (tenant_id, name, phone, phone_digits, since, source, utm_source, utm_campaign) VALUES (?,?,?,?,?,?,?,?)', tenantId, name, phone || '', d, today(), source, utmSource.slice(0, 40), utmCampaign.slice(0, 60));
    return { id: Number(r.lastInsertRowid), tenant_id: tenantId, name, phone: phone || '', phone_digits: d, since: today(), tags: '[]', source, utm_source: utmSource, utm_campaign: utmCampaign };
  } catch (e) {
    // Corrida: outro agendamento criou o mesmo telefone no meio do caminho.
    // O UNIQUE barra o segundo INSERT; rebusca e devolve o que já existe.
    if (d && String(e.message || '').includes('UNIQUE constraint failed')) {
      const c = await db.get('SELECT * FROM clients WHERE tenant_id = ? AND phone_digits = ?', tenantId, d);
      if (c) return c;
    }
    throw e;
  }
}

// Etapa de ativação de cada conta, para o funil do admin.
export function accountStage(row) {
  const hours = JSON.parse(row.hours || '[]');
  if (row.paid_since) return 5;
  if (row.appt_count > 0) return 4;
  if (row.service_count > 0 && row.staff_count > 0 && hours.some(Boolean)) return 3;
  if (row.service_count > 0 && row.staff_count > 0) return 2;
  if (row.service_count > 0) return 1;
  return 0;
}
