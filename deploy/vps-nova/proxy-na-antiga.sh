#!/usr/bin/env bash
# Rodar UMA vez na VPS ANTIGA, como root, logo depois da virada. Enquanto o DNS propaga, quem ainda chega
# no IP antigo é repassado para a VPS nova (HTTPS, mesmo domínio), em vez de ver a API desligada.
#   curl -fsSL https://raw.githubusercontent.com/WillenWorks/portal-gundam-tcg-br/claude/quirky-galileo-1pozhj/deploy/vps-nova/proxy-na-antiga.sh | bash
# Para desfazer: os sites antigos ficam em /root/desligado-na-virada/nginx-sites-enabled
set -euo pipefail
NOVA="189.24.18.58"
GUARDA=/root/desligado-na-virada/nginx-sites-enabled
mkdir -p "$GUARDA"
for f in /etc/nginx/sites-enabled/*; do
  [ "$(basename "$f")" = "proxy-para-nova" ] && continue
  mv "$f" "$GUARDA/"
done
bloco() { # $1 = server_name  $2 = pasta do certificado
cat <<CONF
server {
    listen 443 ssl;
    server_name $1;
    ssl_certificate /etc/letsencrypt/live/$2/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$2/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    server_tokens off;
    client_max_body_size 50m;
    location / {
        proxy_pass https://$NOVA;
        proxy_ssl_server_name on;
        proxy_ssl_name \$host;
        proxy_set_header Host \$host;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$proxy_nova_upgrade;
        proxy_read_timeout 120s;
    }
}
CONF
}
{
  echo 'map $http_upgrade $proxy_nova_upgrade { default upgrade; "" ""; }'
  bloco "anaheimhub.com www.anaheimhub.com" anaheimhub.com
  bloco "api.patanet.app.br www.api.patanet.app.br srv1042161.hstgr.cloud" api.patanet.app.br
  bloco "app.patanet.app.br www.app.patanet.app.br" app.patanet.app.br
  echo 'server { listen 80 default_server; server_name _; server_tokens off; return 301 https://$host$request_uri; }'
} > /etc/nginx/sites-enabled/proxy-para-nova
if nginx -t; then
  systemctl reload nginx
  echo "✅ VPS antiga repassando para a nova ($NOVA)"
  for d in anaheimhub.com app.patanet.app.br; do echo "  https://$d → $(curl -sk -o /dev/null -m 15 -w '%{http_code}' --resolve "$d:443:127.0.0.1" "https://$d/")"; done
  echo "  https://anaheimhub.com/api/health → $(curl -sk -o /dev/null -m 15 -w '%{http_code}' --resolve "anaheimhub.com:443:127.0.0.1" https://anaheimhub.com/api/health)"
else
  rm -f /etc/nginx/sites-enabled/proxy-para-nova; mv "$GUARDA"/* /etc/nginx/sites-enabled/
  echo "❌ configuração recusada pelo nginx — sites antigos restaurados"; exit 1
fi
