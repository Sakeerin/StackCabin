"""Check the three retained Windows QA archives together before copying to a VM."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from zipfile import BadZipFile, ZipFile


ARCHIVES = {"windows-installer.zip", "windows-offline.zip", "windows-vm-acceptance.zip"}
REPOSITORY = "Sakeerin/StackCabin"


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
    return manifest, report


def read_report(path):
    with path.open("rb") as stream:
        data = stream.read(1024 * 1024 + 1)
    if len(data) > 1024 * 1024:
        raise ValueError(f"Oversized report: {path.name}")
    report = json.loads(data)
    if not isinstance(report, dict):
        raise ValueError(f"Expected a JSON object: {path.name}")
    return report


def verify_evidence(directory, offline_digest, source, manifest, build):
    """Match separately retained hosted reports to the already verified archives."""
    verification = directory / "verification"
    installation = directory / "installation"
    receipt = read_report(verification / "ARTIFACT_RECEIPT.json")
    if receipt["sha256"] != offline_digest:
        raise ValueError("Producer receipt selects a different offline ZIP")
    if (read_report(verification / "BUILD_VERIFICATION.json") != build
            or build["schemaVersion"] != 1 or build["source"] != source
            or build["scope"] != "package-job"
            or build["installerExecuted"] is not False):
        raise ValueError("Packaging report does not match the offline ZIP")

    installed = read_report(installation / "acceptance.json")
    if (installed["schemaVersion"] != 1 or installed["scope"] != "installation-job"
            or not re.fullmatch(r"[0-9a-f]{40}", source["assemblyCommit"])
            or installed["sourceCommit"] != source["assemblyCommit"]
            or installed["bundleManifestSha256"] != build["manifestSha256"]):
        raise ValueError("Installation report belongs to a different build")
    required = ("installerExecuted", "standardUser", "systemOnlyPath", "persistenceVerified")
    if (any(installed[key] is not True for key in required)
            or installed["onlineProxy"] != "unreachable"
            or installed["cleanMachineAcceptance"] != "pending"):
        raise ValueError("Incomplete hosted installation or data preservation evidence")

    hashes = {item["file"]: item["sha256"] for item in manifest["files"]}
    for name in ("catalog.json", "catalog.sig", "public-key.txt"):
        if (installed["installedResources"][name] != hashes[name]
                or source["catalogHashes"]["runtime-catalog/" + name] != hashes[name]):
            raise ValueError(f"Installed resource differs from the bundle: {name}")
    # Archive filenames are the SHA-256 digests of the packaged runtimes.
    runtimes = [name for name in hashes if re.fullmatch(r"[0-9a-f]{64}", name)]
    if not runtimes or any(hashes[name] != name for name in runtimes):
        raise ValueError("Missing runtime archives or mismatched runtime filenames")
    count = len(runtimes)
    version = manifest["appVersion"]
    if (type(installed["runtimeCount"]) is not int or installed["runtimeCount"] != count
            or not re.fullmatch(re.escape(version) + r"(?:\.0)?(?:\+.*)?", installed["installedVersion"])):
        raise ValueError("Installed version or runtime count differs from the bundle")

    before = read_report(installation / "before.json")
    after = read_report(installation / "after.json")
    for check in (build["preflight"], before, after):
        if (check["bundleVerified"] is not True or check["installerSha256"] != hashes["StackCabin-setup.exe"]
                or check["fileCount"] != len(hashes) or check["appVersion"] != version
                or type(check["runtimeCount"]) is not int or check["runtimeCount"] != count):
            raise ValueError("Preflight identity differs from the bundle")
        for dependency in ("visualCpp", "webView2"):
            if check[dependency]["payloadVerified"] is not True:
                raise ValueError(f"Unverified prerequisite: {dependency}")
    for dependency in ("visualCpp", "webView2"):
        if after[dependency]["installationNeeded"] is not False:
            raise ValueError(f"Missing prerequisite after installation: {dependency}")


def github(endpoint, output=None):
    result = subprocess.run(
        ["gh", "api", "--hostname", "github.com", f"repos/{REPOSITORY}/actions/{endpoint}"],
        stdout=subprocess.PIPE if output is None else output, check=True,
        timeout=90 if output is None else 2700,
    )
    if output is None:
        return json.loads(result.stdout)


def artifact(run_id, workflow, name):
    if not re.fullmatch(r"[1-9][0-9]*", run_id):
        raise ValueError("Expected a numeric GitHub Actions run ID")
    run = github(f"runs/{run_id}")
    if (str(run["id"]) != run_id or run["path"] != f".github/workflows/{workflow}.yml"
            or run["event"] != "workflow_dispatch" or run["head_branch"] != "main"
            or run["repository"]["full_name"] != REPOSITORY or run["head_repository"]["full_name"] != REPOSITORY
            or run["status"] != "completed" or run["conclusion"] != "success"):
        raise ValueError(f"Expected a successful {workflow} run on {REPOSITORY} main: {run_id}")
    matches = [item for item in github(f"runs/{run_id}/artifacts?per_page=100")["artifacts"]
               if item["name"] == name]
    if len(matches) != 1 or matches[0]["expired"] is not False:
        raise ValueError(f"Missing, expired or ambiguous artifact: {name}")
    item = matches[0]
    if (type(item["id"]) is not int or item["id"] <= 0 or type(item["size_in_bytes"]) is not int
            or item["size_in_bytes"] <= 0 or not re.fullmatch(r"sha256:[0-9a-f]{64}", item["digest"] or "")):
        raise ValueError(f"Invalid GitHub artifact metadata: {name}")
    return {"id": item["id"], "size": item["size_in_bytes"], "sha256": item["digest"].removeprefix("sha256:")}


def fetch_archive(path, item):
    digest = item["sha256"]
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError(f"Expected a regular file: {path}")
    if path.exists():
        with path.open("rb") as stream:
            check_hash(stream, digest, path.name)
        return
    print(f"Downloading {path.name} ({item['size']} bytes)", flush=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as directory:
        partial = Path(directory) / "download.partial"
        with partial.open("xb") as output:
            github(f"artifacts/{item['id']}/zip", output)
        if partial.stat().st_size != item["size"]:
            raise ValueError(f"Download size mismatch: {path.name}")
        with partial.open("rb") as stream:
            check_hash(stream, digest, path.name)
        # Publish without replacing a file created concurrently.
        if os.name == "nt":
            partial.rename(path)
        else:
            path.hardlink_to(partial)


def fetch_kit(root, kit_run, offline_run, evidence=None):
    kit = artifact(kit_run, "windows-acceptance-tool", "windows-vm-acceptance")
    offline = artifact(offline_run, "windows-offline-bundle", "development-offline-windows-x64")
    root.mkdir(parents=True, exist_ok=True)
    harness = root / "windows-vm-acceptance.zip"
    fetch_archive(harness, kit)
    with ZipFile(harness) as archive:
        selected = json.loads(metadata(archive, "installer-availability.json"))
    normal = artifact(selected["runId"], "preview-installers", "development-installers-windows-latest")
    target, = selected["artifacts"]
    if target["target"] != "windows-x64" or target["archiveSha256"] != normal["sha256"]:
        raise ValueError("Kit selects a different installer archive")
    pins = {harness.name: kit["sha256"], "windows-installer.zip": normal["sha256"],
            "windows-offline.zip": offline["sha256"]}
    sums = root / "SHA256SUMS.txt"
    existing = sums.exists()
    if existing and checksums(sums.read_text(encoding="utf-8-sig")) != pins:
        raise ValueError("Existing SHA256SUMS.txt differs from GitHub")
    fetch_archive(root / "windows-installer.zip", normal)
    fetch_archive(root / "windows-offline.zip", offline)
    result = verify_archives(root, pins, evidence)
    if not existing:
        with sums.open("x", encoding="utf-8") as output:
            for name in sorted(pins):
                output.write(f"{pins[name]}  {name}\n")
    return result


def verify(root, evidence=None):
    pins = checksums((root / "SHA256SUMS.txt").read_text(encoding="utf-8-sig"))
    if pins.keys() != ARCHIVES:
        raise ValueError("Expected checksum records for all three VM archives")
    for name, digest in pins.items():
        with (root / name).open("rb") as stream:
            check_hash(stream, digest, name)

    return verify_archives(root, pins, evidence)


def verify_archives(root, pins, evidence):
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
        manifest, build = verify_offline_manifest(offline, digest)
        for archive, name, expected in (
            (normal, installer, digest),
            (kit, "native-smoke.exe", smoke["native-smoke.exe"]),
        ):
            with archive.open(name) as stream:
                check_hash(stream, expected, name)
        if evidence is not None:
            verify_evidence(evidence, pins["windows-offline.zip"], source, manifest, build)
    return run, commit


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kit_directory", type=Path)
    parser.add_argument("--evidence", type=Path, help="Directory containing verification/ and installation/ reports")
    parser.add_argument("--fetch", nargs=2, metavar=("KIT_RUN", "OFFLINE_RUN"),
                        help="Use gh to fetch missing ZIPs from successful StackCabin main runs and verify GitHub digests")
    args = parser.parse_args()
    try:
        if args.fetch:
            run_id, source_commit = fetch_kit(args.kit_directory, *args.fetch, evidence=args.evidence)
        else:
            run_id, source_commit = verify(args.kit_directory, args.evidence)
    except (OSError, BadZipFile, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        parser.exit(1, f"VM kit verification failed: {error}\n")
    print(f"PASS Windows VM kit for installer run {run_id}, source {source_commit}")
    if args.evidence is not None:
        print("PASS Matching hosted Windows installation evidence. Clean-machine acceptance remains pending.")
