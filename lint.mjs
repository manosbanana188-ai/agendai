// Lint sem dependências: sintaxe de todos os .js + as regras que o CSP e
// a política de zero-CDN exigem. Uso: npm run lint (ou node tools/lint.mjs).
// Falha (exit 1) com a lista do que está errado.
// (06/12/2026, P2): criado junto com o workflow de CI. O pacote é zero
// dependências em runtime e o lint segue assim, node --check + checagens
// próprias, sem instalar linter externo.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const errors = [];
const fail = (msg) => errors.push(msg);

// 1) node --check em todos os arquivos .js (raiz, src/, tools/).
const jsFiles = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.js')) jsFiles.push(p);
  }
};
walk(path.join(ROOT, '..'));
walk(path.join(ROOT, '..', 'src'));
walk(ROOT);
for (const f of jsFiles) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch { fail(`${path.relative(path.join(ROOT, '..'), f)}: erro de sintaxe (node --check)`); }
}
console.log(`sintaxe: ${jsFiles.length} arquivos .js verificados`);

// 2) CSP: nada de style inline no frontend (o CSP não tem 'unsafe-inline').
const appJs = fs.readFileSync(path.join(ROOT, '..', 'src', 'app.js'), 'utf8');
const inline = (appJs.match(/ style="/g) || []).length;
if (inline) fail(`src/app.js tem ${inline} style=" inline (o CSP não permite 'unsafe-inline')`);
const handlers = (appJs.match(/ on\w+=/g) || []).length;
if (handlers) fail(`src/app.js tem ${handlers} manipulador inline (on...)`);
if (appJs.includes('<style')) fail('src/app.js tem bloco <style> embutido');

// 3) Zero CDN em runtime: nenhuma URL de CDN no frontend nem no template.
const cdn = /(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)/;
for (const f of ['src/app.js', 'src/app.css', 'template.js']) {
  const src = fs.readFileSync(path.join(ROOT, '..', f), 'utf8');
  if (cdn.test(src)) fail(`${f} referencia CDN (${src.match(cdn)[0]})`);
}

// 4) O CSP do core.js não pode voltar a ter 'unsafe-inline' nem CDN, e o
// Permissions-Policy precisa continuar lá. (Olha só o bloco do CSP, não o
// arquivo inteiro, os comentários explicam a remoção e citam o termo.)
const core = fs.readFileSync(path.join(ROOT, '..', 'core.js'), 'utf8');
const cspBlock = (core.match(/const CSP = \[[\s\S]*?]\.join/) || [''])[0];
if (cspBlock.includes("'unsafe-inline'")) fail("core.js: CSP voltou a ter 'unsafe-inline'");
if (!core.includes('Permissions-Policy')) fail('core.js: falta o cabeçalho Permissions-Policy');

// 5) Dinheiro em INTEGER no esquema: nenhuma coluna de dinheiro REAL.
const db = fs.readFileSync(path.join(ROOT, '..', 'db.js'), 'utf8');
for (const [tbl, col] of [['plans', 'price'], ['services', 'price'], ['appointments', 'price'], ['expenses', 'amount']]) {
  if (new RegExp(`${col} REAL`).test(db)) fail(`db.js: ${tbl}.${col} ainda é REAL (deveria ser INTEGER)`);
}

if (errors.length) {
  console.error(`\nlint: ${errors.length} problema(s):`);
  errors.forEach((e) => console.error('  ✗ ' + e));
  process.exit(1);
}
console.log('lint: ok');
