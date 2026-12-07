import { createApp } from '../core.js';

let appPromise = null;

export default async function handler(req, res) {
  if (process.env.VERCEL && !process.env.TURSO_DATABASE_URL) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Configure TURSO_DATABASE_URL e TURSO_AUTH_TOKEN nas variáveis de ambiente do projeto na Vercel e faça um novo deploy.');
    return;
  }
  try {
    if (!appPromise) appPromise = createApp(process.env);
    const app = await appPromise;
    await app.handle(req, res);
  } catch (e) {
    console.error('[vercel]', e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Erro interno');
  }
}
