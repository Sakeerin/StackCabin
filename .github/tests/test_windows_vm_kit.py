import hashlib
from io import BytesIO
import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile


scripts = Path(__file__).resolve().parents[1] / "scripts"
with patch.object(sys, "path", [str(scripts), *sys.path]):
    import artifact_download as transfer
    script = runpy.run_path(str(scripts / "verify-windows-vm-kit.py"))
verify = script["verify"]
fetch = script["fetch_kit"]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def archive(root, name, files):
    path = root / name
    with ZipFile(path, "w") as output:
        for member, data in files.items():
            output.writestr(member, data)
    return digest(path.read_bytes())


class WindowsKitTests(unittest.TestCase):
    def test_partial_response_requires_exact_status_range_and_length(self):
        read = transfer.read_range
        correct = b"HTTP/2.0 206 Partial Content\r\nContent-Range: bytes 4-7/10\r\n\r\nabcd"
        self.assertEqual(read(BytesIO(correct), 4, 7, 10), b"abcd")
        for response in [correct.replace(b"206", b"200"), correct.replace(b"4-7", b"0-3"),
                         correct.replace(b"/10", b"/11"), correct[:-1], correct + b"e",
                         correct.replace(b"Content-Range", b"X-Range"),
                         correct.replace(b"\r\n\r\n", b"\r\nContent-Range: bytes 4-7/10\r\n\r\n")]:
            with self.assertRaises(ValueError):
                read(BytesIO(response), 4, 7, 10)

    def test_interrupted_offline_zip_reuses_only_complete_unchanged_ranges(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data = b"abcdefghijklmn"
            item = {"id": 123, "size": len(data), "sha256": digest(data)}
            dest = root / "windows-offline.zip"
            calls = []

            def interrupted(_, start, end):
                if start == 12:
                    raise OSError("interrupted")
                return data[start:end+1]

            def resume(_, start, end):
                calls.append(start)
                return data[start:end+1]

            with patch.multiple(transfer, CHUNK=4, github_range=interrupted):
                with self.assertRaisesRegex(OSError, "interrupted"):
                    script["fetch_archive"](dest, item, resume=True)
            self.assertFalse(dest.exists())
            cache, = root.iterdir()
            damaged, = cache.glob("4-*")
            damaged.write_bytes(b"oops")
            other = cache / "keep"
            other.write_text("preserve")
            with patch.multiple(transfer, CHUNK=4, github_range=resume):
                script["fetch_archive"](dest, item, resume=True)
            self.assertEqual(sorted(calls), [4, 12])
            self.assertEqual(dest.read_bytes(), data)
            self.assertEqual(other.read_text(), "preserve")
            self.assertEqual(damaged.read_bytes(), b"oops")
            self.assertEqual(set(cache.iterdir()), {other, damaged})

    def test_corrupt_combined_ranges_never_publish_and_can_retry(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data = b"123456789"
            item = {"id": 123, "size": len(data), "sha256": digest(data)}
            dest = root / "windows-offline.zip"
            with patch.multiple(transfer, CHUNK=4, github_range=lambda _, a, b: b"x" * (b-a+1)):
                with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                    script["fetch_archive"](dest, item, resume=True)
            self.assertFalse(list(root.iterdir()))
            with patch.multiple(transfer, CHUNK=4, github_range=lambda _, a, b: data[a:b+1]):
                script["fetch_archive"](dest, item, resume=True)
            self.assertEqual(list(root.iterdir()), [dest])
            self.assertEqual(dest.read_bytes(), data)

    def prepare(self, root, *, offline_run="123", offline_exe=b"installer", smoke=b"harness",
                manifest_files=None, offline_changes=None, report_changes=None, evidence=False):
        installer = b"installer"
        commit = "a" * 40
        checksums = f"{digest(installer)}  nsis/setup.exe\n"
        normal = archive(root, "windows-installer.zip", {
            "SHA256SUMS.txt": checksums, "nsis/setup.exe": installer,
        })
        runtime = b"runtime"
        files = {"StackCabin-setup.exe": installer, "tools/runtime": runtime}
        source = {"installerSourceCommit": commit, "installerRun": offline_run}
        if evidence:
            resources = {"catalog.json": b"catalog", "catalog.sig": b"signature", "public-key.txt": b"key"}
            files = {"StackCabin-setup.exe": installer, digest(runtime): runtime, **resources}
            source.update(assemblyCommit="b" * 40, catalogHashes={
                "runtime-catalog/" + name: digest(data) for name, data in resources.items()
            })
        manifest = json.dumps({
            "schemaVersion": 1, "platform": "windows", "arch": "x64", "appVersion": "0.1.0",
            "files": manifest_files if manifest_files is not None else [
                {"file": name, "bytes": len(data), "sha256": digest(data)} for name, data in files.items()
            ],
        }).encode()
        preflight = {
            "bundleVerified": True, "fileCount": len(files), "runtimeCount": 1,
            "installerSha256": digest(installer), "appVersion": "0.1.0",
            "visualCpp": {"payloadVerified": True, "installationNeeded": False},
            "webView2": {"payloadVerified": True, "installationNeeded": False},
        }
        report = {"schemaVersion": 1, "manifestSha256": digest(manifest), "preflight": preflight, "source": source,
                  "scope": "package-job", "installerExecuted": False}
        offline_members = {
            "offline-evidence/source.json": json.dumps(source),
            "offline-evidence/BUILD_VERIFICATION.json": json.dumps(report | (report_changes or {})),
            "offline-windows-x64/installer-manifest.json": manifest,
            "offline-windows-x64/RUNTIME_PACK_RECEIPT.json": b"{}",
            **{"offline-windows-x64/" + name: data for name, data in files.items()},
        }
        offline_members["offline-windows-x64/StackCabin-setup.exe"] = offline_exe
        for name, data in (offline_changes or {}).items():
            key = "offline-windows-x64/" + name
            if data is None:
                del offline_members[key]
            else:
                offline_members[key] = data
        offline = archive(root, "windows-offline.zip", offline_members)
        kit = archive(root, "windows-vm-acceptance.zip", {
            "SOURCE_COMMIT.txt": commit, "INSTALLER_SHA256SUMS.txt": checksums,
            "SHA256SUMS.txt": f"{digest(b'harness')}  native-smoke.exe\n",
            "native-smoke.exe": smoke,
            "installer-availability.json": json.dumps({
                "runId": "123", "sourceCommit": commit,
                "artifacts": [{"target": "windows-x64", "archiveSha256": normal}],
            }),
        })
        (root / "SHA256SUMS.txt").write_text(
            f"{normal}  windows-installer.zip\n{offline}  windows-offline.zip\n{kit}  windows-vm-acceptance.zip\n",
            encoding="utf-8-sig",
        )
        if evidence:
            acceptance = {
                "schemaVersion": 1, "scope": "installation-job", "sourceCommit": source["assemblyCommit"],
                "bundleManifestSha256": digest(manifest), "installedVersion": "0.1.0.0",
                "installedResources": {name: digest(data) for name, data in resources.items()},
                "runtimeCount": 1, "installerExecuted": True, "persistenceVerified": True,
                "standardUser": True, "systemOnlyPath": True, "onlineProxy": "unreachable",
                "cleanMachineAcceptance": "pending",
            }
            for name, content in {
                "verification/ARTIFACT_RECEIPT.json": {"sha256": offline},
                "verification/BUILD_VERIFICATION.json": report,
                "installation/acceptance.json": acceptance,
                "installation/before.json": preflight | {"webView2": {"payloadVerified": True, "installationNeeded": True}},
                "installation/after.json": preflight,
            }.items():
                path = root / "reports" / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(content), encoding="utf-8-sig")

    def github_fixture(self, root, **changes):
        self.prepare(root, evidence=True, **changes)
        api = {}
        repo = {"full_name": "Sakeerin/StackCabin"}
        for run, workflow, name, filename in [
            (101, "windows-acceptance-tool", "windows-vm-acceptance", "windows-vm-acceptance.zip"),
            (102, "windows-offline-bundle", "development-offline-windows-x64", "windows-offline.zip"),
            (123, "preview-installers", "development-installers-windows-latest", "windows-installer.zip"),
        ]:
            data = (root / filename).read_bytes()
            api[f"runs/{run}"] = {
                "id": run, "path": f".github/workflows/{workflow}.yml", "event": "workflow_dispatch",
                "head_branch": "main", "repository": repo, "head_repository": repo,
                "status": "completed", "conclusion": "success",
            }
            api[f"runs/{run}/artifacts?per_page=100"] = {"artifacts": [{
                "id": run + 1000, "name": name, "size_in_bytes": len(data),
                "digest": "sha256:" + digest(data), "expired": False,
            }]}
            api[f"artifacts/{run + 1000}/zip"] = data
        return api

    @staticmethod
    def mock_github(api):
        def github(endpoint, output=None):
            if output is None:
                return api[endpoint]
            output.write(api[endpoint])
        return patch.object(transfer, "github", github)

    def test_fetch_selects_installer_and_reuses_verified_archives(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            destination = root / "VM ทดสอบ"
            api = self.github_fixture(root)
            with self.mock_github(api):
                expected = ("123", "a" * 40)
                self.assertEqual(fetch(destination, "101", "102", root / "reports"), expected)
                self.assertEqual(verify(destination), expected)
                for key in list(api):
                    if key.startswith("artifacts/"):
                        del api[key]
                self.assertEqual(fetch(destination, "101", "102"), expected)
                existing = destination / "windows-installer.zip"
                existing.write_bytes(b"preserve")
                with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                    fetch(destination, "101", "102")
                self.assertEqual(existing.read_bytes(), b"preserve")

    def test_resume_checks_ranges_for_all_three_vm_inputs(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            api = self.github_fixture(root)
            seen = set()

            def read(item, start, end):
                seen.add(item["id"])
                return api[f"artifacts/{item['id']}/zip"][start:end+1]

            with (self.mock_github(api), patch.dict(fetch.__globals__, INSTALLER_CHUNK=128),
                  patch.multiple(transfer, CHUNK=512, github_range=read)):
                result = fetch(root / "download", "101", "102", resume=True)
            self.assertEqual(seen, {1101, 1102, 1123})
            self.assertEqual(result, ("123", "a" * 40))

    def test_fetch_requires_expected_producer_and_available_artifacts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            destination = root / "output"
            api = self.github_fixture(root)
            with self.mock_github(api):
                with self.assertRaisesRegex(ValueError, "numeric"):
                    fetch(destination, "../101", "102")
                for change in [{"head_branch": "other"}, {"path": ".github/workflows/ci.yml"},
                               {"head_repository": {"full_name": "other/StackCabin"}}, {"conclusion": "failure"}]:
                    with patch.dict(api["runs/102"], change), self.assertRaisesRegex(ValueError, "successful"):
                        fetch(destination, "101", "102")
                item = api["runs/102/artifacts?per_page=100"]["artifacts"][0]
                for change in [{"expired": True}, {"digest": None}, {"id": "../1"}, {"name": "other"}]:
                    with patch.dict(item, change), self.assertRaises(ValueError):
                        fetch(destination, "101", "102")
                self.assertFalse(destination.exists())

    def test_fetch_does_not_publish_checksums_for_different_installer_runs(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            destination = root / "output"
            with self.mock_github(self.github_fixture(root, offline_run="456")):
                with self.assertRaisesRegex(ValueError, "Installer run or source"):
                    fetch(destination, "101", "102")
            self.assertFalse((destination / "SHA256SUMS.txt").exists())

    def test_fetch_keeps_partial_or_inconsistent_downloads_out_of_the_kit(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            destination = root / "output"
            api = self.github_fixture(root)
            data = api["artifacts/1102/zip"]
            with self.mock_github(api):
                for bad, error in [(data[:-1], "size mismatch"), (b"!" + data[1:], "SHA-256 mismatch")]:
                    api["artifacts/1102/zip"] = bad
                    with self.assertRaisesRegex(ValueError, error):
                        fetch(destination, "101", "102")
                    self.assertEqual(sorted(p.name for p in destination.iterdir()),
                                     ["windows-installer.zip", "windows-vm-acceptance.zip"])
                api["artifacts/1102/zip"] = data
                sums = destination / "SHA256SUMS.txt"
                sums.write_text("0" * 64 + "  windows-installer.zip\n", encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "Existing SHA256SUMS"):
                    fetch(destination, "101", "102")
                self.assertTrue(sums.read_text().startswith("0" * 64))

    def test_hosted_reports_match_archives_and_allow_prerequisite_installation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.prepare(root, evidence=True)
            reports = root / "reports"
            self.assertEqual(verify(root, reports), ("123", "a" * 40))
            (reports / "installation/after.json").unlink()
            with self.assertRaises(FileNotFoundError):
                verify(root, reports)
            self.assertEqual(verify(root), ("123", "a" * 40))

    def test_mixed_or_incomplete_hosted_evidence(self):
        acceptance = "installation/acceptance.json"
        for name, change, message in [
            ("verification/ARTIFACT_RECEIPT.json", {"sha256": "0" * 64}, "different offline ZIP"),
            ("verification/BUILD_VERIFICATION.json", {"installerExecuted": True}, "Packaging report"),
            (acceptance, {"sourceCommit": "a" * 40}, "different build"),
            (acceptance, {"bundleManifestSha256": "0" * 64}, "different build"),
            (acceptance, {"persistenceVerified": False}, "Incomplete hosted"),
            (acceptance, {"cleanMachineAcceptance": "passed"}, "Incomplete hosted"),
            (acceptance, {"installedResources": {"catalog.json": "0" * 64}}, "resource differs"),
            (acceptance, {"runtimeCount": 2}, "runtime count"),
            (acceptance, {"runtimeCount": True}, "runtime count"),
            (acceptance, {"installedVersion": "0.1.01"}, "Installed version"),
            ("installation/before.json", {"installerSha256": "0" * 64}, "Preflight identity"),
            ("installation/after.json", {"webView2": {"payloadVerified": False}}, "Unverified prerequisite"),
            ("installation/after.json", {"visualCpp": {"payloadVerified": True, "installationNeeded": True}},
             "Missing prerequisite"),
        ]:
            with self.subTest(change=change), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.prepare(root, evidence=True)
                path = root / "reports" / name
                report = json.loads(path.read_bytes())
                path.write_text(json.dumps(report | change), encoding="utf-8")
                with self.assertRaisesRegex(ValueError, message):
                    verify(root, root / "reports")

    def test_matching_archives_and_corrupt_transfer(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.prepare(root)
            self.assertEqual(verify(root), ("123", "a" * 40))
            with (root / "windows-offline.zip").open("ab") as output:
                output.write(b"changed")
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch: windows-offline.zip"):
                verify(root)

    def test_mixed_or_inconsistent_archives_with_valid_outer_checksums(self):
        for change, expected in [
            ({"offline_run": "456"}, "Installer run or source"),
            ({"offline_exe": b"modified!"}, "SHA-256 mismatch: offline-windows"),
            ({"smoke": b"wrong harness"}, "SHA-256 mismatch: native-smoke"),
        ]:
            with self.subTest(change=change), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.prepare(root, **change)
                with self.assertRaisesRegex(ValueError, expected):
                    verify(root)

    def test_offline_inventory_checked_after_outer_hash_verification(self):
        installer = {"file": "StackCabin-setup.exe", "bytes": 9, "sha256": digest(b"installer")}
        runtime = {"file": "tools/runtime", "bytes": 7, "sha256": digest(b"runtime")}
        for changes, exception, message in [
            ({"report_changes": {"manifestSha256": "0" * 64}}, ValueError, "differs from the packaging report"),
            ({"manifest_files": [installer]}, ValueError, "file count"),
            ({"manifest_files": [installer, installer]}, ValueError, "Duplicate offline file"),
            ({"manifest_files": [installer, runtime | {"file": "../other"}]}, ValueError, "Invalid offline file"),
            ({"offline_changes": {"tools/runtime": None}}, KeyError, "tools/runtime"),
            ({"offline_changes": {"tools/runtime": b""}}, ValueError, "size mismatch: tools/runtime"),
            ({"offline_changes": {"tools/runtime": b"changed"}}, ValueError, "SHA-256 mismatch: .*tools/runtime"),
            ({"offline_changes": {"extra": b"extra"}}, ValueError, "Unlisted offline file: extra"),
            ({"manifest_files": [installer | {"sha256": "0" * 64}, runtime]}, ValueError, "differs from the normal installer"),
        ]:
            with self.subTest(changes=changes), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.prepare(root, **changes)
                with self.assertRaisesRegex(exception, message):
                    verify(root)
