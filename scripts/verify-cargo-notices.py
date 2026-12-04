"""Compare bundled root-level Cargo notices with the archives pinned by Cargo.lock."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tarfile
import tomllib

from cargo_notice_upstream import upstream_review


ROOT = Path(__file__).resolve().parents[1]
CRATES_IO = "registry+https://github.com/rust-lang/crates.io-index"
NOTICE = re.compile(r"(?:licen[sc]e|copying|notice|copyright)(?:[.-].*)?", re.I)


def bundled_sections(text):
    sections = {}
    for section in re.split(r"\n\n(?=={10} [^\n]+ ={10}\n)", text):
        if not section.startswith("========== Cargo: "):
            continue
        heading, url, body = section.split("\n", 2)
        match = re.fullmatch(r"========== Cargo: ([\w-]+) (\S+) ==========", heading)
        if not match:
            raise ValueError(f"Unexpected Cargo heading: {heading}")
        name, version = match.groups()
        key = (name, version)
        if key in sections or url != f"https://crates.io/crates/{name}/{version}":
            raise ValueError(f"Duplicate or misidentified Cargo section: {heading}")
        sections[key] = body
    return sections


def verify_reviewed_body(upstream, entry, package, metadata, body):
    if entry["archive_sha256"] != package["checksum"] or entry["license"] != metadata.get("license"):
        raise ValueError(f"{package['name']}: upstream review does not match the locked archive")
    lines = [f"Declared license (Cargo.toml): {entry['license']}"]
    if entry.get("reference"):
        lines.append(f"Source reference: {entry['reference']}")
    if entry.get("note"):
        lines.append(entry["note"])
    for url in entry["notices"]:
        digest = upstream["files"][url]
        if not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"Invalid upstream notice digest for {url}")
        raw = (ROOT / "resources/cargo-notices" / f"{digest}.txt").read_bytes()
        if hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError(f"Upstream source digest mismatch for {url}")
        lines.extend(("", f"Upstream file: {url}", f"SHA-256: {digest}", raw.decode().replace("\r\n", "\n")))
    if body != "\n".join(lines):
        raise ValueError(f"{package['name']}: bundled upstream notice differs from reviewed sources")


def verify_archive(cache, package, body, upstream):
    name, version = package["name"], package["version"]
    prefix = f"{name}-{version}"
    for archive in sorted(cache.glob(f"*/{prefix}.crate")):
        with archive.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != package["checksum"]:
                continue
            stream.seek(0)
            files = {}
            metadata = None
            vcs_info = {}
            original_manifest = None
            with tarfile.open(fileobj=stream, mode="r|gz") as members:
                for member in members:
                    directory, _, filename = member.name.rpartition("/")
                    if directory != prefix or not member.isfile():
                        continue
                    if NOTICE.fullmatch(filename):
                        if filename in files:
                            raise ValueError(f"{prefix}: duplicate {filename} in archive")
                        content = members.extractfile(member).read().decode("utf-8")
                        files[filename] = content.replace("\r\n", "\n")
                    elif filename == "Cargo.toml":
                        manifest = members.extractfile(member).read().decode("utf-8")
                        metadata = tomllib.loads(manifest)["package"]
                    elif filename == ".cargo_vcs_info.json":
                        vcs_info = json.load(members.extractfile(member))
                    elif filename == "Cargo.toml.orig":
                        original_manifest = members.extractfile(member).read()
            # Compare complete bodies in inventory order, including attribution and whitespace.
            filenames = [
                f for f in re.findall(r"^--- ([^\n]+) ---$", body, re.M)
                if NOTICE.fullmatch(f)
            ]
            if sorted(filenames) != sorted(files):
                raise ValueError(f"{prefix}: bundled and archived file names differ")
            if files:
                expected = "\n".join(f"--- {f} ---\n{files[f]}" for f in filenames)
                if body != expected:
                    raise ValueError(f"{prefix}: bundled text differs from the pinned archive")
                return len(files), None
            if metadata is None:
                raise ValueError(f"{prefix}: missing archived Cargo.toml")
            reviewed = upstream["packages"].get(f"{name} {version}")
            if reviewed is not None:
                verify_reviewed_body(upstream, reviewed, package, metadata, body)
            elif body.strip() not in {
                "See the publisher's package archive for license text.",
                "Not cached on this platform; inspect this crate's source archive for other target platforms.",
            }:
                raise ValueError(f"{prefix}: unexpected content for an archive without a notice file")
            return 0, {
                "name": name,
                "version": version,
                "license": metadata.get("license"),
                "license_file": metadata.get("license-file"),
                "repository": metadata.get("repository"),
                "archive_sha256": package["checksum"],
                "vcs": vcs_info,
                "original_manifest_sha256": (
                    hashlib.sha256(original_manifest).hexdigest()
                    if original_manifest is not None else None
                ),
                "original_manifest_lf_sha256": (
                    hashlib.sha256(original_manifest.replace(b"\r\n", b"\n")).hexdigest()
                    if original_manifest is not None else None
                ),
            }
    raise ValueError(f"{prefix}: missing checksum-matched archive; run cargo fetch --locked")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=Path, default=ROOT / "resources/THIRD_PARTY_NOTICES.txt",
                        help="verify an extracted installer inventory instead of the checkout copy")
    parser.add_argument("--upstream", action="store_true",
                        help="look up revision-pinned GitHub notice candidates for manual review")
    args = parser.parse_args()
    lock = tomllib.loads((ROOT / "Cargo.lock").read_text(encoding="utf-8"))
    inventory = args.inventory.read_text(encoding="utf-8")
    sections = bundled_sections(inventory)
    upstream = json.loads((ROOT / "resources/cargo-notices/sources.json").read_text(encoding="utf-8"))
    cache = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")) / "registry/cache"
    gaps = []
    file_count = 0
    checked = 0
    for package in lock["package"]:
        if "source" not in package:
            continue
        if package["source"] != CRATES_IO:
            raise ValueError(f"Unsupported package source: {package['source']}")
        key = package["name"], package["version"]
        if key not in sections:
            raise ValueError(f"Missing Cargo section for {key}")
        count, gap = verify_archive(cache, package, sections.pop(key), upstream)
        checked += 1
        file_count += count
        if gap:
            gaps.append(gap)
    if sections:
        raise ValueError(f"Unexpected Cargo sections outside the lockfile: {list(sections)}")
    report = {
        "verified_archives": checked,
        "verified_root_notice_files": file_count,
        "packages_without_root_notice_files": gaps,
    }
    if args.upstream:
        report["upstream_review"] = upstream_review(gaps)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, tarfile.TarError) as error:
        sys.exit(str(error))
