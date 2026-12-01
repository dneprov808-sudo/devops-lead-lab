import http.client
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from urllib.parse import urlencode

from deploy.auth_gateway import Store, make_server, validate_origin, validate_progress, MAX_FAILURES

PASSWORD = "test-only synthetic password 123"
BACKUP = {"format":"academy-site-progress","version":1,"reading":{"seen":["linux-1"],"last":None},
          "interview":{"drafts":{"K8S-001":"synthetic"},"ratings":{"K8S-001":"ok"}}}


class AuthTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.store = Store(self.root/"data"/"academy.sqlite3")
        self.store.set_password(PASSWORD)
        self.release = self.root/"release"
        self.release.mkdir()
        (self.release/"index.html").write_text("<head>connect-src 'none'</head>private course")
        (self.release/"progress.js").write_text("private JS")
        self.origin = "https://academy.example.invalid"
        self.server = make_server(self.store, self.release, self.origin, 0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, body=None, cookie=None, headers=None):
        h = {"Host":"academy.example.invalid"}
        if method == "POST":
            h["Origin"] = self.origin
        if cookie:
            h["Cookie"] = cookie
        h.update(headers or {})
        with_connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)
        try:
            with_connection.request(method, path, body=body, headers=h)
            response = with_connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            with_connection.close()

    def login(self):
        status, headers, _ = self.request("POST","/account/login",urlencode({"password":PASSWORD}),
                                            headers={"Content-Type":"application/x-www-form-urlencoded"})
        self.assertEqual(status,303)
        cookie = headers["Set-Cookie"]
        for flag in ("Secure","HttpOnly","SameSite=Strict","Path=/"):
            self.assertIn(flag,cookie)
        return cookie.split(";",1)[0]

    def test_gate_all_assets_and_logout(self):
        for path in ("/","/library.html","/progress.js","/manifest.json","/../data/academy.sqlite3"):
            self.assertEqual(self.request("GET",path)[0],303)
        self.assertEqual(self.request("GET","/account/api/progress")[0],401)
        self.assertEqual(self.request("GET","/",headers={"Host":"attacker.invalid"})[0],403)
        cookie = self.login()
        page = self.request("GET","/",cookie=cookie)[2]
        self.assertIn(b"private course",page)
        self.assertIn(b"connect-src 'self'",page)
        self.assertIn(b'name="academy-server"',page)
        self.assertIn("connect-src 'none'",(self.release/"index.html").read_text())
        self.assertEqual(self.request("GET","/progress.js",cookie=cookie)[0],200)
        self.assertEqual(self.request("GET","/../data/academy.sqlite3",cookie=cookie)[0],404)
        csrf = json.loads(self.request("GET","/account/api/session",cookie=cookie)[2])["csrf"]
        self.assertEqual(self.request("POST","/account/logout",urlencode({"csrf":"bad"}),cookie,{"Content-Type":"application/x-www-form-urlencoded"})[0],403)
        self.assertEqual(self.request("POST","/account/logout",urlencode({"csrf":csrf}),cookie,{"Content-Type":"application/x-www-form-urlencoded"})[0],303)
        self.assertEqual(self.request("GET","/",cookie=cookie)[0],303)

    def test_progress_conflict_and_release_switch(self):
        cookie = self.login()
        csrf = json.loads(self.request("GET","/account/api/session",cookie=cookie)[2])["csrf"]
        body = json.dumps({"revision":0,"backup":BACKUP})
        headers = {"Content-Type":"application/json","X-Academy-CSRF":csrf}
        path = "/account/api/progress"
        self.assertEqual(self.request("POST",path,body,cookie,{**headers,"Origin":"https://evil.invalid"})[0],403)
        self.assertEqual(self.request("POST",path,body,cookie,{**headers,"X-Academy-CSRF":"bad"})[0],403)
        self.assertEqual(self.request("POST",path,body,cookie,headers)[0],200)
        self.assertEqual(self.request("POST",path,body,cookie,headers)[0],409)
        (self.release/"index.html").write_text("<head>connect-src 'none'</head>new release")
        self.assertIn(b"new release",self.request("GET","/",cookie=cookie)[2])
        self.assertEqual(Store(self.store.path).get_progress(),{"revision":1,"backup":BACKUP})
        dest = self.root/"backup.sqlite3"
        self.store.backup(dest)
        self.assertEqual(Store(dest).get_progress()["backup"],BACKUP)
        self.assertEqual(dest.stat().st_mode & 0o077,0)

    def test_reset_revokes_sessions_and_keeps_progress(self):
        cookie = self.login()
        self.store.save_progress(0,BACKUP)
        self.store.set_password("another test only passphrase",reset=True)
        self.assertEqual(self.request("GET","/",cookie=cookie)[0],303)
        self.assertEqual(self.store.get_progress()["backup"],BACKUP)
        self.assertEqual(self.store.login(PASSWORD)[1],401)

    def test_throttle_persists(self):
        for _ in range(MAX_FAILURES):
            self.assertEqual(self.store.login("wrong test password")[1],401)
        self.assertEqual(Store(self.store.path).login(PASSWORD)[1],429)

    def test_validation(self):
        with self.assertRaises(ValueError):
            validate_origin("http://public.example")
        with self.assertRaises(ValueError):
            validate_progress({**BACKUP,"version":True})
        with self.assertRaises(ValueError):
            validate_progress({**BACKUP,"interview":{"drafts":{"__proto__":"bad"},"ratings":{}}})
        with self.assertRaises(ValueError):
            self.store.set_password(PASSWORD)
        self.assertEqual(self.store.path.stat().st_mode & 0o077,0)


if __name__ == "__main__":
    unittest.main()
