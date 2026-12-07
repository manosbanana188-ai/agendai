// Reconstrói assets.js a partir de src/ (app.js, app.css).
// Uso: node tools/build-assets.mjs
// O assets.js continua sendo o arquivo servido; src/ é a fonte editável.
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync('assets.js', 'utf8');
const m = src.match(/export const ASSETS = (\{[\s\S]*\});?\s*$/);
if (!m) { console.error('assets.js: estrutura não reconhecida'); process.exit(1); }
const ASSETS = JSON.parse(m[1]);
for (const name of ['app.js', 'app.css']) {
  ASSETS[name].body = readFileSync('src/' + name, 'utf8');
  console.log(name, ASSETS[name].body.length, 'bytes');
}
// CORREÇÃO (06/12/2026, P1/M3): QR e fontes sem CDN, o gerador de QR e as
// fontes (woff2 variáveis, subconjunto latin) são empacotados no ASSETS e
// servidos pelo próprio app. As fontes vão em base64 (o ASSETS é JSON e só
// guarda texto); o servidor decodifica na hora de servir (ver core.js).
ASSETS['vendor/qrcode.min.js'] = { type: 'text/javascript; charset=utf-8', body: readFileSync('src/vendor/qrcode.min.js', 'utf8') };
console.log('vendor/qrcode.min.js', ASSETS['vendor/qrcode.min.js'].body.length, 'bytes');
for (const [name, file] of [['fonts/inter.woff2', 'src/fonts/inter.woff2'], ['fonts/plus-jakarta-sans.woff2', 'src/fonts/plus-jakarta-sans.woff2']]) {
  ASSETS[name] = { type: 'font/woff2', encoding: 'base64', body: readFileSync(file).toString('base64') };
  console.log(name, ASSETS[name].body.length, 'chars base64');
}
const out = '// Arquivos do frontend empacotados como texto para a Vercel/Node servir sem sistema de build.\n'
  + '// Gerado por tools/build-assets.mjs a partir de src/, edite src/ e rode o build.\n'
  + 'export const ASSETS = ' + JSON.stringify(ASSETS, null, 2) + ';\n';
writeFileSync('assets.js', out);
console.log('assets.js reconstruído');
