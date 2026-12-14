import argparse
from contextlib import redirect_stdout
from io import StringIO
import hashlib
import importlib.machinery
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch, Mock

loader = importlib.machinery.SourceFileLoader("ctl", str(Path(__file__).resolve().parents[1] / "cyrisctl"))
spec = importlib.util.spec_from_loader(loader.name, loader)
ctl = importlib.util.module_from_spec(spec)
loader.exec_module(ctl)


class Operations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        etc, opt, var, backups = [self.root / s for s in ("etc", "opt", "var", "backups")]
        for d in (etc, opt, var, backups):
            d.mkdir()
        attrs = dict(CYRIS_ETC=str(etc), CYRIS_OPT=str(opt), CYRIS_VAR=str(var), CYRIS_BACKUPS=str(backups),
                     CYRIS_ENV_FILE=str(etc / "cyris.env"), CYRIS_MANIFEST_FILE=str(opt / "release.json"),
                     CYRIS_COMPOSE_FILE=str(opt / "compose.yml"))
        self.enterContext(patch.multiple(ctl, **attrs))
        (self.root / "gnupg").mkdir(mode=0o700)
        self.enterContext(patch.dict(os.environ, {"GNUPGHOME": str(self.root / "gnupg")}))
        for name, path in ctl.snapshot_layout().items():
            if name in {"postgres", "minio", "redis", "typesense", "ldap-ca", "caddy"}:
                path.mkdir()
                (path / "item").write_text(name)
            else:
                path.write_text(name)
        Path(ctl.CYRIS_MANIFEST_FILE).write_text('{"version":"abc123"}')
        self.docker = self.enterContext(patch.object(ctl, "docker_compose_cmd"))
        self.docker.return_value.stdout = "api\npostgres\n"
        self.args = argparse.Namespace(backup=None, force=True, version=None)

    def test_cleanup_inventory_validates_uuid_and_only_executes_fixed_reader(self):
        event="00000000-0000-4000-8000-000000000001"
        self.docker.return_value.stdout='{"mode":"READ_ONLY"}'
        ctl.cmd_cleanup_inventory(argparse.Namespace(event=event))
        self.docker.assert_called_once_with("exec","-T","api","node","dist/scripts/retention-inventory.js",event)
        self.docker.reset_mock()
        with self.assertRaises(ValueError):
            ctl.cmd_cleanup_inventory(argparse.Namespace(event="invalid"))
        self.docker.assert_not_called()

    def test_cleanup_sql_is_fixed_scoped_and_preview_rolls_back(self):
        event="00000000-0000-4000-8000-000000000001"
        preview=ctl.cleanup_sql(event,"terminal-tasks")
        self.assertIn("ROLLBACK;",preview)
        self.assertNotIn("DELETE FROM public.resources",preview)
        self.assertIn("resource_relationships",preview)
        self.assertIn("pg_constraint",preview)
        apply=ctl.cleanup_sql(event,"terminal-tasks","a"*64,"b"*64)
        self.assertIn("plan.status<>'ARCHIVED'",apply)
        self.assertIn("DELETE FROM public.resources",apply)
        self.assertIn("search.delete",apply)
        self.assertIn("event.cleanup.executed",apply)
        self.assertIn("COMMIT;",apply)
        self.assertNotIn("DELETE FROM public.audit_events",apply)
        notices=ctl.cleanup_sql(event,"read-notifications","a"*64,"b"*64)
        self.assertIn("DELETE FROM public.notifications",notices)
        self.assertNotIn("DELETE FROM public.resources",notices)
        for bad in ("not-a-uuid",event+"'; DROP TABLE events;"):
            with self.assertRaises(ValueError):
                ctl.cleanup_sql(bad,"terminal-tasks")
        with self.assertRaises(ValueError):
            ctl.cleanup_sql(event,"all")
        with self.assertRaises(ValueError):
            ctl.cleanup_sql(event,"terminal-tasks","bad","b"*64)

    def test_cleanup_preview_and_mismatched_confirmation_never_stop_or_backup(self):
        plan={"eventId":"00000000-0000-4000-8000-000000000001","slug":"exercise","status":"ARCHIVED","count":2,"blockers":[],"digest":"a"*64}
        args=argparse.Namespace(event=plan["eventId"],scope="terminal-tasks",apply=False,confirm=None,expected_plan=None,backup_copy_dir=None)
        with patch.object(ctl,"read_cleanup_plan",return_value=plan) as inspect, patch.object(ctl,"cmd_backup") as backup:
            ctl.cmd_cleanup(args)
            self.assertEqual(inspect.call_count,1)
            args.apply=True
            with self.assertRaisesRegex(ValueError,"Apply requires"):
                ctl.cmd_cleanup(args)
            backup.assert_not_called()
            self.docker.assert_not_called()

    def test_encrypted_restore_and_corrupt_input(self):
        checkpoint = Path(ctl.CYRIS_VAR, "typesense", "checkpoint")
        os.link(checkpoint.with_name("item"), checkpoint)
        archive = ctl.cmd_backup(self.args)
        self.assertEqual(archive.stat().st_mode & 0o777, 0o600)
        self.args.backup = str(archive)
        ctl.cmd_backup_verify(self.args)
        originals = {path: path.read_bytes() for root in ctl.snapshot_layout().values()
                     for path in ([root] if root.is_file() else root.glob("*"))}
        for path in originals:
            path.write_text("changed")
        ctl.cmd_restore(self.args)
        for path, data in originals.items():
            self.assertEqual(path.read_bytes(), data)
        restore_calls = [call.args for call in self.docker.call_args_list]
        quarantine = next(i for i, args in enumerate(restore_calls) if ctl.RESTORE_EMAIL_QUARANTINE in args)
        self.assertIn("postgres", restore_calls[quarantine - 1])
        self.assertNotIn("api", restore_calls[quarantine - 1])
        self.assertIn("api", restore_calls[quarantine + 1])
        self.assertNotIn("postgres", restore_calls[quarantine + 1])
        archive.write_bytes(archive.read_bytes()[:-40])
        self.docker.reset_mock()
        with self.assertRaises(subprocess.CalledProcessError):
            ctl.cmd_restore(self.args)
        self.docker.assert_not_called()

    def test_failed_restart_restores_previous_state(self):
        self.args.backup = str(ctl.cmd_backup(self.args))
        live = Path(ctl.CYRIS_VAR, "postgres", "item")
        live.write_text("latest")
        def compose(*args, **kw):
            if "--force-recreate" in args:
                raise ValueError("unhealthy")
            return Mock(stdout="api postgres")
        self.docker.side_effect = compose
        with self.assertRaisesRegex(ValueError, "unhealthy"):
            ctl.cmd_restore(self.args)
        self.assertEqual(live.read_text(), "latest")

    def test_offline_snapshot_quarantines_email_without_leaving_services_running(self):
        self.args.backup = str(ctl.cmd_backup(self.args))
        self.docker.reset_mock()
        self.docker.return_value.stdout = ""
        ctl.cmd_restore(self.args)
        calls = [call.args for call in self.docker.call_args_list]
        self.assertEqual([args[0] for args in calls], ["ps", "up", "exec", "stop"])
        self.assertEqual(calls[1][-1], "postgres")
        self.assertIn(ctl.RESTORE_EMAIL_QUARANTINE, calls[2])
        self.assertEqual(calls[3], ("stop", "postgres"))

    def test_restore_quarantine_sql_covers_outbound_email_dispatches(self):
        sql_text = ctl.RESTORE_EMAIL_QUARANTINE
        self.assertIn("public.outbox_events", sql_text)
        self.assertIn("public.outbound_email_dispatches", sql_text)
        self.assertIn("status='QUARANTINED'", sql_text)
        self.assertIn("quarantine_reason='restored_snapshot'", sql_text)
        self.assertIn("attempt_lease_expires_at=NULL", sql_text)
        self.assertIn("attempt_token=NULL", sql_text)
        self.assertIn("WHERE status IN ('QUEUED','FAILED')", sql_text)

    def test_failed_email_quarantine_restores_previous_database_before_resuming_api(self):
        self.args.backup = str(ctl.cmd_backup(self.args))
        live = Path(ctl.CYRIS_VAR, "postgres", "item")
        live.write_text("current database")
        api_restart_values = []

        def compose(*args, **kw):
            if ctl.RESTORE_EMAIL_QUARANTINE in args:
                raise ValueError("synthetic SQL failure")
            if args[0] == "up" and "api" in args:
                api_restart_values.append(live.read_text())
            return Mock(stdout="api\npostgres\n")

        self.docker.side_effect = compose
        with self.assertRaisesRegex(ValueError, "synthetic SQL failure"):
            ctl.cmd_restore(self.args)
        self.assertEqual(api_restart_values, ["current database"])

    def test_disallowed_path_and_incomplete_snapshot(self):
        for name in ("env/../config", "/etc/shadow", "postgres/link", "env"):
            item = tarfile.TarInfo(name)
            if name.endswith("link"):
                item.type = tarfile.SYMTYPE
            with self.assertRaises(ValueError):
                ctl.snapshot_inventory([item])

    def test_failed_pull_preserves_release_and_data(self):
        manifest = {"version":"2.0.1","images":{s: f"ghcr.io/randomucet/cyris-{s}@sha256:" + "a"*64
                                                 for s in ctl.APP_SERVICES}}
        with patch.object(ctl, "github_release", return_value={"tag_name":"v2.0.1"}), \
             patch.object(ctl, "release_asset", return_value=json.dumps(manifest).encode()), \
             patch.object(ctl, "run_command", side_effect=[Mock(), OSError("registry offline")]):
            with self.assertRaisesRegex(OSError, "registry offline"):
                ctl.cmd_update(self.args)
        self.docker.assert_not_called()
        self.assertEqual(ctl.get_installed_version(), "abc123")
        self.assertEqual(Path(ctl.CYRIS_ENV_FILE).read_text(), "env")

    def test_update_commits_manifest_only_after_readiness(self):
        images = {s: f"ghcr.io/randomucet/cyris-{s}@sha256:" + "a"*64 for s in ctl.APP_SERVICES}
        manifest = json.dumps({"version":"2.0.1","images":images}).encode()
        Path(ctl.CYRIS_ENV_FILE).write_text("CUSTOM_TLS=keep\nCYRIS_VERSION=abc123\n")
        def compose(*args, **kw):
            if "curl" in args:
                self.assertEqual(ctl.get_installed_version(), "abc123")
                self.assertIn("CUSTOM_TLS=keep", Path(ctl.CYRIS_ENV_FILE).read_text())
            return Mock(stdout="api worker web postgres")
        self.docker.side_effect = compose
        self.enterContext(patch.object(ctl, "github_release", return_value={"tag_name":"v2.0.1"}))
        self.enterContext(patch.object(ctl, "release_asset", return_value=manifest))
        check = Mock(returncode=0, stdout='{"status":"UP_TO_DATE","pendingCount":0,"totalAvailable":4}')
        self.enterContext(patch.object(ctl, "run_command", return_value=check))
        ctl.cmd_update(self.args)
        self.assertEqual(ctl.get_installed_version(), "2.0.1")
        self.assertEqual(ctl.load_env(ctl.CYRIS_ENV_FILE)["CYRIS_API_IMAGE"], images["api"])
        self.assertEqual(len(list(Path(ctl.CYRIS_BACKUPS).glob("*.gpg"))), 1)

    def _review_fixture(self, before, after, *, compose=b"published compose"):
        manifest = {"version": "2.0.1",
                    "images": {name: f"ghcr.io/randomucet/cyris-{name}@sha256:" + "a" * 64
                               for name in ctl.APP_SERVICES}}
        self.enterContext(patch.object(ctl, "github_release", return_value={"tag_name": "v2.0.1"}))
        self.enterContext(patch.object(ctl, "release_asset",
                                      side_effect=[json.dumps(manifest).encode(), compose]))
        runner = self.enterContext(patch.object(ctl, "run_command",
                                   side_effect=[Mock(stdout=json.dumps(before)),
                                                Mock(stdout=json.dumps(after)), Mock()]))
        return runner

    def test_compose_dry_run_redacts_values_and_never_touches_installation(self):
        def config(value, hidden_key):
            return {"services": {name: ({"environment": {"TOKEN": value}, hidden_key: value}
                                       if name == "api" else {}) for name in ctl.APP_SERVICES}}
        before_config = config("PRIVATE_BEFORE", "PRIVATE_CUSTOM_FIELD")
        after_config = config("PRIVATE_AFTER", "PRIVATE_NEW_FIELD")
        runner = self._review_fixture(before_config, after_config)
        paths = [Path(getattr(ctl, name)) for name in
                 ("CYRIS_ENV_FILE", "CYRIS_MANIFEST_FILE", "CYRIS_COMPOSE_FILE")]
        installed = {path: path.read_bytes() for path in paths}
        output = StringIO()
        with redirect_stdout(output), patch.object(ctl, "cmd_backup") as backup:
            ctl.cmd_update(argparse.Namespace(version="v2.0.1", force=False, refresh_compose=True, dry_run=True))
        self.assertIn("api: environment, other settings", output.getvalue())
        self.assertIn("No images pulled", output.getvalue())
        self.assertNotIn("PRIVATE_", output.getvalue())
        self.assertEqual(installed, {path: path.read_bytes() for path in paths})
        self.assertEqual([call.args[0][-2:] for call in runner.call_args_list],
                         [["--format", "json"], ["--format", "json"], ["config", "--quiet"]])
        self.assertTrue(all(not Path(call.args[0][5]).exists() for call in runner.call_args_list))
        backup.assert_not_called()
        self.docker.assert_not_called()

    def test_compose_dry_run_rejects_protected_changes(self):
        before = {"services": {**{name: {} for name in ctl.APP_SERVICES}, "postgres": {"image": "old"}}}
        after = {"services": {**before["services"], "postgres": {"image": "new"}}}
        runner = self._review_fixture(before, after)
        with self.assertRaisesRegex(ValueError, "infrastructure service postgres changed"):
            ctl.cmd_update(argparse.Namespace(version="v2.0.1", force=False, refresh_compose=True, dry_run=True))
        self.assertEqual(runner.call_count, 2)
        self.docker.assert_not_called()

    def test_compose_dry_run_without_refresh_fails_before_network(self):
        with patch.object(ctl, "github_release") as release:
            with self.assertRaisesRegex(ValueError, "--dry-run requires --refresh-compose"):
                ctl.cmd_update(argparse.Namespace(version=None, force=False, dry_run=True))
        release.assert_not_called()

    def test_compose_comment_only_change_is_still_disclosed(self):
        config = {"services": {name: {} for name in ctl.APP_SERVICES}}
        self._review_fixture(config, config)
        output = StringIO()
        with redirect_stdout(output):
            ctl.cmd_update(argparse.Namespace(version="v2.0.1", force=False, refresh_compose=True, dry_run=True))
        self.assertIn("comments or formatting will still be replaced", output.getvalue())

    def test_release_asset_digest_required(self):
        good = hashlib.sha256(b"data").hexdigest()
        for digest in (None, "sha256:bad", "sha256:"+good):
            rel = {"assets":[{"id":1,"name":"asset","digest":digest}]}
            with patch.object(ctl, "github_get", return_value=b"data"):
                if digest == "sha256:"+good:
                    self.assertEqual(ctl.release_asset(rel, "asset"), b"data")
                else:
                    with self.assertRaises(ValueError):
                        ctl.release_asset(rel, "asset")


    def _self_update_release_fixture(self, *, tag="v2.7.0", manifest_version="2.7.0",
                                     cli=b"print('verified test fixture')\n", digest=None,
                                     prerelease=False):
        manifest = json.dumps({
            "version": manifest_version,
            "images": {name: f"ghcr.io/randomucet/cyris-{name}@sha256:" + "a" * 64
                       for name in ctl.APP_SERVICES},
        }).encode()
        release = {
            "tag_name": tag, "draft": False, "prerelease": prerelease,
            "assets": [
                {"id": 101, "name": "release-manifest.json",
                 "digest": "sha256:" + hashlib.sha256(manifest).hexdigest()},
                {"id": 102, "name": "cyrisctl",
                 "digest": digest if digest is not None else "sha256:" + hashlib.sha256(cli).hexdigest()},
            ],
        }
        def get(endpoint, accept=None, **_):
            if endpoint in {"/releases/latest", "/releases/tags/v2.7.0"}:
                return json.dumps(release).encode()
            self.assertEqual(accept, "application/octet-stream")
            return {"/releases/assets/101": manifest, "/releases/assets/102": cli}[endpoint]
        return get, cli

    def test_self_update_pins_release_and_changes_only_cli(self):
        for version, endpoint in [(None, "/releases/latest"),
                                  ("v2.7.0", "/releases/tags/v2.7.0"),
                                  ("2.7.0", "/releases/tags/v2.7.0")]:
            with self.subTest(version=version):
                cli_path = Path(ctl.CYRIS_OPT, "bin", "cyrisctl")
                cli_path.parent.mkdir(exist_ok=True)
                cli_path.write_bytes(b"old-cli")
                get, cli = self._self_update_release_fixture()
                with patch.object(ctl, "github_get", side_effect=get) as fetch, \
                     patch.object(ctl, "run_command") as runner:
                    ctl.cmd_self_update(argparse.Namespace(version=version))
                self.assertEqual([call.args[0] for call in fetch.call_args_list],
                                 [endpoint, "/releases/assets/101", "/releases/assets/102"])
                self.assertEqual(cli_path.read_bytes(), cli)
                self.assertEqual(cli_path.stat().st_mode & 0o777, 0o755)
                runner.assert_not_called()
        self.docker.assert_not_called()

    def test_self_update_does_not_replace_cli_on_verification_failure(self):
        cli_path = Path(ctl.CYRIS_OPT, "bin", "cyrisctl")
        cli_path.parent.mkdir()
        cli_path.write_bytes(b"old-cli")
        for overrides, expected in [
            ({"tag": "v2.7.1"}, ValueError),
            ({"prerelease": True}, ValueError),
            ({"manifest_version": "2.7.1"}, ValueError),
            ({"digest": "sha256:" + "b" * 64}, ValueError),
            ({"cli": b"def invalid("}, SyntaxError),
        ]:
            with self.subTest(overrides=overrides):
                get, _ = self._self_update_release_fixture(**overrides)
                with patch.object(ctl, "github_get", side_effect=get) as fetch:
                    with self.assertRaises(expected):
                        ctl.cmd_self_update(argparse.Namespace(version="v2.7.0"))
                self.assertEqual(fetch.call_args_list[0].args[0], "/releases/tags/v2.7.0")
                self.assertEqual(cli_path.read_bytes(), b"old-cli")
        with patch.object(ctl, "github_get") as fetch:
            for invalid in ("", "v2.7.0-rc.1", "latest"):
                with self.subTest(version=invalid), self.assertRaises(ValueError):
                    ctl.cmd_self_update(argparse.Namespace(version=invalid))
            fetch.assert_not_called()
        self.assertEqual(cli_path.read_bytes(), b"old-cli")
        self.docker.assert_not_called()

    def test_ghcr_verify_inspects_all_three_images_by_digest(self):
        images = {s: f"ghcr.io/randomucet/cyris-{s}@sha256:" + "a"*64 for s in ctl.APP_SERVICES}
        release = {"tag_name": "v2.0.3"}
        manifest = json.dumps({"version": "2.0.3", "images": images}).encode()
        with patch.object(ctl, "release_asset", return_value=manifest) as asset, \
             patch.object(ctl, "run_command", return_value=Mock(returncode=0)) as runner:
            self.assertEqual(ctl.verify_release_registry_access(release), "2.0.3")
        asset.assert_called_once_with(release, "release-manifest.json", token=None)
        self.assertEqual([call.args[0] for call in runner.call_args_list],
                         [["docker", "manifest", "inspect", images[s]] for s in ctl.APP_SERVICES])
        self.docker.assert_not_called()

    def test_ghcr_verify_specific_release_uses_requested_version(self):
        requested = argparse.Namespace(version="v2.4.12")
        release = {"tag_name": "v2.4.12"}
        with patch.object(ctl, "github_release", return_value=release) as fetch, \
             patch.object(ctl, "verify_release_registry_access", return_value="2.4.12") as probe:
            ctl.cmd_github_verify(requested)
        fetch.assert_called_once_with("v2.4.12")
        probe.assert_called_once_with(release)
        self.docker.assert_not_called()

    def test_ghcr_verify_default_still_checks_latest_release(self):
        with patch.object(ctl, "github_release", return_value={"tag_name":"v2.4.11"}) as fetch, \
             patch.object(ctl, "verify_release_registry_access", return_value="2.4.11"):
            ctl.cmd_github_verify(argparse.Namespace())
        fetch.assert_called_once_with(None)
        self.docker.assert_not_called()

    def test_ghcr_denial_does_not_mutate_running_app(self):
        images = {s: f"ghcr.io/randomucet/cyris-{s}@sha256:" + "a"*64 for s in ctl.APP_SERVICES}
        release = {"tag_name": "v2.0.3"}
        manifest = json.dumps({"version": "2.0.3", "images": images}).encode()
        with patch.object(ctl, "release_asset", return_value=manifest), \
             patch.object(ctl, "run_command", return_value=Mock(returncode=1, stderr="403 Forbidden")):
            with self.assertRaisesRegex(ValueError, "GHCR access check failed"):
                ctl.verify_release_registry_access(release)
        self.docker.assert_not_called()
        self.assertFalse(Path(ctl.CYRIS_ETC, "github.token").exists())

    def test_github_login_rejects_token_if_package_access_denied(self):
        token = Path(ctl.CYRIS_ETC, "github.token")
        token.write_text("previous-token")
        with patch("builtins.input", return_value="service-robot"), \
             patch.object(ctl.getpass, "getpass", return_value="candidate-token"), \
             patch.object(ctl, "github_get", return_value=b"{}"), \
             patch.object(ctl, "github_release", return_value={"tag_name": "v2.0.3"}), \
             patch.object(ctl.subprocess, "run", return_value=Mock(returncode=0)), \
             patch.object(ctl, "verify_release_registry_access", side_effect=ValueError("403 Forbidden")):
            with self.assertRaisesRegex(ValueError, "403 Forbidden"):
                ctl.cmd_github_login(self.args)
        self.assertEqual(token.read_text(), "previous-token")
        self.docker.assert_not_called()

    def test_backup_restores_exact_running_services_without_start_wait(self):
        """v2.1.0 regression: an unsupported start flag aborted backup after pause."""
        services = ["postgres", "redis", "typesense", "minio", "gateway"]
        self.docker.reset_mock()
        def compose(*args, **kwargs):
            if args and args[0] == "start" and "--wait" in args:
                raise subprocess.CalledProcessError(1, args, stderr="unknown flag: --wait")
            return Mock(returncode=0, stdout="\n".join(services))
        self.docker.side_effect = compose
        with patch.object(ctl, "running_services", return_value=services):
            archive = ctl.cmd_backup(self.args)
        self.assertTrue(archive.is_file())
        calls = [call.args for call in self.docker.call_args_list]
        self.assertIn(("stop", *services), calls)
        self.assertIn(("up", "-d", "--no-deps", "--no-recreate",
                       "--wait", "--wait-timeout", "240", *services), calls)
        for args in calls:
            self.assertFalse(args and args[0] == "start" and "--wait" in args)
        ctl.cmd_backup_verify(argparse.Namespace(backup=str(archive)))

    def test_backup_restarts_services_even_if_snapshot_write_fails(self):
        """An archive-write error must still trigger the service restart path."""
        services = ["postgres", "redis"]
        self.docker.reset_mock()
        self.docker.return_value.stdout = "\n".join(services)
        with patch.object(ctl, "running_services", return_value=services), \
             patch.object(ctl, "add_snapshot_path", side_effect=OSError("disk unavailable")):
            with self.assertRaisesRegex(OSError, "disk unavailable"):
                ctl.cmd_backup(self.args)
        calls = [call.args for call in self.docker.call_args_list]
        self.assertEqual(calls[-1], ("up", "-d", "--no-deps", "--no-recreate",
                                     "--wait", "--wait-timeout", "240", *services))

class WatchdogPolicy(unittest.TestCase):
    def setUp(self):
        self.states = {s: ("running", "healthy") for s in (*ctl.WATCHDOG_DEPENDENCIES, *ctl.APP_SERVICES)}
        self.states["worker"] = ("running", "unhealthy")

    def test_requires_two_samples_and_healthy_dependencies(self):
        name, previous, _ = ctl.watchdog_decision(self.states, {}, 10000)
        self.assertIsNone(name)
        self.assertEqual(ctl.watchdog_decision(self.states, previous, 10060)[0], "worker")
        self.states["postgres"] = ("running", "unhealthy")
        self.assertIsNone(ctl.watchdog_decision(self.states, previous, 10060)[0])

    def test_never_restarts_stopped_stack_or_during_cooldown(self):
        previous = {"worker": {"count": 2, "seen": 10000, "attempts": [9900]}}
        self.assertIsNone(ctl.watchdog_decision(self.states, previous, 10060)[0])
        self.states["api"] = ("exited", "")
        self.assertIsNone(ctl.watchdog_decision(self.states, {}, 10060)[0])

    def test_budget_survives_healthy_sample(self):
        self.states["worker"] = ("running", "healthy")
        previous = {"worker": {"count": 0, "seen": 10000, "attempts": [7000, 5000, 3000]}}
        _, sample, _ = ctl.watchdog_decision(self.states, previous, 10060)
        self.assertEqual(len(sample["worker"]["attempts"]), 3)
        self.states["worker"] = ("running", "unhealthy")
        _, sample, _ = ctl.watchdog_decision(self.states, sample, 10120)
        self.assertIsNone(ctl.watchdog_decision(self.states, sample, 10180)[0])

    def test_compose_parser_rejects_duplicate_services(self):
        row = {"Service":"api","State":"running","Health":"healthy"}
        self.assertEqual(ctl.watchdog_states(json.dumps([row]))["api"], ("running","healthy"))
        with self.assertRaises(ValueError):
            ctl.watchdog_states(json.dumps(row)+"\\n"+json.dumps(row))

class ComposeRefreshPolicy(unittest.TestCase):
    def test_only_application_changes_allowed(self):
        import copy
        old = {"name":"cyris-prod","networks":{"internal":{}},"services":{s:{"image":"old"} for s in (*ctl.APP_SERVICES,*ctl.WATCHDOG_DEPENDENCIES)}}
        new = copy.deepcopy(old)
        new["services"]["worker"]["healthcheck"] = {"test":["CMD","node"]}
        ctl.validate_compose_refresh(old,new)
        new["services"]["postgres"]["image"] = "other"
        with self.assertRaisesRegex(ValueError,"postgres"):
            ctl.validate_compose_refresh(old,new)
        new = copy.deepcopy(old)
        new["networks"]["internal"]["driver"] = "other"
        with self.assertRaisesRegex(ValueError,"networks"):
            ctl.validate_compose_refresh(old,new)
        new = copy.deepcopy(old)
        new["services"]["api"]["environment"] = {"PUBLIC_WEB_URL": "${PUBLIC_WEB_URL:-http://localhost:3000}", "CYRIS_ALLOWED_ORIGINS": "${CYRIS_ALLOWED_ORIGINS:-}"}
        ctl.validate_compose_refresh(old, new)
        new = copy.deepcopy(old)
        del new["services"]["worker"]
        with self.assertRaisesRegex(ValueError,"topology"):
            ctl.validate_compose_refresh(old,new)


class AllowedOriginsPolicy(unittest.TestCase):
    def test_accepts_single_and_dual_https_origins(self):
        self.assertEqual(
            ctl.validate_allowed_origins("https://cyris.cylab.local", None, production=True),
            ["https://cyris.cylab.local"],
        )
        self.assertEqual(
            ctl.validate_allowed_origins("https://cyris.cylab.local", "", production=True),
            ["https://cyris.cylab.local"],
        )
        self.assertEqual(
            ctl.validate_allowed_origins(
                "https://cyris.cylab.local",
                "https://cyris.cylab.local, https://cyris.cylab.tech",
                production=True,
            ),
            ["https://cyris.cylab.local", "https://cyris.cylab.tech"],
        )

    def test_rejects_malformed_wildcard_path_credentials_and_http_in_production(self):
        for bad in [
            "*",
            "https://*.cylab.tech",
            "https://cyris.cylab.tech/",
            "https://cyris.cylab.tech/login",
            "https://cyris.cylab.tech?foo=bar",
            "https://user:pass@cyris.cylab.tech",
            "http://cyris.cylab.tech",
            "https://cyris.cylab.tech:443",
            " ",
            "https://cyris.cylab.tech,",
        ]:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    ctl.validate_allowed_origins("https://cyris.cylab.local", bad, production=True)


class DiagnosticSummary(unittest.TestCase):
    def test_only_fixed_categories_are_exported(self):
        sample="ERROR password=super-secret person=John Example\nETIMEDOUT token=private-token\nnormal message\nAUTH_FAILED user=secret"
        report=ctl.classify_diagnostic_logs(sample)
        self.assertEqual(report,{"sampledLines":4,"categories":{"ERROR":1,"TIMEOUT":1,"PROVIDER_AUTH":1}})
        self.assertNotIn("secret",json.dumps(report))
        self.assertNotIn("John",json.dumps(report))

    def test_window_and_unavailable_services(self):
        with patch.object(ctl,"get_installed_version",return_value="2.5.1"), patch.object(ctl.subprocess,"run") as run:
            run.side_effect=[Mock(returncode=0,stdout="ERROR private-password"),Mock(returncode=1,stdout="sensitive"),*[Mock(returncode=0,stdout="") for _ in range(5)]]
            report=ctl.diagnostic_summary(60)
            self.assertEqual(report["services"]["api"]["categories"],{"ERROR":1})
            self.assertEqual(report["services"]["worker"],{"status":"unavailable"})
            self.assertNotIn("private-password",json.dumps(report))
            self.assertEqual(run.call_count,7)
            self.assertIn("--tail",run.call_args_list[0].args[0])
            self.assertIn("500",run.call_args_list[0].args[0])
        with self.assertRaises(ValueError):
            ctl.diagnostic_summary(1441)


class DiagnosticTransport(unittest.TestCase):
    def test_login_analysis_and_logout(self):
        source={"schema":"test"}
        report={"report":{"summary":"Test"},"source":source}
        token="a"*64
        with patch.object(ctl,"load_env",return_value={"CYRIS_API_PORT":"4001"}), patch.object(ctl.sys.stdin,"isatty",return_value=True), patch.object(ctl.sys.stderr,"isatty",return_value=True), patch.object(ctl.getpass,"getpass",side_effect=["admin","secret"]), patch.object(ctl,"diagnostic_api_request",side_effect=[({},[("Set-Cookie","cyris_session="+token+"; HttpOnly")]),(report,[]),({},[])]) as req:
            self.assertEqual(ctl.analyze_diagnostic_summary(source,"cs"),report)
            self.assertEqual(req.call_args_list[1].args,(4001,"/admin/diagnostics/analyze",{"summary":source,"locale":"cs"},token))
            self.assertEqual(req.call_args_list[2].args,(4001,"/auth/logout",{},token))
            self.assertNotIn("secret",str(report))

    def test_failed_analysis_still_revokes_session(self):
        token="b"*64
        with patch.object(ctl,"load_env",return_value={}), patch.object(ctl.sys.stdin,"isatty",return_value=True), patch.object(ctl.sys.stderr,"isatty",return_value=True), patch.object(ctl.getpass,"getpass",side_effect=["admin","secret"]), patch.object(ctl,"diagnostic_api_request",side_effect=[({},[("Set-Cookie","cyris_session="+token)]),ValueError("unavailable"),({},[])]) as req:
            with self.assertRaisesRegex(ValueError,"unavailable"):
                ctl.analyze_diagnostic_summary({},"en")
            self.assertEqual(req.call_args_list[-1].args[1],"/auth/logout")


class StorageReporting(unittest.TestCase):
    def test_docker_decimal_sizes_and_unknown_format(self):
        self.assertEqual(ctl.docker_size_bytes("36.25GB"),36250000000)
        self.assertEqual(ctl.docker_size_bytes("9.569GB (26%)"),9569000000)
        self.assertEqual(ctl.docker_size_bytes("500kB"),500000)
        with self.assertRaises(ValueError):
            ctl.docker_size_bytes("unknown secret")
    def test_bounded_report_never_exports_raw_rows(self):
        row={"Type":"Images","Total":"51","Active":"9","Size":"36.25GB","Reclaimable":"9.569GB (26%)","extra":"SECRET"}
        with patch.object(ctl,"storage_du",return_value=10),patch.object(ctl,"storage_filesystem",return_value={"totalBytes":100,"usedBytes":51,"availableBytes":49}),patch.object(ctl,"get_installed_version",return_value="2.5.1"),patch.object(ctl.subprocess,"run",return_value=Mock(returncode=0,stdout=json.dumps(row))) as run:
            report=ctl.storage_report()
            self.assertEqual(report["docker"]["Images"]["active"],9)
            self.assertIsNone(report["docker"]["Build Cache"])
            self.assertNotIn("SECRET",json.dumps(report))
            self.assertEqual(run.call_args.args[0][2],"unix:///var/run/docker.sock")
    def test_du_timeout_is_unavailable(self):
        with patch.object(ctl.Path,"is_dir",return_value=True),patch.object(ctl.subprocess,"run",side_effect=subprocess.TimeoutExpired("du",20)):
            self.assertIsNone(ctl.storage_du("/example"))
