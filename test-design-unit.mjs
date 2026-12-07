// Teste unitário do top 3 de design (v1.2.9): D1 (barras), D2/D3/D9
// (contrastes e tokens escuros) e D5/D4 (confirmações e estados de erro).
// O que o smoke test HTTP não alcança: a classe gerada pelo w5(), os pares
// de contraste calculados dos tokens do CSS e os textos das confirmações.
// Uso: node tools/test-design-unit.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const appJs = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');
const appCss = fs.readFileSync(path.join(ROOT, 'src', 'app.css'), 'utf8');

let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } };

// ---------- WCAG: luminância relativa e razão de contraste ----------
const lum = (hex) => {
  const c = hex.replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const ratio = (a, b) => {
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};
const checkRatio = (fg, bg, min, msg) => {
  const r = ratio(fg, bg);
  ok(r >= min, `${msg} (${r.toFixed(2)}:1, mínimo ${min}:1)`);
};

// Extrai o conteúdo de um bloco { ... } a partir do marcador (com
// casamento de chaves, porque o CSS tem blocos aninhados).
const blockAfter = (src, marker) => {
  const i = src.indexOf(marker);
  if (i < 0) return '';
  const open = src.indexOf('{', i);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(open + 1, j); }
  }
  return '';
};
const tokens = (block) => {
  const t = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})/g)) t[m[1]] = m[2];
  return t;
};

console.log('\nD1, w5() devolve a classe completa, sem duplo "w"');
{
  ok(!appJs.includes('w${w5('), 'nenhum template prefixa outro "w" em w5()');
  const m = appJs.match(/const w5 = \(p\) => ([^;]+);/);
  ok(!!m, 'helper w5() encontrado');
  const w5 = eval('(p) => ' + m[1]); // eslint-disable-line no-eval
  ok(w5(86) === 'w85', "w5(86) = 'w85' (86% pronta não vira 100%)");
  ok(w5(100) === 'w100' && w5(0) === 'w0' && w5(3) === 'w5' && w5(97) === 'w95', 'w5() arredonda em passos de 5% (0/5/95/100)');
  ok((appJs.match(/class="\$\{w5\(/g) || []).length === 5, '5 usos de class="${w5(...)}" (Início ×2, Financeiro, Admin ×2)');
  const missing = [];
  for (let p = 0; p <= 100; p += 5) if (!new RegExp(`\\.w${p} \\{ width: ${p}(%| !important)`).test(appCss)) missing.push(p);
  ok(missing.length === 0, 'CSS define .w0–.w100 (todos os passos de 5%)');
}

console.log('\nD9, tokens escuros numa só fonte');
{
  ok((appCss.match(/@media \(prefers-color-scheme: dark\) \{/g) || []).length === 1, 'um só bloco de tema escuro');
  ok(!appCss.includes(':root[data-theme="dark"] {'), 'bloco duplicado :root[data-theme="dark"] removido (nada define data-theme)');
  ok(!/#d97706[;!]/.test(appCss), 'cor das estrelas não está mais hardcoded (#d97706)');
  const dark = tokens(blockAfter(blockAfter(appCss, '@media (prefers-color-scheme: dark)'), ':root:not([data-theme="light"]) {'));
  ok(dark['brand-yellow'] === '#ffd02f', '--brand-yellow tem valor no escuro');
  ok(!!dark['ok-solid'] && !!dark.stars, 'tokens novos existem no escuro (--ok-solid, --stars)');
}

console.log('\nD2/D3/H2/H3, pares de contraste medidos dos tokens');
{
  const light = tokens(blockAfter(appCss, ':root {'));
  const dark = tokens(blockAfter(blockAfter(appCss, '@media (prefers-color-scheme: dark)'), ':root:not([data-theme="light"]) {'));
  const W = '#ffffff';
  // H2/H3 (regressão): botão primário e valor do KPI herói.
  checkRatio(W, light['accent-btn'], 4.5, 'claro: branco sobre --accent-btn (botão primário)');
  checkRatio(W, dark['accent-btn'], 4.5, 'escuro: branco sobre --accent-btn (botão primário / KPI herói)');
  // D3: hover do botão do agendamento.
  checkRatio(W, light['accent-btn-hover'], 4.5, 'claro: branco sobre --accent-btn-hover (.bk-btn hover)');
  checkRatio(W, dark['accent-btn-hover'], 4.5, 'escuro: branco sobre --accent-btn-hover (.bk-btn hover, era 2,37:1)');
  // D2: check de "feito".
  checkRatio(W, light['ok-solid'], 4.5, 'claro: branco sobre --ok-solid (check de feito)');
  checkRatio(W, dark['ok-solid'], 4.5, 'escuro: branco sobre --ok-solid (check de feito, era 1,92:1)');
  // D9: estrelas com token.
  checkRatio(light.stars, light.surface, 4.5, 'claro: --stars sobre --surface (era 3,19:1)');
  checkRatio(dark.stars, dark.surface, 4.5, 'escuro: --stars sobre --surface');
  checkRatio(dark['brand-yellow'], dark.surface, 4.5, 'escuro: --brand-yellow sobre --surface');
  // Guardas de regressão: texto e links nos dois temas.
  checkRatio(light.muted, light.surface, 4.5, 'claro: --muted sobre --surface');
  checkRatio(dark.muted, dark.surface, 4.5, 'escuro: --muted sobre --surface');
  checkRatio(light.accent, light.surface, 4.5, 'claro: --accent sobre --surface (links)');
  checkRatio(dark.accent, dark.surface, 4.5, 'escuro: --accent sobre --surface (links)');
  checkRatio(light.ok, light['ok-soft'], 4.5, 'claro: --ok sobre --ok-soft (chips)');
  checkRatio(dark.ok, dark['ok-soft'], 4.5, 'escuro: --ok sobre --ok-soft (chips)');
}

console.log('\nD5, confirmações destrutivas nomeiam ação e consequência');
{
  ok(!appJs.includes("'Confirmar?'"), 'nenhum "Confirmar?" genérico restante');
  ok(!appJs.includes("'Apagar tudo?'"), 'nenhum "Apagar tudo?" vago restante');
  const armed = ['Cancelar agendamento', 'Excluir cliente', 'Sair da lista', 'Excluir serviço', 'Excluir profissional', 'Excluir despesa', 'Excluir avaliação', 'Cancelar conta', 'Apagar conta', 'Excluir plano'];
  for (const a of armed) ok(appJs.includes(`'${a}'`), `rótulo armado: "${a}"`);
  const hints = ['lista de espera é avisado', 'apagados (LGPD)', 'não é mais avisada', 'pause o serviço', 'marque como afastado', 'Não dá para desfazer', 'some da página pública', 'até ser reativada', 'para sempre', 'desative o plano'];
  for (const h of hints) ok(appJs.includes(h), `consequência antes do ato: "…${h}…"`);
  ok(/function confBtn\(key, label, armedLabel, cls = 'btn sm danger', id = '', hint = ''\)/.test(appJs), 'confBtn aceita o hint da consequência');
  ok(appJs.includes('conf-note'), 'hint renderizado como .conf-note');
}

console.log('\nD4, estados de erro nos painéis de dados');
{
  for (const f of ['remErr', 'wlErr', 'repErr', 'histErr']) ok(appJs.includes(f), `campo de erro: ${f}`);
  ok(appJs.includes('const errBox = '), 'helper errBox existe');
  for (const a of ['rem-retry', 'wl-retry', 'rep-retry', 'hist-retry']) ok(appJs.includes(`'${a}'`), `ação de retry: ${a}`);
  ok(appJs.includes('Tentar de novo'), 'botão "Tentar de novo"');
  ok(appJs.includes("ui.remErr = e.message") && appJs.includes("ui.wlErr = e.message") && appJs.includes("ui.repErr = e.message"), 'carregadores guardam a mensagem do erro');
  ok(appJs.includes('S.histErr = e.message'), 'loadHistory guarda a mensagem do erro');
}

console.log(`\n${passed} passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
