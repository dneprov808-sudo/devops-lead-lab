# Academy Auth & Persistence v1

## Architecture

Nginx (private HTTPS or existing loopback SSH tunnel) → 127.0.0.1:8091 → auth_gateway.py → /srv/academy/current (read only).
Separate persistent SQLite: /var/lib/academy-auth/academy.sqlite3. Static release files on disk remain byte-identical; only authenticated course/library/interview HTTP responses enable same-origin fetch and get a server-mode meta marker. Offline CSP remains connect-src none. Existing academy-deploy.timer keeps fetching CI-approved academy/stable and atomically switching current. No database or credentials in Git, release directories, or web root. Authentication service runs as academy-auth, not academy-deploy. It never executes lab commands or Git writes.

Scope: one private owner, password login (no registration or shared-user isolation), server sessions with 24h absolute expiry, logout and offline password reset. PBKDF2-HMAC-SHA256 600k, per-password random salt, hashed random session tokens, HttpOnly/SameSite=Strict cookie (+ Secure on HTTPS), exact Host and POST Origin, CSRF token for authenticated mutations. Persistent global throttle: 8 failures per 15 min; an attacker can temporarily lock the owner out, so retain VPN/SSH access and restrict exposure. SQLite stores reading marks, last chapter in existing reading backup, interview drafts and self-ratings; explicit save/load in course/library/interview, conflicts preserve local values only with confirmation, server revision prevents simultaneous overwrite. Course position, bookmarks, partial lesson marks, theme, portal SQLite and Space are not synced in v1. Export existing browser JSON before migration, do not clear localStorage. Browser data is not erased on logout; use a trusted personal device. No multi-user claims, no independently verified competence grades.

## One-time installation (owner only, after reviewed merge + green CI)

Use an administrator-controlled checkout of the exact reviewed stable commit; do not run as academy-deploy and do not install unreviewed code. Existing deployment helper and timer stay as-is; the builder and workflow pins are intentionally unchanged. Check port 8091 before use.

```sh
getent passwd academy-auth || sudo useradd --system --user-group --home-dir /var/lib/academy-auth --shell /usr/sbin/nologin academy-auth
sudo install -d -o academy-auth -g academy-auth -m 0700 /var/lib/academy-auth
sudo install -d -o root -g root -m 0755 /usr/local/libexec
sudo install -o root -g root -m 0644 deploy/auth_gateway.py /usr/local/libexec/academy-auth-gateway.py
sudo install -o root -g root -m 0644 deploy/academy-auth.service /etc/systemd/system/academy-auth.service
sudoedit /etc/academy-auth.env
sudo chmod 0600 /etc/academy-auth.env
```

Set the exact browser origin in /etc/academy-auth.env. For existing SSH tunnel on port 8090:

```ini
ACADEMY_ORIGIN=http://127.0.0.1:8090
ACADEMY_AUTH_DB=/var/lib/academy-auth/academy.sqlite3
```

If using a real domain, set ACADEMY_ORIGIN=https://YOUR_ACTUAL_DOMAIN (no trailing slash, include a non-default port if applicable). Configure valid HTTPS separately; never expose password login via cleartext public IP. Do not mix localhost and 127.0.0.1. Do not store passwords in environment or shell history.

```sh
sudo -u academy-auth /usr/bin/python3 /usr/local/libexec/academy-auth-gateway.py init
sudo systemd-analyze verify /etc/systemd/system/academy-auth.service
sudo systemctl daemon-reload
sudo systemctl enable --now academy-auth.service
sudo journalctl -u academy-auth.service -n 30 --no-pager
ss -lntp | grep 8091
```

Password is entered interactively twice, minimum 15 characters. No default password. Init refuses an existing owner. The service must be active and bind only 127.0.0.1:8091 before switching Nginx.

## Nginx cutover

Back up existing vhost configuration. Replace its static location (and any separate direct static locations) with the following; preserve its existing listen/server_name/TLS settings. Disable any other listener or alias serving /srv/academy/current directly. Do not expose port 8091 or database, do not retain an auth bypass or fallback on errors. For initial setup keep the existing loopback listener on 8090 and SSH tunnel.

```nginx
location / {
    proxy_pass http://127.0.0.1:8091;
    proxy_set_header Host $http_host;
    proxy_http_version 1.0;
    proxy_request_buffering on;
    proxy_buffering on;
    proxy_cache off;
    client_max_body_size 8m;
    proxy_connect_timeout 3s;
    proxy_read_timeout 30s;
}
```

```sh
sudo nginx -t && sudo systemctl reload nginx
curl -I http://127.0.0.1:8090/
curl -I http://127.0.0.1:8090/progress.js
curl -i http://127.0.0.1:8090/account/api/progress
```

Expected 303 /account/login for pages/assets and 401 for progress API without cookie. For HTTPS test the actual origin rather than loopback. Browser: login, mark a lesson, save to server, open another trusted device/browser, login, load from server, verify mark. Logout and verify a new request to each asset is denied. Cached browser data and already rendered pages are not remotely erased. Test changing current symlink via normal CI-approved deployment: session and saved progress survive. Verify timer with systemctl list-timers academy-deploy.timer. Do not start a second static server.

## Backup, password reset and updates

```sh
sudo install -d -o academy-auth -g academy-auth -m 0700 /var/lib/academy-auth/backups
sudo -u academy-auth /usr/bin/python3 /usr/local/libexec/academy-auth-gateway.py backup /var/lib/academy-auth/backups/academy-$(date +%F-%H%M%S).sqlite3
sudo -u academy-auth /usr/bin/python3 /usr/local/libexec/academy-auth-gateway.py reset-password
```

Reset revokes all sessions and preserves saved progress. Backups include credentials hashes, sessions and study data; keep private and copy encrypted off-host. To restore, stop auth service, preserve current DB privately, verify backup integrity, install reviewed backup at DB path as academy-auth mode 0600, reset password (revokes restored sessions), start service. Never copy a live SQLite DB with cp as a substitute for the backup command. Back up before schema/code updates. Auth code/systemd configuration are owner-reviewed root-owned control plane and require explicit reinstall/restart; content remains automatically updated. If auth service fails, Nginx must fail closed (502), not serve unprotected static files. Rollback backend to previously reviewed installed code only if schema compatible. Never use public access as rollback.

## Validation

Run from reviewed checkout:
```sh
python3 -m unittest -v test_auth_gateway
node test_static_site_progress.mjs
python3 -m unittest -v test_static_site test_pull_deploy
python3 site/build.py
```
Tests added for access gate, logout, CSRF, origin, password reset, rate limiting, backup, revision conflict and persistent data. Actual VPS installation/TLS/browser acceptance required; no production access. This service is a small single-owner gateway, not an enterprise identity provider. Python HTTPServer is loopback-only behind Nginx; use mature IdP/WSGI stack and security review before public/multi-user service.

References: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html ; https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html ; https://nginx.org/en/docs/http/ngx_http_proxy_module.html
