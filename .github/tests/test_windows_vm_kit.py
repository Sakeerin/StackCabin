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
    def prepare(self, root, *, offline_run="123", offline_exe=b"installer", smoke=b"harness"):
        installer = b"installer"
        commit = "a" * 40
        checksums = f"{digest(installer)}  nsis/setup.exe\n"
        normal = archive(root, "windows-installer.zip", {
            "SHA256SUMS.txt": checksums, "nsis/setup.exe": installer,
        })
        offline = archive(root, "windows-offline.zip", {
            "offline-evidence/source.json": json.dumps({"installerSourceCommit": commit, "installerRun": offline_run}),
            "offline-windows-x64/StackCabin-setup.exe": offline_exe,
        })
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
            ({"offline_exe": b"other installer"}, "SHA-256 mismatch: offline-windows"),
            ({"smoke": b"wrong harness"}, "SHA-256 mismatch: native-smoke"),
        ]:
            with self.subTest(change=change), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.prepare(root, **change)
                with self.assertRaisesRegex(ValueError, expected):
                    verify(root)
