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


def metadata(archive, name):
    if archive.getinfo(name).file_size > 1024 * 1024:
        raise ValueError(f"Oversized metadata: {name}")
    return archive.read(name).decode("utf-8-sig")


def check_hash(stream, expected, name):
    if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {name}")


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
        for archive, name, expected in (
            (normal, installer, digest),
            (offline, "offline-windows-x64/StackCabin-setup.exe", digest),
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
