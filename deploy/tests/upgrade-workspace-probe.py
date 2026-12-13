"""Probe the ordinary CYRIS API through the isolated loopback web application."""
import argparse
import http.client
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path

EVENT = "00000000-0000-4000-8000-000000000101"
USER = "00000000-0000-4000-8000-000000000102"
EVIDENCE = "00000000-0000-4000-8000-000000000105"
CASE = "00000000-0000-4000-8000-000000000108"
EDGE = "00000000-0000-4000-8000-000000000109"
DOCUMENT = "00000000-0000-4000-8000-000000000107"
DOCUMENT_BYTES = Path(__file__).with_name("upgrade-workspace-document.txt").read_bytes()
TASK = "00000000-0000-4000-8000-000000000106"
IDENTIFIER = "restore-workspace@example.invalid"
ORIGIN = "http://127.0.0.1:13100"
BEFORE = "Task at backup checkpoint"
UPDATE = {"candidate": "Task saved on candidate", "rollback": "Task saved after restore",
          "fresh-runner": "Task saved on replacement runner"}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def journey(phase, password, connect=None):
    if connect is None:
        connect = lambda: http.client.HTTPConnection("127.0.0.1", 13100, timeout=15)
    cookie = None

    def request(method, path, body=None, label=None, *, download=False):
        nonlocal cookie
        connection = connect()
        headers = {"Accept": "text/plain" if download else "application/json", "Origin": ORIGIN}
        if cookie is not None:
            headers["Cookie"] = "cyris_session=" + cookie
        if body is not None:
            headers["Content-Type"] = "application/json"
        try:
            connection.request(method, "/api" + path, json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            raw = response.read()
            require(response.status == 200, f"{phase}: {label or method} returned HTTP {response.status}")
            if path == "/auth/login":
                cookies = SimpleCookie()
                for key, value in response.getheaders():
                    if key.lower() == "set-cookie":
                        cookies.load(value)
                require("cyris_session" in cookies and cookies["cyris_session"].value, "Login did not create a session")
                cookie = cookies["cyris_session"].coded_value
            if download:
                disposition = response.getheader("Content-Disposition", "")
                require(disposition.startswith('attachment; filename="checkpoint.txt"'),
                        f"{phase}: document was not returned as the expected downloadable file")
                return raw
            payload = json.loads(raw)
            return payload.get("data", payload)
        finally:
            connection.close()

    require(phase in ("baseline", *UPDATE), "Unexpected rehearsal phase")
    request("POST", "/auth/login", {"identifier": IDENTIFIER, "password": password}, "login")
    me = request("GET", "/auth/me", label="session identity")
    require(me["user"]["id"] == USER, "Wrong authenticated account")
    evidence = request("GET", f"/events/{EVENT}/evidence/{EVIDENCE}", label="open evidence")
    require(evidence["id"] == EVIDENCE and evidence["evidenceNumber"] == "EV-RESTORE-01",
            "Wrong recovered evidence record")
    if phase == "candidate":
        workspace = request("GET", f"/events/{EVENT}/cases/{CASE}/workspace", label="open case relationships")
        edges = workspace.get("relationshipGraph") or []
        require(len(edges) == 1, "Candidate case workspace did not return exactly one relationship")
        edge = edges[0]
        require(edge["id"] == EDGE and edge["sourceResourceId"] == CASE and edge["targetResourceId"] == EVIDENCE
                and edge["relationshipType"] == "ATTACHED_TO" and edge["target"]["identifier"] == "EV-RESTORE-01",
                "Candidate case workspace returned the wrong evidence relationship")
        print("Candidate case workspace: actual stored evidence relationship verified.")
    document = request("GET", f"/events/{EVENT}/documents/{DOCUMENT}/download?version=1",
                       label="download restored document", download=True)
    require(document == DOCUMENT_BYTES, f"{phase}: restored document bytes differ from the checkpoint")
    path = f"/events/{EVENT}/tasks/{TASK}"
    task = request("GET", path, label="open task")
    require(task["id"] == TASK and task["assignedUserId"] == USER and task["title"] == BEFORE,
            "Wrong task or snapshot state")
    if phase in UPDATE:
        title = UPDATE[phase]
        result = request("PATCH", path, {"title": title}, "save task")
        require(result["id"] == TASK and result["title"] == title, "Task save returned wrong state")
        saved = request("GET", path, label="read saved task")
        require(saved["id"] == TASK and saved["title"] == title, "Task save did not persist")


if __name__ == "__main__":
    require(os.environ.get("GITHUB_ACTIONS") == "true", "Isolated GitHub runner required")
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=("baseline", *UPDATE))
    parser.add_argument("password_file", type=Path)
    args = parser.parse_args()
    journey(args.phase, args.password_file.read_text().strip())
    print(f"Restored workspace journey ({args.phase}): real login, evidence record, document bytes and task state verified.")
