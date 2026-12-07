// Avisos de eventos (novo agendamento, cancelamento...).
// Se NOTIFY_WEBHOOK_URL estiver definido, cada evento é enviado como JSON (POST) para essa URL.
// Ligue no n8n, Make, Zapier ou na sua API de WhatsApp (Z-API, Evolution, Meta Cloud API) para mandar a mensagem.
// Retorna uma promessa: na Vercel o servidor espera o envio antes de responder, porque a função congela depois da resposta.
//
// Segurança (04/12/2026, lote 2): com WEBHOOK_SECRET definido, cada envio
// carrega X-Agendai-Signature: sha256=<HMAC-SHA256 do corpo, chave = secret>
// e X-Agendai-Timestamp. Quem recebe confere a assinatura antes de confiar
// no aviso, sem ela, qualquer um com a URL mandaria avisos falsos. Sem o
// secret, o envio segue sem assinatura (compatível com a versão anterior),
// mas o primeiro envio registra um aviso no log. URLs http:// (sem TLS) são
// recusadas, exceto localhost (testes): nome, telefone e valor não trafegam
// em claro pela internet.
// Devolve true quando o POST foi aceito (2xx) e false em qualquer outro
// caso (sem URL, URL inválida, http recusado, erro de rede, status >= 400).
// Quem chama usa o retorno para marcar o envio como enviado/falhou (Onda 1);
// os avisos antigos (agendamento.criado etc.) ignoram o retorno, como antes.
import crypto from 'node:crypto';
export function makeNotifier(url, secret = '') {
  let warnedNoSecret = false, warnedHttp = false;
  return async function notify(event, payload) {
    const body = JSON.stringify({ event, at: new Date().toISOString(), ...payload });
    if (!url) {
      if (process.env.NODE_ENV !== 'test') console.log(`[aviso] ${event}`, body.length > 300 ? body.slice(0, 300) + '…' : body);
      return false;
    }
    let u;
    try { u = new URL(url); } catch { console.error('[aviso] NOTIFY_WEBHOOK_URL inválida:', url); return false; }
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
    if (u.protocol !== 'https:' && !isLocal) {
      if (!warnedHttp) { warnedHttp = true; console.error('[aviso] webhook recusado: use https:// (ou localhost para testes). URL:', u.protocol + '//' + u.hostname); }
      return false;
    }
    const headers = { 'Content-Type': 'application/json' };
    if (secret) {
      const ts = String(Math.floor(Date.now() / 1000));
      headers['X-Agendai-Timestamp'] = ts;
      headers['X-Agendai-Signature'] = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + body).digest('hex');
    } else if (!warnedNoSecret) {
      warnedNoSecret = true;
      console.error('[aviso] webhook sem WEBHOOK_SECRET: os avisos saem sem assinatura. Defina WEBHOOK_SECRET no .env para assinar.');
    }
    try {
      const r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(4000) });
      if (!r.ok) { console.error(`[aviso] webhook respondeu ${r.status}`); return false; }
      return true;
    } catch (e) {
      console.error('[aviso] falha no webhook:', e.message);
      return false;
    }
  };
}
