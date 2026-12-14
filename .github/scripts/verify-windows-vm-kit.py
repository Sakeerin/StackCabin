"""Check the three retained Windows QA archives together before copying to a VM."""

import argparse
import hashlib
import json
import re
from pathlib import Path
from zipfile import BadZipFile, ZipFile


ARCHIVES = {"windows-installer.zip", "windows-offline.zip", "windows-vm-acceptance.zip"}


def checksums(text):
    records = {}
    for line in text.splitlines():
        match = re.fullmatch(r"([0-9a-fA-F]{64}) [ *](.+)", line)
        if not match or match[2] in records:
            raise ValueError("Malformed or duplicate checksum record")
        records[match[2]] = match[1].lower()
    return records


def metadata_bytes(archive, name):
    if archive.getinfo(name).file_size > 1024 * 1024:
        raise ValueError(f"Oversized metadata: {name}")
    return archive.read(name)


def metadata(archive, name):
    return metadata_bytes(archive, name).decode("utf-8-sig")


def check_hash(stream, expected, name):
    if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {name}")


def verify_offline_manifest(archive, installer_digest):
    prefix = "offline-windows-x64/"
    raw = metadata_bytes(archive, prefix + "installer-manifest.json")
    report = json.loads(metadata(archive, "offline-evidence/BUILD_VERIFICATION.json"))
    if hashlib.sha256(raw).hexdigest() != report["manifestSha256"]:
        raise ValueError("Offline manifest differs from the packaging report")
    manifest = json.loads(raw)
    if (manifest["schemaVersion"], manifest["platform"], manifest["arch"]) != (1, "windows", "x64"):
        raise ValueError("Expected a Windows x64 offline manifest (schema 1)")
    files = manifest["files"]
    preflight = report["preflight"]
    if (not isinstance(files, list) or preflight["bundleVerified"] is not True
            or preflight["fileCount"] != len(files)):
        raise ValueError("Offline file count or preflight result differs from packaging")

    names = set()
    for item in files:
        name = item["file"]
        if (not isinstance(name, str) or "\\" in name or ":" in name
                or any(part in ("", ".", "..") for part in name.split("/"))):
            raise ValueError(f"Invalid offline file name: {name!r}")
        if name in names:
            raise ValueError(f"Duplicate offline file record: {name}")
        names.add(name)
        member = archive.getinfo(prefix + name)
        if type(item["bytes"]) is not int or item["bytes"] != member.file_size or member.is_dir():
            raise ValueError(f"Offline file size mismatch: {name}")
        if name == "StackCabin-setup.exe" and item["sha256"] != installer_digest:
            raise ValueError("Offline installer checksum differs from the normal installer")
        with archive.open(member) as stream:
            check_hash(stream, item["sha256"], member.filename)

    if "StackCabin-setup.exe" not in names:
        raise ValueError("Missing installer in offline manifest")
    # The pack builder writes its own receipt outside the installer manifest.
    controls = {"installer-manifest.json", "RUNTIME_PACK_RECEIPT.json"}
    for member in archive.infolist():
        if member.filename.startswith(prefix) and not member.is_dir():
            relative = member.filename[len(prefix):]
            if relative not in names and relative not in controls:
                raise ValueError(f"Unlisted offline file: {relative}")


def verify(root):
    pins = checksums((root / "SHA256SUMS.txt").read_text(encoding="utf-8-sig"))
    if pins.keys() != ARCHIVES:
        raise ValueError("Expected checksum records for all three VM archives")
    for name, digest in pins.items():
        with (root / name).open("rb") as stream:
            check_hash(stream, digest, name)

    with (ZipFile(root / "windows-vm-acceptance.zip") as kit,
          ZipFile(root / "windows-installer.zip") as normal,
          ZipFile(root / "windows-offline.zip") as offline):
        for archive in (kit, normal, offline):
            names = archive.namelist()
            if len(names) != len(set(name.casefold() for name in names)):
                raise ValueError(f"Duplicate ZIP member: {archive.filename}")

        selected = json.loads(metadata(kit, "installer-availability.json"))
        source = json.loads(metadata(offline, "offline-evidence/source.json"))
        commit = metadata(kit, "SOURCE_COMMIT.txt").strip()
        run = selected["runId"]
        if (not re.fullmatch(r"[0-9a-f]{40}", commit)
                or not re.fullmatch(r"[0-9]+", run)
                or selected["sourceCommit"] != commit
                or source["installerSourceCommit"] != commit
                or source["installerRun"] != run):
            raise ValueError("Installer run or source differs between archives")
        artifact, = selected["artifacts"]
        if (artifact["target"] != "windows-x64"
                or artifact["archiveSha256"] != pins["windows-installer.zip"]):
            raise ValueError("Kit selects a different installer archive")

        records = checksums(metadata(normal, "SHA256SUMS.txt"))
        if len(records) != 1 or records != checksums(metadata(kit, "INSTALLER_SHA256SUMS.txt")):
            raise ValueError("Installer checksum records differ")
        installer, digest = next(iter(records.items()))
        if not re.fullmatch(r"nsis/[^/\\:]+\.exe", installer, re.IGNORECASE):
            raise ValueError("Expected an NSIS installer")
        smoke = checksums(metadata(kit, "SHA256SUMS.txt"))
        if smoke.keys() != {"native-smoke.exe"}:
            raise ValueError("Missing acceptance executable checksum")
        verify_offline_manifest(offline, digest)
        for archive, name, expected in (
            (normal, installer, digest),
            (kit, "native-smoke.exe", smoke["native-smoke.exe"]),
        ):
            with archive.open(name) as stream:
                check_hash(stream, expected, name)
    return run, commit


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kit_directory", type=Path)
    args = parser.parse_args()
    try:
        run_id, source_commit = verify(args.kit_directory)
    except (OSError, BadZipFile, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"VM kit verification failed: {error}\n")
    print(f"PASS Windows VM kit for installer run {run_id}, source {source_commit}")
