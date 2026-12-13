"""Contract checks for the loopback recovery HTTP probe (no CYRIS runtime)."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import http.client
import importlib.util
import json
from pathlib import Path
from threading import Thread
import unittest

spec = importlib.util.spec_from_file_location("workspace_probe", Path(__file__).with_name("upgrade-workspace-probe.py"))
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class RecoveryWorkspaceProbeTests(unittest.TestCase):
    def exercise(self, phase, initial=None, persist=True, document=None):
        state = {"title": initial or probe.BEFORE, "writes": 0}
        document = probe.DOCUMENT_BYTES if document is None else document
        requests = []
        test = self

        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def handle_request(self):
                requests.append(self.command)
                test.assertEqual(self.headers["Origin"], probe.ORIGIN)
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"]))) if "Content-Length" in self.headers else None
                if self.path == "/api/auth/login":
                    test.assertEqual(body, {"identifier": probe.IDENTIFIER, "password": "disposable"})
                    payload = {"id": probe.USER}
                else:
                    test.assertEqual(self.headers["Cookie"], "cyris_session=fixture-session")
                    if self.path == "/api/auth/me":
                        payload = {"user": {"id": probe.USER}}
                    elif self.path == f"/api/events/{probe.EVENT}/evidence/{probe.EVIDENCE}":
                        payload = {"id": probe.EVIDENCE, "evidenceNumber": "EV-RESTORE-01"}
                    elif self.path == f"/api/events/{probe.EVENT}/cases/{probe.CASE}/workspace":
                        payload = {"relationshipGraph": [{
                            "id": probe.EDGE,
                            "sourceResourceId": probe.CASE,
                            "targetResourceId": probe.EVIDENCE,
                            "relationshipType": "ATTACHED_TO",
                            "target": {"identifier": "EV-RESTORE-01"},
                        }]}
                    elif self.path == f"/api/events/{probe.EVENT}/documents/{probe.DOCUMENT}/download?version=1":
                        test.assertEqual(self.headers["Accept"], "text/plain")
                        self.send_response(200)
                        self.send_header("Content-Disposition", 'attachment; filename="checkpoint.txt"')
                        self.end_headers()
                        self.wfile.write(document)
                        return
                    else:
                        test.assertEqual(self.path, f"/api/events/{probe.EVENT}/tasks/{probe.TASK}")
                        title = state["title"]
                        if self.command == "PATCH":
                            state["writes"] += 1
                            title = body["title"]
                            if persist:
                                state["title"] = title
                        payload = {"id": probe.TASK, "assignedUserId": probe.USER, "title": title}
                self.send_response(200)
                if self.path == "/api/auth/login":
                    self.send_header("Set-Cookie", "cyris_session=fixture-session; Secure; HttpOnly; Path=/")
                self.end_headers()
                self.wfile.write(json.dumps(payload).encode())

            do_GET = do_POST = do_PATCH = handle_request

        with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
            thread = Thread(target=server.serve_forever, kwargs={"poll_interval": .05}, daemon=True)
            thread.start()
            try:
                probe.journey(phase, "disposable", lambda: http.client.HTTPConnection(*server.server_address, timeout=2))
            finally:
                server.shutdown()
                thread.join(2)
                self.requests = requests
        return state

    def test_baseline_reads_without_task_write(self):
        self.assertEqual(self.exercise("baseline")["writes"], 0)

    def test_in_place_and_fresh_runner_each_verify_one_persisted_write(self):
        for phase in ("candidate", "rollback", "fresh-runner"):
            with self.subTest(phase=phase):
                self.assertEqual(self.exercise(phase), {"title": probe.UPDATE[phase], "writes": 1})
                self.assertEqual(self.requests[-2:], ["PATCH", "GET"])

    def test_stale_snapshot_stops_before_writing(self):
        with self.assertRaisesRegex(RuntimeError, "snapshot state"):
            self.exercise("rollback", initial=probe.UPDATE["candidate"])
        self.assertNotIn("PATCH", self.requests)

    def test_matching_size_wrong_document_content_fails_before_task_write(self):
        with self.assertRaisesRegex(RuntimeError, "document bytes differ"):
            self.exercise("rollback", document=b"X" * len(probe.DOCUMENT_BYTES))
        self.assertNotIn("PATCH", self.requests)

    def test_a_successful_response_without_persistence_fails(self):
        with self.assertRaisesRegex(RuntimeError, "did not persist"):
            self.exercise("rollback", persist=False)
        self.assertEqual(self.requests[-2:], ["PATCH", "GET"])


if __name__ == "__main__":
    unittest.main()
