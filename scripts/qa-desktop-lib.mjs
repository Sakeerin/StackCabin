import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, lstat } from "node:fs/promises";
import path from "node:path";
import { sha256, verifyCatalog } from "./catalog-lib.mjs";
import {
  catalogFiles,
  verifyRuntimeReceipt,
} from "../.github/scripts/offline-runtime-pack.mjs";

export function qaArtifacts(catalog, platform, arch) {
  if (
    !["linux-x64", "macos-x64", "macos-arm64"].includes(`${platform}-${arch}`)
  )
    throw new Error("Unsupported desktop QA target");
  const artifacts = catalog.artifacts.filter(
    (a) => a.platform === platform && a.arch === arch,
  );
  for (const [component, branch] of [
    ["node", "22."],
    ["node", "24."],
    ["php", "8.4."],
    ["php", "8.5."],
    ...[
      "caddy",
      "composer",
      "pnpm",
      "yarn",
      "cacert",
      "mariadb",
      "postgres",
    ].map((c) => [c, ""]),
  ]) {
    if (
      !artifacts.some(
        (a) => a.component === component && a.version.startsWith(branch),
      )
    )
      throw new Error(
        `Incomplete desktop QA stack: ${component} ${branch} ${platform}/${arch}`,
      );
  }
  return artifacts;
}

export async function verifyQaDesktopPack(
  offline,
  platform,
  arch,
  { receiptSha256 } = {},
) {
  for (const file of catalogFiles) {
    const info = await lstat(path.join(offline, file));
    if (!info.isFile() || info.size > 4 * 1024 * 1024)
      throw new Error(`Invalid QA catalog file: ${file}`);
  }
  const catalog = await verifyCatalog(offline);
  const provenance = JSON.parse(
    await readFile(path.join(offline, "provenance.json"), "utf8"),
  );
  if (provenance.developmentKey !== true)
    throw new Error(
      "Desktop QA requires an explicitly marked development catalog",
    );
  const artifacts = qaArtifacts(catalog, platform, arch);
  const files = [];
  for (const file of catalogFiles) {
    const bytes = await readFile(path.join(offline, file));
    files.push({ file, bytes: bytes.length, sha256: sha256(bytes) });
  }
  const checked = new Set();
  for (const artifact of artifacts) {
    const file = path.join(offline, artifact.sha256);
    const info = await lstat(file);
    if (!info.isFile() || (artifact.size && info.size !== artifact.size))
      throw new Error(`QA archive size mismatch: ${artifact.id}`);
    if (checked.has(artifact.sha256)) continue;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest("hex") !== artifact.sha256)
      throw new Error(`QA archive checksum mismatch: ${artifact.id}`);
    checked.add(artifact.sha256);
    files.push({
      file: artifact.sha256,
      bytes: info.size,
      sha256: artifact.sha256,
    });
  }
  await verifyRuntimeReceipt(offline, {
    platform,
    arch,
    artifacts,
    files,
    developmentMode: true,
    receiptSha256,
  });
  return catalog;
}
