// WhatsApp por estabelecimento (v1.3.4, lote 4).
// Conectores: 'meta' (API oficial do WhatsApp Business, Cloud API), 'evolution'
// e 'zapi' (gateways não oficiais: o WhatsApp pode bloquear números que usam
// automação) ou 'webhook' (o NOTIFY_WEBHOOK_URL do servidor, como antes).
// As credenciais ficam criptografadas (AES-256-GCM) com chave derivada do
// segredo de sessão; o painel nunca recebe a credencial de volta.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { digits, hm, pd } from './util.js';

export const PROVIDERS = ['desligado', 'webhook', 'meta', 'evolution', 'zapi'];
export const KINDS = ['confirmacao', 'vespera', 'duas_horas', 'avaliacao', 'lista_espera'];
export const DEFAULT_TEMPLATES = {
  confirmacao: 'Olá, {nome}! Seu horário na {estabelecimento} está marcado: {data} às {hora}, {servicos} com {profissional}.\nPara confirmar presença, cancelar ou remarcar: {link}\n\nResponda SAIR para não receber mais mensagens.',
  vespera: 'Oi, {nome}! Lembrete: amanhã, {data} às {hora}, {servicos} na {estabelecimento}.\nResponda 1 para confirmar ou 2 para remarcar.',
  duas_horas: '{nome}, seu horário na {estabelecimento} é hoje às {hora}. Até já!',
  avaliacao: 'Obrigado pela visita, {nome}! Conta pra gente como foi o atendimento: {link}',
  lista_espera: 'Oi, {nome}! Abriu uma vaga na {estabelecimento} em {data}. Quer agendar? {link}',
};
// Ordem das variáveis dos modelos aprovados na Meta ({{1}}, {{2}}, ...).
export const META_PARAMS = {
  confirmacao: ['nome', 'estabelecimento', 'data', 'hora', 'link'],
  vespera: ['nome', 'data', 'hora', 'estabelecimento'],
  duas_horas: ['nome', 'estabelecimento', 'hora'],
  avaliacao: ['nome', 'link'],
  lista_espera: ['nome', 'estabelecimento', 'data', 'link'],
};

// ---------- segredo ----------
const keyOf = (secret) => crypto.createHash('sha256').update('wa-config:' + secret).digest();
export function encryptJson(obj, secret) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function decryptJson(s, secret) {
  if (!s) return {};
  try {
    const [iv, tag, enc] = s.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), iv); d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
  } catch { return {}; }
}
export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

// ---------- telefone ----------
// Número no formato do WhatsApp: só dígitos, com 55.
export const waNumber = (phone) => { const d = digits(phone); if (!d) return ''; return d.length === 10 || d.length === 11 ? '55' + d : d; };
// Chave para casar telefones que chegam com ou sem 55 e com ou sem o 9.
export const phoneKey = (phone) => { let d = digits(phone); if (d.startsWith('55') && d.length >= 12) d = d.slice(2); if (d.length === 11 && d[2] === '9') d = d.slice(0, 2) + d.slice(3); return d; };

// ---------- modelos ----------
const DOW = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const fmtDate = (date) => { const d = pd(date); return `${DOW[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const render = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : ''));
export function varsFor({ clientName, shopName, date, start, services, staffName, link }) {
  return { nome: String(clientName || '').split(' ')[0], estabelecimento: shopName || '', data: date ? fmtDate(date) : '', hora: start != null ? hm(start) : '', servicos: (services || []).join(' + '), profissional: staffName || '', link: link || '' };
}

// ---------- rede: só HTTPS e sem endereço interno ----------
const privateV4 = (ip) => { const p = ip.split('.').map(Number); return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127); };
const privateIp = (ip) => net.isIPv4(ip) ? privateV4(ip) : (/^(::1|::|f[cd]|fe8|fe9|fea|feb)/i.test(ip) || /^::ffff:/i.test(ip) && privateV4(ip.split(':').pop()));
export async function assertPublicUrl(raw) {
  let u; try { u = new URL(raw); } catch { throw new Error('Endereço inválido.'); }
  const allowPrivate = process.env.WA_ALLOW_PRIVATE === '1';
  if (u.protocol !== 'https:' && !(allowPrivate && u.protocol === 'http:')) throw new Error('O endereço precisa começar com https://');
  if (allowPrivate) return u;
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('Não consegui encontrar esse endereço.');
  if (addrs.some((a) => privateIp(a.address))) throw new Error('Endereço interno não é permitido.');
  return u;
}
async function post(url, headers, body) {
  await assertPublicUrl(url);
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error' });
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch { /* sem JSON */ }
  if (!r.ok) throw new Error(`O provedor respondeu ${r.status}: ${(data?.error?.message || data?.message || text || '').toString().slice(0, 160)}`);
  return data || {};
}

// ---------- envio ----------
// kind = um dos KINDS (usa modelo) ou 'texto' (mensagem livre da conversa).
// Devolve { ok, providerId } ou lança erro com a mensagem do provedor.
export async function sendWhatsApp(cfg, creds, { to, kind, vars, text }) {
  const number = waNumber(to);
  if (!number) throw new Error('Cliente sem WhatsApp cadastrado.');
  if (cfg.provider === 'evolution') {
    const base = String(creds.baseUrl || '').replace(/\/+$/, '');
    const d = await post(`${base}/message/sendText/${encodeURIComponent(creds.instance || '')}`, { apikey: creds.apiKey || '' }, { number, text: text ?? render(cfg.templates[kind], vars) });
    return { ok: true, providerId: d?.key?.id || null };
  }
  if (cfg.provider === 'zapi') {
    const base = (process.env.ZAPI_BASE_URL || 'https://api.z-api.io').replace(/\/+$/, '');
    const d = await post(`${base}/instances/${encodeURIComponent(creds.instanceId || '')}/token/${encodeURIComponent(creds.token || '')}/send-text`, creds.clientToken ? { 'Client-Token': creds.clientToken } : {}, { phone: number, message: text ?? render(cfg.templates[kind], vars) });
    return { ok: true, providerId: d?.messageId || d?.id || null };
  }
  if (cfg.provider === 'meta') {
    const base = (process.env.META_GRAPH_URL || 'https://graph.facebook.com/v21.0').replace(/\/+$/, '');
    const url = `${base}/${encodeURIComponent(creds.phoneNumberId || '')}/messages`;
    let body;
    if (text != null) body = { messaging_product: 'whatsapp', to: number, type: 'text', text: { body: text } };
    else {
      const name = (cfg.metaTemplates || {})[kind];
      if (!name) throw new Error(`Falta o nome do modelo aprovado na Meta para "${kind}".`);
      body = { messaging_product: 'whatsapp', to: number, type: 'template', template: { name, language: { code: cfg.metaLanguage || 'pt_BR' },
        components: [{ type: 'body', parameters: META_PARAMS[kind].map((k) => ({ type: 'text', text: String(vars[k] || '-') })) }] } };
    }
    const d = await post(url, { Authorization: `Bearer ${creds.accessToken || ''}` }, body);
    return { ok: true, providerId: d?.messages?.[0]?.id || null };
  }
  throw new Error('Nenhum conector de WhatsApp ligado.');
}

// ---------- entrada (mensagens recebidas) ----------
// Devolve [{ from, text, id }] a partir do corpo de cada provedor.
export function parseInbound(provider, body) {
  const out = [];
  if (provider === 'evolution') {
    const list = Array.isArray(body?.data) ? body.data : body?.data ? [body.data] : [];
    for (const m of list) {
      if (m?.key?.fromMe) continue;
      const jid = String(m?.key?.remoteJid || ''); if (!jid.endsWith('@s.whatsapp.net')) continue;
      const t = m?.message?.conversation || m?.message?.extendedTextMessage?.text || '';
      if (t) out.push({ from: jid.split('@')[0], text: t, id: m?.key?.id || null });
    }
  } else if (provider === 'zapi') {
    if (!body?.fromMe && !body?.isGroup && body?.phone) { const t = body?.text?.message || ''; if (t) out.push({ from: String(body.phone), text: t, id: body?.messageId || null }); }
  } else if (provider === 'meta') {
    for (const e of body?.entry || []) for (const c of e?.changes || []) for (const m of c?.value?.messages || []) {
      const t = m?.type === 'text' ? m?.text?.body : m?.type === 'button' ? m?.button?.text : m?.type === 'interactive' ? (m?.interactive?.button_reply?.title || m?.interactive?.list_reply?.title) : '';
      if (t) out.push({ from: String(m.from), text: t, id: m.id || null });
    }
  }
  return out;
}
// Intenção da resposta do cliente.
export function intentOf(text) {
  const t = String(text || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.!]+$/, '');
  if (['1', 'sim', 'confirmo', 'confirmado', 'confirmar', 'ok'].includes(t)) return 'confirmar';
  if (['2', 'remarcar', 'nao', 'nao posso', 'cancelar'].includes(t)) return 'remarcar';
  if (['sair', 'parar', 'pare', 'stop', 'descadastrar'].includes(t)) return 'sair';
  if (['voltar', 'receber', 'start'].includes(t)) return 'voltar';
  return null;
}
