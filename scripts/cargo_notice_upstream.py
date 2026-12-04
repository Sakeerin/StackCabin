"""Locate upstream notice candidates using provenance inside checksum-matched crates."""

import base64
from functools import lru_cache
import hashlib
import json
from pathlib import PurePosixPath
import re
import subprocess
from urllib.parse import quote


GITHUB = re.compile(r"https://github\.com/([\w.-]+/[\w.-]+?)(?:\.git)?/?", re.ASCII)
SHA1 = re.compile(r"[0-9a-f]{40}")
NOTICE = re.compile(r"(?:licen[cs]es?|copying|copyright|notice|authors|unlicense)(?:[.-].*)?", re.I)


@lru_cache(maxsize=1)
def read_tree(repository, revision):
    tree = github_json(f"repos/{repository}/git/trees/{revision}?recursive=1")
    if tree["truncated"]:
        raise ValueError(f"Incomplete Git tree for {repository}@{revision}")
    return {entry["path"]: entry for entry in tree["tree"]}


def github_json(endpoint):
    try:
        result = subprocess.run(
            ["gh", "api", "--hostname", "github.com", endpoint], capture_output=True, timeout=90
        )
    except subprocess.TimeoutExpired as error:
        raise ValueError(f"GitHub lookup timed out for {endpoint}") from error
    if result.returncode:
        raise ValueError(f"GitHub lookup failed for {endpoint}: {result.stderr.decode().strip()}")
    return json.loads(result.stdout)


@lru_cache(maxsize=None)
def read_blob(repository, oid):
    if not SHA1.fullmatch(oid):
        raise ValueError(f"Invalid blob ID in {repository}")
    blob = github_json(f"repos/{repository}/git/blobs/{oid}")
    if blob["encoding"] != "base64":
        raise ValueError(f"Unsupported encoding for {oid}")
    data = base64.b64decode("".join(blob["content"].split()), validate=True)
    header = f"blob {len(data)}\0".encode()
    if hashlib.sha1(header + data).hexdigest() != oid:
        raise ValueError(f"Upstream blob content differs from tree entry {oid}")
    return data


def regular_file(entry):
    return entry.get("type") == "blob" and entry.get("mode") in {"100644", "100755"}


def candidate_paths(tree, crate_path):
    folder = PurePosixPath(crate_path)
    ancestors = {folder, *folder.parents}
    paths = []
    for name, entry in tree.items():
        path = PurePosixPath(name)
        if not regular_file(entry):
            continue
        if path.parent in ancestors and NOTICE.fullmatch(path.name):
            paths.append(name)
        elif any(p.name.lower() in {"licenses", "licences"} and p.parent in ancestors
                 for p in path.parents):
            paths.append(name)
    return sorted(paths)


def inspect_package(package, sources):
    vcs = package["vcs"]
    git = vcs.get("git", {})
    revision = git.get("sha1", "")
    repo = GITHUB.fullmatch(package["repository"] or "")
    if git.get("dirty"):
        return {"status": "dirty_checkout"}
    if not repo:
        return {"status": "missing_github_repository"}
    if not SHA1.fullmatch(revision):
        return {"status": "missing_revision"}
    folder = vcs.get("path_in_vcs")
    if not isinstance(folder, str) or "\\" in folder:
        return {"status": "invalid_crate_path"}
    if folder and any(part in {"", ".", ".."} for part in folder.split("/")):
        return {"status": "invalid_crate_path"}
    repository = repo[1]
    if any(part in {".", ".."} for part in repository.split("/")):
        return {"status": "invalid_repository"}
    tree = read_tree(repository, revision)
    manifest = str(PurePosixPath(folder) / "Cargo.toml")
    entry = tree.get(manifest, {})
    if not regular_file(entry):
        return {"status": "original_manifest_mismatch"}
    manifest_data = read_blob(repository, entry["sha"])
    if hashlib.sha256(manifest_data).hexdigest() == package["original_manifest_sha256"]:
        comparison = "exact"
    else:
        lf_digest = hashlib.sha256(manifest_data.replace(b"\r\n", b"\n")).hexdigest()
        if lf_digest != package["original_manifest_lf_sha256"]:
            return {"status": "original_manifest_mismatch"}
        comparison = "normalized_crlf"
    source = f"{repository}@{revision}"
    files = sources.setdefault(source, {})
    paths = candidate_paths(tree, folder)
    for path in paths:
        oid = tree[path]["sha"]
        files[path] = {
            "url": f"https://github.com/{repository}/blob/{revision}/{quote(path)}",
            "git_blob": oid,
            "sha256": hashlib.sha256(read_blob(repository, oid)).hexdigest(),
        }
    return {
        "status": "candidates_found" if paths else "no_matching_files",
        "source": source,
        "manifest_comparison": comparison,
        "paths": paths,
    }


def upstream_review(packages):
    sources = {}
    rows = {}
    for package in sorted(packages, key=lambda p: (
            p["repository"] or "", p["vcs"].get("git", {}).get("sha1", ""), p["name"], p["version"])):
        key = f"{package['name']} {package['version']}"
        rows[key] = inspect_package(package, sources)
    return {"packages": rows, "sources": sources}
