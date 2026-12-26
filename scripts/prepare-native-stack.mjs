// Changes only an ephemeral CI checkout; the shipping catalog remains unchanged.
import { readFile, copyFile, appendFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { root } from "./catalog-lib.mjs";
import { buildUnixQaPack } from "../.github/scripts/unix-qa-pack.mjs";
import { catalogFiles } from "../.github/scripts/offline-runtime-pack.mjs";

if (process.env.GITHUB_ACTIONS !== "true" || !process.env.GITHUB_ENV)
  throw new Error("This helper requires an ephemeral GitHub Actions checkout");
const platform = process.platform === "darwin" ? "macos" : "linux";
const arch = process.env.STACKCABIN_TEST_ARCH || process.arch;
const selections = JSON.parse(
  await readFile(path.join(root, ".github/native-test-builds.json"), "utf8"),
);
const builds = selections.targets[`${platform}-${arch}`];
if (!builds || builds.length !== 4)
  throw new Error("No complete reviewed native stack for this target");
const { sources } = JSON.parse(
  await readFile(
    path.join(root, "runtime-catalog/source-archives.json"),
    "utf8",
  ),
);
const folder = path.join(root, "artifacts/runtimes");
const offline = path.join(root, `artifacts/offline-${platform}-${arch}`);
const { receiptSha256 } = await buildUnixQaPack({
  folder,
  platform,
  arch,
  builds,
  sources,
  output: offline,
});
// Keep the trusted base catalog intact until the standalone probe completes.
// Rosetta jobs use the cross-target Rust harness below instead.
if (arch === process.arch) {
  execFileSync(
    "python",
    [
      "-B",
      path.join(root, "scripts/smoke_unix_pack.py"),
      offline,
      "--receipt-sha256",
      receiptSha256,
    ],
    { stdio: "inherit" },
  );
}
for (const file of catalogFiles)
  await copyFile(
    path.join(offline, file),
    path.join(root, "runtime-catalog", file),
  );
await appendFile(
  process.env.GITHUB_ENV,
  Object.entries({
    STACKCABIN_SMOKE_DIR: path.join(root, ".local/combined stack ทดสอบ"),
    STACKCABIN_OFFLINE_DIR: offline,
    STACKCABIN_SMOKE_COMPONENTS:
      "node,caddy,php,cacert,composer,pnpm,yarn,mariadb,postgres",
    STACKCABIN_SMOKE_BRANCHES: "22.,24.,8.4.,8.5.",
  })
    .map(([k, v]) => `${k}=${v}`)
    .join("\n") + "\n",
);
console.log(
  "Prepared full native stack for INTERNAL TESTING ONLY; no catalog is published.",
);
