// Limite de tentativas.
//
// CORREÇÃO (04/12/2026, C5): antes era só um Map em memória, por processo.
// Numa VPS de instância única isso bastava; na Vercel cada invocação serverless
// é um processo novo e o contador zerava, login, cadastro e agendamento podiam
// ser forçados sem limite real. Agora o contador vive no banco (tabela
// rate_limits, criada no SCHEMA do db.js), dentro de uma transação
// BEGIN IMMEDIATE, então vale igual no SQLite local e no Turso.
//
// Uso: await allow(db, 'login:' + ip, 10, 15 * 60e3)
// Se o banco falhar por qualquer motivo, cai para o Map em memória (melhor
// limitar um pouco do que deixar passar tudo), e nunca quebra a requisição.
const buckets = new Map();

function allowMemory(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { count: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.count++;
  if (buckets.size > 20000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  return b.count <= max;
}

export async function allow(db, key, max, windowMs) {
  if (!db) return allowMemory(key, max, windowMs);
  const now = Date.now();
  try {
    return await db.tx(async (q) => {
      await q.run('DELETE FROM rate_limits WHERE reset_at < ?', now);
      const row = await q.get('SELECT count, reset_at FROM rate_limits WHERE key = ?', key);
      if (!row || row.reset_at < now) {
        await q.run(
          'INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
          key, now + windowMs);
        return true;
      }
      const next = row.count + 1;
      await q.run('UPDATE rate_limits SET count = ? WHERE key = ?', next, key);
      return next <= max;
    });
  } catch (e) {
    console.error('[ratelimit] banco indisponível, usando limite em memória:', e.message);
    return allowMemory(key, max, windowMs);
  }
}
