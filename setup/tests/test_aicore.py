import base64
import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from openshell_kyma_setup import aicore
from openshell_kyma_setup.aicore import Deployment, ServiceKey
from openshell_kyma_setup.errors import SetupError

# Built at runtime so no secret-shaped literal sits in the source.
CS = "".join(chr(ord("a") + i % 26) for i in range(20))
TOKEN = "tok" + "".join(str(i % 10) for i in range(30))


def deployment(dep_id, status, model):
    return {"id": dep_id, "status": status,
            "details": {"resources": {"backendDetails": {"model": {"name": model}}}}}


class _Handler(BaseHTTPRequestHandler):
    server_version = "test"

    def log_message(self, *args):
        pass

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode()
        state = self.server.state
        state["token_body"] = body
        state["token_auth"] = self.headers.get("Authorization")
        if state.get("token_status", 200) != 200:
            self._send(state["token_status"], {"error": "bad", "echo": CS})
            return
        self._send(200, {"access_token": TOKEN, "expires_in": 3600})

    def do_GET(self):
        state = self.server.state
        state["list_path"] = self.path
        state["list_auth"] = self.headers.get("Authorization")
        state["list_rg"] = self.headers.get("AI-Resource-Group")
        self._send(200, {"count": 3, "resources": [
            deployment("dep-opus", "RUNNING", "anthropic--claude-4.8-opus"),
            deployment("dep-old", "STOPPED", "anthropic--claude-4.5-sonnet"),
            deployment("dep-gpt", "RUNNING", "gpt-4o"),
        ]})


class AiCoreTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        self.server.state = {}
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        host, port = self.server.server_address[:2]
        self.base = "http://%s:%d" % (host, port)
        self.key = ServiceKey("cid", CS, self.base, self.base)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def _write(self, obj):
        fd, path = tempfile.mkstemp(suffix=".json")
        with os.fdopen(fd, "w") as f:
            json.dump(obj, f)
        self.addCleanup(os.remove, path)
        return path

    def test_model_id_for(self):
        self.assertEqual(aicore.model_id_for("anthropic--claude-4.8-opus"), "claude-opus-4.8")
        self.assertEqual(aicore.model_id_for("anthropic--claude-4.5-haiku"), "claude-haiku-4.5")
        self.assertEqual(aicore.model_id_for("anthropic--claude-3-haiku"), "claude-haiku-3")
        self.assertEqual(aicore.model_id_for("anthropic--something-new"), "something-new")

    def test_preferred_picks_newest_opus(self):
        names = ["anthropic--claude-3-haiku", "anthropic--claude-4.5-haiku", "anthropic--claude-4-opus",
                 "anthropic--claude-4.5-opus", "anthropic--claude-4.8-opus", "anthropic--claude-4.7-opus",
                 "anthropic--claude-4-sonnet", "anthropic--claude-4.6-sonnet", "anthropic--other"]
        deps = sorted((Deployment("d%d" % i, n, aicore.model_id_for(n)) for i, n in enumerate(names)),
                      key=lambda d: d.model_id)
        self.assertEqual(aicore.preferred(deps).model_id, "claude-opus-4.8")
        no_opus = [d for d in deps if "opus" not in d.model_id]
        self.assertEqual(aicore.preferred(no_opus).model_id, "claude-sonnet-4.6")
        self.assertEqual(aicore.preferred([d for d in deps if d.model_id == "other"]).model_id, "other")

    def test_load_service_key_ok(self):
        path = self._write({"clientid": "cid", "clientsecret": CS, "url": "https://auth.example",
                            "serviceurls": {"AI_API_URL": "https://api.example"}})
        self.assertEqual(aicore.load_service_key(path),
                         ServiceKey("cid", CS, "https://auth.example", "https://api.example"))

    def test_bad_service_key_error_quotes_nothing(self):
        path = self._write({"clientsecret": CS})
        with self.assertRaises(SetupError) as ctx:
            aicore.load_service_key(path)
        msg = str(ctx.exception)
        self.assertNotIn(CS, msg)
        self.assertNotIn("{", msg)
        self.assertEqual(msg, "%s is not an SAP AI Core service key (needs clientid, clientsecret, "
                              "url, serviceurls.AI_API_URL)" % os.path.basename(path))

    def test_not_json_service_key_quotes_nothing(self):
        fd, path = tempfile.mkstemp(suffix=".json")
        with os.fdopen(fd, "w") as f:
            f.write("clientsecret=" + CS)
        self.addCleanup(os.remove, path)
        with self.assertRaises(SetupError) as ctx:
            aicore.load_service_key(path)
        self.assertNotIn(CS, str(ctx.exception))

    def test_anthropic_deployments_filters_running_anthropic(self):
        result = aicore.anthropic_deployments(self.key, "rg1")
        self.assertEqual(result, [Deployment("dep-opus", "anthropic--claude-4.8-opus", "claude-opus-4.8")])
        state = self.server.state
        self.assertEqual(state["token_body"], "grant_type=client_credentials")
        self.assertEqual(state["token_auth"],
                         "Basic " + base64.b64encode(("cid:" + CS).encode()).decode())
        self.assertEqual(state["list_path"], "/v2/lm/deployments")
        self.assertEqual(state["list_auth"], "Bearer " + TOKEN)
        self.assertEqual(state["list_rg"], "rg1")

    def test_http_error_quotes_status_only(self):
        self.server.state["token_status"] = 401
        with self.assertRaises(SetupError) as ctx:
            aicore.anthropic_deployments(self.key, "default")
        self.assertEqual(str(ctx.exception), "SAP AI Core answered 401 to token request")

    def test_unreachable_names_reason_class_only(self):
        key = ServiceKey("cid", CS, "http://127.0.0.1:9", "http://127.0.0.1:9")
        with self.assertRaises(SetupError) as ctx:
            aicore.anthropic_deployments(key, "default", timeout=2)
        self.assertTrue(str(ctx.exception).startswith("cannot reach SAP AI Core: "))
        self.assertNotIn(CS, str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
