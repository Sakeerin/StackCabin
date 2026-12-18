import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
from zipfile import ZipFile


verify = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "verify-windows-vm-kit.py"))["verify"]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def archive(root, name, files):
    path = root / name
    with ZipFile(path, "w") as output:
        for member, data in files.items():
            output.writestr(member, data)
    return digest(path.read_bytes())


class WindowsKitTests(unittest.TestCase):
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
