#!/usr/bin/env bash
# Prepares a fresh Ubuntu 26.04 LTS server (Phase 1 of docs/migration/self-hosting-plan.md). Safe to run again: it only repeats what is missing.
# Holds no passwords or keys. Kept in scripts/ because the website publishes the repository folder and scripts/ is blocked in netlify.toml.
#
#   Step 1, as root:                       bash setup.sh install
#   Step 2, once "ssh ceylonry@SERVER" and "sudo true" work there:   sudo bash setup.sh lock-ssh
#   Step 3, automatic updates from main:   sudo bash setup.sh deploys   (from a folder with all files of scripts/server)
set -euo pipefail

ADMIN=ceylonry
SSH_CONF=/etc/ssh/sshd_config.d/10-ceylonry.conf # read before 50-cloud-init.conf; sshd keeps the first value it finds
export DEBIAN_FRONTEND=noninteractive

die() { echo "STOPPED: $*" >&2; exit 1; }
say() { echo; echo "== $*"; }

[ "$(id -u)" = 0 ] || die "run this as root (or with sudo)"
. /etc/os-release
[ "$ID $VERSION_ID" = "ubuntu 26.04" ] || die "made for Ubuntu 26.04, this is $PRETTY_NAME"

install_all() {
	[ -s /root/.ssh/authorized_keys ] || die "root has no SSH key yet; add one first, or the admin user could not log in"

	say "Updating Ubuntu"
	apt-get update -q
	apt-get upgrade -yq
	apt-get install -yq ca-certificates curl cron ufw fail2ban unattended-upgrades

	say "Admin user $ADMIN (key only, no password)"
	id "$ADMIN" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$ADMIN"
	install -d -m 700 -o "$ADMIN" -g "$ADMIN" "/home/$ADMIN/.ssh"
	# only on the first run, so keys added or removed later are left alone
	[ -s "/home/$ADMIN/.ssh/authorized_keys" ] || install -m 600 -o "$ADMIN" -g "$ADMIN" /root/.ssh/authorized_keys "/home/$ADMIN/.ssh/authorized_keys"
	echo "$ADMIN ALL=(ALL) NOPASSWD:ALL" >/etc/sudoers.d/90-ceylonry
	chmod 440 /etc/sudoers.d/90-ceylonry
	visudo -cf /etc/sudoers.d/90-ceylonry

	say "Firewall: only SSH and web traffic may come in"
	ufw default deny incoming
	ufw default allow outgoing
	ufw allow 22/tcp
	ufw allow 80/tcp
	ufw allow 443/tcp
	ufw --force enable

	say "Automatic security updates and blocking of repeated failed logins"
	printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' >/etc/apt/apt.conf.d/20auto-upgrades
	systemctl enable --now fail2ban unattended-upgrades

	say "Caddy, Node.js 24 and PostgreSQL"
	curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key -o /etc/apt/keyrings/caddy.asc
	curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key -o /etc/apt/keyrings/nodesource.asc
	chmod 644 /etc/apt/keyrings/*.asc
	echo "deb [signed-by=/etc/apt/keyrings/caddy.asc] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" >/etc/apt/sources.list.d/caddy.list
	echo "deb [signed-by=/etc/apt/keyrings/nodesource.asc] https://deb.nodesource.com/node_24.x nodistro main" >/etc/apt/sources.list.d/nodesource.list
	apt-get update -q
	apt-get install -yq caddy nodejs postgresql # Ubuntu's own PostgreSQL 18: listens on this server only and gets Ubuntu's security updates
	systemctl enable --now caddy postgresql

	say "Nightly database copy, kept 14 days"
	# ponytail: stays on this server, so it does not survive losing the server. Copy it elsewhere before real data moves in.
	install -d -m 700 -o postgres -g postgres /var/backups/postgresql
	cat >/etc/cron.d/ceylonry-backup <<'CRON'
SHELL=/bin/bash
30 2 * * * postgres set -o pipefail; umask 077; f=/var/backups/postgresql/$(date +\%F).sql.gz; pg_dumpall | gzip > $f.part && mv $f.part $f && find /var/backups/postgresql -name '*.sql.gz' -mtime +14 -delete
CRON
	chmod 644 /etc/cron.d/ceylonry-backup

	check
	echo
	echo "Done. Test 'ssh $ADMIN@SERVER' in a new window before running lock-ssh."
}

lock_ssh() {
	# only from the admin user's own session: that proves its key and sudo work, so nobody is locked out
	[ "${SUDO_USER:-}" = "$ADMIN" ] || die "log in as $ADMIN and run: sudo bash setup.sh lock-ssh"
	printf 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n' >"$SSH_CONF"
	sshd -t || { rm -f "$SSH_CONF"; die "the SSH settings were not valid, nothing changed"; }
	systemctl reload ssh
	sshd -T | grep -E '^(permitrootlogin|passwordauthentication|pubkeyauthentication) '
}

job_timer() {
	cat >"/etc/systemd/system/ceylonry-job-$1.timer" <<UNIT
[Unit]
Description=Times of the scheduled job $1

[Timer]
OnCalendar=$2
Persistent=yes
AccuracySec=5s
Unit=ceylonry-job@$1.service

[Install]
WantedBy=timers.target
UNIT
}

install_deploys() {
	here=$(cd "$(dirname "$0")" && pwd)
	[ -f "$here/deploy.sh" ] && [ -f "$here/Caddyfile" ] && [ -f "$here/functions.env.example" ] || die "copy the whole scripts/server folder, not only this script"
	apt-get install -yq git
	id deploy >/dev/null 2>&1 || adduser --system --group --home /var/lib/deploy --shell /usr/sbin/nologin deploy
	install -d -m 755 -o deploy -g deploy /srv/ceylonry
	install -m 755 "$here/deploy.sh" /usr/local/bin/ceylonry-deploy # owned by root: a change on main cannot change this script
	cat >/etc/systemd/system/ceylonry-deploy.service <<'UNIT'
[Unit]
Description=Update the site to the newest main branch

[Service]
Type=oneshot
User=deploy
EnvironmentFile=-/etc/ceylonry/deploy.env
ExecStart=/usr/local/bin/ceylonry-deploy
TimeoutStartSec=20min
Nice=10
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=/srv/ceylonry /var/lib/deploy
UNIT
	cat >/etc/systemd/system/ceylonry-deploy.timer <<'UNIT'
[Unit]
Description=Look for a newer main branch every minute

[Timer]
OnBootSec=1min
OnUnitInactiveSec=1min
AccuracySec=5s

[Install]
WantedBy=timers.target
UNIT
	# The functions run as their own user: the build (user deploy) runs downloaded packages and must not be able to read the keys.
	id functions >/dev/null 2>&1 || adduser --system --group --no-create-home --shell /usr/sbin/nologin functions
	# its database; it logs in over the local socket as the system user of the same name, so there is no password
	sudo -u postgres psql -Atqc "select 1 from pg_roles where rolname = 'functions'" | grep -q 1 || sudo -u postgres createuser functions
	sudo -u postgres psql -Atqc "select 1 from pg_database where datname = 'ceylonry'" | grep -q 1 || sudo -u postgres createdb -O functions ceylonry
	install -d -m 700 /etc/ceylonry
	# read by systemd as root; the value is filled in on the server only
	[ -e /etc/ceylonry/deploy.env ] || install -m 600 /dev/stdin /etc/ceylonry/deploy.env <<'ENV'
# GitHub token that can only read the clscashflow repository (Contents: read-only). Needed once the repository is private.
#REPO_READ_TOKEN=
ENV
	if [ ! -e /etc/ceylonry/functions.env ]; then
		install -m 600 "$here/functions.env.example" /etc/ceylonry/functions.env
	fi
	grep -q '^POS_ADMIN_TOKEN_SECRET=.' /etc/ceylonry/functions.env || echo "POS_ADMIN_TOKEN_SECRET=$(openssl rand -hex 32)" >>/etc/ceylonry/functions.env # made here, shown nowhere
	cat >/etc/systemd/system/ceylonry-functions.service <<'UNIT'
[Unit]
Description=Server functions (netlify/functions)
After=network.target postgresql.service
StartLimitIntervalSec=0

[Service]
User=functions
EnvironmentFile=/etc/ceylonry/functions.env
# TZ: the code was written for Netlify, where the clock is UTC
Environment=CONTEXT=production TZ=UTC PORT=8787 CURRENT_LINK=/srv/ceylonry/current
ExecStart=/usr/bin/node /srv/ceylonry/current/server/scripts/server/functions.cjs
Restart=always
RestartSec=2
MemoryMax=2G
# /var/lib/ceylonry: the pictures, written by the functions and read by Caddy
StateDirectory=ceylonry
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
UNIT
	# The scheduled jobs. The timers always run; the jobs do nothing until SCHEDULED_JOBS=on is in functions.env (run-job.cjs says why).
	cat >/etc/systemd/system/ceylonry-job@.service <<'UNIT'
[Unit]
Description=Scheduled job %i
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=oneshot
User=functions
EnvironmentFile=/etc/ceylonry/functions.env
Environment=CONTEXT=production TZ=UTC
ExecStart=/usr/bin/node /srv/ceylonry/current/server/scripts/server/run-job.cjs %i
TimeoutStartSec=30min
MemoryMax=2G
StateDirectory=ceylonry
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
UNIT
	# the same times as in netlify.toml; Persistent: a run missed while the server was off is made up for
	job_timer billing-scheduled '*-*-* 02:00:00 UTC'
	job_timer ogf-push-scheduled '*:0/15'
	caddy validate --config "$here/Caddyfile" --adapter caddyfile
	install -m 644 "$here/Caddyfile" /etc/caddy/Caddyfile
	systemctl daemon-reload
	[ -d /srv/ceylonry/current/server ] || rm -f /srv/ceylonry/current/REVISION # built before the functions existed: makes the timer build it again
	systemctl enable --now ceylonry-deploy.timer ceylonry-job-billing-scheduled.timer ceylonry-job-ogf-push-scheduled.timer
	systemctl enable ceylonry-functions
	systemctl restart ceylonry-functions # also reads changed keys; keeps trying until the first version with functions is in place
	systemctl reload caddy
	echo "Updates are on. See them with: journalctl -u ceylonry-deploy"
}

check() {
	say "Check"
	ufw status | head -1
	for s in caddy postgresql fail2ban unattended-upgrades ssh; do echo "$s: $(systemctl is-active "$s" || true)"; done
	echo "node $(node -v), $(psql --version), caddy $(caddy version | cut -d' ' -f1)"
	if [ -f /var/run/reboot-required ]; then echo "A restart is needed to finish the updates."; fi
}

case "${1:-}" in
	install) install_all ;;
	lock-ssh) lock_ssh ;;
	deploys) install_deploys ;;
	check) check ;;
	*) die "use: setup.sh install | lock-ssh | deploys | check" ;;
esac
