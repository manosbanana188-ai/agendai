// Avisos de eventos (novo agendamento, cancelamento...).
// Se NOTIFY_WEBHOOK_URL estiver definido, cada evento é enviado como JSON (POST) para essa URL.
// Ligue no n8n, Make, Zapier ou na sua API de WhatsApp (Z-API, Evolution, Meta Cloud API) para mandar a mensagem.
// Retorna uma promessa: na Vercel o servidor espera o envio antes de responder, porque a função congela depois da resposta.
export function makeNotifier(url) {
  return async function notify(event, payload) {
    const body = JSON.stringify({ event, at: new Date().toISOString(), ...payload });
    if (!url) {
      if (process.env.NODE_ENV !== 'test') console.log(`[aviso] ${event}`, body.length > 300 ? body.slice(0, 300) + '…' : body);
      return;
    }
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(4000) });
      if (!r.ok) console.error(`[aviso] webhook respondeu ${r.status}`);
    } catch (e) {
      console.error('[aviso] falha no webhook:', e.message);
    }
  };
}
