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
# MODO=virada: copia os arquivos com a VPS atual no ar; então para as APIs dela, copia bancos/imagens/.env de novo,
#   liga tudo na nova (com backups e agendamentos) e, se os testes passarem, aposenta a atual; se falharem, religa a atual.
#
# Variáveis: H_ATUAL U_ATUAL [P_ATUAL] KEY_ATUAL H_NOVA KEY_NOVA [MODO]
set -euo pipefail
MODO="${MODO:-ensaio}"
secao() { echo; echo "=================== $*"; }

eval "$(ssh-agent -s)" >/dev/null
CONGELADA=0; RESOLVIDO=0
fim() {
  # qualquer erro depois de congelar a VPS atual: religa ela (o site volta como estava)
  if [ "$CONGELADA" = 1 ] && [ "$RESOLVIDO" = 0 ]; then
    echo; echo "!!! erro no meio da virada: religando a VPS atual"
    atual 'export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"; pm2 restart gundam-portal nestjs-app >/dev/null && pm2 save >/dev/null && echo "VPS atual de volta no ar"' || echo "NÃO CONSEGUI RELIGAR A VPS ATUAL: rodar 'pm2 restart gundam-portal nestjs-app' nela"
  fi
  ssh-agent -k >/dev/null 2>&1 || true
}
trap fim EXIT
for nome in KEY_ATUAL KEY_NOVA; do
  printf '%s\n' "${!nome}" | tr -d '\r' | ssh-add - >/dev/null 2>/tmp/ssh-add.err \
    || { echo "❌ não consegui carregar a chave $nome: $(cat /tmp/ssh-add.err)"; exit 1; }
done
echo "chaves carregadas: $(ssh-add -l | wc -l)"
mkdir -p ~/.ssh && chmod 700 ~/.ssh
ssh-keyscan -T 15 -p "${P_ATUAL:-22}" "$H_ATUAL" >> ~/.ssh/known_hosts 2>/dev/null
ssh-keyscan -T 15 "$H_NOVA" >> ~/.ssh/known_hosts 2>/dev/null
O=(-o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=10)
atual() { ssh "${O[@]}" -p "${P_ATUAL:-22}" "${U_ATUAL}@${H_ATUAL}" "$@"; }
nova()  { ssh "${O[@]}" "root@${H_NOVA}" "$@"; }
atual true || { echo "❌ sem acesso à VPS atual"; exit 1; }
nova true || { echo "❌ sem acesso à VPS nova"; exit 1; }
echo "acesso às duas VPS: ok (modo: $MODO)"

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

secao "3. Arquivos: código, imagens, .env, nginx e certificados (com a VPS atual ainda no ar)"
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
atual "cd / && tar -cf - \$(ls -d etc/cron.d/backup-externo var/spool/cron/crontabs/root root/.config usr/local/sbin/backup-externo.sh root/backups 2>/dev/null)" \
  | nova 'rm -rf /root/migracao/guardado && mkdir -p /root/migracao/guardado && tar -C /root/migracao/guardado -xpf - && ls /root/migracao/guardado/*/'
atual 'cat /root/.pm2/dump.pm2' | nova 'mkdir -p /root/migracao && cat > /root/migracao/dump.pm2'

if [ "$MODO" = "virada" ]; then
  secao "4. VIRADA: congelar a VPS atual (a partir daqui o site fica fora do ar até a VPS nova assumir)"
  atual 'bash -s' <<'EOF'
export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"
cp /root/.pm2/dump.pm2 /root/.pm2/dump.pm2.antes-da-virada
pm2 stop gundam-portal nestjs-app >/dev/null
echo "APIs da VPS atual paradas: $(date -u +%H:%M:%S) UTC"
EOF
  CONGELADA=1
  # tudo que pode ter mudado desde a cópia acima: imagens novas e .env
  # caminho real do .env da Patanet: `current` é um link para a versão publicada (tar não extrai através de link)
  PENV=$(atual 'readlink -f /root/patanet-deploy/current/api/.env')
  atual "cd / && tar -cf - root/portal-gundam-tcg-br/public/uploads root/portal-gundam-tcg-br/.env ${PENV#/}" \
    | nova 'tar -C / -xpf -'
  echo "imagens e .env sincronizados de novo → imagens na nova: $(nova 'find /root/portal-gundam-tcg-br/public/uploads -type f | wc -l')"
  atual 'cat /root/.pm2/dump.pm2.antes-da-virada' | nova 'cat > /root/migracao/dump.pm2'
fi

secao "5. PostgreSQL: usuários e bancos"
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

secao "6. VPS nova: ligar ($MODO)"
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
else
  G=/root/migracao/guardado
  mkdir -p /root/.config /root/backups
  cp -a "$G/root/.config/." /root/.config/ 2>/dev/null || true
  [ -f "$G/usr/local/sbin/backup-externo.sh" ] && install -m 700 "$G/usr/local/sbin/backup-externo.sh" /usr/local/sbin/
  [ -f "$G/etc/cron.d/backup-externo" ] && install -m 644 "$G/etc/cron.d/backup-externo" /etc/cron.d/
  [ -f "$G/var/spool/cron/crontabs/root" ] && crontab "$G/var/spool/cron/crontabs/root"
  cp -an "$G/root/backups/." /root/backups/ 2>/dev/null || true
  echo "virada: backups diários, backup externo (Drive) e agendamentos ligados nesta VPS"
  echo "  backup-externo.sh: $([ -x /usr/local/sbin/backup-externo.sh ] && echo ok || echo FALTA) · rclone: $([ -f /root/.config/rclone/rclone.conf ] && echo ok || echo FALTA) · linhas no crontab: $(crontab -l 2>/dev/null | grep -cvE '^\s*(#|$)')"
fi
# Chromium do Playwright (arte dos posts do Instagram) e ffmpeg (Reels): ficam fora da pasta do
# app (~/.cache/ms-playwright), então não vêm com a cópia — sem eles, todo post aprovado falha
# com "O post não tem imagem JPEG".
command -v ffmpeg >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ffmpeg >/dev/null || true
(cd /root/portal-gundam-tcg-br && pnpm exec playwright install --with-deps chromium >/dev/null 2>&1 \
  || pnpm exec playwright install chromium >/dev/null 2>&1) && echo "Chromium do Playwright: ok" || echo "Chromium do Playwright: FALHOU (rode a tarefa social-navegador)"
cp /root/migracao/dump.pm2 /root/.pm2/dump.pm2
# resurrect sobe com o ambiente salvo na VPS atual (NODE_ENV, API_HOST, NODE_OPTIONS...); o .env é lido no boot
pm2 resurrect >/dev/null
pm2 save >/dev/null
nginx -t 2>&1 | tail -1 && systemctl reload nginx
pm2 jlist | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const p of JSON.parse(s))console.log(`${p.name.padEnd(16)} ${p.pm2_env.status}`)})'
EOF

secao "7. Testes na VPS nova (pelos domínios de verdade, apontados para ela mesma)"
nova 'bash -s' > /tmp/testes <<'EOF'
t() { curl -sk -o /dev/null -m 15 -w "%{http_code}" --resolve "$1:443:127.0.0.1" "https://$1$2"; }
OK=""
for i in $(seq 1 30); do [ "$(t anaheimhub.com /api/health)" = 200 ] && OK=1 && break; sleep 3; done
[ -n "$OK" ] && echo "✅ API do AnaheimHub respondendo" || echo "❌ API do AnaheimHub não respondeu em 90 s"
[ "$(t anaheimhub.com /)" = 200 ] && [ "$(t app.patanet.app.br /)" = 200 ] && [ -n "$OK" ] && echo "RESULTADO=OK" || echo "RESULTADO=FALHA"
for u in "anaheimhub.com /" "anaheimhub.com /cards" "anaheimhub.com /api/health" "app.patanet.app.br /" "api.patanet.app.br /"; do
  set -- $u; echo "  https://$1$2 → $(t "$1" "$2")"
done
echo "  API Patanet direto (porta local): $(curl -s -o /dev/null -m 10 -w '%{http_code}' http://127.0.0.1:3000/ || echo erro)"
EOF
cat /tmp/testes
if [ "$MODO" = "virada" ]; then
  if grep -q RESULTADO=OK /tmp/testes; then
    RESOLVIDO=1   # a nova já assumiu: daqui em diante não se religa mais a atual
    secao "8. VIRADA: aposentar a VPS atual (APIs paradas de vez, sem backups duplicados no Drive)"
    atual 'bash -s' <<'EOF'
export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"
pm2 delete gundam-portal nestjs-app >/dev/null 2>&1 || true
pm2 save --force >/dev/null
mkdir -p /root/desligado-na-virada
[ -f /etc/cron.d/backup-externo ] && mv /etc/cron.d/backup-externo /root/desligado-na-virada/
crontab -l > /root/desligado-na-virada/crontab-root 2>/dev/null && crontab -r || true
echo "VPS atual aposentada (para voltar: ver /root/desligado-na-virada e /root/.pm2/dump.pm2.antes-da-virada)"
EOF
    echo
    echo "✅ VIRADA CONCLUÍDA NO SERVIDOR. Falta: trocar o DNS e os secrets VPS_HOST / VPS_SSH_KEY do GitHub."
  else
    secao "8. VIRADA FALHOU NOS TESTES: religando a VPS atual (nada mudou para os visitantes além da pausa)"
    RESOLVIDO=1
    atual 'export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"; pm2 restart gundam-portal nestjs-app >/dev/null && pm2 save >/dev/null && echo "VPS atual de volta no ar"'
    exit 1
  fi
else
  grep -q RESULTADO=OK /tmp/testes || exit 1
fi
echo
echo "Fim. Modo: $MODO"
