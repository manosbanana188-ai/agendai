// Onda 1 (05/12/2026), fechar o ciclo anti-falta: lembretes automáticos,
// lista de espera, solicitação automática de avaliações e relatórios de
// no-show. Pesquisa em research_notes/informacoes-importantes-.../report.md
// (Parte 2, itens #1, #3, #5, #6 e roadmap Onda 1).
//
// Entrega: o envio de verdade é o webhook que já existe (notify.js, HMAC).
// NÃO há provedor de WhatsApp neste código e nada é enviado de verdade sem
// NOTIFY_WEBHOOK_URL configurado: sem canal, o envio fica marcado como
// 'sem_canal' e o painel explica como conectar. A Meta cobra mensagens de
// serviço a partir de 01/10/2026, após 1.000 gratuitas/mês por número.
// Ver o README antes de ligar o canal em produção.
import crypto from 'node:crypto';
import { varsFor } from './wa.js';
import { today, addD, diffD, hm, localIso, shiftIso, toReais } from './util.js';

const S = (v) => (v == null ? null : String(v));
export const REMINDER_KINDS = { confirmacao: 'Confirmação imediata', vespera: 'Lembrete na véspera', duas_horas: 'Lembrete 2h antes' };
export const DEFAULT_RULES = { confirmNow: true, dayBefore: true, twoHours: true, reviewRequest: true };

export const mapReminderRule = (r) => r
  ? { confirmNow: !!r.confirm_now, dayBefore: !!r.day_before, twoHours: !!r.two_hours, reviewRequest: !!r.review_request }
  : { ...DEFAULT_RULES };
export const mapReminderSend = (r) => ({
  id: S(r.id), appointmentId: S(r.appointment_id), kind: r.kind, kindLabel: REMINDER_KINDS[r.kind] || r.kind,
  scheduledFor: r.scheduled_for, status: r.status, sentAt: r.sent_at || null, error: r.error || null,
  date: r.date || null, start: r.start ?? null, clientName: r.client_name || null, clientPhone: r.client_phone || null,
  staffName: r.staff_name || null, services: r.services || null,
});
export const mapWaitlist = (r) => ({
  id: S(r.id), date: r.date, serviceId: S(r.service_id), staffId: S(r.staff_id), clientId: S(r.client_id),
  name: r.name, phone: r.phone, status: r.status, createdAt: r.created_at, offeredAt: r.offered_at || null,
  serviceName: r.service_name || null, staffName: r.staff_name || null,
});
export const mapReviewRequest = (r) => ({
  id: S(r.id), appointmentId: S(r.appointment_id), clientId: S(r.client_id), status: r.status,
  link: r.link || '', createdAt: r.created_at, sentAt: r.sent_at || null,
  clientName: r.client_name || null, date: r.date || null, start: r.start ?? null,
  attempts: r.attempts || 0, error: r.error || null, nextTryAt: r.next_try_at || null,
});

// ---------- regras de lembrete ----------
export async function getRules(db, tid) {
  return mapReminderRule(await db.get('SELECT * FROM reminder_rules WHERE tenant_id = ?', tid));
}
export async function setRules(db, tid, rules) {
  const r = {
    confirmNow: rules.confirmNow ? 1 : 0, dayBefore: rules.dayBefore ? 1 : 0,
    twoHours: rules.twoHours ? 1 : 0, reviewRequest: rules.reviewRequest ? 1 : 0,
  };
  await db.run(`INSERT INTO reminder_rules (tenant_id, confirm_now, day_before, two_hours, review_request, updated_at)
    VALUES (?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET confirm_now = excluded.confirm_now, day_before = excluded.day_before,
    two_hours = excluded.two_hours, review_request = excluded.review_request, updated_at = excluded.updated_at`,
    tid, r.confirmNow, r.dayBefore, r.twoHours, r.reviewRequest, new Date().toISOString());
  // Regra desligada apaga os envios pendentes daquele tipo; regra ligada
  // agenda os que faltam nos agendamentos confirmados dos próximos 60 dias.
  await syncReminders(db, tid);
  return getRules(db, tid);
}

// Quando cada lembrete deve sair, em 'YYYY-MM-DDTHH:MM' no fuso da agenda.
// Véspera = dia anterior às 18:00 (padrão brasileiro: pedir o SIM na véspera);
// 2h antes = início do atendimento menos 2h (só quando o atendimento começa
// depois das 02:00, antes disso não há "2h antes" no mesmo dia).
export function scheduledFor(kind, appt, tz) {
  if (kind === 'confirmacao') return localIso(new Date(), tz);
  if (kind === 'vespera') return `${addD(appt.date, -1)}T18:00`;
  if (kind === 'duas_horas') return appt.start >= 120 ? shiftIso(`${appt.date}T${hm(appt.start)}`, -120) : null;
  return null;
}

// Agenda os lembretes de um agendamento conforme as regras vigentes.
// INSERT OR IGNORE: a UNIQUE (tenant, agendamento, tipo) impede duplicata
// quando o mesmo agendamento passa por aqui duas vezes (ex.: remarcação).
// CORREÇÃO (06/12/2026, v1.3.0/P0-2): lembrete cujo horário já passou não é
// criado. Antes, agendar às 10:00 para as 11:00 do mesmo dia criava
// confirmação + véspera (ontem 18:00) + 2h antes (09:00), e as três saíam
// juntas na mesma rodada. Agora só nasce o que ainda está no futuro; a
// confirmação imediata é a exceção (ela é "agora" por definição).
export function reminderIsDue(kind, when, now = localIso()) {
  if (!when) return false;
  if (kind === 'confirmacao') return true;
  return when > now;
}
const tzOf = async (q, tid) => (await q.get('SELECT timezone FROM tenants WHERE id = ?', tid))?.timezone || undefined;
export async function scheduleRemindersForAppt(q, tid, appt, tz) {
  if (tz === undefined) tz = await tzOf(q, tid);
  const rules = await getRules(q, tid);
  const kinds = [];
  if (rules.confirmNow) kinds.push('confirmacao');
  if (rules.dayBefore) kinds.push('vespera');
  if (rules.twoHours) kinds.push('duas_horas');
  const now = new Date().toISOString(), nowLocal = localIso(new Date(), tz);
  for (const kind of kinds) {
    const when = scheduledFor(kind, appt, tz);
    if (reminderIsDue(kind, when, nowLocal)) await q.run('INSERT OR IGNORE INTO reminder_sends (tenant_id, appointment_id, kind, scheduled_for, created_at) VALUES (?,?,?,?,?)', tid, appt.id, kind, when, now);
  }
  return q.all('SELECT * FROM reminder_sends WHERE tenant_id = ? AND appointment_id = ? ORDER BY scheduled_for', tid, appt.id);
}

// Reconcilia os envios pendentes com as regras atuais, para os agendamentos
// confirmados dos próximos 60 dias (janela do bootstrap).
// A confirmação imediata NÃO entra aqui, e isso é deliberado, em dois
// sentidos: (1) no agendamento, ela nasce na hora (scheduleRemindersForAppt);
// (2) na remarcação individual, ela é recriada (rescheduleReminders), porque
// o cliente precisa saber da nova data. O que o lote NÃO faz é criar
// confirmação para dezenas de agendamentos antigos de uma vez: mandaria uma
// chuva de mensagens atrasadas. Véspera e 2h antes, sim, são (re)agendados
// para quem ainda vai ser atendido.
export async function syncReminders(db, tid) {
  const tz = await tzOf(db, tid);
  const rules = await getRules(db, tid);
  const enabled = Object.entries({ confirmacao: rules.confirmNow, vespera: rules.dayBefore, duas_horas: rules.twoHours })
    .filter(([, on]) => on).map(([k]) => k);
  const disabled = Object.entries({ confirmacao: rules.confirmNow, vespera: rules.dayBefore, duas_horas: rules.twoHours })
    .filter(([, on]) => !on).map(([k]) => k);
  if (disabled.length) {
    await db.run(`DELETE FROM reminder_sends WHERE tenant_id = ? AND status = 'agendado' AND kind IN (${disabled.map(() => '?').join(',')})`, tid, ...disabled);
  }
  const syncKinds = enabled.filter((k) => k !== 'confirmacao');
  const appts = await db.all("SELECT id, date, start FROM appointments WHERE tenant_id = ? AND status = 'confirmado' AND date >= ? AND date <= ?", tid, today(tz), addD(today(tz), 400));
  if (!appts.length || !syncKinds.length) return { enabled, scheduledFor: appts.length };
  const existing = await db.all("SELECT appointment_id, kind FROM reminder_sends WHERE tenant_id = ? AND status = 'agendado'", tid);
  const have = new Set(existing.map((r) => r.appointment_id + ':' + r.kind));
  const now = new Date().toISOString(), nowLocal = localIso(new Date(), tz);
  const rows = [];
  for (const a of appts) {
    for (const kind of syncKinds) {
      if (have.has(a.id + ':' + kind)) continue;
      const when = scheduledFor(kind, a);
      if (reminderIsDue(kind, when, nowLocal)) rows.push([tid, a.id, kind, when, now]);
    }
  }
  // INSERT em lotes de 100: centenas de envios numa só ida ao banco, para
  // não pesar no Turso quando o dono liga uma regra com a agenda cheia.
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    await db.run(`INSERT OR IGNORE INTO reminder_sends (tenant_id, appointment_id, kind, scheduled_for, created_at) VALUES ${chunk.map(() => '(?,?,?,?,?)').join(',')}`, ...chunk.flat());
  }
  return { enabled, scheduledFor: appts.length };
}

// Agendamento cancelado: os lembretes pendentes dele não saem mais.
export async function cancelReminders(q, tid, apptId) {
  await q.run("UPDATE reminder_sends SET status = 'cancelado' WHERE tenant_id = ? AND appointment_id = ? AND status = 'agendado'", tid, apptId);
}
// Agendamento remarcado: apaga os pendentes e agenda de novo na data nova.
export async function rescheduleReminders(q, tid, appt, tz) {
  await q.run("DELETE FROM reminder_sends WHERE tenant_id = ? AND appointment_id = ? AND status = 'agendado'", tid, appt.id);
  return scheduleRemindersForAppt(q, tid, appt, tz);
}

// ---------- pedidos de avaliação ----------
// Cria o pedido quando o atendimento é concluído, só se a regra de
// avaliação estiver ligada. INSERT OR IGNORE: concluir, desfazer e concluir
// de novo não cria dois pedidos para o mesmo atendimento.
// CORREÇÃO (06/12/2026, P1/M9): o walk-in passa o agendamento mapeado
// (mapAppt), que traz clientId e não client_id, o INSERT OR IGNORE
// engolia o NULL em silêncio e o pedido nunca nascia. Agora aceita os dois.
// v1.3.0/P0-5: cada pedido ganha um token aleatório e o link aponta para a
// página de avaliação daquele atendimento (/avaliar/<token>), não mais para
// a página do estabelecimento (que não tinha onde avaliar). `base` é a
// origem pública do sistema (PUBLIC_URL ou o endereço da requisição).
export const newReviewToken = () => crypto.randomBytes(24).toString('base64url');
export const reviewLink = (base, token) => `${String(base || '').replace(/\/+$/, '')}/avaliar/${token}`;
export async function createReviewRequest(q, tid, appt, base) {
  const rules = await getRules(q, tid);
  if (!rules.reviewRequest) return null;
  const clientId = appt.client_id ?? appt.clientId;
  if (!clientId) return null;
  const token = newReviewToken();
  await q.run(`INSERT OR IGNORE INTO review_requests (tenant_id, appointment_id, client_id, link, created_at, token)
    VALUES (?,?,?,?,?,?)`, tid, appt.id, clientId, reviewLink(base, token), new Date().toISOString(), token);
  return q.get('SELECT * FROM review_requests WHERE tenant_id = ? AND appointment_id = ?', tid, appt.id);
}
// Desfazer um "concluído" cancela o pedido que ainda não foi enviado; o
// que já foi enviado (ou respondido) fica como está, não dá para "desenviar".
export async function cancelReviewRequest(q, tid, apptId) {
  await q.run("DELETE FROM review_requests WHERE tenant_id = ? AND appointment_id = ? AND status IN ('pendente','sem_canal','falhou')", tid, apptId);
}

// v1.3.0/P0-5: o casamento por nome (depoimento digitado pelo dono marcava
// o pedido como respondido) foi removido. O pedido só vira 'respondido'
// quando o próprio cliente envia a avaliação pelo link (api-public.js).

// ---------- processamento dos envios ----------
// Percorre os lembretes vencidos e os pedidos de avaliação pendentes e tenta
// entregá-los pelo webhook. Sem canal configurado, marca 'sem_canal' (nunca
// finge que enviou); com canal, 'enviado' só quando o POST volta 2xx,
// qualquer falha vira 'falhou' e pode ser reenviada no painel. Cada envio é
// independente: um erro não trava os demais. Chamado sob demanda (ao abrir
// Lembretes) e, no máximo, a cada 5 min por processo (ver core.js).
// CORREÇÃO (06/12/2026, P1/H9): claim atômico, antes de enviar, a linha é
// marcada com claimed_at num UPDATE condicional; só quem consegue a marca
// processa a linha. Sem isso, duas instâncias (Vercel) liam a mesma lista e
// mandavam o mesmo lembrete duas vezes. A marca expira em 10 min: se o
// processo morrer no meio do envio, outro pode assumir na próxima rodada.
// CORREÇÃO (06/12/2026, P1/M12): o pedido de avaliação falhado não fica mais
// 'pendente' para sempre sem ninguém saber, cada falha soma uma tentativa e
// agenda a próxima com backoff (15min, 30min, 1h, 2h); na 5ª falha vira
// 'falhou' e o painel oferece o reenvio manual.
const CLAIM_TTL_MS = 10 * 60e3;
const REVIEW_MAX_ATTEMPTS = 5;
const REVIEW_BACKOFF_MIN = (n) => Math.min(15 * 2 ** n, 24 * 60); // 15min, 30min, 1h, 2h... teto 24h
async function failReviewRequest(db, r, error, tz) {
  const attempts = (r.attempts || 0) + 1;
  if (attempts >= REVIEW_MAX_ATTEMPTS) {
    await db.run("UPDATE review_requests SET status = 'falhou', attempts = ?, error = ?, next_try_at = NULL, claimed_at = NULL WHERE id = ?", attempts, error, r.id);
  } else {
    await db.run("UPDATE review_requests SET attempts = ?, error = ?, next_try_at = ?, claimed_at = NULL WHERE id = ?",
      attempts, error, shiftIso(localIso(new Date(), tz), REVIEW_BACKOFF_MIN(attempts - 1)), r.id);
  }
}
// v1.3.1 (lote 1): os horários dos lembretes são "ingênuos" no fuso de cada
// estabelecimento, então o processamento roda uma vez por fuso, comparando
// com o "agora" daquele fuso.
export async function processDue(db, notify, webhookConfigured, opts = {}) {
  const out = { reminders: { sent: 0, failed: 0, noChannel: 0 }, reviews: { sent: 0, failed: 0, noChannel: 0 } };
  const zones = (await db.all('SELECT DISTINCT timezone FROM tenants')).map((r) => r.timezone || 'America/Sao_Paulo');
  for (const tz of zones.length ? zones : ['America/Sao_Paulo']) {
    const r = await processDueTz(db, notify, webhookConfigured, tz, opts);
    for (const k of ['reminders', 'reviews']) for (const f of ['sent', 'failed', 'noChannel']) out[k][f] += r[k][f];
  }
  return out;
}
async function processDueTz(db, notify, webhookConfigured, tz, opts) {
  const out = { reminders: { sent: 0, failed: 0, noChannel: 0 }, reviews: { sent: 0, failed: 0, noChannel: 0 } };
  const now = localIso(new Date(), tz);
  const stale = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  // CORREÇÃO (v1.3.0): antes carregava os serviços de TODAS as contas a cada
  // rodada. Agora busca só os serviços citados nos envios desta rodada.
  const svcMap = new Map();
  const loadServiceNames = async (rows) => {
    const ids = [...new Set(rows.flatMap((r) => JSON.parse(r.service_ids || '[]').map(Number)))].filter((x) => Number.isInteger(x) && !svcMap.has(x));
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      for (const s of await db.all(`SELECT id, name FROM services WHERE id IN (${chunk.map(() => '?').join(',')})`, ...chunk)) svcMap.set(Number(s.id), s.name);
    }
  };
  const svcName = (id) => svcMap.get(Number(id)) || 'Serviço';
  const sends = await db.all(`SELECT rs.*, a.date, a.start, a.service_ids, a.staff_id, a.client_id, a.status AS appt_status, a.manage_token,
      c.name AS client_name, c.phone AS client_phone, s.name AS staff_name, t.name AS shop_name, t.slug AS slug
    FROM reminder_sends rs
    JOIN appointments a ON a.id = rs.appointment_id
    JOIN clients c ON c.id = a.client_id
    LEFT JOIN staff s ON s.id = a.staff_id
    JOIN tenants t ON t.id = rs.tenant_id
    WHERE COALESCE(t.timezone, 'America/Sao_Paulo') = ? AND rs.status = 'agendado' AND rs.scheduled_for <= ? AND (rs.claimed_at IS NULL OR rs.claimed_at < ?)
    ORDER BY rs.scheduled_for LIMIT 100`, tz, now, stale);
  await loadServiceNames(sends);
  for (const r of sends) {
    const claimed = await db.run("UPDATE reminder_sends SET claimed_at = ? WHERE id = ? AND status = 'agendado' AND (claimed_at IS NULL OR claimed_at < ?)", new Date().toISOString(), r.id, stale);
    if (!claimed.changes) continue; // outra instância pegou primeiro
    try {
      if (r.appt_status !== 'confirmado') {
        await db.run("UPDATE reminder_sends SET status = 'cancelado', claimed_at = NULL WHERE id = ?", r.id);
        continue;
      }
      // CORREÇÃO (v1.3.0/P0-1 e P0-2): com o servidor parado ou sem rodar por
      // um tempo, envios atrasados não saem todos de uma vez. Lembrete de
      // atendimento que já começou não sai; a véspera atrasada não sai
      // quando já é hora do lembrete de 2h antes (o mais novo substitui).
      const apptStart = `${r.date}T${hm(r.start)}`;
      const late = r.kind !== 'confirmacao' && apptStart <= now
        ? 'O atendimento já tinha começado quando o lembrete ia sair. Não enviado.'
        : r.kind === 'confirmacao' && apptStart <= now
          ? 'O atendimento já tinha começado quando a confirmação ia sair. Não enviada.'
          : r.kind === 'vespera' && shiftIso(apptStart, -120) <= now
            ? 'A véspera atrasou e já era hora do lembrete de 2h antes. Só o mais recente sai.'
            : null;
      if (late) {
        await db.run("UPDATE reminder_sends SET status = 'cancelado', error = ?, claimed_at = NULL WHERE id = ?", late, r.id);
        continue;
      }
      const serviceNames = JSON.parse(r.service_ids || '[]').map(svcName);
      const manageLink = r.manage_token && (opts.base || process.env.PUBLIC_URL) ? `${opts.base || process.env.PUBLIC_URL}/a/${r.manage_token}` : null;
      // v1.3.4 (lote 4): o mensageiro da conta escolhe o canal (WhatsApp da
      // conta ou webhook do servidor) e respeita quem respondeu SAIR.
      if (opts.deliver) {
        const res = await opts.deliver(r.tenant_id, r.kind, {
          clientId: r.client_id, phone: r.client_phone,
          vars: varsFor({ clientName: r.client_name, shopName: r.shop_name, date: r.date, start: r.start, services: serviceNames, staffName: r.staff_name, link: manageLink }),
          legacyEvent: 'lembrete.enviar',
          legacyPayload: { tipo: r.kind, barbearia: { slug: r.slug, nome: r.shop_name }, agendamento: { data: r.date, hora: hm(r.start), servicos: serviceNames, profissional: r.staff_name || '', link: manageLink }, cliente: { nome: r.client_name, telefone: r.client_phone } },
        });
        if (res.noChannel) { await db.run("UPDATE reminder_sends SET status = 'sem_canal', error = ?, claimed_at = NULL WHERE id = ?", 'Nenhum canal de envio configurado. Conecte o WhatsApp em Lembretes.', r.id); out.reminders.noChannel++; }
        else if (res.optOut) { await db.run("UPDATE reminder_sends SET status = 'cancelado', error = ?, claimed_at = NULL WHERE id = ?", res.error, r.id); }
        else if (res.ok) { await db.run("UPDATE reminder_sends SET status = 'enviado', sent_at = ?, error = NULL, claimed_at = NULL WHERE id = ?", new Date().toISOString(), r.id); out.reminders.sent++; }
        else { await db.run("UPDATE reminder_sends SET status = 'falhou', error = ?, claimed_at = NULL WHERE id = ?", res.error || 'Falha no envio.', r.id); out.reminders.failed++; }
        continue;
      }
      if (!webhookConfigured) {
        await db.run("UPDATE reminder_sends SET status = 'sem_canal', error = ?, claimed_at = NULL WHERE id = ?", 'Nenhum canal de envio configurado (NOTIFY_WEBHOOK_URL). Conecte o WhatsApp para enviar.', r.id);
        out.reminders.noChannel++;
        continue;
      }
      const ok = await notify('lembrete.enviar', {
        tipo: r.kind,
        barbearia: { slug: r.slug, nome: r.shop_name },
        agendamento: { data: r.date, hora: hm(r.start), servicos: serviceNames, profissional: r.staff_name || '', link: manageLink },
        cliente: { nome: r.client_name, telefone: r.client_phone },
      });
      if (ok) {
        await db.run("UPDATE reminder_sends SET status = 'enviado', sent_at = ?, claimed_at = NULL WHERE id = ?", new Date().toISOString(), r.id);
        out.reminders.sent++;
      } else {
        await db.run("UPDATE reminder_sends SET status = 'falhou', error = ?, claimed_at = NULL WHERE id = ?", 'O webhook não respondeu com sucesso. Confira a URL e tente de novo.', r.id);
        out.reminders.failed++;
      }
    } catch (e) {
      await db.run("UPDATE reminder_sends SET status = 'falhou', error = ?, claimed_at = NULL WHERE id = ?", String(e.message || e).slice(0, 200), r.id).catch(() => {});
      out.reminders.failed++;
    }
  }
  const reqs = await db.all(`SELECT rr.*, a.date, a.start, a.service_ids, c.name AS client_name, c.phone AS client_phone,
      t.name AS shop_name, t.slug AS slug
    FROM review_requests rr
    JOIN appointments a ON a.id = rr.appointment_id
    JOIN clients c ON c.id = rr.client_id
    JOIN tenants t ON t.id = rr.tenant_id
    WHERE COALESCE(t.timezone, 'America/Sao_Paulo') = ? AND rr.status = 'pendente' AND (rr.next_try_at IS NULL OR rr.next_try_at <= ?)
      AND (rr.claimed_at IS NULL OR rr.claimed_at < ?)
    ORDER BY rr.created_at LIMIT 50`, tz, now, stale);
  await loadServiceNames(reqs);
  for (const r of reqs) {
    const claimed = await db.run("UPDATE review_requests SET claimed_at = ? WHERE id = ? AND status = 'pendente' AND (claimed_at IS NULL OR claimed_at < ?)", new Date().toISOString(), r.id, stale);
    if (!claimed.changes) continue; // outra instância pegou primeiro
    try {
      if (!opts.deliver && !webhookConfigured) {
        await db.run("UPDATE review_requests SET status = 'sem_canal', claimed_at = NULL WHERE id = ?", r.id);
        out.reviews.noChannel++;
        continue;
      }
      // Pedidos criados antes da v1.3.0 não têm token: ganham um agora, e o
      // link passa a apontar para a página de avaliação.
      if (!r.token) {
        let base = process.env.PUBLIC_URL || '';
        try { if (!base && r.link) base = new URL(r.link).origin; } catch { /* link antigo inválido */ }
        r.token = newReviewToken(); r.link = reviewLink(base, r.token);
        await db.run('UPDATE review_requests SET token = ?, link = ? WHERE id = ?', r.token, r.link, r.id);
      }
      const legacy = { barbearia: { slug: r.slug, nome: r.shop_name }, agendamento: { data: r.date, hora: hm(r.start), servicos: JSON.parse(r.service_ids || '[]').map(svcName) }, cliente: { nome: r.client_name, telefone: r.client_phone }, link: r.link };
      let ok;
      if (opts.deliver) {
        const res = await opts.deliver(r.tenant_id, 'avaliacao', { clientId: r.client_id, phone: r.client_phone, vars: varsFor({ clientName: r.client_name, shopName: r.shop_name, date: r.date, start: r.start, link: r.link }), legacyEvent: 'avaliacao.solicitar', legacyPayload: legacy });
        if (res.noChannel) { await db.run("UPDATE review_requests SET status = 'sem_canal', claimed_at = NULL WHERE id = ?", r.id); out.reviews.noChannel++; continue; }
        if (res.optOut) { await db.run("UPDATE review_requests SET status = 'falhou', error = ?, claimed_at = NULL WHERE id = ?", res.error, r.id); out.reviews.failed++; continue; }
        ok = res.ok;
      } else ok = await notify('avaliacao.solicitar', legacy);
      if (ok) {
        await db.run("UPDATE review_requests SET status = 'enviado', sent_at = ?, claimed_at = NULL WHERE id = ?", new Date().toISOString(), r.id);
        out.reviews.sent++;
      } else {
        await failReviewRequest(db, r, 'O webhook não respondeu com sucesso. Confira a URL e tente de novo.', tz);
        out.reviews.failed++;
      }
    } catch (e) {
      await failReviewRequest(db, r, String(e.message || e).slice(0, 200), tz).catch(() => {});
      out.reviews.failed++;
    }
  }
  return out;
}

// ---------- lista de espera ----------
// Oferta expira em 24h (P1/M8): se o cliente não respondeu, a vaga volta a
// ficar livre para oferecer a outra pessoa, a entrada não fica como
// 'oferecido' para sempre. A varredura roda ao abrir a lista, ao oferecer
// uma vaga e ao liberar uma vaga por cancelamento.
export const WAITLIST_OFFER_TTL_MS = 24 * 3600e3;
export async function expireWaitlistOffers(db, tid) {
  const cutoff = new Date(Date.now() - WAITLIST_OFFER_TTL_MS).toISOString();
  const r = await db.run("UPDATE waitlist SET status = 'aguardando', offered_at = NULL WHERE tenant_id = ? AND status = 'oferecido' AND offered_at IS NOT NULL AND offered_at < ?", tid, cutoff);
  return r.changes || 0;
}
// Quem espera por uma vaga liberada num cancelamento: mesmo dia e, quando
// a entrada tem serviço/profissional, o mesmo serviço/profissional do
// agendamento cancelado. Entrada sem serviço nem profissional vale para
// qualquer vaga do dia.
export async function waitlistMatches(db, tid, appt) {
  await expireWaitlistOffers(db, tid);
  const serviceIds = JSON.parse(appt.service_ids || '[]').map(String);
  const rows = await db.all(`SELECT w.*, s.name AS service_name, st.name AS staff_name
    FROM waitlist w LEFT JOIN services s ON s.id = w.service_id LEFT JOIN staff st ON st.id = w.staff_id
    WHERE w.tenant_id = ? AND w.date = ? AND w.status IN ('aguardando','oferecido') ORDER BY w.created_at`, tid, appt.date);
  return rows
    .filter((w) => (!w.service_id || serviceIds.includes(String(w.service_id))) && (!w.staff_id || w.staff_id === appt.staff_id))
    .map(mapWaitlist);
}

// ---------- relatório de no-show ----------
// Taxa de falta = faltas / (concluídos + faltas). Cancelados não entram no
// denominador: cancelar a tempo libera a vaga, faltar não. Retornaram =
// clientes com 2+ atendimentos concluídos no período; ativos = com 1+;
// sumidos = última visita concluída há 45+ dias (em relação ao fim do
// período) e sem agendamento confirmado no futuro.
export async function noshowReport(db, tid, from, to) {
  const T = today(await tzOf(db, tid));
  const [appts, staffRows, svcRows, clients] = await Promise.all([
    db.all('SELECT * FROM appointments WHERE tenant_id = ? AND date >= ? AND date <= ? ORDER BY date, start', tid, from, to),
    db.all('SELECT id, name FROM staff WHERE tenant_id = ?', tid),
    db.all('SELECT id, name FROM services WHERE tenant_id = ?', tid),
    db.all('SELECT id, name, phone FROM clients WHERE tenant_id = ?', tid),
  ]);
  const done = appts.filter((a) => a.status === 'concluido');
  const missed = appts.filter((a) => a.status === 'faltou');
  const cancelled = appts.filter((a) => a.status === 'cancelado');
  const denom = done.length + missed.length;
  const taxaFalta = denom ? Math.round((missed.length / denom) * 1000) / 10 : 0;
  const staffName = (id) => (staffRows.find((s) => s.id === id) || {}).name || 'Sem profissional';
  const svcName = (id) => (svcRows.find((s) => String(s.id) === String(id)) || {}).name || 'Serviço removido';
  const group = (keyFn, labelFn) => {
    const m = new Map();
    for (const a of [...done, ...missed]) {
      for (const k of keyFn(a)) {
        const e = m.get(k) || { key: k, label: labelFn(k), total: 0, concluidos: 0, faltas: 0 };
        e.total++; if (a.status === 'concluido') e.concluidos++; else e.faltas++;
        m.set(k, e);
      }
    }
    return [...m.values()].map((e) => ({ ...e, taxa: e.total ? Math.round((e.faltas / e.total) * 1000) / 10 : 0 }))
      .sort((a, b) => b.faltas - a.faltas || b.total - a.total);
  };
  const byStaff = group((a) => [a.staff_id], (k) => staffName(k));
  const byService = group((a) => JSON.parse(a.service_ids || '[]'), (k) => svcName(k));
  const perClient = new Map();
  for (const a of appts) {
    const e = perClient.get(a.client_id) || { clientId: a.client_id, concluidos: 0, faltas: 0, spentCents: 0 };
    if (a.status === 'concluido') { e.concluidos++; e.spentCents += a.price; }
    if (a.status === 'faltou') e.faltas++;
    perClient.set(a.client_id, e);
  }
  const clientName = (id) => (clients.find((c) => c.id === id) || {}).name || 'Cliente removido';
  const clientPhone = (id) => (clients.find((c) => c.id === id) || {}).phone || '';
  const retornaram = [...perClient.values()].filter((e) => e.concluidos >= 2).length;
  const ativos = [...perClient.values()].filter((e) => e.concluidos >= 1).length;
  const quemMaisFalta = [...perClient.values()].filter((e) => e.faltas > 0)
    .sort((a, b) => b.faltas - a.faltas || b.concluidos - a.concluidos).slice(0, 10)
    .map((e) => ({
      clientId: S(e.clientId), name: clientName(e.clientId), phone: clientPhone(e.clientId),
      faltas: e.faltas, concluidos: e.concluidos, ticket: e.concluidos ? toReais(Math.round(e.spentCents / e.concluidos)) : 0,
    }));
  // Sumidos: última visita concluída (em todo o histórico) há 45+ dias e
  // nenhum agendamento confirmado a partir de hoje.
  const allAppts = await db.all("SELECT client_id, date, status FROM appointments WHERE tenant_id = ? AND status IN ('concluido','confirmado')", tid);
  const lastDone = new Map(), future = new Set();
  for (const a of allAppts) {
    if (a.status === 'concluido' && (!lastDone.has(a.client_id) || a.date > lastDone.get(a.client_id))) lastDone.set(a.client_id, a.date);
    if (a.status === 'confirmado' && a.date >= T) future.add(a.client_id);
  }
  const sumidosList = [...lastDone.entries()]
    .filter(([cid, d]) => diffD(to, d) >= 45 && !future.has(cid))
    .map(([cid, d]) => ({ clientId: S(cid), name: clientName(cid), phone: clientPhone(cid), lastVisit: d, daysAgo: diffD(to, d) }))
    .sort((a, b) => b.daysAgo - a.daysAgo);
  return {
    from, to, total: appts.length, concluidos: done.length, faltas: missed.length, cancelados: cancelled.length,
    taxaFalta, byStaff, byService, retornaram, ativos,
    sumidos: { count: sumidosList.length, list: sumidosList.slice(0, 20) },
    quemMaisFalta,
  };
}
