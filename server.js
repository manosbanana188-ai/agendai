// Ponto de entrada para VPS / computador local: rode com npm start.
// Na Vercel NÃO é este arquivo que roda, é api/index.js (função serverless
// que chama o mesmo createApp). Ver README.md, "Deploy na Vercel".
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './env.js';
import { createApp } from './core.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(ROOT, '.env'));

// Na Vercel não existe disco permanente: o banco precisa ser o Turso.
if (process.env.VERCEL && !process.env.TURSO_DATABASE_URL) {
  http.createServer((req, res) => {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Configure TURSO_DATABASE_URL e TURSO_AUTH_TOKEN nas variáveis de ambiente do projeto na Vercel e faça um novo deploy.');
  }).listen(Number(process.env.PORT || 3000));
  await new Promise(() => {});
}

const app = await createApp(process.env, { root: ROOT });
const PORT = Number(process.env.PORT || 3000);
const server = http.createServer((req, res) => { app.handle(req, res); });

server.listen(PORT, process.env.HOST || '0.0.0.0', async () => {
  console.log(`${await app.brandName()} rodando em http://localhost:${PORT} (banco: ${app.db.kind === 'turso' ? 'Turso' : 'arquivo local'})`);
  if (!(await app.db.get("SELECT id FROM users WHERE role = 'admin' LIMIT 1"))) {
    console.log('Nenhum administrador ainda. Defina ADMIN_EMAIL e ADMIN_PASSWORD no .env e reinicie.');
  }
});

// CORREÇÃO (v1.3.0/P0-1): agendador próprio. Lembretes, pedidos de avaliação
// e expiração de testes rodam a cada minuto, haja ou não acesso ao site.
// SCHEDULER=0 desliga (por exemplo, se outro processo cuidar das tarefas).
let ticker = null;
if (process.env.SCHEDULER !== '0') {
  const every = Math.max(10e3, Number(process.env.SCHEDULER_INTERVAL_MS) || 60e3);
  const run = () => app.tick().catch((e) => console.error('[agendador]', e.message));
  setTimeout(run, 5e3).unref();
  ticker = setInterval(run, every);
  ticker.unref();
}

const shutdown = () => { if (ticker) clearInterval(ticker); server.close(() => { app.db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
