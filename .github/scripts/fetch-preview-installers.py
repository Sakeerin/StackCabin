"""Download and verify StackCabin development installers without executing them."""

import argparse
import json
from pathlib import Path
import platform
import re
import stat
import subprocess
from zipfile import BadZipFile, ZipFile

from artifact_download import INSTALLER_CHUNK, REPOSITORY, check_hash, checksums, fetch_archive


PACKAGES = {
    "windows-x64": ("nsis/StackCabin_{version}_x64-setup.exe",),
    "linux-x64": ("deb/StackCabin_{version}_amd64.deb", "appimage/StackCabin_{version}_amd64.AppImage"),
    "macos-arm64": ("dmg/StackCabin_{version}_aarch64.dmg",),
    "macos-x64": ("dmg/StackCabin_{version}_x64.dmg",),
}
MIB = 1024 * 1024


def host_target():
    system = platform.system().lower()
    machine = platform.machine().lower()
    os_name = "macos" if system == "darwin" else system
    arch = {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64"}.get(machine, machine)
    target = f"{os_name}-{arch}"
    if target not in PACKAGES:
        raise ValueError(f"No preview for {target}. Choose a supported --target explicitly.")
    return target


def discover(target, run_id):
    # Use exactly the same producer, repository, expiry and provenance rules as CI.
    command = ["node", str(Path(__file__).with_name("preview-installers.mjs")), f"--target={target}"]
    if run_id is not None:
        command.append(f"--run-id={run_id}")
    result = subprocess.run(command, stdout=subprocess.PIPE, check=True, timeout=300)
    return json.loads(result.stdout)


def verify_zip(stream, target):
    # Check the inner files on the already hashed file descriptor. Never extract
    # paths from an artifact or trust its checksum list to define the inventory.
    with ZipFile(stream) as archive:
        members = archive.infolist()
        names = {member.filename for member in members}
        if len(names) != len(members) or "SHA256SUMS.txt" not in names:
            raise ValueError("Duplicate archive member or missing installer manifest")
        for member in members:
            if (member.orig_filename != member.filename or member.flag_bits & 1
                    or stat.S_IFMT(member.external_attr >> 16) not in (0, stat.S_IFREG)):
                raise ValueError("Expected ordinary, unencrypted installer files")
        if archive.getinfo("SHA256SUMS.txt").file_size > MIB:
            raise ValueError("Oversized installer manifest")
        if sum(member.file_size for member in members) > 1024 * MIB:
            raise ValueError("Installer payload exceeds 1 GiB")
        records = checksums(archive.read("SHA256SUMS.txt").decode("utf-8-sig"))
        version = re.match(r"^[a-z]+/StackCabin_([0-9]+\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?)_",
                           next(iter(records), ""))
        if not version:
            raise ValueError("Invalid StackCabin installer name")
        expected = {pattern.format(version=version[1]) for pattern in PACKAGES[target]}
        if records.keys() != expected or names != expected | {"SHA256SUMS.txt"}:
            raise ValueError(f"Unexpected installer inventory for {target}")
        for name in sorted(expected):
            if archive.getinfo(name).file_size == 0:
                raise ValueError(f"Empty installer: {name}")
            with archive.open(name) as file:
                check_hash(file, records[name], name)


def fetch(output, target, run_id=None):
    report = discover(target, run_id)
    producer = report["runId"]
    if (report["repository"] != REPOSITORY or not re.fullmatch(r"[1-9][0-9]*", producer)
            or (run_id is not None and run_id != producer)):
        raise ValueError("Unexpected preview producer")
    artifacts = report["artifacts"]
    targets = set(PACKAGES) if target == "all" else {target}
    if len(artifacts) != len(targets) or {a["target"] for a in artifacts} != targets:
        raise ValueError("Unexpected preview targets")
    root = output / f"preview-{producer}"
    root.mkdir(parents=True, exist_ok=True)
    if root.is_symlink() or root.resolve() != output.resolve() / root.name:
        raise ValueError("Expected a real preview directory")
    print(f"Run {producer}, commit {report['sourceCommit']}", flush=True)
    print(f"Resume this build with --run-id={producer}", flush=True)
    for entry in artifacts:
        name = entry["target"]
        path = root / f"{name}.zip"
        item = {"id": entry["artifactId"], "size": entry["sizeBytes"], "sha256": entry["archiveSha256"]}
        fetch_archive(path, item, resume=True, chunk_size=INSTALLER_CHUNK,
                      verify_contents=lambda stream: verify_zip(stream, name))
        # Redirected Windows logs may use a legacy code page. A display error
        # must not interrupt the remaining targets or change the actual path.
        try:
            print(f"Verified ZIP and installer checksums: {path}", flush=True)
        except UnicodeEncodeError:
            print(f"Verified ZIP and installer checksums: {path.relative_to(output)} (under --output)", flush=True)
    return root


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=[*PACKAGES, "all"], help="Default: this computer's OS and architecture")
    parser.add_argument("--run-id", help="Use one exact successful installer producer on main")
    parser.add_argument("--output", type=Path, default=Path("artifacts"), help="Parent for preview-<run-id>/")
    args = parser.parse_args()
    try:
        fetch(args.output, args.target or host_target(), args.run_id)
    except (BadZipFile, OSError, ValueError, RuntimeError, KeyError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Preview download failed: {error}\n")
