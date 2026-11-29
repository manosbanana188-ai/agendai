#!/bin/sh
# Backup diário do banco. Coloque no cron: 0 3 * * * /opt/agendai/backup.sh
set -e
cd "$(dirname "$0")"
mkdir -p backups
node --disable-warning=ExperimentalWarning -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(process.env.DATABASE_FILE||'data/agendai.db');
db.exec(\"VACUUM INTO 'backups/agendai-\" + new Date().toISOString().slice(0,10) + \".db'\");
"
# Mantém os últimos 14 backups.
ls -1t backups/agendai-*.db | tail -n +15 | xargs -r rm --
