import {
  readFile,
  readdir,
  mkdir,
  mkdtemp,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { root } from "./catalog-lib.mjs";

const resources = path.join(root, "resources");
const output = path.join(resources, "THIRD_PARTY_NOTICES.txt");
let previous = "";
try {
  previous = await readFile(output, "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

// Older inventories identify crates.io packages by exact name, version and URL.
const retainedCargo = new Map();
for (const section of previous.split(
  /\r?\n\r?\n(?=={10} [^\r\n]+ ={10}\r?\n)/,
)) {
  const match =
    /^========== Cargo: ([\w-]+) ([^\s]+) ==========\r?\n([^\r\n]+)\r?\n(--- [^\r\n]+ ---\r?\n[\s\S]*)$/.exec(
      section,
    );
  if (
    match &&
    match[3] === `https://crates.io/crates/${match[1]}/${match[2]}`
  ) {
    retainedCargo.set(match[3], match[4]);
  }
}

function completeCargoNotices(current, retained) {
  if (!retained) return current;
  if (!current.startsWith("--- ")) return retained;
  const separator =
    /\n(?=--- (?:licen[sc]e|copying|notice|copyright)(?:[.-][^\r\n]*)? ---\r?\n)/i;
  const header = (file) => file.slice(0, file.indexOf("\n")).trimEnd();
  const files = new Map(
    current.split(separator).map((file) => [header(file), file]),
  );
  for (const file of retained.split(separator)) {
    const key = header(file);
    const cached = files.get(key);
    if (!cached || !cached.slice(cached.indexOf("\n") + 1).trim())
      files.set(key, file);
  }
  return [...files.values()].join("\n");
}

const sections = [
  "StackCabin third-party notices\nGenerated from installed npm packages and the local Cargo registry.\n" +
    "Runtime archives retain their upstream license files. Runtime source URLs and license identifiers are listed below.\n" +
    "Public releases require a platform-specific license and corresponding-source audit; this inventory is not that certification.\n",
];
async function notices(folder) {
  let names;
  try {
    names = await readdir(folder);
  } catch {
    return "License files unavailable in this checkout.\n";
  }
  const files = names.filter((name) =>
    /^(licen[sc]e|copying|notice|copyright)([.-].*)?$/i.test(name),
  );
  const contents = [];
  for (const name of files) {
    try {
      contents.push(
        `--- ${name} ---\n${await readFile(path.join(folder, name), "utf8")}`,
      );
    } catch {
      /* A license directory is listed in the package archive. */
    }
  }
  return (
    contents.join("\n") ||
    "See the publisher's package archive for license text.\n"
  );
}

const lock = JSON.parse(
  await readFile(path.join(root, "package-lock.json"), "utf8"),
);
for (const [relative, pkg] of Object.entries(lock.packages)) {
  if (!relative || pkg.dev) continue;
  const folder = path.join(root, relative);
  const name = pkg.name || relative.split("node_modules/").at(-1);
  sections.push(
    `\n========== npm: ${name} ${pkg.version} (${pkg.license || "see package"}) ==========\n${await notices(folder)}`,
  );
}

const registry = path.join(
  process.env.CARGO_HOME || path.join(os.homedir(), ".cargo"),
  "registry",
  "src",
);
let registries = [];
try {
  registries = await readdir(registry);
} catch {
  /* Inventory can be generated before Cargo fetches packages. */
}
const cargo = await readFile(path.join(root, "Cargo.lock"), "utf8");
const noticeDir = path.join(resources, "cargo-notices");
const upstream = JSON.parse(
  await readFile(path.join(noticeDir, "sources.json"), "utf8"),
);
async function reviewedNotices(entry, checksum, name) {
  if (!checksum || checksum !== entry.archive_sha256)
    throw new Error(`Reviewed archive checksum mismatch for ${name}`);
  const lines = [`Declared license (Cargo.toml): ${entry.license}`];
  if (entry.reference) lines.push(`Source reference: ${entry.reference}`);
  if (entry.note) lines.push(entry.note);
  for (const url of entry.notices) {
    const digest = upstream.files[url];
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new Error(`Missing upstream notice digest for ${url}`);
    const bytes = await readFile(path.join(noticeDir, digest + ".txt"));
    if (createHash("sha256").update(bytes).digest("hex") !== digest)
      throw new Error(`Upstream notice checksum mismatch for ${url}`);
    lines.push(
      "",
      `Upstream file: ${url}`,
      `SHA-256: ${digest}`,
      bytes.toString("utf8").replaceAll("\r\n", "\n"),
    );
  }
  return lines.join("\n");
}

for (const block of cargo.split("[[package]]").slice(1)) {
  if (!/^source = "registry\+/m.test(block)) continue;
  const name = block.match(/^name = "([^"]+)"/m)?.[1];
  const version = block.match(/^version = "([^"]+)"/m)?.[1];
  const url = `https://crates.io/crates/${name}/${version}`;
  const cratesIo =
    /^source = "registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index"\r?$/m.test(
      block,
    );
  const reviewed = cratesIo && upstream.packages[`${name} ${version}`];
  const heading = `\n========== Cargo: ${name} ${version} ==========\n${url}\n`;
  if (reviewed) {
    const checksum = block.match(/^checksum = "([a-f0-9]{64})"\r?$/m)?.[1];
    sections.push(heading + (await reviewedNotices(reviewed, checksum, name)));
    continue;
  }
  let text =
    "Not cached on this platform; inspect this crate's source archive for other target platforms.\n";
  for (const source of registries) {
    const folder = path.join(registry, source, `${name}-${version}`);
    try {
      await readdir(folder);
      text = await notices(folder);
      break;
    } catch {
      /* Try the next Cargo registry. */
    }
  }
  sections.push(
    heading + completeCargoNotices(text, cratesIo && retainedCargo.get(url)),
  );
}
const catalog = JSON.parse(
  await readFile(path.join(root, "runtime-catalog", "catalog.json"), "utf8"),
);
sections.push(
  "\n========== Managed runtime source and license inventory ==========\n",
);
for (const artifact of catalog.artifacts) {
  sections.push(
    `${artifact.id}\nLicense: ${artifact.license}\nSource: ${artifact.sourceUrl}\nPackage: ${artifact.url}\nSHA-256: ${artifact.sha256}\n`,
  );
}
const prerequisites = JSON.parse(
  await readFile(
    path.join(root, "runtime-catalog", "windows-prerequisites.json"),
    "utf8",
  ),
);
sections.push(
  `\n========== Microsoft Visual C++ x64 prerequisite ==========\nVersion: ${prerequisites.visualCpp.version}\nPublisher: ${prerequisites.visualCpp.publisher}\nPackage: ${prerequisites.visualCpp.url}\nSHA-256: ${prerequisites.visualCpp.sha256}\nDocumentation and redistribution terms: ${prerequisites.visualCpp.documentation}\nMicrosoft's license terms apply to this redistributable; StackCabin's MIT license does not replace them.\n`,
);
const inventory = sections.join("\n");
if (inventory.replaceAll("\r\n", "\n") !== previous.replaceAll("\r\n", "\n")) {
  await mkdir(resources, { recursive: true });
  const staging = await mkdtemp(path.join(resources, ".notices-"));
  try {
    const candidate = path.join(staging, "inventory.txt");
    await writeFile(candidate, inventory);
    await rename(candidate, output);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
console.log("Generated resources/THIRD_PARTY_NOTICES.txt");
