// Mensageiro (v1.3.4, lote 4): decide por qual canal cada mensagem sai.
//  - Conector de WhatsApp da conta (Meta, Evolution, Z-API): manda direto
//    para o cliente e guarda a mensagem na conversa.
//  - 'webhook' (ou conta sem conector, com NOTIFY_WEBHOOK_URL no servidor):
//    dispara o evento como antes, para um fluxo n8n/Make.
//  - Sem canal: devolve noChannel (o envio fica "sem canal", nunca finge).
// Cliente que respondeu SAIR não recebe mensagens automáticas.
import { sendWhatsApp, decryptJson, DEFAULT_TEMPLATES, waNumber, phoneKey, parseInbound, intentOf, render, varsFor, hashToken } from './wa.js';
import { today, digits } from './util.js';

export function createMessenger({ db, notify, secret, webhookConfigured, baseUrl }) {
  const cfgOf = async (tid) => {
    const r = await db.get('SELECT * FROM wa_configs WHERE tenant_id = ?', tid);
    if (!r) return { provider: webhookConfigured ? 'webhook' : 'desligado', templates: { ...DEFAULT_TEMPLATES }, metaTemplates: {}, metaLanguage: 'pt_BR' };
    let tpl = {}, meta = {};
    try { tpl = JSON.parse(r.templates || '{}'); } catch { /* vazio */ }
    try { meta = JSON.parse(r.meta_templates || '{}'); } catch { /* vazio */ }
    const provider = r.provider === 'desligado' && webhookConfigured ? 'webhook' : r.provider;
    return { provider, templates: { ...DEFAULT_TEMPLATES, ...tpl }, metaTemplates: meta, metaLanguage: r.meta_language || 'pt_BR', row: r };
  };
  const hasChannel = async (tid) => { const c = await cfgOf(tid); return c.provider !== 'desligado' && (c.provider !== 'webhook' || webhookConfigured); };
  const log = (tid, { clientId, phone, direction, body, kind, status, error, providerId, userId }) => db.run(
    'INSERT INTO wa_messages (tenant_id, client_id, phone, phone_key, direction, body, kind, status, error, provider_id, user_id, created_at, read_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    tid, clientId || null, waNumber(phone) || digits(phone), phoneKey(phone), direction, String(body || '').slice(0, 4000), kind || 'texto', status, error || null, providerId || null, userId || null,
    new Date().toISOString(), direction === 'out' ? new Date().toISOString() : null);

  // kind: confirmacao | vespera | duas_horas | avaliacao | lista_espera.
  async function deliver(tid, kind, { clientId, phone, vars, legacyEvent, legacyPayload }) {
    const cfg = await cfgOf(tid);
    if (cfg.provider === 'desligado' || (cfg.provider === 'webhook' && !webhookConfigured)) return { ok: false, noChannel: true };
    if (clientId) {
      const c = await db.get('SELECT wa_opt_out FROM clients WHERE id = ?', clientId);
      if (c && c.wa_opt_out) return { ok: false, optOut: true, error: 'O cliente pediu para não receber mensagens (respondeu SAIR).' };
    }
    if (cfg.provider === 'webhook') { const ok = await notify(legacyEvent, legacyPayload); return ok ? { ok: true, channel: 'webhook' } : { ok: false, error: 'O webhook não respondeu com sucesso. Confira a URL e tente de novo.' }; }
    const creds = decryptJson(cfg.row?.config_enc, secret);
    const text = cfg.provider === 'meta' ? `[modelo ${cfg.metaTemplates[kind] || kind}] ` + render(cfg.templates[kind], vars) : render(cfg.templates[kind], vars);
    try {
      const r = await sendWhatsApp(cfg, creds, { to: phone, kind, vars });
      await log(tid, { clientId, phone, direction: 'out', body: text, kind, status: 'enviado', providerId: r.providerId });
      await db.run('UPDATE wa_configs SET last_ok_at = ?, last_error = NULL WHERE tenant_id = ?', new Date().toISOString(), tid);
      return { ok: true, channel: cfg.provider };
    } catch (e) {
      const msg = String(e.message || e).slice(0, 240);
      await log(tid, { clientId, phone, direction: 'out', body: text, kind, status: 'falhou', error: msg });
      await db.run('UPDATE wa_configs SET last_error = ? WHERE tenant_id = ?', msg, tid);
      return { ok: false, error: msg };
    }
  }
  // Mensagem livre (conversa). Na Meta, só vale até 24h depois da última
  // mensagem do cliente (janela de atendimento); fora dela, só modelo.
  async function sendText(tid, { clientId, phone, text, userId }) {
    const cfg = await cfgOf(tid);
    if (!['meta', 'evolution', 'zapi'].includes(cfg.provider)) throw new Error('Ligue um conector de WhatsApp (Meta, Evolution ou Z-API) para conversar pelo painel.');
    if (cfg.provider === 'meta') {
      const last = await db.get("SELECT created_at FROM wa_messages WHERE tenant_id = ? AND phone_key = ? AND direction = 'in' ORDER BY id DESC LIMIT 1", tid, phoneKey(phone));
      if (!last || Date.now() - Date.parse(last.created_at) > 24 * 3600e3) throw new Error('Na API oficial, só dá para mandar mensagem livre até 24h depois da última mensagem do cliente.');
    }
    const creds = decryptJson(cfg.row?.config_enc, secret);
    try {
      const r = await sendWhatsApp(cfg, creds, { to: phone, text });
      await log(tid, { clientId, phone, direction: 'out', body: text, kind: 'texto', status: 'enviado', providerId: r.providerId, userId });
      return { ok: true };
    } catch (e) {
      await log(tid, { clientId, phone, direction: 'out', body: text, kind: 'texto', status: 'falhou', error: String(e.message || e).slice(0, 240), userId });
      throw e;
    }
  }
  // Mensagens recebidas pelo endereço /api/wa/in/<token>.
  async function handleInbound(token, body, originBase) {
    const base = baseUrl || originBase || '';
    const cfgRow = await db.get('SELECT * FROM wa_configs WHERE inbound_hash = ?', hashToken(token));
    if (!cfgRow) return { found: false };
    const tid = cfgRow.tenant_id;
    const t = await db.get('SELECT * FROM tenants WHERE id = ?', tid);
    const msgs = parseInbound(cfgRow.provider, body);
    for (const m of msgs) {
      const key = phoneKey(m.from);
      const cands = await db.all('SELECT * FROM clients WHERE tenant_id = ? AND phone_digits LIKE ?', tid, '%' + key.slice(-8));
      const client = cands.find((c) => phoneKey(c.phone_digits) === key) || null;
      await log(tid, { clientId: client?.id, phone: m.from, direction: 'in', body: m.text, kind: 'texto', status: 'recebido', providerId: m.id });
      const intent = intentOf(m.text);
      if (!intent || !client) continue;
      let reply = null;
      if (intent === 'sair') {
        await db.run('UPDATE clients SET wa_opt_out = 1, wa_opt_out_at = ? WHERE id = ?', new Date().toISOString(), client.id);
        reply = 'Pronto, você não vai mais receber mensagens automáticas. Se mudar de ideia, responda VOLTAR.';
      } else if (intent === 'voltar') {
        await db.run('UPDATE clients SET wa_opt_out = 0, wa_opt_out_at = NULL WHERE id = ?', client.id);
        reply = 'Tudo certo, você volta a receber os lembretes dos seus horários.';
      } else {
        const a = await db.get("SELECT * FROM appointments WHERE tenant_id = ? AND client_id = ? AND status = 'confirmado' AND date >= ? ORDER BY date, start LIMIT 1", tid, client.id, today(t.timezone));
        if (!a) reply = `Não encontrei horário marcado para você na ${t.name}. Para agendar: ${base ? base + '/s/' + t.slug : 'fale com a gente por aqui'}.`;
        else if (intent === 'confirmar') {
          if (!a.confirmed_at) await db.run('UPDATE appointments SET confirmed_at = ? WHERE id = ?', new Date().toISOString(), a.id);
          reply = render('Presença confirmada: {data} às {hora}. Até lá!', varsFor({ date: a.date, start: a.start }));
        } else reply = `Sem problema. Para remarcar ou cancelar, use o link do seu agendamento${base && a.manage_token ? ': ' + base + '/a/' + a.manage_token : '.'}`;
      }
      if (reply && client.wa_opt_out !== 1 || intent === 'sair' || intent === 'voltar') {
        try { await sendText(tid, { clientId: client.id, phone: m.from, text: reply }); } catch { /* a resposta automática falhou; a mensagem recebida fica na conversa */ }
      }
    }
    return { found: true, received: msgs.length };
  }
  return { cfgOf, hasChannel, deliver, sendText, handleInbound };
}
