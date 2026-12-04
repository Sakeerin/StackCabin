import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);

test("regeneration preserves exact-version license texts through partial and empty Cargo caches", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "StackCabin notices "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scriptDir = path.join(root, "scripts");
  const catalog = path.join(root, "runtime-catalog");
  const cargo = path.join(root, "cargo");
  const crate = path.join(cargo, "registry", "src", "index", "example-1.0.0");
  const output = path.join(root, "resources", "THIRD_PARTY_NOTICES.txt");
  const upstreamDir = path.join(root, "resources", "cargo-notices");
  const lock = (version) =>
    `[[package]]\nname = "example"\nversion = "${version}"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n`;
  for (const dir of [scriptDir, catalog, crate, upstreamDir])
    await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(upstreamDir, "sources.json"),
    '{"packages":{},"files":{}}',
  );
  for (const file of ["catalog-lib.mjs", "third-party-notices.mjs"]) {
    await copyFile(
      path.join(import.meta.dirname, file),
      path.join(scriptDir, file),
    );
  }
  await writeFile(path.join(root, "package-lock.json"), '{"packages":{}}');
  await writeFile(path.join(catalog, "catalog.json"), '{"artifacts":[]}');
  await writeFile(
    path.join(catalog, "windows-prerequisites.json"),
    '{"visualCpp":{}}',
  );
  await writeFile(path.join(root, "Cargo.lock"), lock("1.0.0"));
  await writeFile(path.join(crate, "LICENSE"), "First license\n");
  await writeFile(path.join(crate, "NOTICE"), "Attribution\n");
  const generate = async () => {
    await run(
      process.execPath,
      [path.join(scriptDir, "third-party-notices.mjs")],
      {
        env: { ...process.env, CARGO_HOME: cargo },
        windowsHide: true,
      },
    );
    return readFile(output, "utf8");
  };
  const first = await generate();
  assert.match(first, /First license/);
  assert.match(first, /Attribution/);
  await rm(path.join(crate, "NOTICE"));
  await writeFile(path.join(crate, "LICENSE"), "");
  await writeFile(path.join(crate, "COPYING"), "Additional license\n");
  const partial = await generate();
  for (const text of ["First license", "Additional license", "Attribution"]) {
    assert.equal(partial.split(text).length, 2);
  }
  await rm(cargo, { recursive: true });
  assert.equal(await generate(), partial);
  assert.equal(await generate(), partial);
  await writeFile(path.join(root, "Cargo.lock"), lock("2.0.0"));
  const next = await generate();
  assert.match(next, /Cargo: example 2\.0\.0/);
  assert.doesNotMatch(
    next,
    /1\.0\.0|Attribution|Additional license|First license/,
  );
  await writeFile(path.join(catalog, "catalog.json"), "{");
  await assert.rejects(generate());
  assert.equal(await readFile(output, "utf8"), next);

  await writeFile(path.join(catalog, "catalog.json"), '{"artifacts":[]}');
  const text = "Upstream attribution\r\nSecond line\n";
  const digest = createHash("sha256").update(text).digest("hex");
  const url = "https://example.test/reviewed/LICENSE";
  const archive = "a".repeat(64);
  await writeFile(
    path.join(upstreamDir, "sources.json"),
    JSON.stringify({
      packages: {
        "example 2.0.0": {
          archive_sha256: archive,
          license: "MIT",
          notices: [url],
        },
      },
      files: { [url]: digest },
    }),
  );
  const pinned = lock("2.0.0") + `checksum = "${archive}"\n`;
  await writeFile(path.join(root, "Cargo.lock"), pinned);
  const file = path.join(upstreamDir, digest + ".txt");
  await writeFile(file, text);
  const reviewed = await generate();
  assert.ok(
    reviewed.includes(
      `Declared license (Cargo.toml): MIT\n\nUpstream file: ${url}\nSHA-256: ${digest}\nUpstream attribution\nSecond line\n`,
    ),
  );
  await writeFile(file, "corrupt");
  await assert.rejects(generate(), /Upstream notice checksum mismatch/);
  assert.equal(await readFile(output, "utf8"), reviewed);
  await writeFile(
    path.join(root, "Cargo.lock"),
    pinned.replace(archive, "b".repeat(64)),
  );
  await assert.rejects(generate(), /Reviewed archive checksum mismatch/);
  assert.equal(await readFile(output, "utf8"), reviewed);
  await writeFile(path.join(root, "Cargo.lock"), lock("2.0.1"));
  assert.doesNotMatch(
    await generate(),
    /Upstream attribution|Declared license/,
  );
});
