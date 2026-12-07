// Página única que carrega o frontend. O servidor preenche o título e o modo (site, painel, admin...).
export const TEMPLATE = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{{TITLE}}</title>
<meta name="boot" content="{{BOOT}}">
<meta name="theme-color" content="#0047FF">
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
<link rel="stylesheet" href="/assets/app.css?v={{VERSION}}">
<script src="/assets/vendor/qrcode.min.js?v={{VERSION}}" defer></script>
<script src="/assets/app.js?v={{VERSION}}" defer></script>
</head>
<body>
<div id="app"><div class="loading">Carregando…</div></div>
<noscript>Ative o JavaScript para usar o sistema.</noscript>
</body>
</html>
`;
