// Entrada da Vercel. O vercel.json manda todas as rotas (páginas, /api e /assets) para esta função.
// Numa VPS ou no seu computador, quem entra é o server.js.
import { createApp } from './core.js';

let appPromise = null;

export default async function handler(req, res) {
  if (!process.env.TURSO_DATABASE_URL) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('Configure TURSO_DATABASE_URL e TURSO_AUTH_TOKEN nas variáveis de ambiente do projeto na Vercel e faça um novo deploy.');
  }
  // Reaproveita a conexão e as rotas entre requisições enquanto a função estiver ativa.
  appPromise ||= createApp(process.env).catch((e) => { appPromise = null; throw e; });
  const app = await appPromise;
  return app.handle(req, res);
}
