// Entrada da Vercel (CORREÇÃO 04/12/2026, C6).
//
// Antes, o server.js dizia que "a Vercel detecta este arquivo sozinha", mas
// a Vercel não roda um servidor Node com listen(), ela roda funções
// serverless, uma por arquivo em api/. Sem um arquivo em api/, o deploy
// não servia o app. Este arquivo é a função que recebe TODAS as rotas
// (ver o rewrites no vercel.json) e delega para o mesmo createApp() do
// server.js, reaproveitando core, banco e rotas. A instância do app fica
// em cache no módulo, então invocações "quentes" não reabrem o banco.
//
// Na Vercel o Turso é obrigatório: não existe disco permanente, então um
// banco local seria apagado a cada deploy/invocação. Sem TURSO_DATABASE_URL
// a função responde 500 com a instrução, em vez de subir com banco vazio.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../core.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let appPromise = null;

function getApp(env) {
  if (!appPromise) appPromise = createApp(env, { root: ROOT });
  return appPromise;
}

export default async function handler(req, res) {
  if (process.env.VERCEL && !process.env.TURSO_DATABASE_URL) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Configure TURSO_DATABASE_URL e TURSO_AUTH_TOKEN nas variáveis de ambiente do projeto na Vercel e faça um novo deploy.');
    return;
  }
  try {
    const app = await getApp(process.env);
    await app.handle(req, res);
  } catch (e) {
    console.error('[vercel]', e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Erro interno');
  }
}
