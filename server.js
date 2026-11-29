// Ponto de entrada. A Vercel detecta este arquivo sozinha (preset Node); numa VPS, rode com npm start.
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

const shutdown = () => { server.close(() => { app.db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
