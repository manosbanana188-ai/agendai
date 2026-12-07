# agendaí, SaaS de agendamento

Agenda online para barbearia, salão, consultório, aulas de treino e outros
serviços com horário marcado. O cliente agenda sozinho pelo link, o dono
gerencia agenda, clientes, equipe e financeiro no painel, e o admin da
revenda gerencia contas e planos.

Stack: Node.js >= 22, **zero dependências externas**, SQLite local
(`node:sqlite`) ou Turso na nuvem. Frontend em `src/` (`app.js`, `app.css`),
empacotado em `assets.js` por `node tools/build-assets.mjs` (edite `src/`,
não o `assets.js` direto).

## Rodar local

```bash
cp env.example .env   # ajuste ADMIN_EMAIL e ADMIN_PASSWORD
npm run demo          # cria a barbearia de demonstração (opcional)
npm start             # http://localhost:3000
```

Demo: painel `/app`, `dono@barbearia.com.br` / `demo1234`, site `/s/ponto-certo`.

## Testes

```bash
npm test              # banco local, 274 verificações
npm test -- --vercel  # como na Vercel, com o Turso simulado (turso-mock.js)
npm run test:unit     # testes unitários P1 + P2 + design + P0 (32 + 17 + 62 + 14)
npm run lint          # node --check + checagens do CSP, do lint e das colunas
```

O teste sobe o servidor num banco temporário e exercita: páginas,
agendamento público, duplo agendamento (inclusive 10 em paralelo),
walk-in sobreposto (recusado), remarcação de encerrado (recusada),
profissional afastado / serviço pausado (recusados), isolamento entre
contas, admin, manutenção e troca de senha, além da Onda 1 (regras de
lembrete, envios, lista de espera, pedidos de avaliação e relatórios).

## Onda 1, lembretes, lista de espera, avaliações e relatórios (v1.2.5)

O ciclo anti-falta, no painel (grupo "Contra faltas") e na página pública:

- **Lembretes automáticos** (`GET/PUT /api/app/reminders/rules`,
  `GET /api/app/reminders/upcoming`, `GET /api/app/reminders/log`,
  `POST /api/app/reminders/:id/resend`): régua por barbearia com 4
  interruptores, confirmação imediata, lembrete na véspera às 18:00
  pedindo confirmação, lembrete 2h antes e pedido de avaliação ao
  concluir. Os envios nascem agendados a partir dos agendamentos
  (confirmação na hora do agendamento; véspera e 2h antes também são
  reagendados ao ligar uma regra, para os confirmados dos próximos
  60 dias). Cancelar apaga os lembretes pendentes; remarcar reagenda.
  A confirmação do cliente mostra os lembretes agendados.
- **Entrega:** os lembretes e os pedidos de avaliação saem pelo webhook
  que já existe (`NOTIFY_WEBHOOK_URL`, com HMAC quando há
  `WEBHOOK_SECRET`): eventos `lembrete.enviar` (com `tipo`),
  `avaliacao.solicitar` e `lista_espera.vaga`. **Não há envio de
  WhatsApp de verdade neste código**. Ligue o webhook num fluxo
  n8n/Make ou numa API de WhatsApp (Z-API, Evolution, Meta Cloud API)
  para mandar as mensagens. Sem canal configurado, o envio fica marcado
  como `sem_canal` (nunca finge que enviou) e o painel explica como
  conectar. Atenção ao custo: a Meta cobra mensagens de serviço a partir
  de 01/10/2026, após 1.000 gratuitas/mês por número. Os envios vencidos
  são processados ao abrir a tela de Lembretes e, no máximo, a cada
  5 min por processo, em segundo plano.
- **Lista de espera** (`POST /api/public/:slug/waitlist`,
  `GET/POST /api/app/waitlist`, `POST /api/app/waitlist/:id/offer`,
  `PATCH /api/app/waitlist/:id`): o cliente entra pela página quando o
  dia está sem horários livres; o dono também adiciona manualmente.
  Ao cancelar um agendamento, a resposta traz quem espera por aquela
  vaga (mesmo dia e serviço/profissional, quando informados); o dono
  oferece a vaga (evento de webhook + mensagem pronta para copiar) e
  agenda em um toque, com o formulário já preenchido, a entrada vira
  `agendado` junto com o agendamento (`waitlistId` no
  `POST /api/app/appointments`).
- **Avaliações automáticas** (`GET /api/app/review-requests`): concluir
  um atendimento cria um pedido (um só por atendimento; desfazer o
  "concluído" cancela o pedido ainda não enviado). Quando o dono
  cadastra uma avaliação com o nome daquele cliente, o pedido vira
  `respondido` e aponta para a avaliação.
- **Relatórios de no-show** (`GET /api/app/reports/noshow?from&to`,
  até 400 dias): taxa de falta (faltas ÷ concluídos + faltas),
  contagens, cortes por profissional e por serviço, clientes que
  voltaram (2+ visitas), ativos, sumidos (sem visita há 45+ dias) e
  quem mais falta, com ticket médio.

## P0, correções da avaliação geral (v1.2.6)

Correções dos 5 itens P0 da avaliação geral da v1.2.5
(`AVALIACAO-GERAL-2026-12-05.md`), aprovadas por Pedro em 05/12/2026:

- **Layout de Lembretes (H1):** as 4 regras e os próximos envios usavam
  `.li` (grid com coluna de 54px), que espremia o texto a 1 palavra por
  linha. Nova classe `.rule` em `src/app.css` (flex: coluna de texto
  larga + ação à direita) e `pLembretes()` passou a usá-la. Medido no
  Playwright: o texto da 1ª regra tem 535px de largura no desktop
  (antes: 54px) e 262px no mobile.
- **Contrastes do dark mode (H2, H3):** novas variáveis `--accent-btn`
  (#0047ff no claro / #2b5cff no escuro), `--accent-btn-hover` e
  `--bad-btn`; `.btn.pri` e os demais azuis usam a variável, e o KPI
  herói no escuro agora tem fundo azul com valor branco. Medido nos
  estilos computados (Playwright): botão primário branco sobre #2b5cff
  = **5,15:1** (antes 3,16:1); KPI "R$ 5.600,00" branco sobre #2b5cff =
  **5,15:1** (antes 1,33:1); rótulo do KPI (opacidade .92) = 4,61:1
  efetivo. No claro, nada mudou: KPI dourado sobre preto 12,78:1,
  botão 6,28:1. Tudo passa o WCAG AA (4,5:1).
- **Excluir serviço/profissional com lista de espera (H4):** dava 500
  (FK). O DELETE agora desvincula as entradas da lista antes de excluir
  (`service_id = NULL` / `staff_id = NULL`, dentro da transação), a
  entrada sobrevive como "Qualquer serviço/profissional", mesmo padrão
  do hard delete de cliente da v1.2.5.
- **Migração de centavos transacional (H8):** os 4 UPDATEs da migração
  (planos, serviços, agendamentos, despesas) e a marcação da flag
  `money_cents` agora rodam dentro de uma transação (`db.tx`): se
  falhar no meio, nada fica parcialmente multiplicado e a flag não é
  marcada, um segundo boot nunca re-multiplica (o risco era ×10.000).
- **Rotação e revogação de sessão (H6):** nova tabela `sessions`; cada
  login cria uma linha e o token carrega o id dela (`sid`), o token só
  vale enquanto a linha existir. Logout apaga a linha no servidor;
  `POST /api/auth/logout-all` ("Sair de todos os dispositivos", em
  Minha página e nas Configurações do admin) apaga todas as sessões do
  usuário; trocar a senha apaga as outras sessões e abre uma nova (a
  atual continua); o reset de senha (dono e admin) apaga as sessões; e
  `deleteTenant` apaga as sessões da conta. Tokens antigos, sem `sid`,
  deixam de valer, é preciso entrar de novo uma vez após a atualização.
  Junto (M5): senha provisória agora é aplicada no servidor, o painel
  responde 403 até a troca, e o login mostra a tela "Troque sua senha
  provisória".
- **Achado na verificação (fora dos P0):** recarregar a página (ou abrir
  direto) num painel que carrega dados (Lembretes, Lista de espera,
  Relatórios, Financeiro, Clientes) deixava a tela em "Carregando…"
  para sempre, porque só o clique no menu carregava os dados. Novo
  `loadPane(id)`, chamado no `boot()` e na troca de hash, além do
  clique no menu.

Testes: `npm test` local e `npm test -- --vercel`: **168 passaram,
1 falhou** (eram 135; +33 testes novos dos P0). A única falha é o falso
positivo conhecido do walk-in após o fechamento às 19:00.

## P1, correções da avaliação geral (v1.2.7)

Correções dos 11 itens P1 da avaliação geral da v1.2.5
(`AVALIACAO-GERAL-2026-12-05.md`), aprovadas por Pedro em 06/12/2026:

- **Rate limit sem `X-Forwarded-For` controlável (H7):** o
  `X-Forwarded-For` só é lido quando `TRUST_PROXY=1` ou na Vercel
  (`VERCEL`), e vale o **último** endereço da lista (o primeiro era
  forjável pelo cliente); fora disso, o header é ignorado e vale o IP
  da conexão. Na Vercel, os dois últimos saltos são da própria Vercel
  , então o último endereço da lista é o IP real do cliente.
- **Limite por conta no login + vazamento por timing (M15):** o login
  agora também limita por conta (`login-email:<e-mail>`, 10 tentativas
  por 15 min, além do limite por IP que já existia), com 429 próprio
  ("Muitas tentativas para este e-mail"). E o tempo de resposta foi
  equalizado: a verificação de senha sempre roda, contra um hash
  scrypt falso quando o usuário não existe. Medido no smoke test:
  **52 ms** para e-mail inexistente contra **51–52 ms** para senha
  errada (antes: ~1–5 ms contra ~80 ms, o que entregava se a conta
  existia).
- **`processDue` com claim atômico + throttle persistido (H9):** cada
  envio é "reivindicado" antes de ser processado (`UPDATE ...
  WHERE status='agendado' AND (claimed_at IS NULL OR claimed_at <
  10 min atrás)`, só quem ganha a disputa processa; claims com mais
  de 10 min são reassumidas). Vale para lembretes e pedidos de
  avaliação, e o `next_try_at` dos pedidos de avaliação é respeitado.
  O throttle (expirar trials a cada 10 min, processar a Onda 1 a cada
  5 min) agora é um compare-and-swap na tabela `settings`
  (`throttle:trials`, `throttle:wave1`), antes era só memória por
  processo, então na Vercel cada requisição processava de novo.
  Testado em unidade: duas execuções concorrentes de `processDue`
  enviam cada notificação **exatamente uma vez**.
- **Alvos de toque (M1):** `.btn.sm` passou de 36 para **44 px** de
  altura mínima; os links de semana/voltar do agendamento e o botão
  voltar também têm 44 px. Medido no Playwright (390px): `.btn.sm`
  com 44px na home e no painel; células de dia **49×56px** (antes
  ~42px) e links de semana/voltar com 44px.
- **Herói da home com status real (M2):** o mock da home agora usa o
  horário real da loja (seg–sex 09:00–19:00, sáb 08:00–17:00, dom
  fechado), igual à página pública. Num dia fechado mostra "Fechado
  hoje", "Sem atendimento hoje" e quando a agenda reabre; num dia
  aberto, os horários do mock são calculados a partir da abertura.
  Verificado no domingo (loja fechada): "Fechado hoje", "Sem
  atendimento hoje (Domingo)", "A agenda reabre segunda às 09:00".
- **QR local e fontes locais, sem CDN (M3):** o gerador de QR
  (qrcode-generator 1.4.4, 20 KB) e as fontes Inter e Plus Jakarta
  Sans (woff2 variáveis, 48 KB + 27 KB) agora são servidos pelo
  próprio app (`/assets/vendor/`, `/assets/fonts/`); a CSP não aceita
  mais cdnjs nem Google Fonts, e o HTML servido não tem nenhuma
  referência a CDN. Verificado: QR renderiza na Minha página (SVG,
  320px) e as fontes carregam como variáveis locais (Inter 100–900,
  Plus Jakarta Sans 200–800); **0 requisições externas**.
- **Pedido de avaliação com estado `falhou` e retry com backoff
  (M12):** o enum agora prevê `falhou` (antes nem existia), com
  `prev_status`, `attempts`, `error`, `next_try_at` e `claimed_at`.
  Cada falha soma uma tentativa e agenda a próxima com backoff
  **15/30/60/120 min**; na 5ª falha vira `falhou` e não é mais
  tentado sozinho. Novo `POST /api/app/review-requests/:id/resend`
  (volta para `pendente`, zera tentativas) e botão "Reenviar" na
  tela de Lembretes, com o erro e a agenda de tentativas.
  Migração: bancos antigos são reconstruídos numa transação
  preservando as linhas.
- **Walk-in gera pedido de avaliação (M9):** o atendimento de balcão
  agora cria o pedido de avaliação na mesma transação (antes ficava
  fora da régua). Achado na verificação: `createReviewRequest` lia
  `appt.client_id`, mas o walk-in passa `clientId`, o INSERT
  silenciosamente não criava a linha; corrigido para aceitar os dois
  nomes. Verificado: walk-in 3389 gerou o pedido 2, `pendente`.
- **Oferta da lista de espera com garantia de entrega e expiração
  (M8):** a oferta só marca `oferecido` depois que a entrega tem
  sucesso; se falhar, a entrada continua `aguardando` e o painel
  mostra "Confirmar envio manual" (o dono confirma que mandou à
  mão). A oferta **expira em 24h** sem resposta e volta para
  `aguardando` (verificado: 25h expira, 23h continua oferecida).
  Verificado com webhook de verdade: entrega com sucesso marca
  `oferecido` com `delivered: true` e o webhook recebe
  `lista_espera.vaga`.
- **Remarcação individual recria a confirmação (M10):** decisão já
  tomada, sem mudança de comportamento, só alinhamento: a
  remarcação individual recria a confirmação imediata (o cliente
  precisa saber da nova data); o que a regra proíbe é a confirmação
  em lote no `syncReminders`. Comentário do código, README e relatório
  alinhados a essa distinção.
- **Excluir avaliação volta o status anterior (M11):** `DELETE
  /api/app/reviews/:id` agora restaura `prev_status` (ou `pendente`)
  em vez de voltar incondicionalmente para `enviado`.

Testes: `npm test` local: **193 passaram, 0 falharam**; `npm test --
--vercel`: **195 passaram, 0 falharam** (eram 168; +25/+27 testes
novos dos P1, incluindo um teste unitário novo,
`tools/test-p1-unit.mjs`, com **32/32**). A única falha conhecida
continua sendo o falso positivo do walk-in após o fechamento às
19:00, nesta rodada ele não apareceu porque os testes rodaram
dentro do horário de funcionamento. Verificação visual (Playwright,
servidor demo, 3 capturas): home domingo/fechado, agendamento passo
3 e Minha página/QR, **14 checks, 0 falhas**. Verificação com
webhook de verdade (catcher local): oferta `delivered: true` e
pedido de avaliação `enviado`, **7 checks, 0 falhas**.
Esquemas `schema-turso.sql` e `schema-postgres.sql` atualizados
(`claimed_at`, nova definição de `review_requests`, marcados
"v1.2.7"); o Postgres continua sem verificação ao vivo (sem
Postgres na VM).

## P2, correções da avaliação geral (v1.2.8)

Correções dos 10 itens P2 da avaliação geral da v1.2.5
(`AVALIACAO-GERAL-2026-12-05.md`), aprovadas por Pedro em 06/12/2026:

- **Senha com mínimo de 10 no cadastro (M23):** o formulário dizia
  mínimo de 8, mas o backend exigia 10. O campo passou para
  `minlength="10"` com o texto "Pelo menos 10 caracteres.", e os
  dois formulários de troca de senha também (a tela de troca
  obrigatória já tinha 10). Verificado no Playwright: `#su-pass`
  com `minlength=10`.
- **Token de reset com TLS e assinatura HMAC (M4):**
  `deliverSecretToken` (ex-`deliverResetToken`, em `api-public.js`)
  agora exige `https:`, URL `http://` não-local é recusada com log
  claro e o token **não** é enviado (localhost continua valendo para
  testes). Cada entrega leva `X-Agendai-Timestamp` e
  `X-Agendai-Signature: sha256=<HMAC-SHA256 de
  "timestamp.corpo">`, com a chave `WEBHOOK_SECRET`, o mesmo padrão
  do `notify.js`; sem secret, envia sem assinatura e avisa uma vez.
  O caminho sem provedor não muda: sem `RESET_DELIVERY_URL`, o reset
  continua sendo só pelo admin. Testado em unidade
  (`tools/test-p2-unit.mjs`, 17/17): http recusado sem enviar nada,
  https com assinatura válida, localhost aceito, sem URL nada sai, e
  o catcher do smoke test confere a assinatura de cada entrega
  (`sigOk`).
- **Verificação de e-mail no cadastro + limite por e-mail no
  `forgot` (M6):** o cadastro agora gera um token de verificação
  (só o hash fica no banco, validade **24h**, tabela nova
  `email_verifications`) e o entrega pelo mesmo canal
  `RESET_DELIVERY_URL` (`kind: 'verify-email'`). Endpoints novos:
  `POST /api/auth/verify-email` (confirma e marca
  `users.email_verified = 1`, o token vale uma vez só) e
  `POST /api/auth/resend-verification` (sempre `{ok: true}`, com
  limite por IP). O `forgot` ganhou o limite por e-mail
  (`forgot-email:<e-mail>`, 5/h) além do por IP. **Decisão:** a
  verificação é sinal de confiança, não trava, sem provedor SMTP,
  travar o cadastro deixaria todo mundo para fora; o painel mostra
  o aviso "Seu e-mail ainda não foi confirmado" com o campo do
  código e o botão "Reenviar código" enquanto não confirmar. O
  envio real por e-mail aguarda a decisão do provedor SMTP, nada
  foi inventado. Verificado: cadastro gera o token no canal, código
  errado é recusado, código certo confirma (e não vale de novo),
  reenvio gera um segundo token, e o 6º `forgot` para o mesmo
  e-mail é 429.
- **Validação de data no painel (M13):** criar agendamento no
  painel e remarcar agora barram data passada e além de 60 dias,
  as mesmas regras do site público (`api-public.js:31-35,132`),
  coerentes com a janela do bootstrap (90 dias atrás / 60 à
  frente). Verificado no smoke test e no Playwright: data passada
  mostra "Escolha uma data de hoje em diante." no formulário.
- **Rate limit em slots, site, troca de senha e reenvio (M14):**
  `GET /api/public/:slug/slots` e `GET /api/public/:slug` com
  120/min por IP; `PUT /api/auth/password` com 10/15 min por IP e
  por conta (checados antes de verificar a senha atual); reenvio de
  lembrete e de pedido de avaliação com 30/h por barbearia.
  Verificado: 125 requisições de slots → 429; 11 trocas com senha
  errada → 429; 31 reenvios distintos → o 31º é 429.
- **Dinheiro `REAL` → `INTEGER` (M17):** `plans.price`,
  `services.price`, `appointments.price` e `expenses.amount` agora
  são `INTEGER` (centavos); `staff.commission` continua `REAL`
  (percentual). O SQLite não muda o tipo com ALTER: o
  `ensureDefaults` reconstrói cada tabela (nova tabela + cópia com
  `CAST(... AS INTEGER)` + drop + rename) numa transação, com as
  FKs desligadas só fora da transação no caminho sqlite e
  `foreign_key_check` depois, o rebuild não apaga os filhos
  (`reminder_sends` e `review_requests` preservados) e o índice
  `appts_day` é recriado. Idempotente: o segundo boot detecta o
  tipo pelo `sqlite_master` e não reconstrói. Verificado no smoke
  test com banco antigo (valores 49,9 → 4990, 45 → 4500, 210,5 →
  21050 preservados; filhos preservados; segundo boot idempotente).
- **Dedup da lista de espera (M21):** o mesmo telefone não entra
  duas vezes no mesmo dia, na página pública e no painel. A
  segunda tentativa devolve a entrada existente com a posição e
  `duplicate: true`, em vez de duplicar. Guarda dupla: checagem na
  aplicação + índice único parcial `waitlist_phone_day`
  (`tenant_id, date, phone_digits`, só para `aguardando` /
  `oferecido` com telefone preenchido; cancelar ou agendar libera
  o telefone). A corrida (dois pedidos ao mesmo tempo) é tratada
  no `catch` do INSERT. Verificado: 2× o mesmo telefone/data →
  mesmo id, `duplicate: true`, 1 linha no banco.
- **Paginação em lembretes, lista de espera e avaliações:**
  `GET reminders/log`, `GET waitlist` e `GET review-requests`
  devolvem `{..., total, page, pages}` com `page`/`limit` (máx.
  200), mesmo padrão da paginação de clientes da v1.2.3. O
  frontend usa: botões "Carregar mais" em Lembretes (pedidos e
  envios) e na Lista de espera. Verificado no Playwright: com 103
  entradas na lista, o botão mostra "Carregar mais (100 de 103)"
  e o clique carrega 100 → 103 linhas.
- **Retry de transação cobrindo o corpo (M18):** o `db.tx()` agora
  retenta o corpo inteiro em `busy|locked|503` (rollback antes, até
  6 tentativas, mesmo backoff do `BEGIN`); erro de COMMIT não é
  retentado (estado desconhecido). Vale para o caminho de teste
  agora; a produção será Postgres. Testado em unidade: função que
  falha com `database is locked` uma vez e depois sucede → retenta
  e completa; erro não-retentável falha de vez, sem repetir.
- **Singular correto (M22):** "1 lançamento" em vez de "1
  lançamentos", helper `plu(n, um, vários)` aplicado em Início,
  Agenda, Relatórios, Financeiro e Admin. Verificado no Playwright
  com banco mínimo (1 despesa no mês): "1 lançamento".
- **"Faltam muito" (critério):** o critério era só `faltas >= 2`,
  medido no banco demo (40 clientes, janela -90/+60 dias), marcava
  **29 de 40** clientes como "faltam muito". Agora exige também
  taxa de falta >= 15% (`faltas / (visitas + faltas)`): **4 de 40**
  (Diego Teixeira 49 visitas/9 faltas, Renan Teixeira 38/7, Breno
  Nunes 19/5, Ramon Barbosa 16/3). O relatório citava 39 de 43
  numa seed anterior, era dado demo exagerado, não bug do
  critério; o critério ficou mais seletivo e o dado foi medido.
- **Limpeza da lista de espera no `seed-demo.js`:** as 3 linhas
  duplicadas ("Espera Visual (27) 99999-0010, Sábado 12/12, Corte")
  eram sujeira de verificações anteriores, sumiram quando o banco
  demo foi recriado; o seed insere só 2 entradas distintas (Rafael
  Almeida e Bruno Lima, 2026-12-08). Nada a corrigir no produto.
- **CSP sem `unsafe-inline` (M16):** `style-src 'self'`, os 129
  `style="..."` do frontend viraram classes utilitárias em
  `app.css` (prefixo `u-`, mais `w0`–`w100` em passos de 5% para as
  larguras de barra, com `!important`: o inline vencia qualquer
  regra, então sem ele a migração mudaria o visual). 0 `style="`
  restante, 0 `onclick=`, 0 `<style>`. E `Permissions-Policy:
  camera=(), microphone=(), geolocation=()` no `handle()`. As
  entradas de cdnjs/Google Fonts já tinham saído da CSP na v1.2.7
  (M3). Verificado: 0 `console.error` por CSP nas telas principais
  e 0 requisições externas.
- **Backup com teste de restauração:** o `backup.sh` agora faz
  `VACUUM INTO` com `busy_timeout=5000` e testa o restore: copia
  o backup para um temporário, roda `PRAGMA integrity_check`,
  conta tenants/plans/users/appointments/clients (exige
  tenants > 0) e apaga o temporário; qualquer passo falho falha o
  script. Verificado de verdade: `restore: ok {"tenants":13,
  "plans":3, "users":13, "appointments":3388, "clients":40}`. O
  `pg_dump` para o Postgres está documentado no script como
  **pendente de teste ao vivo** (sem Postgres na VM).
- **CI/lint:** workflow `.github/workflows/ci.yml` (Node 22:
  lint, testes unitários, `build-assets.mjs` + `git diff
  --exit-code assets.js`, `npm test`, `npm run test:vercel`) e
  `tools/lint.mjs` sem dependências (`node --check` em todos os
  `.js`, sem `style="` no `app.js`, sem manipulador inline nem
  `<style>`, sem CDN em `src/app.js`/`app.css`/`template.js`, CSP
  sem `unsafe-inline`, `Permissions-Policy` presente, colunas de
  dinheiro INTEGER). **Decisão:** sem linter com dependência, o
  pacote é zero-dependências e o lint segue assim.

Testes: `npm test` local: **233 passaram, 0 falharam**; `npm test --
--vercel`: **235 passaram, 0 falharam** (eram 193/195; +40 testes
novos dos P2). Novo teste unitário `tools/test-p2-unit.mjs`:
**17/17** (M4 com fetch simulado, M18 com transação que falha
uma vez). `npm run test:unit`: **49/49** (32 do P1 + 17 do P2).
Verificação visual (Playwright, servidor demo): **14 checks, 0
falhas**, home sem console.error nem requisição externa, cadastro
com `minlength=10`, banner de verificação com formulário e
"Reenviar código", data passada recusada no painel, botão
"Carregar mais (100 de 103)" e clique 100 → 103 linhas,
Financeiro sem erros; singular "1 lançamento" conferido com banco
mínimo. Dois problemas do script de verificação (não do app): o
hash do painel é `#espera` (sem barra), `#/espera` não troca de
tela, e o `goto` para o mesmo hash não recarrega (precisa de
`reload`). O falso positivo do walk-in após o fechamento às 19:00
não apareceu (testes dentro do horário). Esquemas
`schema-turso.sql` (verificado ao vivo em SQLite local, 18
tabelas, idempotente) e `schema-postgres.sql` atualizados
(`email_verified`, `email_verifications`, `waitlist_phone_day`,
dinheiro INTEGER, marcados "v1.2.8"); o Postgres continua sem
verificação ao vivo (sem Postgres na VM).

## Design top 3, correções da avaliação com as skills de UX/UI (v1.2.9)

Correções dos 3 itens prioritários da avaliação de design com as
skills de UX/UI (`AVALIACAO-DESIGN-SKILLS-2026-12-06.md`, nota geral
7,5/10), aprovadas por Pedro em 06/12/2026:

- **Barras de progresso mentiam (D1):** `w5()` devolvia `"w25"` e os
  templates prefixavam outro `w` (`"ww25"`, classe inexistente),
  todas as barras ficavam em 100% do trilho. Os 4 pontos
  (`Início`, `Financeiro`, `Admin` receita por plano e funil)
  agora usam só `${w5(...)}`. Verificado no Playwright com as
  larguras medidas: "Configuração 71% pronta" mede 70% do trilho;
  Receita por serviço 100/55/40/25/25/15/10/5%; Admin por plano
  5/75/20% e funil 100/60/60/60/60/60%.
- **Contrastes do escuro e tokens duplicados (D2, D3, D9):** check
  de "feito" branco sobre `--ok #34d399` dava 1,92:1 no escuro,
  agora usa o token novo `--ok-solid` (#0d7a4b no claro, #067647 no
  escuro): 5,38:1 / 5,69:1. O hover do `.bk-btn` usava
  `--accent-hover` (#7aa8ff) como fundo, 2,37:1 no escuro, agora
  usa `--accent-btn-hover`: 5,25:1 no escuro (8,22:1 no claro).
  Estrelas `#d97706` hardcoded (3,19:1 no claro) viraram o token
  `--stars` (#92400e / #fbbf24): 7,09:1 / 10,84:1. Os tokens
  escuros, duplicados em 2 blocos, foram consolidados num só
  (`@media (prefers-color-scheme: dark)`): o bloco
  `:root[data-theme="dark"]` foi removido, nada no código define
  `data-theme` (não há seletor de tema na UI), o escuro vem só da
  preferência do sistema, então aquele bloco nunca aplicava. As
  regras do KPI herói no escuro também estavam em 2 lugares e
  ficaram num só. `--brand-yellow` ganhou valor explícito no
  escuro (12,34:1 sobre a superfície); o valor do KPI herói
  continua branco no escuro (5,15:1), amarelo sobre o azul do
  cartão daria ~3,9:1. Sem regressão: botão primário 6,28:1 /
  5,15:1, KPI herói 12,78:1 / 5,15:1, links e textos conferidos
  nos dois temas.
- **Confirmações destrutivas nomeiam a consequência (D5):** o
  "Confirmar?" genérico em 9 ações (e o "Apagar tudo?" da conta)
  foi substituído: o segundo toque nomeia a ação ("Excluir
  cliente", "Cancelar agendamento", "Apagar conta"…) e uma nota
  curta sob o botão diz a consequência **antes** do ato, a
  anonimização LGPD do cliente, que só aparecia no toast depois,
  agora é informada antes ("Nome e telefone são apagados (LGPD).
  Se o cliente tiver agendamentos, o histórico fica, sem
  identificar quem é."). Serviço e profissional citam a
  alternativa quando a exclusão é recusada (pausar / afastar);
  conta e plano citam a irreversibilidade e a alternativa. "Sair"
  e "Sair de todos os dispositivos" não mudaram, sair não é
  destrutivo e o cartão de Sessões já explica a consequência.
- **Estados de erro nos painéis de dados (D4):** falha de rede em
  Lembretes, Lista de espera, Relatórios e no histórico
  (Financeiro/Clientes) virava "Carregando…" para sempre, ou, na
  lista de espera, uma tabela vazia sem explicação. Agora cada
  carregador guarda a mensagem do erro (`remErr`/`wlErr`/`repErr`/
  `histErr`) e a tela mostra "Não consegui carregar." + a mensagem
  + botão "Tentar de novo". Se já há dados carregados, o erro
  aparece como banner e os dados ficam visíveis. Achado na
  verificação: o `catch` do `loadHistory` não chamava `render()`,
  então o banner do histórico nunca aparecia, corrigido.
- **Testes:** novo `tools/test-design-unit.mjs` (**62/62**): `w5()`
  e as classes `.w0`–`.w100`; os pares de contraste calculados dos
  tokens do CSS (D2, D3, H2/H3 sem regressão, estrelas, links,
  chips); um só bloco escuro; os 10 rótulos armados e as 10
  consequências; os campos e retries de erro. `npm run test:unit`
  agora roda os 3 arquivos: **111/111** (32 + 17 + 62).
  `npm test`: **238/238** local e **240/240** `--vercel` (eram
  233/235; +5 da seção nova), zero falhas. O falso positivo do
  walk-in após o fechamento às 19:00 não apareceu (testes dentro
  do horário). Verificação visual (Playwright, servidor demo):
  **41 checks, 0 falhas**, larguras das barras, contrastes
  medidos no navegador (claro e escuro), as 10 confirmações
  armadas com as notas, e os 4 estados de erro com falha de rede
  simulada e retry funcionando. Detalhe da verificação: o limite
  de login por conta (10/15 min) travou as contas de teste depois
  de rodadas repetidas do script, é o produto funcionando, não
  defeito; o script passou a logar uma vez por papel e a limpar o
  rate limit do banco demo entre rodadas.

## P0, correções da análise de 06/12/2026 (v1.3.0)

Correções dos 6 itens P0 do documento "Agendaí v1.2.9, análise antes da
integração":

- **P0-1, agendador próprio.** Lembretes, pedidos de avaliação e fim do
  teste grátis rodavam só quando chegava uma requisição. Agora o
  `server.js` chama `app.tick()` a cada minuto (`SCHEDULER=0` desliga,
  `SCHEDULER_INTERVAL_MS` ajusta). Na Vercel, o `vercel.json` agenda
  `/api/cron/tick` a cada 5 min, protegido por `CRON_SECRET` (sem ele, a
  rota responde 404). Atenção: no plano Hobby da Vercel o cron só roda uma
  vez por dia; para lembretes, use o Pro ou a VPS. O processamento por
  requisição continua como reserva.
- **P0-2, sem lembretes em rajada.** Lembrete cujo horário já passou não é
  criado (agendar às 10h para as 11h cria só a confirmação). No envio,
  lembrete de atendimento que já começou é cancelado, e a véspera atrasada
  é cancelada quando já é hora do lembrete de 2h antes, com o motivo
  gravado. O envio também deixou de carregar os serviços de todas as contas
  a cada rodada.
- **P0-3, o site público não altera cadastro.** `findOrCreateClient(...,
  { updateName: false })` no agendamento e na lista de espera públicos. O
  nome diferente vai para `appointments.booked_name`, e a resposta do
  agendamento devolve o que a pessoa digitou, nunca o nome cadastrado
  (antes, digitar o telefone de alguém revelava o nome dessa pessoa).
- **P0-4, planos honestos.** Saem "Domínio próprio" (não existe) e "Até 5
  unidades" (eram profissionais); "Lembretes no WhatsApp" virou "Lembretes
  automáticos via integração (webhook)". Bancos existentes são corrigidos
  uma vez no boot (flag `plans_copy_v130`). O admin mostra o limite como
  "profissionais ativos" e avisa, no editor de plano, para listar só o que
  existe.
- **P0-5, avaliações de verdade.** Concluir um atendimento cria um pedido
  com token aleatório; o link vai para `/avaliar/<token>`, onde o próprio
  cliente dá nota, comenta e escolhe o nome exibido ("Primeiro nome +
  inicial" por padrão). Um link vale uma avaliação, por 60 dias
  (`GET/POST /api/public/review/:token`). Na página pública, avaliações de
  clientes e depoimentos cadastrados pelo dono aparecem separados, e só as
  de clientes entram na nota. O casamento por nome (depoimento do dono
  marcava o pedido como respondido) foi removido. Campo opcional de link do
  Google, mostrado ao cliente depois que ele avalia. Pedidos antigos ganham
  token no próximo envio.
- **P0-6, LGPD.**
  - `/termos` e `/privacidade`, com links no cadastro, no agendamento, na
    lista de espera, na avaliação e nos rodapés. **São modelos: revise com
    um advogado** e preencha `LEGAL_NAME`, `LEGAL_DOC`, `LEGAL_EMAIL` e
    `LEGAL_ADDRESS` (enquanto vazios, os textos mostram o campo como
    pendente, destacado).
  - Aceite explícito no cadastro (caixa desmarcada). Contas criadas pelo
    admin e contas antigas aceitam no primeiro acesso: o painel responde
    403 com `code: 'terms'` até `POST /api/auth/accept-terms`. A versão
    fica em `legal.js` (`TERMS_VERSION`); trocar a versão pede novo aceite.
  - Exportação de todos os dados da conta em JSON
    (`GET /api/app/export`, botão "Exportar meus dados" em Minha página),
    sem senhas nem tokens.
  - Carência antes de apagar: conta com clientes ou agendamentos só pode ser
    apagada pelo admin `DELETE_GRACE_DAYS` (30) dias depois de cancelada.
    Conta vazia continua podendo ser apagada na hora.
  - Registro de auditoria (`audit_log`) só de inclusão: gatilhos no banco
    recusam UPDATE e DELETE. Registra login, senha, aceite dos termos,
    exportação, mudanças de situação e remarcações, edição/anonimização/
    exclusão de cliente, exclusões em geral e todas as ações do admin, com
    ids e campos alterados (nunca nome ou telefone de cliente). Sobrevive à
    exclusão da conta. Tela "Auditoria" no admin, com filtro por conta.

Testes: `npm test` local **274/274** e `npm run test:vercel` **276/276**;
`npm run test:unit` **125/125** (novo `tools/test-p0-unit.mjs`, 14). Dois
testes antigos dependiam do relógio e foram ajustados: o atendimento do
teste de concorrência do P1 passou para amanhã (lembrete de atendimento já
começado não sai mais) e o limite de tempo do scrypt no login caiu de 40
para 15 ms (em máquina rápida ele leva ~30 ms). Verificação visual no
Chrome: agendamento com aviso de privacidade, Minha página, página de
avaliação (enviar e "obrigado"), Termos e Auditoria, sem erros no console.

## Lote 1: fundações da agenda e autoatendimento (v1.3.1)

Primeiro lote das funcionalidades vindas do Pulso e do Ervo, reescritas no
padrão do Agendaí (sem dependências, SQLite/Turso):

- **Fuso por estabelecimento** (`tenants.timezone`, painel em Minha página,
  Regras da agenda). "Hoje", "agora", lembretes, relatórios e o convite
  .ics usam o fuso da conta. O processamento de lembretes roda uma vez por
  fuso. As funções `today()`, `nowMin()` e `localIso()` aceitam o fuso.
- **Expediente por profissional** (`staff.hours`): por dia da semana, folga
  ou intervalos com pausa (ex.: 09–12 e 13–18). Sem expediente próprio,
  segue o horário da casa, que sempre limita.
- **Serviços por profissional** (tabela `staff_services`). Profissional sem
  serviços marcados faz todos. A página só oferece os serviços de quem foi
  escolhido, e "qualquer profissional" escolhe só quem faz todos os
  serviços pedidos. Painel e site recusam agendar com quem não faz.
- **Regras da agenda configuráveis**: intervalo entre horários (5 a 120
  min), folga entre atendimentos, antecedência mínima, horizonte (dias) e
  prazo para o cliente cancelar pelo link.
- **Link do cliente** (`/a/<token>`, gerado em todo agendamento): ver o
  horário, confirmar presença, cancelar ou remarcar até o prazo da conta,
  e baixar o convite `.ics`. O link vai na confirmação, no webhook
  `agendamento.criado` e nos lembretes (com `PUBLIC_URL` definido). O
  painel mostra "Cliente confirmou". Cancelar e remarcar pelo link ficam
  na auditoria e disparam `agendamento.cancelado` / `agendamento.remarcado`.
- **Radar de retorno** (Relatórios): cada serviço pode ter "retorno
  previsto" em dias; quem passou do prazo (ou vence em até 7 dias) e não tem
  horário marcado aparece com o atraso e um convite pronto para copiar.

Testes: `npm test` **305/305**, `npm run test:vercel` **307/307**,
`npm run test:unit` **125/125**. O teste do walk-in que dependia do
horário agora vira aviso fora do horário de funcionamento.

## Lote 2: equipe com login, recepção, caixa e Pix (v1.3.2)

- **Acessos da equipe** (Equipe, Acessos ao painel): o dono cria acessos de
  **recepção** e de **profissional** (ligado a um profissional da equipe,
  um acesso por profissional). Senha provisória, troca obrigatória e aceite
  dos termos no primeiro acesso. Desativar derruba as sessões na hora; o
  login de acesso desativado é recusado. Papéis no banco: `owner`,
  `recepcao`, `profissional` (a tabela `users` é reconstruída uma vez).
- **Permissões no servidor**: recepção usa agenda, clientes, lista de
  espera, lembretes e caixa, sem financeiro, comissões, serviços, equipe,
  configurações, relatórios nem exportação. Profissional vê e mexe só na
  própria agenda (o que ele cria vai sempre para ela). O painel mostra só
  as áreas de cada papel.
- **Chegada e fila do dia**: botão "Chegou" na agenda e no caixa; selo
  "Na sala de espera".
- **Caixa** (Caixa e recepção): fila do dia com valor, pago e quanto falta;
  recebimento por Pix (QR copia e cola gerado na hora), dinheiro (com
  troco), débito e crédito; recebimento avulso; totais do dia por forma.
  Estorno exige motivo, não apaga o registro e fica na auditoria; a
  recepção só estorna recebimentos do dia.
- **Pix copia e cola** (`pix.js`): BR Code estático do Banco Central com
  CRC16, conferido contra o exemplo oficial do manual. Sem intermediário:
  o dinheiro cai direto na conta e a confirmação é manual ("Pix caiu").
  O tipo da chave é escolhido (CPF e telefone têm 11 dígitos).
- **Sinal no agendamento**: percentual ou valor fixo, com política exibida
  ao cliente. O agendamento pela página mostra o QR do sinal, e o link do
  cliente mostra o sinal pendente ou pago. A recepção confirma o sinal no
  caixa; estornar o sinal volta para pendente.
- **Comissão congelada**: ao concluir, o percentual do profissional fica
  gravado no atendimento (`commission_pct`); mudar a comissão depois não
  altera meses passados. O Financeiro mostra também o recebido no caixa.

Testes: `npm test` **339/339**.

## Lote 3: vendas e retenção (v1.3.3)

- **Pacotes de sessões**: catálogo em Serviços (ex.: 4 cortes por R$ 160,
  validade em dias). Venda em Clientes, botão Pacotes (dono e recepção), com
  preço e sessões congelados no pacote do cliente e recebimento no caixa.
  Ao agendar no painel, "Usar sessão de pacote" tira o serviço do preço. O
  saldo é calculado pelos agendamentos ligados: concluído e falta consomem,
  confirmado reserva, cancelar devolve. Pacote de um cliente não vale para
  outro; vencido ou sem saldo é recusado.
- **Orçamento com aprovação online** (`/o/<token>`): itens, quantidade,
  validade e observações; o cliente aprova ou recusa (com motivo) pelo
  link; aprovado mostra o Pix do total. No painel, lista com "parado há X
  dias", mensagem pronta para cobrar resposta e "Receber" no orçamento
  aprovado. Webhook `orcamento.aprovado` / `orcamento.recusado`.
- **Etiquetas e listas**: até 8 etiquetas por cliente, filtro por etiqueta
  (`GET /api/app/clients?tag=`) e cópia dos contatos da lista. Aviso para
  não usar dado de saúde em etiqueta (toda a equipe vê).
- **Funil de clientes** em Clientes: novos, agendados, confirmaram,
  atendidos e sumidos, calculado pela agenda.
- **Origem do cliente**: site, painel, balcão ou importação, mais
  `utm_source`/`utm_campaign` do link da página (ex.:
  `/s/minha-loja?utm_source=instagram`). Relatório "De onde vêm os
  clientes novos" em Relatórios.
- **Importação por planilha** (só o dono): colar ou abrir um CSV com
  nome; WhatsApp; etiquetas. Até 2.000 linhas; telefone já cadastrado não
  duplica nem troca o nome, só soma etiquetas; o que foi ignorado vem
  explicado.
- **Perguntas antes do atendimento** (Minha página): até 8, de texto, sim
  ou não ou opções, obrigatórias ou não. Respondidas no agendamento pela
  página e mostradas no agendamento do painel. Aviso para não pedir dados
  de saúde (dados sensíveis na LGPD).

Testes: `npm test` **365/365**.

## Lote 4: WhatsApp com conectores (v1.3.4)

Cada conta liga o próprio WhatsApp em **Lembretes → Canal do WhatsApp** (só o responsável):

- **API oficial da Meta**: ID do número, token de acesso e o nome de cada modelo aprovado (confirmação, véspera, 2h antes, avaliação, lista de espera). A ordem das variáveis aparece na tela. Mensagem livre só até 24h depois da última mensagem do cliente, como a Meta exige.
- **Evolution API** e **Z-API** (não oficiais): endereço/instância/chaves e textos editáveis com `{nome}`, `{estabelecimento}`, `{data}`, `{hora}`, `{servicos}`, `{profissional}`, `{link}`. A tela avisa do risco de bloqueio do número.
- **Webhook do servidor** (`NOTIFY_WEBHOOK_URL`) continua como opção e é o padrão quando a conta não ligou nada.

Segurança: as credenciais ficam cifradas no banco (AES-256-GCM com chave derivada de `SESSION_SECRET`) e nunca voltam para o painel, que mostra só os 4 últimos caracteres. O endereço da Evolution precisa ser `https` e público (endereços internos e de metadados da nuvem são recusados; `WA_ALLOW_PRIVATE=1` só para testes).

Respostas dos clientes: cada conta recebe um endereço próprio `/api/wa/in/<token>` para cadastrar como webhook no provedor (a Meta também recebe o token de verificação). O cliente responde:

- **1 / SIM**: confirma a presença no próximo horário;
- **2 / REMARCAR**: recebe o link para remarcar ou cancelar;
- **SAIR**: deixa de receber mensagens automáticas (marcado no cadastro como "Sem mensagens"); **VOLTAR** reativa.

Nova aba **Conversas** (responsável e recepção): lista por cliente com não lidas, histórico do que entrou e saiu (automáticas e falhas aparecem marcadas) e resposta pelo painel. Atualiza a cada 30 s.

Variáveis novas (opcionais): `ZAPI_BASE_URL`, `META_GRAPH_URL` (para apontar a outro endereço) e `WA_ALLOW_PRIVATE` (testes).

## v1.3.8: fotos da página

- **Foto de perfil (logo) e banner** em Minha página → Aparência → Fotos da página. A logo aparece no topo da página de agendamento (com o banner atrás), na barra do site, no link do cliente e no painel.
- **Foto de cada profissional** em Equipe → Editar. Aparece na escolha do profissional, na seção Equipe da página, na lista da equipe e no financeiro; sem foto, ficam as iniciais.
- O navegador reduz e recorta a foto antes de enviar (logo e profissional quadradas, banner 3:1) e manda em WebP (ou JPEG, se o navegador não fizer WebP). Limites depois de reduzida: logo 300 KB, banner 900 KB, profissional 250 KB.
- As fotos ficam no próprio banco (tabela `media`, em base64): na Vercel não há disco permanente, e o backup do banco leva as fotos junto. Cada envio tem um endereço novo (`/api/m/<id>`), servido com cache longo; trocar ou remover apaga a foto antiga.
- Segurança: só JPEG, PNG e WebP, conferidos pelos primeiros bytes do arquivo (SVG é recusado); a imagem sai com `nosniff` e uma CSP que não deixa nada rodar. Só o dono troca as fotos.

## v1.3.7: todos os ramos, seções e auditoria detalhada

- **Ramo no cadastro.** Quem cria a conta escolhe o ramo (barbearia, salão, estética, manicure, sobrancelha e cílios, massoterapia, tatuagem, banho e tosa, aulas e personal, terapias e consultório, outro). A conta já nasce com serviços sugeridos desse ramo; em Serviços aparece o aviso para revisar preços e durações, e os Primeiros passos só marcam o item quando o dono edita um serviço ou clica em "Já revisei". O admin também escolhe o ramo ao criar uma conta. "Adicionar serviços sugeridos" usa o ramo da conta.
- **Nome do produto.** Bancos que ficaram com o nome antigo "Anotaí" passam a mostrar agendaí (outro nome escolhido no admin é mantido). O item de plano "Site da barbearia" virou "Página de agendamento própria".
- **Minha página e conta em seções no topo:** Dados e link, Aparência, Horários e regras, Pix e sinal, Domínio e TV, Indique e ganhe, Segurança e privacidade (verificação em duas etapas, senha, sessões, exportar dados, termos e aviso de privacidade).
- **Auditoria:** "Ver detalhes" em cada linha mostra data e hora completas, quem, papel, conta, ação, registro afetado, IP e os campos registrados. Todas as ações têm descrição em português.
- **Planos (admin):** cartões padronizados, com "Editar" e o menu "Mais" (Destacar, Desativar, Excluir) do mesmo tamanho em todos.
- **Sem buracos:** cartões lado a lado têm a mesma altura; o gráfico sem movimento mostra uma mensagem em vez de eixos com R$ 0 e R$ 1; a Visão geral do admin ganhou "Contas por situação".

## Ajustes de tela (v1.3.6)

- Linha de agendamento (Início, Agenda): a ação do momento (Chegou ou Chamar na TV) e Concluir ficam à vista; Faltou, Remarcar, Desfazer chegada e Cancelar vão para o menu **Mais**. A linha se adapta à largura do cartão (container query), sem espremer nome e serviço.
- Clientes: Editar à vista; Pacotes, Orçamento e Excluir no menu **Mais**.
- Link do cliente: botões em grade (Confirmar presença em destaque; Remarcar e Adicionar ao calendário lado a lado; Cancelar por último).
- Conta nova: o Início mostra **Primeiros passos** no lugar dos números zerados.
- Cadastro: o texto do aceite dos termos não quebra mais em pedaços; o aviso de e-mail não confirmado também.
- Cadastro sem menção ao teste grátis (o aviso fica só na página do produto).
- Página do produto completa: como funciona, recursos por área, para quem é, planos, perguntas frequentes e chamada final.
- Página do estabelecimento: o nome vira o título e a frase de apresentação fica logo abaixo, em tamanho de leitura (antes a frase inteira era o título gigante); o menu de seções rola de lado em vez de ser cortado; botões ocupam a largura no celular.
- Visual sem enfeites (a logo do agendaí continua a mesma): sem pontinhos decorativos, sem setas nos botões (setas do calendário viraram ícones), variação em % sem triângulos, listas sem marcadores; destaque de marca-texto em "agenda cheia" na página do produto.
- Celular: no painel e no admin, o menu (Início, Agenda… / Visão geral, Contas…) abre por um botão de menu no topo, como gaveta lateral; fecha ao escolher uma tela, ao tocar fora ou com Esc.
- Painel e admin: a marca fica à esquerda, alinhada com a barra lateral; na página do produto, alinhada com o conteúdo.
- Planos: "Lembretes automáticos via integração (webhook)" virou "Lembretes e confirmações no WhatsApp" (corrigido também em bancos existentes).

## Lote 5: plataforma (v1.3.5)

**Subdomínio e domínio próprio com HTTPS automático.** O `Caddyfile` agora usa `on_demand_tls`: cada subdomínio de conta (`ponto-certo.seudominio.com.br`) e cada domínio próprio verificado ganha certificado no primeiro acesso, sem plugin de DNS. Antes de emitir, o Caddy pergunta a `/api/tls/permitido?domain=…`, que só libera o endereço do app, subdomínios de contas existentes e domínios próprios já verificados. Em **Minha página → Domínio próprio**, o dono informa o domínio, recebe a instrução do CNAME (alvo: `CUSTOM_DOMAIN_TARGET` ou o host de `PUBLIC_URL`) e clica em verificar (o servidor confere o DNS).

**Aparência da página.** Cor principal (8 opções), topo claro ou escuro, texto "Sobre", Instagram, texto do botão de agendar e o que mostrar (preços, equipe, avaliações, botão do mapa).

**TV da recepção.** Link `/tv/<token>` (gerar, trocar e desligar em Minha página). A equipe toca em "Chamar na TV" na agenda ou no caixa e o nome aparece em destaque; a tela mostra só primeiro nome e inicial do sobrenome.

**Verificação em duas etapas (TOTP).** Qualquer login pode ligar em Minha página (dono) ou Configurações (admin), com app autenticador e 8 códigos de recuperação de uso único. O mesmo código não vale duas vezes. Com `ADMIN_REQUIRE_2FA=1`, o admin só usa o painel depois de ligar. O admin pode desligar o 2FA de uma conta (quem perdeu o celular), o que fica na auditoria.

**Integrações (dono).**
- *Chaves de API* (`/api/v1`, `Authorization: Bearer agk_…`), só leitura ou leitura e escrita, mostradas uma vez, revogáveis, 600 chamadas/hora por chave. Rotas: `GET /conta`, `/servicos`, `/profissionais`, `/horarios?data=&servicos=&profissional=`, `/agendamentos?de=&ate=` (até 93 dias), `/agendamentos/:id`, `/clientes?busca=`, `/pagamentos?de=&ate=`; escrita: `POST /agendamentos`, `PATCH /agendamentos/:id` (status ou remarcação). A escrita passa pelas mesmas regras do painel (conflito, expediente, lembretes).
- *Webhooks* (até 5 por conta), com escolha de eventos (agendamento criado, remarcado, cancelado, confirmado pelo cliente, chegada, chamado, concluído, falta, reaberto; pagamento registrado e estornado; orçamento aprovado e recusado), assinatura `X-Agendai-Signature: sha256=HMAC(segredo, timestamp + "." + corpo)`, novas tentativas em 1 min, 5 min, 30 min, 2 h e 6 h, pausa automática depois de 20 falhas seguidas, histórico de entregas e reenvio.

**Indicações.** Cada conta tem um link `/cadastro?ref=CÓDIGO`; quem se cadastra por ele fica ligado a quem indicou. O admin vê o ranking (indicações e quantas viraram assinantes) e define o texto da recompensa. A concessão é manual.

**Suporte.** O dono abre chamados em **Suporte**; o admin responde em **Suporte** no admin; o aviso `suporte.chamado` também vai para `NOTIFY_WEBHOOK_URL`.

Variáveis novas: `ADMIN_REQUIRE_2FA`, `CUSTOM_DOMAIN_TARGET`.

## Deploy na Vercel (só para testes)

Decisão (05/12/2026): a Vercel serve só para subir uma versão de teste e
mostrar o produto; **a produção vai para outra VPS** (ver abaixo). O
caminho da Vercel continua funcionando para testes, com o Turso como banco.

1. Crie o banco no [Turso](https://turso.tech) e anote `TURSO_DATABASE_URL`
   (libsql://...) e `TURSO_AUTH_TOKEN`.
2. Importe o repositório na Vercel. A entrada é `api/index.js` (função
   serverless que chama o mesmo `createApp()` do `server.js`); o
   `vercel.json` redireciona todas as rotas para ela. **Não** é o
   `server.js` que roda na Vercel, servidor com `listen()` não funciona
   como função serverless.
3. Em Settings → Environment Variables, cadastre as variáveis do
   `env.example`, no mínimo `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`,
   `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `SESSION_SECRET` (frase longa e
   aleatória) e `PUBLIC_URL` com https.
4. Deploy. Sem `TURSO_DATABASE_URL` a função responde 500 pedindo a
   configuração, em vez de subir com banco vazio (na Vercel não há disco
   permanente).

> **Plano gratuito da Vercel (Hobby):** o Vercel Cron só roda uma vez por dia
> nesse plano (o `vercel.json` já vem com uma vez por dia, 08:00 de Brasília;
> com "a cada 5 minutos" o deploy falha). Para lembretes e webhooks saírem na
> hora, use um agendador externo gratuito (por exemplo, cron-job.org) chamando
> `GET https://SEU-ENDERECO/api/cron/tick` a cada 5 minutos com o cabeçalho
> `Authorization: Bearer <CRON_SECRET>`. No plano Pro, pode voltar o
> `schedule` para `*/5 * * * *`.

> Atenção: o rate limit (login, cadastro, agendamento) é persistente no
> banco desde a v1.2.1, então vale também na Vercel. Antes era só em
> memória e zerava a cada invocação serverless.

## Deploy numa VPS (Docker ou systemd), produção

A produção vai para uma VPS (decisão de 05/12/2026; a Vercel é só para
testes). O repositório já tem `Dockerfile`, `Caddyfile` e
`agendai.service` prontos para esse caminho.

```bash
# Docker
docker build -t agendai . && docker run -d -p 3000:3000 \
  -v agendai-data:/data --env-file .env agendai

# ou systemd: copie agendai.service para /etc/systemd/system/,
# ajuste WorkingDirectory e rode systemctl enable --now agendai
# HTTPS com Caddy: copie Caddyfile para /etc/caddy/Caddyfile
```

Backup diário (só VPS/banco local): `0 3 * * * /opt/agendai/backup.sh`
, usa `VACUUM INTO` e guarda os últimos 14 dias em `backups/`.
O Turso tem backup próprio; não há backup local dele aqui.

## Esqueci a senha

Não existe envio de e-mail neste projeto (não há SMTP configurado).
Dois caminhos:

1. **Pelo dono, com token:** `POST /api/auth/forgot { email }` gera um
   token de uso único, válido por 1 hora. O token é enviado por POST
   para `RESET_DELIVERY_URL`, se configurada (ligue num fluxo n8n/Make
   que mande o link por WhatsApp/e-mail). Depois:
   `POST /api/auth/reset { email, token, next }`. A resposta do
   `/forgot` é sempre `{ ok: true }`, exista a conta ou não, e o token
   nunca vai para log nem para a resposta, no banco fica só o hash.
2. **Pelo admin (caminho operacional):** no painel admin, ou
   `POST /api/admin/accounts/:id/reset-password`, gera uma senha
   provisória (devolvida uma única vez na resposta). A senha antiga
   deixa de valer na hora e o dono é obrigado a trocá-la no primeiro
   login (`mustChangePassword: true` no login).

## Planos e limites

`units` do plano = **número máximo de profissionais ativos**
(Essencial 1, Equipe 2, Rede 5). O limite é aplicado ao criar um novo
profissional; reativar um afastado não conta como novo, e contas que
já estavam acima do limite não perdem ninguém. Não há cobrança
integrada, decisão (05/12/2026): a plataforma é só marcação, sem
pagamento (sem Pix, Mercado Pago ou Stripe). O status da conta
(`trial`/`ativo`/`vencido`/`cancelado`/`cortesia`) é controlado
manualmente pelo admin. O trial dura `trialDays` (padrão 7) e vira
`vencido` na primeira visita após o prazo.

## Regras de agenda (as que mais dão bug)

- Agendamento e remarcação conferem conflito **dentro da mesma
  transação**, dois clientes não ficam com o mesmo horário.
- Walk-in ("encaixe") também verifica conflito e bloqueio, mas não o
  horário de funcionamento: ele registra algo que já aconteceu.
- Só agendamento `confirmado` pode ser remarcado. `concluido`/`faltou`
  só voltam para `confirmado` dentro de 15 min da mudança de status
  (botão Desfazer, para corrigir um clique errado); depois disso o
  encerramento é definitivo. `cancelado` reabre com checagem de conflito.
- Encaixe explícito: no painel, a caixa "Permitir sobreposição (encaixe)"
  aceita o conflito de forma consciente e marca o agendamento com
  `overbook=1` (selo "Encaixe" na agenda). Sem ela, conflito é 409.
  O site público nunca permite sobreposição.
- Ao afastar um profissional, o painel avisa quantos agendamentos futuros
  confirmados ele ainda tem (e quem são), afastar não cancela nada
  sozinho, é preciso remarcar ou cancelar antes.
- Profissional afastado e serviço pausado não entram em novo
  agendamento, nem pelo painel.
- Um telefone é um cliente. Pelo painel, agendar com o mesmo WhatsApp e
  outro nome atualiza o cadastro. Pelo site público, **nunca** (v1.3.0): o
  nome digitado fica no agendamento (`bookedName`) e o painel mostra o selo
  "Agendou como …" para o dono conferir.
- Cliente pode ser editado no painel. Excluir um cliente com histórico
  anonimiza o cadastro (nome e telefone viram "Cliente removido") e
  mantém os agendamentos, é o correto para a LGPD; sem histórico, a
  exclusão é definitiva.

## Dinheiro e carregamento do painel

- Todos os valores (serviços, agendamentos, despesas, planos) são
  guardados em **centavos inteiros** no banco (R$ 45,50 = 4550). A API
  continua falando em reais, nada muda para quem usa o painel ou o
  site. Bancos antigos (em reais) são migrados uma única vez na
  inicialização, com a flag `money_cents`.
- O painel não baixa mais o banco inteiro ao abrir: agendamentos e
  despesas vêm numa janela de 90 dias para trás e 60 para frente,
  clientes vêm paginados (200 por vez, com o total) e o histórico de
  1 ano é carregado sob demanda ao abrir Financeiro ou Clientes.
  Endpoints novos: `GET /api/app/clients?page&limit&q` e
  `GET /api/app/history?from&to`.
- Avaliações da página agora são cadastradas no painel (aba Minha
  página): `POST /api/app/reviews` e `DELETE /api/app/reviews/:id`.
- O fuso horário da agenda é lido via `Intl` a cada chamada, e não
  depende mais de o Node ter lido `TZ` na inicialização.
- O trial vencido expira em lote no boot e, no máximo, a cada 10 min
  por processo, não só quando alguém olha a conta.
- Cada erro da API traz `requestId` (e o cabeçalho `X-Request-Id`);
  o log registra o id, o método, a rota e o tempo.
- `/health` só responde `ok` se o banco responder a um `SELECT 1`;
  com o banco fora, responde 503.
- O webhook de avisos aceita `WEBHOOK_SECRET`: cada envio sai com
  `X-Agendai-Signature` (HMAC-SHA256 de `timestamp.corpo`) e
  `X-Agendai-Timestamp`, para o receptor conferir antes de confiar.
  URLs `http://` são recusadas, exceto localhost.
- O `backup.sh` falha com mensagem clara se o banco não existir ou
  estiver vazio, e verifica se o arquivo gerado tem conteúdo.

## Variáveis de ambiente

Ver `env.example`, todas documentadas lá, incluindo `BASE_DOMAIN`
(subdomínios por barbearia), `NOTIFY_WEBHOOK_URL` (aviso de
agendamento/cancelamento) e `RESET_DELIVERY_URL` (acima).
