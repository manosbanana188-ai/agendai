#!/bin/sh
# Backup diário do banco. Coloque no cron: 0 3 * * * /opt/agendai/backup.sh
# Cobre o SQLite local. Para o Postgres de produção (VPS), ver o final.
set -e
cd "$(dirname "$0")"
mkdir -p backups
# CORREÇÃO (04/12/2026, lote 2): o backup não roda mais em cima de um arquivo
# inexistente ou vazio. Antes, se DATABASE_FILE apontasse para um arquivo
# que não existe, o VACUUM INTO criava um "backup" vazio sem reclamar, e
# só se descobria na hora de restaurar. Agora o script falha com mensagem
# clara, e o cron registra o erro.
DB="${DATABASE_FILE:-data/agendai.db}"
if [ ! -f "$DB" ]; then echo "backup: banco não encontrado em $DB, verifique DATABASE_FILE" >&2; exit 1; fi
if [ ! -s "$DB" ]; then echo "backup: banco vazio em $DB, nada para copiar" >&2; exit 1; fi
# CORREÇÃO (06/12/2026, P2): busy_timeout no VACUUM INTO. Sem ele, um
# backup disparado enquanto o servidor escreve podia falhar com
# "database is locked", o servidor abre o banco com busy_timeout=5000
# (db.js), o backup não abria.
node --disable-warning=ExperimentalWarning -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(process.env.DATABASE_FILE||'data/agendai.db');
db.exec('PRAGMA busy_timeout = 5000');
db.exec(\"VACUUM INTO 'backups/agendai-\" + new Date().toISOString().slice(0,10) + \".db'\");
"
# O backup gerado precisa ter conteúdo: um VACUUM INTO de um banco corrompido
# pode gerar arquivo vazio sem falhar.
LAST="backups/agendai-$(date -u +%F).db"
if [ ! -s "$LAST" ]; then echo "backup: arquivo gerado vazio em $LAST" >&2; exit 1; fi
# CORREÇÃO (06/12/2026, P2): teste de restauração, o backup só vale se
# abrir. Copia para um arquivo temporário, confere a integridade e conta
# as tabelas principais; se qualquer passo falhar, o script falha e o cron
# registra. O arquivo temporário é apagado no fim.
TMP="$(mktemp -d)/restore.db"
cp "$LAST" "$TMP"
node --disable-warning=ExperimentalWarning -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(process.argv[1], {readOnly:true});
const chk=db.prepare('PRAGMA integrity_check').get();
if (chk.integrity_check!=='ok') { console.error('restore: integrity_check falhou:', chk.integrity_check); process.exit(1); }
const counts={};
for (const t of ['tenants','plans','users','appointments','clients']) counts[t]=db.prepare('SELECT COUNT(*) n FROM '+t).get().n;
if (!counts.tenants) { console.error('restore: backup sem barbearias:', JSON.stringify(counts)); process.exit(1); }
console.log('restore: ok', JSON.stringify(counts));
" "$TMP"
rm -f "$TMP"
# Mantém os últimos 14 backups.
ls -1t backups/agendai-*.db | tail -n +15 | xargs -r rm --

# Postgres (produção na VPS), PENDENTE DE TESTE AO VIVO (não há Postgres
# nesta máquina para rodar o restore). Quando a VPS estiver pronta, o backup
# do Postgres é pg_dump, não este script:
#   pg_dump -Fc "$PGDATABASE" > backups/agendai-$(date -u +%F).dump
#   pg_restore -d "$PGDATABASE" backups/agendai-<data>.dump
# E o restore se testa igual: pg_restore num banco vazio e SELECT COUNT(*)
# nas tabelas principais. Até lá, este script só cobre o SQLite local.
