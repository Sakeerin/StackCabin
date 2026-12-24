import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { saveCatalog, verifyCatalog } from "../../scripts/catalog-lib.mjs";
import { verifyQaDesktopPack } from "../../scripts/qa-desktop-lib.mjs";
import { buildUnixQaPack } from "../scripts/unix-qa-pack.mjs";
import {
  catalogFiles,
  runtimeReceiptFile,
} from "../scripts/offline-runtime-pack.mjs";
import { digest, fixture, jsonBytes } from "./fixtures/native-release.mjs";

async function setup(t, target = "linux-x64", retained = true) {
  const f = await fixture(t);
  const [platform, arch] = target.split("-");
  const cache = path.join(f.root, "cache");
  const catalogDirectory = path.join(f.root, "base");
  const output = path.join(f.root, "QA ทดสอบ");
  await mkdir(cache);
  const builds = [],
    sources = [];
  for (const item of f.runtimes.filter(
    (a) => a.platform === platform && a.arch === arch,
  )) {
    const { id, component, version, sourceUrl, minimumOsVersion } = item;
    const { run, artifact } = f.manifest.producers.find((p) => p.id === id);
    const sourceSha256 = f.inventory[0].sha256;
    builds.push({ component, version, run, artifact });
    sources.push({ component, version, sourceUrl, sourceSha256 });
    const name = id + "-provenance.json";
    const bytes = jsonBytes({
      sourceUrl,
      sourceSha256,
      minimumOsVersion,
      verification: { component, version, result: "passed" },
    });
    await writeFile(path.join(f.directory, name), bytes);
    Object.assign(
      f.manifest.files.find((x) => x.name === name),
      { size: bytes.length, sha256: digest(bytes) },
    );
    if (!retained)
      await writeFile(
        path.join(f.directory, id + "-source.tar.gz"),
        f.files.get(f.inventory[0].file),
      );
  }
  const artifacts = [];
  for (const label of [
    "node-22.1",
    "node-24.1",
    "composer-2",
    "caddy-2",
    "cacert-1",
    "pnpm-10",
    "yarn-1",
  ]) {
    const [component, version] = label.split("-");
    const id = label + "-" + target;
    const sha256 = digest(id);
    artifacts.push({
      id,
      component,
      version,
      platform,
      arch,
      sha256,
      size: id.length,
      url: "https://example.test/" + id,
    });
    await writeFile(path.join(cache, sha256), id);
  }
  await saveCatalog(
    artifacts,
    generateKeyPairSync("ed25519").privateKey,
    true,
    catalogDirectory,
  );
  return {
    platform,
    arch,
    cache,
    catalogDirectory,
    output,
    folder: f.directory,
    builds,
    sources,
    offline: true,
    pin: retained ? await f.save() : undefined,
  };
}

for (const [target, retained] of [
  ["linux-x64", false],
  ["macos-x64", true],
  ["macos-arm64", true],
]) {
  test(
    target +
      " assembles all tools offline with a fresh QA key and unchanged base",
    async (t) => {
      const options = await setup(t, target, retained);
      const { catalogDirectory, platform, arch } = options;
      const snapshot = () =>
        Promise.all(
          catalogFiles.map((name) =>
            readFile(path.join(catalogDirectory, name)),
          ),
        );
      const original = await snapshot();
      const { output, receipt, receiptSha256 } = await buildUnixQaPack(options);
      assert.deepEqual(await snapshot(), original);
      assert.equal(receipt.artifactCount, 11);
      assert.equal(receipt.archiveCount, 11);
      assert.equal(receipt.developmentMode, true);
      assert.notDeepEqual(
        await readFile(path.join(output, "public-key.txt")),
        original[catalogFiles.indexOf("public-key.txt")],
      );
      assert.match(
        await readFile(path.join(output, "README.txt"), "utf8"),
        /internal Unix QA/,
      );
      assert.deepEqual(
        (await readdir(output)).sort(),
        [
          ...receipt.files.map((x) => x.file),
          "README.txt",
          runtimeReceiptFile,
        ].sort(),
      );
      await assert.rejects(verifyCatalog(output, true), /development key/);
      await assert.rejects(buildUnixQaPack(options), /already exists/);
      const marker = path.join(output, runtimeReceiptFile);
      assert.equal(receiptSha256, digest(await readFile(marker)));
      await assert.rejects(
        verifyQaDesktopPack(output, platform, arch, {
          receiptSha256: "0".repeat(64),
        }),
        /receipt checksum mismatch/,
      );
      await writeFile(
        marker,
        jsonBytes({ ...receipt, developmentMode: false }),
      );
      await assert.rejects(
        verifyQaDesktopPack(output, platform, arch),
        /completion receipt/,
      );
      await unlink(marker);
      await assert.rejects(
        verifyQaDesktopPack(output, platform, arch, { receiptSha256 }),
        /Missing runtime pack/,
      );
    },
  );
}

test("retained pack requires the independent pin, reviewed producers and source checks", async (t) => {
  const o = await setup(t);
  await assert.rejects(
    buildUnixQaPack({
      ...o,
      pin: { ...o.pin, manifestSha256: "0".repeat(64) },
    }),
    /Trusted manifest checksum mismatch/,
  );
  await assert.rejects(
    buildUnixQaPack({
      ...o,
      builds: o.builds.map((b) => ({ ...b, run: "23456" })),
    }),
    /differs from the reviewed selection/,
  );
  await assert.rejects(
    buildUnixQaPack({
      ...o,
      sources: o.sources.map((s) => ({ ...s, sourceSha256: "0".repeat(64) })),
    }),
    /provenance/,
  );
  await assert.rejects(
    buildUnixQaPack({ ...o, output: path.join(o.catalogDirectory, "test") }),
    /inside the base catalog/,
  );
  await assert.rejects(readdir(o.output), { code: "ENOENT" });
});

test("changed native bytes cannot use a cached substitute or leave a partial pack", async (t) => {
  const o = await setup(t);
  const id = "php-8.4.27-linux-x64";
  const archive = path.join(o.folder, id + ".tar.gz");
  const original = await readFile(archive);
  await writeFile(path.join(o.cache, digest(original)), original);
  const parent = path.dirname(o.output);
  const before = await readdir(parent);
  await assert.rejects(
    buildUnixQaPack({
      ...o,
      onProgress: async ({ artifactId }) => {
        if (artifactId === id)
          await writeFile(archive, Buffer.alloc(original.length));
      },
    }),
    /checksum mismatch/,
  );
  assert.deepEqual(await readdir(parent), before);
});

test("offline assembly with an incomplete common cache leaves no destination", async (t) => {
  const o = await setup(t);
  await unlink(path.join(o.cache, digest("node-24.1-linux-x64")));
  await assert.rejects(
    buildUnixQaPack(o),
    /Offline cache is missing runtime: node-24/,
  );
  await assert.rejects(readdir(o.output), { code: "ENOENT" });
});
