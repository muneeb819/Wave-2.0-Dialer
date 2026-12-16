#!/usr/bin/env bash
# Wave Dialer: one-time setup on a fresh Ubuntu 24.04 EC2 instance.
# Run as root from the unpacked package directory:  sudo bash deploy/ec2-setup.sh
# It installs Node.js 22, MariaDB, nginx and Asterisk, creates the database and
# service user, copies the app to /opt/wave-dialer and starts it. It does not
# touch your Asterisk trunk or phone passwords: edit those afterwards (README).
set -euo pipefail

APP_DIR=/opt/wave-dialer
ENV_DIR=/etc/wave-dialer
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo." >&2; exit 1; fi

echo "== Packages"
apt-get update
apt-get install -y ca-certificates curl gnupg nginx mariadb-server asterisk certbot python3-certbot-nginx
if ! command -v node >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== Service user and files"
id wave-dialer >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin wave-dialer
mkdir -p "$APP_DIR" "$ENV_DIR" "$APP_DIR/data"
cp -a "$SRC_DIR/." "$APP_DIR/"
cd "$APP_DIR"
npm ci --omit=dev
npm install --no-save esbuild >/dev/null && npm run build && rm -rf node_modules/esbuild node_modules/@esbuild
chown -R root:wave-dialer "$APP_DIR"
chown wave-dialer:wave-dialer "$APP_DIR/data"

echo "== Database"
DB_PASS="$(openssl rand -hex 20)"
mysql <<SQL
CREATE DATABASE IF NOT EXISTS wavedialer CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'wave'@'localhost' IDENTIFIED BY '${DB_PASS}';
ALTER USER 'wave'@'localhost' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON wavedialer.* TO 'wave'@'localhost';
FLUSH PRIVILEGES;
SQL

echo "== Asterisk AMI"
AMI_SECRET="$(openssl rand -hex 24)"
if ! grep -q '^\[wavedialer\]' /etc/asterisk/manager.conf 2>/dev/null; then
  [ -f /etc/asterisk/manager.conf ] && cp /etc/asterisk/manager.conf /etc/asterisk/manager.conf.orig
  sed "s/CHANGE_ME_LONG_RANDOM_SECRET/${AMI_SECRET}/" "$APP_DIR/deploy/asterisk/manager_wave.conf" > /etc/asterisk/manager.conf
else
  echo "manager.conf already has [wavedialer]; set AMI_SECRET in $ENV_DIR/wave.env to match it."
fi
cp "$APP_DIR/deploy/asterisk/extensions_wave.conf" /etc/asterisk/extensions_wave.conf
grep -q 'extensions_wave.conf' /etc/asterisk/extensions.conf || echo '#include extensions_wave.conf' >> /etc/asterisk/extensions.conf
grep -q '^\[wave_bridge\]' /etc/asterisk/confbridge.conf 2>/dev/null || cat "$APP_DIR/deploy/asterisk/confbridge_wave.conf" >> /etc/asterisk/confbridge.conf
grep -q '^enabled=yes' /etc/asterisk/http.conf 2>/dev/null || { [ -f /etc/asterisk/http.conf ] && cp /etc/asterisk/http.conf /etc/asterisk/http.conf.orig; cp "$APP_DIR/deploy/asterisk/http_wave.conf" /etc/asterisk/http.conf; }
# Ubuntu ships three voicemail modules that register the same application;
# without this only the failing IMAP/ODBC variants win and VoiceMail() is missing.
# chan_sip (deprecated, still shipped) takes the /ws WebSocket and port 5060 from PJSIP,
# which breaks the browser web phone, so it is disabled too.
for m in app_voicemail_imap.so app_voicemail_odbc.so chan_sip.so; do
  # must go inside [modules]; appending at the end lands in [global] and is ignored
  grep -q "noload => $m" /etc/asterisk/modules.conf || sed -i "0,/^\[modules\]/s//[modules]\nnoload => $m/" /etc/asterisk/modules.conf
done
mkdir -p /var/spool/asterisk/monitor/wave
chown asterisk:asterisk /var/spool/asterisk/monitor/wave
chmod 750 /var/spool/asterisk/monitor/wave
systemctl restart asterisk

echo "== Configuration"
if [ ! -f "$ENV_DIR/wave.env" ]; then
  sed -e "s/^DB_PASSWORD=.*/DB_PASSWORD=${DB_PASS}/" -e "s/^AMI_SECRET=.*/AMI_SECRET=${AMI_SECRET}/" "$APP_DIR/.env.example" > "$ENV_DIR/wave.env"
  echo "Created $ENV_DIR/wave.env: set PUBLIC_ORIGIN, DIALER_TIMEZONE, SIP_WSS and SIP_DOMAIN."
fi
chown root:wave-dialer "$ENV_DIR/wave.env"
chmod 640 "$ENV_DIR/wave.env"

echo "== nginx and systemd"
# The HTTPS vhost needs a certificate first, so it is installed disabled.
cp "$APP_DIR/deploy/nginx/wave-dialer.conf" /etc/nginx/wave-dialer.conf.pending
cp "$APP_DIR/deploy/systemd/wave-dialer.service" /etc/systemd/system/wave-dialer.service
systemctl daemon-reload
systemctl enable wave-dialer

cat <<NEXT

Setup finished. Next steps:
 1. Edit $ENV_DIR/wave.env (PUBLIC_ORIGIN, DIALER_TIMEZONE, SIP_WSS, SIP_DOMAIN).
 2. Get a certificate, then enable the HTTPS site:
      certbot certonly --nginx -d your.domain
      sed 's/dialer.example.com/your.domain/g' /etc/nginx/wave-dialer.conf.pending > /etc/nginx/conf.d/wave-dialer.conf
      rm -f /etc/nginx/sites-enabled/default && nginx -t
 3. Add your carrier trunk and phones to /etc/asterisk/pjsip.conf (see deploy/asterisk/pjsip_wave.conf).
 4. Create the first administrator:
      cd $APP_DIR && sudo -u wave-dialer node --env-file=$ENV_DIR/wave.env scripts/create-admin.js admin "Your Name"
 5. systemctl start wave-dialer && systemctl reload nginx
NEXT
