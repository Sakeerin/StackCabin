"""Bounded GitHub Actions artifact downloads for StackCabin QA tools."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import re
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from uuid import uuid4
from zipfile import BadZipFile


REPOSITORY = "Sakeerin/StackCabin"
CHUNK = 8 * 1024 * 1024
INSTALLER_CHUNK = 1024 * 1024


def checksums(text):
    records = {}
    for line in text.splitlines():
        match = re.fullmatch(r"([0-9a-fA-F]{64}) [ *](.+)", line)
        if not match or match[2] in records:
            raise ValueError("Malformed or duplicate checksum record")
        records[match[2]] = match[1].lower()
    return records


def check_hash(stream, expected, name):
    if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {name}")


def github(endpoint, output=None):
    result = subprocess.run(
        ["gh", "api", "--hostname", "github.com", f"repos/{REPOSITORY}/actions/{endpoint}"],
        stdout=subprocess.PIPE if output is None else output, check=True,
        # A failed redirect can include the signed storage URL in gh's stderr.
        stderr=None if output is None else subprocess.DEVNULL,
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


class InterruptedRange(ValueError):
    """A missing response, transient server failure or truncated partial response."""


def read_range(stream, start, end, size):
    # Reject a full response before buffering the body. A proxy may ignore Range.
    line = stream.readline(1024)
    if not line:
        raise InterruptedRange("Connection closed before receiving an artifact response")
    status = line.split()
    if len(status) > 1 and status[1] in (b"500", b"502", b"503", b"504"):
        raise InterruptedRange("Temporary server error while downloading an artifact")
    if len(status) < 2 or status[1] != b"206":
        raise ValueError("Expected HTTP 206 for a partial artifact download")
    ranges = []
    for _ in range(100):
        header = stream.readline(8192)
        if header in (b"\r\n", b"\n"):
            break
        if not header:
            raise InterruptedRange("Incomplete artifact headers")
        if not header.endswith(b"\n"):
            raise ValueError("Incomplete artifact headers")
        key, _, value = header.partition(b":")
        if key.lower() == b"content-range":
            ranges.append(value.strip())
    else:
        raise ValueError("Too many artifact headers")
    if ranges != [f"bytes {start}-{end}/{size}".encode()]:
        raise ValueError("Unexpected artifact Content-Range")
    body = stream.read(end - start + 2)
    if len(body) < end - start + 1:
        raise InterruptedRange("Truncated artifact range")
    if len(body) != end - start + 1:
        raise ValueError("Incorrect artifact range length")
    return body


def github_range(item, start, end):
    command = ["gh", "api", "--hostname", "github.com", "-i",
               "-H", f"Range: bytes={start}-{end}",
               f"repos/{REPOSITORY}/actions/artifacts/{item['id']}/zip"]
    # Do not log signed URLs on transport failures. Keep the HTTP status and
    # range checks on stdout, including immediate rejection of HTTP 200/403.
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as child:
        expired = threading.Event()

        def stop():
            expired.set()
            child.kill()

        deadline = threading.Timer(300, stop)
        deadline.start()
        try:
            data = read_range(child.stdout, start, end, item["size"])
            if child.wait() != 0:
                raise ValueError("GitHub artifact range transfer failed")
            return data
        except ValueError as error:
            if expired.is_set():
                raise TimeoutError("GitHub artifact range timed out") from error
            raise
        finally:
            deadline.cancel()
            if child.poll() is None:
                child.kill()


def download_range(item, start, end):
    for attempt in range(3):
        try:
            return github_range(item, start, end)
        except (InterruptedRange, TimeoutError, ConnectionError):
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def publish(source, destination):
    # Publish without replacing a file created concurrently.
    if os.name == "nt":
        source.rename(destination)
    else:
        destination.hardlink_to(source)


def assemble_ranges(root, partial, item, chunk_size):
    # Scope incomplete work to the selected immutable Actions artifact.
    # A chunk's local checksum never substitutes for GitHub's whole-file digest.
    if item["size"] > 8 * 1024 ** 3:
        raise ValueError("Offline ZIP exceeds resumable download limit")
    cache = root / f".stackcabin-{item['id']}-{item['sha256']}.parts"
    cache.mkdir(mode=0o700, exist_ok=True)
    if cache.is_symlink() or cache.resolve() != cache.parent.resolve() / cache.name:
        raise ValueError("Expected a real artifact cache directory")

    def chunk(start):
        end = min(start + chunk_size, item["size"]) - 1
        for existing in cache.glob(f"{start}-*"):
            if (re.fullmatch(fr"{start}-[a-f0-9]{{64}}(-[a-f0-9]{{32}})?", existing.name)
                    and not existing.is_symlink() and existing.is_file()
                    and existing.stat().st_size == end - start + 1):
                with existing.open("rb") as stream:
                    if hashlib.file_digest(stream, "sha256").hexdigest() == existing.name.split("-")[1]:
                        return existing
        data = download_range(item, start, end)
        path = cache / f"{start}-{hashlib.sha256(data).hexdigest()}"
        if path.exists() or path.is_symlink():
            # Preserve a damaged or concurrently created file under its original name.
            path = cache / f"{path.name}-{uuid4().hex}"
        with tempfile.TemporaryDirectory(dir=cache) as directory:
            staging = Path(directory) / "chunk"
            staging.write_bytes(data)
            publish(staging, path)
        return path

    paths = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        tasks = [pool.submit(chunk, start) for start in range(0, item["size"], chunk_size)]
        try:
            with partial.open("xb") as output:
                for task in tasks:
                    path = task.result()
                    if path.is_symlink() or not path.is_file():
                        raise ValueError("Expected a regular artifact chunk")
                    with path.open("rb") as stream:
                        identity = os.fstat(stream.fileno())
                        data = stream.read(chunk_size + 1)
                    if len(data) != min(chunk_size, item["size"] - output.tell()):
                        raise ValueError("Cached artifact range length changed")
                    output.write(data)
                    paths.append((path, identity))
                    if len(paths) % 10 == 0:
                        print(f"{len(paths)}/{len(tasks)} ranges assembled", flush=True)
        finally:
            for task in tasks:
                task.cancel()
    return paths


def clear_ranges(parts):
    for part, identity in parts:
        try:
            current = part.lstat()
            if os.path.samestat(identity, current) and current.st_mtime_ns == identity.st_mtime_ns:
                part.unlink()
        except FileNotFoundError:
            pass
    if parts:
        try:
            parts[0][0].parent.rmdir()
        except OSError:
            pass  # Leave other files in the cache alone.


def fetch_archive(path, item, resume=False, *, chunk_size=None, verify_contents=None):
    digest = item["sha256"]
    if chunk_size is None:
        chunk_size = CHUNK

    def verify(candidate):
        with candidate.open("rb") as stream:
            check_hash(stream, digest, path.name)
            if os.fstat(stream.fileno()).st_size != item["size"]:
                raise ValueError(f"Download size mismatch: {path.name}")
            if verify_contents:
                stream.seek(0)
                verify_contents(stream)

    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError(f"Expected a regular file: {path}")
    if path.exists():
        verify(path)
        return
    print(f"Downloading {path.name} ({item['size']} bytes)", flush=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as directory:
        partial = Path(directory) / "download.partial"
        parts = []
        if resume and item["size"] > chunk_size:
            parts = assemble_ranges(path.parent, partial, item, chunk_size)
        else:
            with partial.open("xb") as output:
                github(f"artifacts/{item['id']}/zip", output)
        if partial.stat().st_size != item["size"]:
            raise ValueError(f"Download size mismatch: {path.name}")
        try:
            verify(partial)
        except (ValueError, BadZipFile):
            # Invalid combined bytes must not trap future resumes in a failure loop.
            clear_ranges(parts)
            raise
        publish(partial, path)
        clear_ranges(parts)
