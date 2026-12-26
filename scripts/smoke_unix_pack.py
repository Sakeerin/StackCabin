"""Run a receipt-pinned internal Unix pack without installing tools on the host."""
import argparse
from contextlib import ExitStack, chdir
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import re
import shutil
import ssl
import subprocess
import tarfile
import tempfile

from native_runtime_smoke import execute, free_port, ready, server, verify


ROOT = Path(__file__).resolve().parents[1]
RECEIPT = "RUNTIME_PACK_RECEIPT.json"
CONTROLS = {"catalog.json", "catalog.sig", "public-key.txt", "provenance.json"}


def stage_pack(source, destination, target, pin):
    """Use only private copies, including for the verification/execution handoff."""
    receipt = source / RECEIPT
    if receipt.is_symlink() or not receipt.is_file() or receipt.stat().st_size > 4 * 1024 * 1024:
        raise RuntimeError("Expected a regular QA receipt")
    raw = receipt.read_bytes()
    if hashlib.sha256(raw).hexdigest() != pin:
        raise RuntimeError("QA receipt checksum mismatch")
    manifest = json.loads(raw)
    if (manifest["platform"], manifest["arch"]) != target or manifest["developmentMode"] is not True:
        raise RuntimeError("Expected a development pack for this host")
    destination.mkdir()
    (destination / RECEIPT).write_bytes(raw)
    for entry in manifest["files"]:
        name = entry["file"]
        if name not in CONTROLS and not re.fullmatch("[a-f0-9]{64}", name):
            raise RuntimeError("Invalid QA payload name")
        original = source / name
        if original.is_symlink() or not original.is_file() or original.stat().st_size != entry["bytes"]:
            raise RuntimeError(f"Invalid QA file: {name}")
        digest = hashlib.sha256()
        with original.open("rb") as src, (destination / name).open("xb") as out:
            for block in iter(lambda: src.read(1024 * 1024), b""):
                digest.update(block)
                out.write(block)
        if digest.hexdigest() != entry["sha256"] or (name not in CONTROLS and digest.hexdigest() != name):
            raise RuntimeError(f"QA checksum mismatch: {name}")


def extract(archive, directory, strip):
    directory.mkdir()
    with tarfile.open(archive, "r:gz") as package:
        package.extractall(directory, filter="data")
    if strip == 0:
        return directory
    entries = list(directory.iterdir())
    if strip != 1 or len(entries) != 1 or not entries[0].is_dir() or entries[0].is_symlink():
        raise RuntimeError("Expected a single runtime root")
    return entries[0]


def prepare(pack, work, target, pin):
    # Bootstrap the existing Node verifier from the checkout's trusted base
    # catalog. Never let an incoming pack choose the verifier executable.
    base = json.loads((ROOT / "runtime-catalog/catalog.json").read_bytes())
    bootstrap, = [a for a in base["artifacts"] if (a["platform"], a["arch"]) == target
                  and a["component"] == "node" and a["version"].startswith("24.")]
    node = extract(pack / bootstrap["sha256"], work / "node24", 1)
    verifier = ROOT / ".github/scripts/unix-qa-pack.mjs"
    subprocess.run([node / "bin/node", verifier, f"--verify={pack}", f"--target={'-'.join(target)}",
                    f"--receipt-sha256={pin}"], check=True, timeout=180, stdout=subprocess.DEVNULL)
    catalog = json.loads((pack / "catalog.json").read_bytes())
    tools = {}
    for index, item in enumerate(catalog["artifacts"]):
        if (item["platform"], item["arch"]) != target:
            continue
        component, version = item["component"], item["version"]
        name = component
        if component in ("node", "php"):
            name += version.split(".")[0] if component == "node" else version.rsplit(".", 1)[0]
        if name in tools:
            raise RuntimeError(f"Ambiguous runtime selection: {name}")
        archive = pack / item["sha256"]
        if name == "node24":
            if item["sha256"] != bootstrap["sha256"]:
                raise RuntimeError("Node 24 differs from checkout")
            prefix = node
        elif component in ("composer", "cacert"):
            prefix = work / ("composer.phar" if component == "composer" else "cacert.pem")
            shutil.copyfile(archive, prefix)
        else:
            prefix = extract(archive, work / f"runtime-{index}", item["stripComponents"])
        tools[name] = (prefix, version)
    return tools


def request(port, route, version):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        connection.request("GET", route)
        response = connection.getresponse()
        if response.status != 200 or response.read(256).decode() != version:
            raise RuntimeError(f"Wrong Node response for {route}")
    finally:
        connection.close()


def proxy_check(tools, work):
    routes = []
    with ExitStack() as processes:
        for name in ("node22", "node24"):
            prefix, version = tools[name]
            node = prefix / "bin/node"
            npm = execute([node, prefix / "lib/node_modules/npm/bin/npm-cli.js", "--version"]).strip()
            if not re.fullmatch(r"\d+\.\d+\.\d+", npm):
                raise RuntimeError(f"Invalid npm version for {name}")
            logs = work / f"{name}-logs"
            logs.mkdir()
            port = free_port()
            script = ("require('node:http').createServer((req,res)=>res.end(process.versions.node))"
                      f".listen({port},'127.0.0.1')")
            process = processes.enter_context(server([node, "-e", script], logs))
            ready(process, lambda: request(port, "/", version))
            routes.append({"match": [{"path": ["/" + name]}],
                           "handle": [{"handler": "reverse_proxy", "upstreams": [{"dial": f"127.0.0.1:{port}"}]}]})
        port = free_port()
        config = work / "caddy.json"
        config.write_text(json.dumps({"admin": {"disabled": True}, "apps": {"http": {"servers": {
            "qa": {"listen": [f"127.0.0.1:{port}"], "routes": routes, "automatic_https": {"disable": True}}
        }}}}))
        caddy = tools["caddy"][0] / "caddy"
        process = processes.enter_context(server([caddy, "run", "--config", config], work))
        for name in ("node22", "node24"):
            ready(process, lambda: request(port, "/" + name, tools[name][1]))


def run(tools, work):
    node = tools["node24"][0] / "bin/node"
    php = tools["php8.5"][0] / "bin/php"
    commands = {
        "pnpm": [node, tools["pnpm"][0] / "bin/pnpm.cjs", "--version"],
        "yarn": [node, tools["yarn"][0] / "bin/yarn.js", "--version"],
        "composer": [php, "-n", tools["composer"][0], "--no-plugins", "--version"],
        "caddy": [tools["caddy"][0] / "caddy", "version"],
    }
    for name, command in commands.items():
        expected = tools[name][1]
        if not re.search(r"(?<![\d.])" + re.escape(expected) + r"(?![\d.])", execute(command)):
            raise RuntimeError(f"Wrong {name} version")
    if not ssl.create_default_context(cafile=str(tools["cacert"][0])).get_ca_certs():
        raise RuntimeError("Empty CA bundle")
    print("PASS pnpm, Yarn, Composer, Caddy versions and CA bundle", flush=True)
    proxy_check(tools, work)
    print("PASS both npm CLIs and simultaneous Node 22/24 HTTP through Caddy", flush=True)
    for name in ("php8.4", "php8.5", "mariadb", "postgres"):
        prefix, version = tools[name]
        result = verify(prefix, "php" if name.startswith("php") else name, version)
        print(f"PASS {name} {version} " + ", ".join(result["checks"]), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pack", type=Path)
    parser.add_argument("--receipt-sha256", required=True)
    args = parser.parse_args()
    target = ({"Darwin": "macos", "Linux": "linux"}.get(platform.system()),
              {"x86_64": "x64", "arm64": "arm64"}.get(platform.machine()))
    if target not in {("linux", "x64"), ("macos", "x64"), ("macos", "arm64")} or os.geteuid() == 0:
        parser.error("Run on a supported Unix target as an ordinary user")
    source = args.pack.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="stackcabin QA ทดสอบ ") as directory:
        work = Path(directory).resolve()
        os.environ.clear()
        os.environ.update(HOME=str(work), PATH="/usr/bin:/bin:/usr/sbin:/sbin", LANG="C.UTF-8",
                          COMPOSER_DISABLE_NETWORK="1", npm_config_offline="true",
                          XDG_CONFIG_HOME=str(work), XDG_DATA_HOME=str(work))
        pack = work / "pack"
        stage_pack(source, pack, target, args.receipt_sha256)
        tools = prepare(pack, work, target, args.receipt_sha256)
        print(f"PASS verified {'-'.join(target)} QA pack with {len(tools)} entries", flush=True)
        with chdir(work):
            run(tools, work)


if __name__ == "__main__":
    main()
