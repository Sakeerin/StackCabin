// Both paths consume the four reviewed local builds. Only the CI entry point
// copies a completed development catalog into a disposable compiler checkout.
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, realpath, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  root,
  saveCatalog,
  verifyCatalog,
} from "../../scripts/catalog-lib.mjs";
import { verifyNativeStack } from "../../scripts/native-stack-lib.mjs";
import {
  qaArtifacts,
  verifyQaDesktopPack,
} from "../../scripts/qa-desktop-lib.mjs";
import {
  buildOfflinePack,
  catalogFiles,
  inside,
} from "./offline-runtime-pack.mjs";
import { validateArtifact } from "./prepare-catalog-proposal.mjs";
import { verifyCandidate } from "./verify-native-release.mjs";

export async function buildUnixQaPack({
  folder,
  platform,
  arch,
  builds,
  sources,
  pin,
  output,
  cache = path.join(root, ".local/publisher-cache"),
  offline = false,
  catalogDirectory = path.join(root, "runtime-catalog"),
  onProgress,
}) {
  if (
    !["linux-x64", "macos-x64", "macos-arm64"].includes(
      `${platform}-${arch}`,
    ) ||
    !Array.isArray(builds) ||
    builds.length !== 4
  )
    throw new Error(
      "Expected four reviewed native builds for a supported Unix target",
    );
  const baseDirectory = await realpath(catalogDirectory);
  const parent = await realpath(path.dirname(path.resolve(output)));
  if (inside(baseDirectory, parent))
    throw new Error("QA pack output cannot be inside the base catalog");

  const candidate = pin ? await verifyCandidate(folder, pin) : null;
  const native = await verifyNativeStack(
    folder,
    platform,
    arch,
    builds,
    sources,
    {
      contentAddressedSources: !!candidate,
    },
  );
  const base = await verifyCatalog(baseDirectory);
  const merged = new Map(base.artifacts.map((item) => [item.id, item]));
  for (const [index, original] of native.entries()) {
    let item = original;
    if (candidate) {
      const producer = candidate.report.producers.find(
        (p) => p.id === original.id,
      );
      const retained = candidate.runtimes.find((a) => a.id === original.id);
      if (
        !retained ||
        !producer ||
        producer.run !== builds[index].run ||
        producer.artifact !== builds[index].artifact ||
        !isDeepStrictEqual({ ...original, url: retained.url }, retained)
      )
        throw new Error(
          `Retained build differs from the reviewed selection: ${original.id}`,
        );
      item = retained;
    }
    validateArtifact(item, true);
    if (merged.has(item.id) && !isDeepStrictEqual(merged.get(item.id), item))
      throw new Error(`Immutable runtime collision: ${item.id}`);
    merged.set(item.id, item);
  }
  const artifacts = [...merged.values()];
  qaArtifacts({ artifacts }, platform, arch);

  // Never read a release key or persist a private key, even if one is set in
  // the environment. The public key travels with the matching internal pack.
  const staging = await mkdtemp(
    path.join(await realpath(tmpdir()), "stackcabin-qa-"),
  );
  try {
    await saveCatalog(
      artifacts,
      generateKeyPairSync("ed25519").privateKey,
      true,
      staging,
    );
    const result = await buildOfflinePack({
      catalogDirectory: staging,
      platform,
      arch,
      cache,
      offline,
      output,
      development: true,
      qaNativeDirectory: folder,
      onProgress,
    });
    await verifyQaDesktopPack(result.output, platform, arch, {
      receiptSha256: result.receiptSha256,
    });
    return result;
  } finally {
    for (const name of catalogFiles) {
      await unlink(path.join(staging, name)).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    await rmdir(staging);
  }
}

async function main() {
  const string = { type: "string" };
  const { values } = parseArgs({
    options: {
      candidate: string,
      tag: string,
      "manifest-sha256": string,
      target: string,
      verify: string,
      "receipt-sha256": string,
      output: string,
      cache: string,
      offline: { type: "boolean" },
    },
  });
  if (values.verify !== undefined || values["receipt-sha256"] !== undefined) {
    if (
      !values.verify ||
      !["linux-x64", "macos-x64", "macos-arm64"].includes(values.target) ||
      !/^[a-f0-9]{64}$/.test(values["receipt-sha256"] ?? "") ||
      Object.keys(values).length !== 3
    )
      throw new Error(
        "Verification requires only --verify, --target and --receipt-sha256",
      );
    const [platform, arch] = values.target.split("-");
    await verifyQaDesktopPack(values.verify, platform, arch, {
      receiptSha256: values["receipt-sha256"],
    });
    console.log(
      `Verified QA receipt, catalog and archives for ${values.target}`,
    );
    return;
  }
  if (
    !values.candidate ||
    !values.tag ||
    !values["manifest-sha256"] ||
    !values.target ||
    !values.output
  )
    throw new Error(
      "Pass --candidate, --tag, --manifest-sha256, --target and --output",
    );
  const { targets } = JSON.parse(
    await readFile(path.join(root, ".github/native-test-builds.json"), "utf8"),
  );
  const { sources } = JSON.parse(
    await readFile(
      path.join(root, "runtime-catalog/source-archives.json"),
      "utf8",
    ),
  );
  const [platform, arch] = values.target.split("-");
  const { output, receipt, receiptSha256 } = await buildUnixQaPack({
    folder: values.candidate,
    platform,
    arch,
    builds: targets[values.target],
    sources,
    pin: {
      repository: "Sakeerin/StackCabin",
      tag: values.tag,
      manifestSha256: values["manifest-sha256"],
    },
    output: values.output,
    cache: values.cache,
    offline: values.offline,
    onProgress: ({ artifactId }) => {
      if (artifactId) console.log("Preparing", artifactId);
    },
  });
  console.log(
    `Verified ${receipt.artifactCount} runtimes for internal QA only: ${output}`,
  );
  console.log(`Keep this receipt SHA-256 separately: ${receiptSha256}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error.message, error.cause?.message ?? "");
    process.exitCode = 1;
  });
