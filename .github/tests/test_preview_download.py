import hashlib
from io import BytesIO, TextIOWrapper
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch
import warnings
from zipfile import ZipFile, ZipInfo


scripts = Path(__file__).resolve().parents[1] / "scripts"
with patch.object(sys, "path", [str(scripts), *sys.path]):
    import artifact_download as transfer
    preview = runpy.run_path(str(scripts / "fetch-preview-installers.py"))

fetch = preview["fetch"]
verify = preview["verify_zip"]
platforms = {
    "windows-x64": ["nsis/StackCabin_0.1.0_x64-setup.exe"],
    "linux-x64": ["deb/StackCabin_0.1.0_amd64.deb", "appimage/StackCabin_0.1.0_amd64.AppImage"],
    "macos-arm64": ["dmg/StackCabin_0.1.0_aarch64.dmg"],
    "macos-x64": ["dmg/StackCabin_0.1.0_x64.dmg"],
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fixture(target, *, extra=None, damaged=False, missing=False, link=False):
    data = BytesIO()
    with ZipFile(data, "w") as archive:
        files = platforms[target]
        manifest = "".join(f"{digest(b'installer')}  {name}\n" for name in files)
        archive.writestr("SHA256SUMS.txt", manifest)
        for name in files[1:] if missing else files:
            member = ZipInfo(name)
            if link:
                member.external_attr = 0o120777 << 16
            archive.writestr(member, b"changed" if damaged else b"installer")
        if extra:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                archive.writestr(extra, b"extra")
    return data.getvalue()


def report(files):
    return {
        "repository": "Sakeerin/StackCabin", "runId": "123", "sourceCommit": "a" * 40,
        "artifacts": [
            {"target": target, "artifactId": i, "sizeBytes": len(data), "archiveSha256": digest(data)}
            for i, (target, data) in enumerate(files.items(), 1)
        ],
    }


class PreviewTests(unittest.TestCase):
    def test_thai_output_directory_works_with_redirected_windows_and_unicode_logs(self):
        files = {key: fixture(key) for key in platforms}
        payloads = {f"artifacts/{i}/zip": data for i, data in enumerate(files.values(), 1)}
        for encoding in ("cp1252", "utf-8"):
            with (self.subTest(encoding=encoding), tempfile.TemporaryDirectory() as tmp,
                  patch.dict(fetch.__globals__, discover=lambda *_: report(files)),
                  patch.object(transfer, "github", side_effect=lambda url, output: output.write(payloads[url])),
                  TextIOWrapper(BytesIO(), encoding=encoding, errors="strict") as log,
                  patch.object(sys, "stdout", log)):
                output = Path(tmp) / "ตัวติดตั้ง QA"
                root = fetch(output, "all")
                log.flush()
                text = log.buffer.getvalue().decode(encoding)
                self.assertEqual(root, output / "preview-123")
                self.assertEqual(text.count("Verified ZIP and installer checksums"), len(files))
                for target, expected in files.items():
                    path = root / f"{target}.zip"
                    self.assertEqual(path.read_bytes(), expected)
                    shown = path if encoding == "utf-8" else path.relative_to(output)
                    self.assertIn(str(shown), text)

    def test_supported_host_selection_and_unknown_host(self):
        for system, arch, expected in [
            ("Windows", "AMD64", "windows-x64"), ("Linux", "x86_64", "linux-x64"),
            ("Darwin", "arm64", "macos-arm64"), ("Darwin", "x86_64", "macos-x64"),
            ("Linux", "aarch64", None), ("Windows", "ARM64", None),
        ]:
            with patch("platform.system", return_value=system), patch("platform.machine", return_value=arch):
                if expected:
                    self.assertEqual(preview["host_target"](), expected)
                else:
                    with self.assertRaisesRegex(ValueError, "supported --target"):
                        preview["host_target"]()

    def test_all_targets_share_one_run_and_existing_zips_are_rechecked(self):
        files = {key: fixture(key) for key in platforms}
        payloads = {f"artifacts/{i}/zip": data for i, data in enumerate(files.values(), 1)}
        with tempfile.TemporaryDirectory() as tmp, patch.dict(
            fetch.__globals__, discover=lambda *_: report(files)
        ), patch.object(transfer, "github", side_effect=lambda url, output: output.write(payloads[url])) as gh:
            output = Path(tmp) / "ตัวติดตั้ง QA"
            dest = fetch(output, "all", "123")
            self.assertEqual(dest, output / "preview-123")
            self.assertEqual({p.name for p in dest.iterdir()}, {key + ".zip" for key in platforms})
            fetch(output, "all")
            self.assertEqual(gh.call_count, 4)
            original = dest / "windows-x64.zip"
            original.write_bytes(b"user file")
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                fetch(output, "all")
            self.assertEqual(original.read_bytes(), b"user file")
            self.assertEqual(gh.call_count, 4)

    def test_rejects_mixed_or_partial_metadata_before_writing(self):
        files = {"windows-x64": fixture("windows-x64")}
        with tempfile.TemporaryDirectory() as tmp, patch.dict(fetch.__globals__, discover=lambda *_: report(files)):
            for target, run_id in [("all", None), ("macos-arm64", None), ("windows-x64", "124")]:
                with self.assertRaises(ValueError):
                    fetch(Path(tmp), target, run_id)
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_rejects_missing_extra_duplicate_linked_and_wrong_architecture_files(self):
        for key in platforms:
            verify(BytesIO(fixture(key)), key)
            for options in [{"extra": "../file"}, {"extra": "SHA256SUMS.txt"}, {"extra": "file.exe"},
                            {"link": True}, {"missing": True}, {"damaged": True}]:
                with self.subTest(key=key, options=options), self.assertRaises(ValueError):
                    verify(BytesIO(fixture(key, **options)), key)
        with self.assertRaises(ValueError):
            verify(BytesIO(fixture("macos-x64")), "macos-arm64")

    def test_valid_outer_digest_cannot_publish_a_damaged_installer(self):
        target = "windows-x64"
        data = fixture(target, damaged=True)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(
            fetch.__globals__, discover=lambda *_: report({target: data}), INSTALLER_CHUNK=128
        ), patch.object(transfer, "github_range", side_effect=lambda item, a, b: data[a:b+1]):
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                fetch(Path(tmp), target)
            self.assertEqual(list((Path(tmp) / "preview-123").iterdir()), [])

    def test_zip_created_by_someone_else_during_verification_is_preserved(self):
        target = "windows-x64"
        data = fixture(target)
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "preview-123" / "windows-x64.zip"

            def competing_write(stream, name):
                verify(stream, name)
                dest.write_bytes(b"another download")

            with (patch.dict(fetch.__globals__, discover=lambda *_: report({target: data}),
                             verify_zip=competing_write),
                  patch.object(transfer, "github", side_effect=lambda url, output: output.write(data)),
                  self.assertRaises(FileExistsError)):
                fetch(Path(tmp), target)
            self.assertEqual(dest.read_bytes(), b"another download")
            self.assertEqual(list(dest.parent.iterdir()), [dest])

    def test_retries_are_bounded_and_apply_only_to_transient_failures(self):
        with patch.object(transfer.time, "sleep") as sleep, patch.object(transfer, "github_range") as request:
            request.side_effect = [transfer.InterruptedRange(), ConnectionResetError(), b"ok"]
            self.assertEqual(transfer.download_range({}, 5, 6), b"ok")
            self.assertEqual([call.args for call in request.call_args_list], [({}, 5, 6)] * 3)
            self.assertEqual(sleep.call_count, 2)
            for error, attempts in [(transfer.InterruptedRange(), 3), (ValueError(), 1), (PermissionError(), 1)]:
                request.reset_mock()
                request.side_effect = error
                with self.assertRaises(type(error)):
                    transfer.download_range({}, 5, 6)
                self.assertEqual(request.call_count, attempts)

    def test_retries_a_connection_closed_before_status_without_logging_redirects(self):
        with (patch.object(transfer.subprocess, "Popen") as start,
              patch.object(transfer.time, "sleep") as sleep):
            child = start.return_value.__enter__.return_value
            child.stdout.readline.side_effect = [
                b"", b"HTTP/2 206 OK\r\n", b"Content-Range: bytes 0-2/4\r\n", b"\r\n",
            ]
            child.stdout.read.return_value = b"xyz"
            child.wait.return_value = 0
            self.assertEqual(transfer.download_range({"id": 12, "size": 4}, 0, 2), b"xyz")
            sleep.assert_called_once_with(1)
            self.assertEqual(start.call_count, 2)
            for call in start.call_args_list:
                self.assertEqual(call.kwargs["stderr"], transfer.subprocess.DEVNULL)

    def test_whole_zip_transfers_suppress_redirect_errors_but_keep_metadata_diagnostics(self):
        with patch.object(transfer.subprocess, "run") as run:
            transfer.github("artifacts/12/zip", BytesIO())
            self.assertEqual(run.call_args.kwargs["stderr"], transfer.subprocess.DEVNULL)
            run.return_value.stdout = b"{}"
            self.assertEqual(transfer.github("runs/123"), {})
            self.assertIsNone(run.call_args.kwargs["stderr"])

    def test_range_protocol_distinguishes_interruptions_from_invalid_responses(self):
        correct = b"HTTP/2 206 OK\r\nContent-Range: bytes 0-2/4\r\n\r\nxyz"
        for response in [correct[:-1], b"HTTP/2 503 Unavailable\r\n"]:
            with self.assertRaises(transfer.InterruptedRange):
                transfer.read_range(BytesIO(response), 0, 2, 4)
        for response in [correct + b"!", correct.replace(b"0-2", b"1-3"), b"HTTP/2 403 Forbidden\r\n",
                         b"HTTP/2 200 OK\r\n", b"\r\n", b"garbled\r\n"]:
            with self.assertRaises(ValueError) as ctx:
                transfer.read_range(BytesIO(response), 0, 2, 4)
            self.assertNotIsInstance(ctx.exception, transfer.InterruptedRange)
