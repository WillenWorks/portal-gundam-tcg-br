#!/usr/bin/env bash
# Configuração inicial da VPS nova (Ubuntu 24.04/26.04 LTS), rodada UMA vez, como root, logo depois de criar a VPS.
# Pode ser rodada de novo sem estragar nada (cada passo confere se já foi feito).
#
#   curl -fsSL https://raw.githubusercontent.com/WillenWorks/portal-gundam-tcg-br/dev/deploy/vps-nova/bootstrap.sh -o bootstrap.sh
#   bash bootstrap.sh
#
# O que faz:
#   1. atualiza o sistema e instala o básico (nginx, certbot, fail2ban, ufw, rclone, ferramentas)
#   2. swap de 4 GB e ajustes de kernel para servidor web
#   3. SSH só com chave (sem senha); root entra só com chave
#   4. firewall: só 22, 80 e 443 abertos
#   5. fail2ban no SSH e atualizações de segurança automáticas
#   6. PostgreSQL 18 (o mesmo da VPS atual), só em localhost
#   7. Docker + Compose (para os projetos novos) com portas presas ao localhost por padrão
#   8. Node 22.20.0 via nvm + pnpm + pm2 (o que o AnaheimHub e a Patanet usam hoje)
#   9. chave SSH exclusiva para o GitHub Actions (mostrada UMA vez, para virar secret)
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

NODE_VERSION="22.20.0"     # igual à VPS atual (o script de deploy da Patanet usa esse caminho)
PNPM_VERSION="10.33.0"     # packageManager do AnaheimHub
NVM_VERSION="v0.40.3"
PG_VERSION="18"
SWAP_GB=4

passo() { echo; echo "==================== $*"; }
[ "$(id -u)" -eq 0 ] || { echo "rode como root"; exit 1; }
. /etc/os-release
echo "Sistema: $PRETTY_NAME"

# Segurança antes de tudo: sem chave SSH cadastrada, desligar a senha trancaria você para fora.
if ! grep -qE '^(ssh-ed25519|ssh-rsa|ecdsa-sha2)' /root/.ssh/authorized_keys 2>/dev/null; then
  echo "❌ Nenhuma chave SSH em /root/.ssh/authorized_keys. Cadastre sua chave (painel da Hostinger) e rode de novo."
  exit 1
fi

passo "1. Sistema atualizado e pacotes básicos"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold full-upgrade
apt-get -y -q install ca-certificates curl gnupg git ufw fail2ban unattended-upgrades \
  nginx certbot python3-certbot-nginx rclone dnsutils htop jq zstd unzip build-essential ffmpeg

passo "2. Swap de ${SWAP_GB} GB e ajustes de kernel"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l "${SWAP_GB}G" /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
cat > /etc/sysctl.d/90-servidor.conf <<'EOF'
# swap só quando faltar memória de verdade
vm.swappiness = 10
vm.vfs_cache_pressure = 50
# mais conexões simultâneas para nginx/node
net.core.somaxconn = 4096
net.ipv4.tcp_max_syn_backlog = 4096
net.ipv4.ip_local_port_range = 10240 65535
# BBR: melhor vazão para visitantes em redes móveis
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
# proteções básicas de rede
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
EOF
modprobe tcp_bbr 2>/dev/null || true
echo tcp_bbr > /etc/modules-load.d/bbr.conf
sysctl --system >/dev/null || echo "(algum ajuste de kernel não se aplica nesta VPS; seguindo)"
free -m | sed -n '1,3p'

passo "3. SSH só com chave"
cat > /etc/ssh/sshd_config.d/00-endurecimento.conf <<'EOF'
# lido antes do 50-cloud-init.conf: o primeiro valor de cada opção é o que vale
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
sshd -t
# no Ubuntu 24+ o ssh sobe por socket: cada conexão nova já lê a config; recarrega só se o serviço estiver ativo
if systemctl is-active --quiet ssh; then systemctl reload ssh; fi
echo "senha no SSH: $(sshd -T | grep -i '^passwordauthentication')"

passo "4. Firewall (ufw): só SSH, HTTP e HTTPS"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | head -12

passo "5. fail2ban e atualizações de segurança automáticas"
cat > /etc/fail2ban/jail.d/sshd.local <<'EOF'
[sshd]
enabled  = true
backend  = systemd
maxretry = 5
findtime = 10m
bantime  = 1h
bantime.increment = true
EOF
systemctl enable --now fail2ban >/dev/null && systemctl restart fail2ban
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
# reinício automático desligado: quem decide a hora de reiniciar é você (o pm2 volta sozinho)
echo "fail2ban: $(systemctl is-active fail2ban) · atualizações automáticas: ligadas"

passo "6. PostgreSQL ${PG_VERSION} (só localhost)"
if ! apt-cache policy "postgresql-${PG_VERSION}" | grep -q 'Candidate: [0-9]'; then
  echo "o Ubuntu não traz o ${PG_VERSION}: usando o repositório oficial do PostgreSQL"
  apt-get -y -q install postgresql-common
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
fi
apt-get -y -q install "postgresql-${PG_VERSION}"
PGCONF="/etc/postgresql/${PG_VERSION}/main/conf.d/90-servidor.conf"
# ajustado para 8 GB de RAM dividindo a máquina com node/nginx
cat > "$PGCONF" <<'EOF'
listen_addresses = 'localhost'
shared_buffers = 1GB
effective_cache_size = 3GB
work_mem = 16MB
maintenance_work_mem = 256MB
max_connections = 100
random_page_cost = 1.1
effective_io_concurrency = 200
wal_compression = on
checkpoint_completion_target = 0.9
log_min_duration_statement = 1000
EOF
systemctl restart "postgresql@${PG_VERSION}-main"
pg_lsclusters

passo "7. Docker + Compose"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  if apt-get update -q && apt-get -y -q install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin; then
    echo "Docker do repositório oficial"
  else
    echo "repositório oficial ainda sem ${VERSION_CODENAME}: usando o Docker do Ubuntu"
    rm -f /etc/apt/sources.list.d/docker.list && apt-get update -q
    apt-get -y -q install docker.io docker-compose-v2 docker-buildx
  fi
fi
mkdir -p /etc/docker
# "ip": porta publicada sem IP explícito fica só em 127.0.0.1 — o Docker passa por cima do ufw, então
# nada de container fica exposto na internet por engano; quem expõe é o nginx.
cat > /etc/docker/daemon.json <<'EOF'
{
  "ip": "127.0.0.1",
  "log-driver": "local",
  "log-opts": { "max-size": "20m", "max-file": "3" },
  "live-restore": true
}
EOF
systemctl enable docker >/dev/null && systemctl restart docker
docker network inspect web >/dev/null 2>&1 || docker network create web >/dev/null
docker --version; docker compose version

passo "8. Node ${NODE_VERSION} (nvm) + pnpm + pm2"
export NVM_DIR="/root/.nvm"
if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_VERSION}/install.sh" | PROFILE=/root/.bashrc bash
fi
set +u; . "$NVM_DIR/nvm.sh"
nvm install "$NODE_VERSION" >/dev/null && nvm alias default "$NODE_VERSION" >/dev/null
npm install -g "pnpm@${PNPM_VERSION}" pm2 >/dev/null 2>&1
set -u
pm2 startup systemd -u root --hp /root >/dev/null
pm2 install pm2-logrotate >/dev/null 2>&1 || true
pm2 set pm2-logrotate:max_size 20M >/dev/null; pm2 set pm2-logrotate:retain 10 >/dev/null
pm2 save --force >/dev/null
echo "node $(node -v) · pnpm $(pnpm -v) · pm2 $(pm2 -v)"

passo "nginx"
sed -i 's/^\s*#\?\s*server_tokens .*/\tserver_tokens off;/' /etc/nginx/nginx.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
mkdir -p /root/backups /srv/apps && chmod 700 /root/backups

passo "9. Chave do GitHub Actions"
K=/root/.ssh/github_actions
if [ ! -f "$K.pub" ]; then
  ssh-keygen -q -t ed25519 -N "" -C "github-actions@vps-nova" -f "$K"
  # o authorized_keys da Hostinger vem sem quebra de linha no fim: sem ela, a chave nova grudaria na anterior
  [ -n "$(tail -c1 /root/.ssh/authorized_keys)" ] && echo >> /root/.ssh/authorized_keys
  cat "$K.pub" >> /root/.ssh/authorized_keys
  echo
  echo "Copie TODO o bloco abaixo (de -----BEGIN até -----END) e guarde no GitHub como secret de SSH da VPS:"
  echo "  github.com/WillenWorks/portal-gundam-tcg-br → Settings → Secrets and variables → Actions → New repository secret"
  echo "(migração: a tarefa migrar-* saiu do workflow em dez/2026 — está no histórico do git; numa VPS só nova, use VPS_SSH_KEY e VPS_HOST)"
  echo "------------------------------------------------------------------------------"
  cat "$K"
  echo "------------------------------------------------------------------------------"
  echo "Depois de salvar no GitHub, apague a cópia daqui:   rm $K"
else
  echo "chave já criada antes (a parte pública continua em authorized_keys)"
fi

passo "Pronto"
echo "Sistema: $PRETTY_NAME · $(nproc) vCPU · $(free -g | awk '/Mem:/{print $2}') GB RAM · disco livre $(df -h / | awk 'NR==2{print $4}')"
[ -f /var/run/reboot-required ] && echo "⚠️  Reinício necessário (kernel novo): rode 'reboot' depois de salvar o secret." || true
