"""Local-only same-origin relay for the official ACE-Step API."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
import webbrowser
import json
import re

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1:8765"
UPSTREAM = "http://127.0.0.1:8001"
MAX_BODY = 128 * 1024
MAX_VOICE_BYTES = 160 * 1024 * 1024

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

OPENER = build_opener(NoRedirect())
VOICE_OPENER = build_opener(ProxyHandler({}), NoRedirect())

class Handler(BaseHTTPRequestHandler):
    def send_bytes(self, code, mime, data):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(data)

    def fail(self, code, message):
        self.send_bytes(code, "application/json", json.dumps({"code": code, "error": message}).encode())

    def voice_request(self, path, origin):
        """Allow only selected Applio Workflow API routes, never remote hosts."""
        if self.headers.get("X-Melody-Voice") != "1":
            return self.fail(403, "Local voice client required")
        if self.command == "POST" and origin != "http://" + HOST:
            return self.fail(403, "Same-origin request required")
        endpoints = {
            ("GET", "/voice-api/models"): "/v1/applio/models",
            ("POST", "/voice-api/convert"): "/v1/audio/conversions",
            ("GET", "/voice-api/separation-models"): "/v1/applio/uvr/models",
            ("POST", "/voice-api/separate"): "/v1/applio/uvr/separate",
        }
        target = endpoints.get((self.command, path.path))
        job = re.fullmatch(r"/voice-api/jobs/([A-Za-z0-9_-]{1,128})(/content|/artifacts(?:/[0-9]{1,3})?)?", path.path)
        if self.command == "GET" and job:
            target = "/v1/jobs/" + job.group(1) + (job.group(2) or "")
        if not target or path.query:
            return self.fail(404, "Unknown voice route")
        port = self.headers.get("X-Applio-Port", "3000")
        key = self.headers.get("Authorization", "")
        if not re.fullmatch(r"[0-9]{1,5}", port) or not 1024 <= int(port) <= 65535 or int(port) in (8765, 8001):
            return self.fail(400, "Invalid local Applio port")
        if not re.fullmatch(r"Bearer [!-~]{1,512}", key):
            return self.fail(401, "Applio API key required")
        body = None
        headers = {"Authorization": key}
        if self.command == "POST":
            content_type = self.headers.get("Content-Type", "")
            if self.headers.get_content_type() != "multipart/form-data" or not self.headers.get_param("boundary"):
                return self.fail(415, "Multipart audio required")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.fail(400, "Invalid length")
            if not 0 < length <= MAX_VOICE_BYTES:
                return self.fail(413, "Audio exceeds size limit")
            body = self.rfile.read(length)
            if len(body) != length:
                return self.fail(400, "Incomplete upload")
            headers["Content-Type"] = content_type
        req = Request("http://127.0.0.1:" + port + target, data=body, headers=headers, method=self.command)
        try:
            with VOICE_OPENER.open(req, timeout=120) as response:
                data = response.read(MAX_VOICE_BYTES + 1)
                if len(data) > MAX_VOICE_BYTES:
                    return self.fail(413, "Voice result exceeds size limit")
                if job and job.group(2) and job.group(2) != "/artifacts":
                    if len(data) < 12 or data[:4] not in (b"RIFF", b"RF64") or data[8:12] != b"WAVE":
                        return self.fail(502, "Expected WAV from Applio")
                    return self.send_bytes(response.status, "audio/wav", data)
                try:
                    json.loads(data)
                except (ValueError, UnicodeError):
                    return self.fail(502, "Expected Applio JSON response")
                return self.send_bytes(response.status, "application/json", data)
        except HTTPError as error:
            return self.fail(error.code, "Applio HTTP error; check API key, version and job logs")
        except (URLError, TimeoutError, OSError):
            return self.fail(502, "Applio API not reachable")

    def handle_request(self):
        if self.headers.get("Host") != HOST:
            return self.fail(403, "Invalid host")
        origin = self.headers.get("Origin")
        if origin and origin != "http://" + HOST:
            return self.fail(403, "Invalid origin")
        path = urlsplit(self.path)
        if path.path.startswith("/voice-api/"):
            return self.voice_request(path, origin)
        static_files = {"/": "index.html", "/index.html": "index.html", "/studio.js": "studio.js", "/voice.html": "voice.html", "/voice.js": "voice.js"}
        if self.command == "GET" and path.path in static_files:
            name = static_files[path.path]
            try:
                data = (ROOT / name).read_bytes()
            except FileNotFoundError:
                return self.fail(404, "Studio file not installed")
            return self.send_bytes(200, "text/javascript; charset=utf-8" if name.endswith(".js") else "text/html; charset=utf-8", data)
        routes = {"GET": {"/api/health", "/api/v1/models", "/api/v1/audio"},
                  "POST": {"/api/v1/init", "/api/release_task", "/api/query_result"}}
        if path.path not in routes.get(self.command, set()):
            return self.fail(404, "Unknown route")
        if self.command == "POST":
            if origin != "http://" + HOST or self.headers.get_content_type() != "application/json":
                return self.fail(403, "Same-origin JSON required")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.fail(400, "Invalid length")
            if not 0 < length <= MAX_BODY:
                return self.fail(413, "Request too large")
            body = self.rfile.read(length)
        else:
            body = None
        headers = {"Content-Type": "application/json"} if body else {}
        if self.headers.get("Authorization"):
            headers["Authorization"] = self.headers["Authorization"]
        req = Request(UPSTREAM + path.path[4:] + ("?" + path.query if path.query else ""), data=body, headers=headers, method=self.command)
        try:
            with OPENER.open(req, timeout=1800) as response:
                self.send_bytes(response.status, response.headers.get("Content-Type", "application/octet-stream"), response.read())
        except HTTPError as error:
            self.fail(error.code, "ACE-Step HTTP error")
        except (URLError, TimeoutError):
            self.fail(502, "ACE-Step API not reachable")
    do_GET = do_POST = handle_request

if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
    print("MelodyGongbang Studio: http://" + HOST, flush=True)
    webbrowser.open("http://" + HOST + "/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
