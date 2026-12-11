#!/usr/bin/env bash
# Copia AnaheimHub + Patanet da VPS atual para a VPS nova. Roda no GitHub Actions (workflow "Manutenção da VPS",
# tarefa migrar-ensaio), que tem as chaves das duas: os dados passam pelo runner, de um ssh para o outro, sem
# arquivo intermediário e sem nada no log além de status, contagens e tamanhos (o repositório é público).
#
# A VPS atual só é LIDA (pg_dump, tar). Na VPS nova, tudo é apagado e copiado de novo a cada execução, então
# o ensaio pode ser repetido quantas vezes for preciso; a virada de verdade é este mesmo script + DNS.
#
# MODO=ensaio (padrão): na VPS nova, desliga o que fala com o mundo lá fora (posts do Instagram, bot/avisos do
#   Discord, captura de spoilers) para não duplicar nada enquanto a VPS atual segue sendo a produção.
# MODO=virada: copia igual e deixa tudo ligado (usar com a VPS atual já parada para escrita).
#
# Variáveis: H_ATUAL U_ATUAL [P_ATUAL] KEY_ATUAL H_NOVA KEY_NOVA [MODO]
set -euo pipefail
MODO="${MODO:-ensaio}"
secao() { echo; echo "=================== $*"; }

eval "$(ssh-agent -s)" >/dev/null
trap 'ssh-agent -k >/dev/null 2>&1 || true' EXIT
for k in "$KEY_ATUAL" "$KEY_NOVA"; do printf '%s\n' "$k" | tr -d '\r' | ssh-add - >/dev/null 2>&1; done
mkdir -p ~/.ssh && chmod 700 ~/.ssh
ssh-keyscan -T 15 -p "${P_ATUAL:-22}" "$H_ATUAL" >> ~/.ssh/known_hosts 2>/dev/null
ssh-keyscan -T 15 "$H_NOVA" >> ~/.ssh/known_hosts 2>/dev/null
O=(-o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=10)
atual() { ssh "${O[@]}" -p "${P_ATUAL:-22}" "${U_ATUAL}@${H_ATUAL}" "$@"; }
nova()  { ssh "${O[@]}" "root@${H_NOVA}" "$@"; }
atual true && nova true && echo "acesso às duas VPS: ok (modo: $MODO)"

secao "1. Inventário da VPS atual (só leitura)"
atual 'bash -s' <<'EOF'
echo "--- MySQL (bancos e tamanhos)"
mysql -NBe "select table_schema, concat(round(sum(data_length+index_length)/1048576,1),' MB'), count(*) as tabelas from information_schema.tables where table_schema not in ('mysql','sys','performance_schema','information_schema') group by 1" 2>&1 || echo "(sem acesso ao MySQL como root)"
echo "--- /root (o que mais existe lá, com tamanho)"
du -sh /root/* /root/.[!.]* 2>/dev/null | sort -h | tail -30 | sed 's#/root/##'
echo "--- permissão da pasta /root: $(stat -c %a /root)"
EOF

secao "2. VPS nova: parar o que estiver rodando de um ensaio anterior"
nova 'bash -s' <<'EOF'
export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"
pm2 delete gundam-portal nestjs-app >/dev/null 2>&1 || true
echo "pm2 limpo"
EOF

secao "3. PostgreSQL: usuários e bancos"
atual 'runuser -u postgres -- pg_dumpall --globals-only' \
  | nova 'runuser -u postgres -- psql -q -o /dev/null 2>&1 | grep -vE "already exists|já existe" || true'
echo "usuários do banco copiados"
CONTA="select count(*)||' tabelas, '||coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, tablename), false, true, '')))[1]::text::bigint),0)||' linhas' from pg_tables where schemaname not in ('pg_catalog','information_schema')"
for DB in gundam_portal patanet_prod; do
  nova "runuser -u postgres -- dropdb --if-exists --force $DB"
  atual "runuser -u postgres -- pg_dump -Fc $DB" \
    | nova "runuser -u postgres -- pg_restore --create -d postgres 2>&1 | tail -5"
  A=$(atual "runuser -u postgres -- psql -d $DB -Atc \"$CONTA\"")
  N=$(nova "runuser -u postgres -- psql -d $DB -Atc \"$CONTA\"")
  echo "$DB → atual: $A · nova: $N $([ "$A" = "$N" ] && echo '✅' || echo '❌ DIFERENTE')"
  [ "$A" = "$N" ] || exit 1
done

secao "4. Arquivos: código, imagens, .env, nginx e certificados"
REL=$(atual 'readlink -f /root/portal-gundam-tcg-br/dist')
echo "versão do site no ar: $(basename "$REL")"
nova 'rm -rf /root/portal-gundam-tcg-br /root/patanet-deploy /root/anaheimhub-releases && mkdir -p /root/anaheimhub-releases'
ITENS="root/portal-gundam-tcg-br ${REL#/} root/patanet-deploy etc/nginx etc/letsencrypt"
atual "cd / && ls -d root/sync-patanet*.sh 2>/dev/null; true" > /tmp/extras
ITENS="$ITENS $(tr '\n' ' ' < /tmp/extras)"
atual "tar -C / --exclude='root/portal-gundam-tcg-br/public/uploads/tmp' -cf - $ITENS | gzip -1" \
  | nova 'gzip -d | tar -C / -xpf -'
nova "chmod $(atual 'stat -c %a /root') /root"
nova 'du -sh /root/portal-gundam-tcg-br /root/anaheimhub-releases /root/patanet-deploy /root/portal-gundam-tcg-br/public/uploads | sed "s#/root/##"'
echo "imagens do AnaheimHub → atual: $(atual 'find /root/portal-gundam-tcg-br/public/uploads -type f | wc -l') · nova: $(nova 'find /root/portal-gundam-tcg-br/public/uploads -type f | wc -l') arquivos"

# backups, agendamentos e rclone: ficam guardados à parte; só entram em uso na virada (senão os dois
# servidores mandariam backup para o mesmo Drive)
atual "cd / && tar -cf - \$(ls -d etc/cron.d/backup-externo var/spool/cron/crontabs/root root/.config/rclone root/backups 2>/dev/null)" \
  | nova 'rm -rf /root/migracao/guardado && mkdir -p /root/migracao/guardado && tar -C /root/migracao/guardado -xpf - && ls /root/migracao/guardado/*/'
atual 'cat /root/.pm2/dump.pm2' | nova 'mkdir -p /root/migracao && cat > /root/migracao/dump.pm2'

secao "5. VPS nova: ligar ($MODO)"
nova "MODO=$MODO bash -s" <<'EOF'
set -e
export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"
E=/root/portal-gundam-tcg-br/.env
sed -i '/^# >>> ENSAIO-MIGRACAO/,/^# <<< ENSAIO-MIGRACAO/d' "$E"
if [ "$MODO" = "ensaio" ]; then
  # o dotenv fica com o último valor de cada variável: este bloco vence o que estiver acima
  cat >> "$E" <<'ENV'
# >>> ENSAIO-MIGRACAO (removido na virada: a VPS atual ainda é a produção)
SOCIAL_SCHEDULER_ENABLED="false"
SPOILER_CAPTURE_ENABLED="false"
DISCORD_ANNOUNCE_ENABLED="false"
DISCORD_BOT_TOKEN=""
DISCORD_WEBHOOK_URL=""
# <<< ENSAIO-MIGRACAO
ENV
  echo "ensaio: Instagram, Discord e spoilers desligados nesta VPS"
fi
cp /root/migracao/dump.pm2 /root/.pm2/dump.pm2
# resurrect sobe com o ambiente salvo na VPS atual (NODE_ENV, API_HOST, NODE_OPTIONS...); o .env é lido no boot
pm2 resurrect >/dev/null
pm2 save >/dev/null
nginx -t 2>&1 | tail -1 && systemctl reload nginx
pm2 jlist | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const p of JSON.parse(s))console.log(`${p.name.padEnd(16)} ${p.pm2_env.status}`)})'
EOF

secao "6. Testes na VPS nova (pelos domínios de verdade, apontados para ela mesma)"
nova 'bash -s' <<'EOF'
t() { curl -sk -o /dev/null -m 15 -w "%{http_code}" --resolve "$1:443:127.0.0.1" "https://$1$2"; }
OK=""
for i in $(seq 1 30); do [ "$(t anaheimhub.com /api/health)" = 200 ] && OK=1 && break; sleep 3; done
[ -n "$OK" ] && echo "✅ API do AnaheimHub respondendo" || echo "❌ API do AnaheimHub não respondeu em 90 s"
for u in "anaheimhub.com /" "anaheimhub.com /cards" "anaheimhub.com /api/health" "app.patanet.app.br /" "api.patanet.app.br /"; do
  set -- $u; echo "  https://$1$2 → $(t "$1" "$2")"
done
echo "  API Patanet direto (porta local): $(curl -s -o /dev/null -m 10 -w '%{http_code}' http://127.0.0.1:3000/ || echo erro)"
EOF
echo
echo "Fim. Modo: $MODO"
