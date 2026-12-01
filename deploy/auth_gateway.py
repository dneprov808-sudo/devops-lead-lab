#!/usr/bin/env python3
"""Private single-owner static Academy gateway. No Git writes or lab execution."""
import argparse
import contextlib
import getpass
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import sqlite3
import time
from http.cookies import SimpleCookie, CookieError
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ITERATIONS = 600_000
TTL = 86400
WINDOW = 900
MAX_FAILURES = 8
MAX_BODY = 8 * 1024 * 1024
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/library.html": ("library.html", "text/html; charset=utf-8"),
    "/interview.html": ("interview.html", "text/html; charset=utf-8"),
    "/architecture.html": ("architecture.html", "text/html; charset=utf-8"),
    "/site.css": ("site.css", "text/css; charset=utf-8"),
    "/course.css": ("course.css", "text/css; charset=utf-8"),
    "/progress.js": ("progress.js", "text/javascript; charset=utf-8"),
    "/course.js": ("course.js", "text/javascript; charset=utf-8"),
    "/manifest.json": ("manifest.json", "application/json"),
}
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}\Z")
IDENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\Z")
BAD_IDS = {"constructor", "prototype", "__proto__"}


def digest(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, ITERATIONS)


def validate_origin(origin):
    u = urlsplit(origin)
    if (u.scheme not in ("http", "https") or not u.hostname or
            u.username or u.password or u.path or u.query or u.fragment or
            origin != u.scheme + "://" + u.netloc):
        raise ValueError("Set exact browser origin, without trailing slash")
    if u.scheme == "http" and u.hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Plain HTTP only for local browser / SSH tunnel")
    return u


def valid_id(value):
    return isinstance(value, str) and IDENT.fullmatch(value) and value not in BAD_IDS


def validate_progress(p):
    def fields(value, expected):
        return isinstance(value, dict) and set(value) == set(expected)
    if (not fields(p, ("format", "version", "reading", "interview")) or
            p["format"] != "academy-site-progress" or type(p["version"]) is not int or p["version"] != 1):
        raise ValueError("Progress format")
    reading, interview = p["reading"], p["interview"]
    if not fields(reading, ("seen", "last")) or not fields(interview, ("drafts", "ratings")):
        raise ValueError("Progress fields")
    seen, last = reading["seen"], reading["last"]
    if not isinstance(seen, list) or len(seen) > 100000 or not all(valid_id(x) for x in seen):
        raise ValueError("Reading IDs")
    if last is not None and (not fields(last, ("id", "chapter")) or not all(valid_id(x) for x in last.values())):
        raise ValueError("Last chapter")
    drafts, ratings = interview["drafts"], interview["ratings"]
    if (not isinstance(drafts, dict) or not isinstance(ratings, dict) or
            len(drafts) > 10000 or len(ratings) > 10000):
        raise ValueError("Interview records")
    if not all(valid_id(k) and isinstance(v, str) and len(v) <= 200000 for k, v in drafts.items()):
        raise ValueError("Drafts")
    if not all(valid_id(k) and v in ("ok", "review") for k, v in ratings.items()):
        raise ValueError("Ratings")
    result = json.dumps(p, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    if len(result.encode("utf-8")) > MAX_BODY - 1024:
        raise ValueError("Progress too large")
    return result


class Store:
    def __init__(self, path):
        self.path = Path(path)

    @contextlib.contextmanager
    def connect(self):
        self.path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        fd = os.open(self.path, os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
        os.close(fd)
        if self.path.stat().st_mode & 0o077:
            raise ValueError("Database permissions must be private")
        con = sqlite3.connect(self.path, timeout=5)
        try:
            con.execute("PRAGMA foreign_keys=ON")
            con.execute("BEGIN IMMEDIATE")
            version = con.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, 1):
                raise ValueError("Unsupported auth database schema")
            if version == 0:
                con.execute("CREATE TABLE owner (id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB NOT NULL, password BLOB NOT NULL)")
                con.execute("CREATE TABLE sessions (token TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL)")
                con.execute("CREATE TABLE throttle (id INTEGER PRIMARY KEY CHECK(id=1), since INTEGER NOT NULL, failures INTEGER NOT NULL)")
                con.execute("CREATE TABLE progress (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, payload TEXT NOT NULL)")
                con.execute("PRAGMA user_version=1")
            yield con
            con.commit()
        except BaseException:
            con.rollback()
            raise
        finally:
            con.close()

    def set_password(self, password, reset=False):
        if not isinstance(password, str) or not 15 <= len(password) <= 256:
            raise ValueError("Password must contain 15–256 characters")
        salt = secrets.token_bytes(32)
        hashed = password_hash(password, salt)
        with self.connect() as con:
            exists = con.execute("SELECT id FROM owner").fetchone() is not None
            if exists != reset:
                raise ValueError("Use init once; use reset-password for existing account")
            con.execute("INSERT OR REPLACE INTO owner VALUES(1,?,?)", (salt, hashed))
            con.execute("DELETE FROM sessions")
            con.execute("DELETE FROM throttle")

    def configured(self):
        with self.connect() as con:
            return con.execute("SELECT id FROM owner").fetchone() is not None

    def login(self, password):
        now = int(time.time())
        with self.connect() as con:
            row = con.execute("SELECT since,failures FROM throttle WHERE id=1").fetchone()
            since, failures = row if row and now - row[0] < WINDOW else (now, 0)
            if failures >= MAX_FAILURES:
                return None, 429
            owner = con.execute("SELECT salt,password FROM owner WHERE id=1").fetchone()
            if owner is None:
                return None, 503
            if not isinstance(password, str) or len(password) > 256 or not hmac.compare_digest(password_hash(password, owner[0]), owner[1]):
                con.execute("INSERT OR REPLACE INTO throttle VALUES(1,?,?)", (since, failures + 1))
                return None, 401
            con.execute("DELETE FROM throttle")
            con.execute("DELETE FROM sessions WHERE expires<=?", (now,))
            # Bound retained sessions; revoke oldest before creating a new one.
            con.execute("DELETE FROM sessions WHERE token IN (SELECT token FROM sessions ORDER BY expires DESC, token LIMIT -1 OFFSET 19)")
            token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
            con.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), csrf, now + TTL))
            return token, 200

    def session(self, token):
        if not token or not TOKEN.fullmatch(token):
            return None
        with self.connect() as con:
            return con.execute("SELECT csrf FROM sessions WHERE token=? AND expires>?", (digest(token), int(time.time()))).fetchone()

    def logout(self, token):
        with self.connect() as con:
            con.execute("DELETE FROM sessions WHERE token=?", (digest(token),))

    def get_progress(self):
        with self.connect() as con:
            row = con.execute("SELECT revision,payload FROM progress WHERE id=1").fetchone()
        return {"revision": row[0], "backup": json.loads(row[1])} if row else {"revision": 0, "backup": None}

    def save_progress(self, expected, backup):
        if type(expected) is not int or expected < 0:
            raise ValueError("Revision required")
        payload = validate_progress(backup)
        with self.connect() as con:
            row = con.execute("SELECT revision FROM progress WHERE id=1").fetchone()
            current = row[0] if row else 0
            if expected != current:
                return None
            con.execute("INSERT OR REPLACE INTO progress VALUES(1,?,?)", (current + 1, payload))
            return current + 1

    def backup(self, destination):
        destination = Path(destination)
        if destination.resolve() == self.path.resolve():
            raise ValueError("Choose different backup path")
        fd = os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        try:
            with contextlib.closing(sqlite3.connect(self.path)) as source, contextlib.closing(sqlite3.connect(destination)) as target:
                source.backup(target)
                if target.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                    raise ValueError("Backup integrity failed")
        except BaseException:
            destination.unlink()
            raise


STYLE = """body{background:#0b1322;color:#e8eef9;font:16px/1.6 system-ui;margin:0;padding:24px}
main{max-width:440px;margin:12vh auto;background:#142236;border:1px solid #35465e;padding:30px;border-radius:20px}
input,button{box-sizing:border-box;width:100%;padding:12px;border-radius:9px;font:inherit;margin:10px 0}
input{background:#0b1322;color:white;border:1px solid #62748a}button{background:#8de4cd;color:#102a26;border:0;font-weight:700}
a{color:#a9d6ff}p{color:#b9c9de}"""
def page(title, body):
    return ('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>Academy · ' + html.escape(title) + '</title><style>' + STYLE +
            '</style><main><p>DEVOPS LEAD ACADEMY</p><h1>' + html.escape(title) + '</h1>' + body + '</main></html>').encode()


class Handler(BaseHTTPRequestHandler):
    server_version = "Academy"
    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def log_message(self, *args):
        pass  # Never log credentials, cookies or request bodies.

    def send(self, status, data=b"", mime="text/plain; charset=utf-8", headers=()):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        if self.path.startswith("/account/"):
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def json(self, status, payload):
        self.send(status, json.dumps(payload, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def redirect(self, target, headers=()):
        self.send(303, headers=(("Location", target), *headers))

    def cookie(self, token, age):
        secure = "; Secure" if self.server.origin.scheme == "https" else ""
        return ("Set-Cookie", f"{self.server.cookie_name}={token}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict{secure}")

    def token(self):
        try:
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
            value = cookies.get(self.server.cookie_name)
            return value.value if value else None
        except CookieError:
            return None

    def trusted(self, mutate=False):
        return (self.headers.get_all("Host") == [self.server.origin.netloc] and
                (not mutate or self.headers.get_all("Origin") == [self.server.origin_url]))

    def body(self, mime, limit):
        if self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != mime:
            raise ValueError("Unexpected content type")
        sizes = self.headers.get_all("Content-Length") or []
        if len(sizes) != 1 or not re.fullmatch(r"[0-9]{1,9}", sizes[0]):
            raise ValueError("Length required")
        size = int(sizes[0])
        if not 0 < size <= limit:
            raise ValueError("Body too large")
        raw = self.rfile.read(size)
        if len(raw) != size:
            raise ValueError("Incomplete body")
        return raw.decode("utf-8")

    def form(self):
        return parse_qs(self.body("application/x-www-form-urlencoded", 4096), strict_parsing=True, max_num_fields=4)

    def login_page(self, status=200, notice=""):
        self.send(status, page("Вход", "<p>" + html.escape(notice) +
            '</p><form method="post" action="/account/login"><label>Пароль<input type="password" name="password" autocomplete="current-password" maxlength="256" required></label><button>Войти</button></form>'),
            "text/html; charset=utf-8")

    def do_GET(self):
        try:
            if not self.trusted():
                return self.json(403, {"error": "Forbidden host"})
            token = self.token()
            session = self.server.store.session(token)
            if self.path == "/account/login":
                return self.redirect("/") if session else self.login_page()
            if not session:
                return self.json(401, {"error": "Login required"}) if self.path.startswith("/account/api/") else self.redirect("/account/login")
            if self.path == "/account/api/session":
                return self.json(200, {"csrf": session[0]})
            if self.path == "/account/api/progress":
                return self.json(200, self.server.store.get_progress())
            if self.path == "/account/profile":
                return self.send(200, page("Личный кабинет", '<p>Закрытый доступ владельца. Сохранение и восстановление прогресса — в меню курса.</p><a href="/">Продолжить обучение</a><form method="post" action="/account/logout"><input type="hidden" name="csrf" value="' + session[0] + '"><button>Выйти</button></form>'), "text/html; charset=utf-8")
            if self.path not in FILES:
                return self.json(404, {"error": "Not found"})
            name, mime = FILES[self.path]
            path = self.server.release.resolve(strict=True) / name
            if path.is_symlink() or not path.is_file() or path.stat().st_size > 10 * 1024 * 1024:
                return self.json(503, {"error": "Release unavailable"})
            data = path.read_bytes()
            # Preserve offline static CSP and bytes on disk; only authenticated pages
            # receive the server-mode marker and same-origin connect permission.
            if name in ("index.html", "library.html", "interview.html"):
                if b"connect-src 'none'" not in data or b"</head>" not in data:
                    return self.json(503, {"error": "Unsupported release page"})
                data = data.replace(b"connect-src 'none'", b"connect-src 'self'", 1)
                data = data.replace(b"</head>", b'<meta name="academy-server" content="1"></head>', 1)
            return self.send(200, data, mime)
        except (OSError, sqlite3.Error, ValueError):
            return self.json(503, {"error": "Service unavailable"})

    do_HEAD = do_GET

    def do_POST(self):
        try:
            if not self.trusted(mutate=True):
                return self.json(403, {"error": "Forbidden origin"})
            if self.path == "/account/login":
                form = self.form()
                if set(form) != {"password"} or len(form["password"]) != 1:
                    raise ValueError("Invalid form")
                token, status = self.server.store.login(form["password"][0])
                if token:
                    return self.redirect("/", (self.cookie(token, TTL),))
                return self.login_page(status, "Слишком много попыток. Повтори через 15 минут." if status == 429 else "Вход недоступен или пароль неверен.")
            token = self.token()
            session = self.server.store.session(token)
            if not session:
                return self.json(401, {"error": "Login required"})
            if self.path == "/account/logout":
                form = self.form()
                if not hmac.compare_digest(form.get("csrf", [""])[0].encode("utf-8"), session[0].encode()):
                    return self.json(403, {"error": "CSRF"})
                self.server.store.logout(token)
                return self.redirect("/account/login", (self.cookie("", 0),))
            if self.path == "/account/api/progress":
                if not hmac.compare_digest(self.headers.get("X-Academy-CSRF", "").encode(), session[0].encode()):
                    return self.json(403, {"error": "CSRF"})
                payload = json.loads(self.body("application/json", MAX_BODY))
                if not isinstance(payload, dict) or set(payload) != {"revision", "backup"}:
                    raise ValueError("Invalid payload")
                revision = self.server.store.save_progress(payload["revision"], payload["backup"])
                return self.json(409, {"error": "Revision conflict"}) if revision is None else self.json(200, {"revision": revision})
            return self.json(404, {"error": "Not found"})
        except (ValueError, KeyError, TypeError, UnicodeError, RecursionError):
            return self.json(400, {"error": "Invalid request"})
        except (OSError, sqlite3.Error):
            return self.json(503, {"error": "Storage unavailable"})


def make_server(store, release, origin, port=8091):
    parsed = validate_origin(origin)
    if not store.configured():
        raise ValueError("Initialize owner password before starting")
    server = HTTPServer(("127.0.0.1", port), Handler)
    server.store, server.release = store, Path(release)
    server.origin, server.origin_url = parsed, origin
    server.cookie_name = "__Host-academy" if parsed.scheme == "https" else "academy-local"
    return server


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default=os.environ.get("ACADEMY_AUTH_DB", "/var/lib/academy-auth/academy.sqlite3"))
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("init")
    sub.add_parser("reset-password")
    backup = sub.add_parser("backup")
    backup.add_argument("destination")
    serve = sub.add_parser("serve")
    serve.add_argument("--origin", default=os.environ.get("ACADEMY_ORIGIN", "http://127.0.0.1:8090"))
    serve.add_argument("--release", default="/srv/academy/current")
    serve.add_argument("--port", type=int, default=8091)
    args = parser.parse_args()
    store = Store(args.db)
    if args.action in ("init", "reset-password"):
        password = getpass.getpass("Academy password: ")
        if password != getpass.getpass("Repeat password: "):
            raise SystemExit("Passwords differ")
        store.set_password(password, reset=args.action == "reset-password")
        print("Password stored; prior sessions revoked")
    elif args.action == "backup":
        if not store.configured():
            raise SystemExit("Initialize database first")
        store.backup(args.destination)
        print("Backup verified")
    else:
        with make_server(store, args.release, args.origin, args.port) as server:
            server.serve_forever()


if __name__ == "__main__":
    main()
