import { browser, $, $$ } from "@wdio/globals";
import assert from "node:assert/strict";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  copyFile,
  readFile,
  writeFile,
  unlink,
  mkdtemp,
  rmdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { invoke, invokeLong } from "./ipc.mjs";
describe("StackCabin native desktop", () => {
  before(async () => {
    const handles = await browser.getWindowHandles();
    assert.equal(handles.length, 1);
    await browser.switchToWindow(handles[0]);
  });
  it("connects the UI to the real native store and signed catalog", async () => {
    await $("h1").waitForDisplayed();
    const state = await invoke("snapshot");
    assert.equal(state.catalogError, null);
    assert.equal(state.qaMode, process.env.STACKCABIN_E2E_QA === "1");
    assert.ok(state.runtimes.length > 0);
    await browser.waitUntil(
      async () => !(await $("body").getText()).includes("Browser preview"),
    );
  });
  it("checks an incomplete offline folder through desktop IPC without installing", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "stackcabin ชุดทดสอบ "));
    const { runtimes } = await invoke("snapshot");
    const { id, sha256 } = runtimes[0].artifact;
    const file = path.join(folder, sha256);
    await writeFile(file, "broken");
    try {
      await $("nav button:nth-child(3)").click();
      await browser.execute((value) => {
        sessionStorage.setItem("stackcabin:e2e:next-folder", value);
      }, folder);
      await $("button=Install from offline pack").click();
      await browser.waitUntil(async () =>
        (await $(".offline-summary").getText()).includes(
          `0/${runtimes.length}`,
        ),
      );
      const card = `article[data-runtime-id="${id}"]`;
      assert.equal(
        await $(card + " .offline-status").getText(),
        "Size or checksum mismatch",
      );
      assert.equal(await $(card + " button.full").isEnabled(), false);
      assert.ok((await $("body").getText()).includes("File missing"));
      assert.deepEqual((await invoke("snapshot")).runtimes, runtimes);
      await $("button=Use downloads").click();
      await $("nav button:first-child").click();
    } finally {
      await unlink(file);
      await rmdir(folder);
    }
  });
  it("reviews a different Node.js version in the new project wizard before granting trust", async () => {
    await $("button=New project").click();
    await $("dialog").waitForDisplayed();
    assert.equal((await $$(".preset-choice")).length, 9);
    assert.equal(await $("dialog input[type=checkbox]").isSelected(), false);
    await browser.waitUntil(async () =>
      (await $("dialog .setup-review").getText()).includes("npm install"),
    );
    const { runtimes } = await invoke("snapshot");
    const node22 = runtimes.find(
      ({ artifact }) =>
        artifact.component === "node" && artifact.version.startsWith("22."),
    ).artifact.version;
    const trust = await $("dialog input[type=checkbox]");
    await trust.scrollIntoView();
    await trust.click();
    assert.equal(await trust.isSelected(), true);
    await browser.execute((version) => {
      const select = document.querySelector("dialog select");
      select.value = version;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }, node22);
    await browser.waitUntil(async () =>
      (await $("dialog .setup-review").getText()).includes("node " + node22),
    );
    await $("dialog .setup-review").scrollIntoView();
    await browser.saveScreenshot(
      path.resolve("artifacts/project-wizard-review.png"),
    );
    assert.equal(await $("dialog input[type=checkbox]").isSelected(), false);
    await $("dialog").$("button=Cancel").scrollIntoView();
    await $("dialog").$("button=Cancel").click();
    await $("dialog").waitForDisplayed({ reverse: true });
  });
  it("persists a real project through IPC and presents its actual stopped state", async () => {
    const before = await invoke("snapshot");
    const plan = await invoke("project_plan", {
      preset: "laravel",
      spec: null,
      path: null,
    });
    assert.equal(plan.commands[0].tool, "composer");
    assert.equal(plan.processes.length, 2);
    assert.equal(
      (await invoke("snapshot")).projects.length,
      before.projects.length,
    );
    const created = await invoke("project_create", {
      parent: process.env.STACKCABIN_E2E_PROJECTS,
      name: "desktop-integration",
      preset: "node",
      trusted: false,
      runtimes: [{ component: "node", version: "22" }],
    });
    assert.equal(created.trusted, false);
    const node22 = before.runtimes.find(
      ({ artifact }) =>
        artifact.component === "node" && artifact.version.startsWith("22."),
    ).artifact.version;
    assert.deepEqual(created.spec.runtimes, [
      { component: "node", version: node22 },
    ]);
    await $("nav button:nth-child(2)").click();
    await $(".project-title").waitForDisplayed();
    assert.equal(await $(".project-title").getText(), "desktop-integration");
    assert.equal(await $(".project-card .status-badge").getText(), "Stopped");
    const state = await invoke("snapshot");
    assert.ok(state.projects.some((p) => p.id === created.id));
    await $(".project-title").click();
    await $("button=Install dependencies").click();
    await $("dialog").waitForDisplayed();
    await browser.waitUntil(async () =>
      (await $("dialog .setup-review").getText()).includes("npm install"),
    );
    assert.equal(await $("dialog input[type=checkbox]").isSelected(), false);
    assert.equal(
      await $("dialog .modal-footer button.primary").isEnabled(),
      false,
    );
    assert.equal(
      (await invoke("snapshot")).projects.find((p) => p.id === created.id)
        .trusted,
      false,
    );
    await browser.saveScreenshot(
      path.resolve("artifacts/project-setup-review.png"),
    );
    await $("dialog").$("button=Cancel").click();
    await $("dialog").waitForDisplayed({ reverse: true });
    const afterReview = await invoke("snapshot");
    assert.deepEqual(
      afterReview.projects.find((p) => p.id === created.id),
      created,
    );
    assert.deepEqual(
      afterReview.runtimes.map((r) => r.installed),
      before.runtimes.map((r) => r.installed),
    );
  });
  it("saves multiline environment values to the native manifest without granting trust", async () => {
    const { projects } = await invoke("snapshot");
    const project = projects.find((p) => p.spec.name === "desktop-integration");
    await $(".detail-tabs").$("button=Configuration").click();
    const add = $(".env-add");
    await add.scrollIntoView();
    await add.click();
    const save = $(".config-footer button.primary");
    assert.equal(await save.isEnabled(), false);
    const value = "  สวัสดี=local\nsecond line  ";
    await browser.execute((message) => {
      for (const [selector, text] of [
        [".env-row input", "APP_MESSAGE"],
        [".env-row textarea", message],
      ]) {
        const field = document.querySelector(selector);
        const { set } = Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(field),
          "value",
        );
        set.call(field, text);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, value);
    await save.waitForEnabled();
    await save.scrollIntoView();
    await save.click();
    await $(".env-masked").waitForExist();
    const saved = (await invoke("snapshot")).projects.find(
      (p) => p.id === project.id,
    );
    assert.equal(saved.trusted, false);
    assert.deepEqual(saved.spec.environment, { APP_MESSAGE: value });
    const manifest = JSON.parse(
      await readFile(path.join(project.path, "stackcabin.json"), "utf8"),
    );
    assert.deepEqual(manifest.environment, saved.spec.environment);
    await $(".detail-tabs").scrollIntoView();
  });
  it("pauses the log display while native project events keep arriving", async () => {
    const { projects } = await invoke("snapshot");
    const { id } = projects.find((p) => p.spec.name === "desktop-integration");
    await $("button=Logs").click();
    await invoke("project_stop", { id });
    await browser.waitUntil(async () =>
      (await $(".log-lines").getText()).includes("Project stopped"),
    );
    const before = (await $$(".log-lines pre")).length;
    await $("button=Pause display").click();
    await invoke("project_stop", { id });
    await $(".log-summary [role=status]").waitForDisplayed();
    await browser.waitUntil(async () =>
      (await $(".log-summary").getText()).includes("New entries available"),
    );
    assert.equal((await $$(".log-lines pre")).length, before);
    await $("button=Resume display").click();
    await browser.waitUntil(
      async () => (await $$(".log-lines pre")).length === before + 1,
    );
  });
  it("switches theme and language and persists both in the native database", async () => {
    await $(".sidebar-bottom button").click();
    await $("button=Dark").click();
    await browser.waitUntil(
      async () => (await invoke("snapshot")).settings.theme === "dark",
    );
    // The embedded driver does not implement native <option> selection.
    // Dispatch the DOM change event; persistence still goes through the real native IPC.
    await browser.execute(() => {
      const select = document.querySelector("select");
      select.value = "th";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await browser.waitUntil(
      async () => (await invoke("snapshot")).settings.language === "th",
    );
    assert.equal(await $("h1").getText(), "ปรับพื้นที่ให้เป็นของคุณ");
    await invoke("settings_save", {
      settings: {
        language: "en",
        theme: "light",
        closeToTray: true,
        proxyPort: 8080,
      },
    });
    await browser.waitUntil(
      async () => (await $("h1").getText()) === "Make the cabin yours.",
    );
    await $('button[aria-label="StackCabin home"]').click();
    await browser.saveScreenshot(
      path.resolve("artifacts/stackcabin-desktop.png"),
    );
  });

  it("restores the selected SQLite snapshot after correcting a destination collision", async () => {
    const parent = process.env.STACKCABIN_E2E_PROJECTS;
    const source = await invoke("project_create", {
      parent,
      name: "restore-source",
      preset: "static",
      trusted: true,
    });
    const query = (id, sql) => invoke("database_query", { id, sql });
    const backup = () =>
      invoke("backup_create", { id: source.id, operationId: randomUUID() });
    const document = "รายงาน 01.txt";
    const sourceFile = path.join(source.path, document);
    await invoke("database_attach", { id: source.id, engine: "sqlite" });
    await query(source.id, "CREATE TABLE notes (body TEXT)");
    await query(source.id, "INSERT INTO notes VALUES ('first')");
    await writeFile(sourceFile, "first");
    const first = await backup();
    await query(source.id, "UPDATE notes SET body = 'second'");
    await writeFile(sourceFile, "second");
    await backup();

    const info = await invoke("backup_inspect", { archive: first.path });
    assert.equal(info.id, first.id);
    assert.equal(info.hasDatabase, true);
    await $("nav button:nth-child(5)").click();
    await browser.waitUntil(async () => (await $$("tbody tr")).length === 2);
    const rows = await $$("tbody tr");
    for (const row of rows) {
      if ((await row.$("small").getText()) === first.id.slice(0, 8)) {
        await row.$(".backup-actions button").click();
        break;
      }
    }
    await $("dialog").waitForDisplayed();
    assert.equal(
      await $('dialog input[aria-label="Backup ZIP file"]').getValue(),
      first.path,
    );
    // Only the OS folder picker is substituted. Both submissions use native IPC.
    await browser.execute((folder) => {
      sessionStorage.setItem("stackcabin:e2e:next-folder", folder);
    }, parent);
    await $('dialog button[title="Choose folder"]').click();
    const setFolderName = (value) =>
      browser.execute((value) => {
        const input = document.querySelector(
          "dialog input[required]:not([type=checkbox])",
        );
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set;
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }, value);
    const trust = $("dialog input[type=checkbox]");
    const submit = $("dialog .modal-footer button.primary");
    await setFolderName(source.spec.name);
    await trust.waitForEnabled();
    assert.equal(await trust.isSelected(), false);
    assert.equal(await submit.isEnabled(), false);
    await trust.click();
    await submit.scrollIntoView();
    await submit.waitForEnabled();
    await submit.click();
    const alert = $('dialog [role="alert"]');
    await alert.waitForDisplayed();
    assert.match(
      await alert.getText(),
      /existing projects are never overwritten/,
    );
    assert.equal(await readFile(sourceFile, "utf8"), "second");

    const copy = "restore สำเนา";
    await setFolderName(copy);
    await browser.waitUntil(async () => !(await trust.isSelected()));
    await trust.click();
    await submit.scrollIntoView();
    await submit.waitForEnabled();
    await submit.click();
    await $("dialog").waitForDisplayed({ reverse: true });
    const restored = (await invoke("snapshot")).projects.find(
      (project) => path.basename(project.path) === copy,
    );
    assert.ok(restored);
    assert.notEqual(restored.id, source.id);
    assert.equal(
      await readFile(path.join(restored.path, document), "utf8"),
      "first",
    );
    const notes = async (id) =>
      JSON.parse(await query(id, "SELECT body FROM notes")).rows;
    assert.deepEqual(await notes(restored.id), [["first"]]);
    assert.deepEqual(await notes(source.id), [["second"]]);
  });

  // WDIO reads the Mocha timeout before invoking the test body. Register the
  // longer deadlines only on cases that install or verify real archives.
  it("recovers and stops a partially failed project from the Projects list", async () => {
    const project = await invoke("project_create", {
      parent: process.env.STACKCABIN_E2E_PROJECTS,
      name: "two-process-project",
      preset: "node",
      trusted: true,
    });
    const status = async () =>
      (await invoke("snapshot")).statuses.find(
        (entry) => entry.projectId === project.id,
      );
    const button = (action) =>
      $(`button[aria-label="${action} two-process-project"]`);
    const marker = path.join(project.path, "exit-sidecar");
    async function failSidecar() {
      await writeFile(marker, "");
      await $(".project-card .status-badge.failed").waitForDisplayed();
      const run = await status();
      assert.equal(
        run.processes.find((p) => p.name === "sidecar").state,
        "failed",
      );
      assert.equal(
        run.processes.find((p) => p.name === "web").state,
        "running",
      );
      const response = await fetch(run.fallbackUrl, {
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 200);
      assert.match(await response.text(), /ready to build/);
      await unlink(marker);
      return run;
    }
    try {
      const { runtimes } = await invoke("snapshot");
      const nodeVersion = project.spec.runtimes.find(
        (r) => r.component === "node",
      ).version;
      const node = runtimes.find(
        ({ artifact }) =>
          artifact.component === "node" && artifact.version === nodeVersion,
      );
      const caddy = runtimes.find(
        ({ artifact }) => artifact.component === "caddy",
      );
      assert.ok(
        node && caddy,
        "The pinned Node.js and Caddy runtimes are required",
      );
      for (const runtime of [node, caddy]) {
        if (!runtime.installed)
          await invokeLong("runtime_install", {
            id: runtime.artifact.id,
            operationId: randomUUID(),
            offlineFolder: process.env.STACKCABIN_E2E_OFFLINE ?? null,
          });
      }
      await writeFile(
        path.join(project.path, "sidecar.mjs"),
        [
          'import "./server.mjs";',
          'import { existsSync } from "node:fs";',
          'setInterval(() => { if (existsSync("exit-sidecar")) process.exit(7); }, 100);',
        ].join("\n"),
      );
      const web = {
        ...project.spec.processes[0],
        tool: "node",
        args: ["server.mjs"],
      };
      const sidecar = {
        ...web,
        name: "sidecar",
        args: ["sidecar.mjs"],
        port: 5173,
      };
      await invoke("project_save", {
        id: project.id,
        spec: { ...project.spec, processes: [web, sidecar] },
        trusted: true,
      });
      await $("nav button:nth-child(2)").click();
      await button("Start").waitForClickable();
      await button("Start").click();
      await button("Stop").waitForClickable({ timeout: 90000 });
      const failed = await failSidecar();
      await button("Restart").click();
      await browser.waitUntil(
        async () => {
          const run = await status();
          return (
            run?.processes.length === 2 &&
            run.processes.every((p) => p.state === "running")
          );
        },
        { timeout: 90000 },
      );
      const recovered = await status();
      assert.notEqual(
        recovered.processes.find((p) => p.name === "web").pid,
        failed.processes.find((p) => p.name === "web").pid,
      );
      await $(".project-card .status-badge.running").waitForDisplayed();
      await failSidecar();
      await button("Stop").waitForClickable();
      await button("Stop").click();
      await button("Start").waitForClickable();
      assert.equal(await status(), undefined);
    } finally {
      await invoke("project_forget", { id: project.id });
    }
  }).timeout(300000);

  it("protects a stopped project's Node version and removes it after the last reference is gone", async () => {
    const project = await invoke("project_create", {
      parent: process.env.STACKCABIN_E2E_PROJECTS,
      name: "runtime-review",
      preset: "node",
      trusted: false,
    });
    const state = await invoke("snapshot");
    const node = state.runtimes.find(
      (r) =>
        r.artifact.component === "node" && r.requiredBy.includes(project.id),
    );
    assert.ok(node);
    assert.deepEqual(node.requiredBy, [project.id]);
    const id = node.artifact.id;
    if (!node.installed) {
      await invokeLong("runtime_install", {
        id,
        operationId: randomUUID(),
        offlineFolder: process.env.STACKCABIN_E2E_OFFLINE ?? null,
      });
    }
    await $("nav button:nth-child(3)").click();
    const card = `article[data-runtime-id="${id}"]`;
    await browser.waitUntil(async () => {
      const text = await $(card).getText();
      return text.includes("runtime-review") && text.includes("Remove");
    });
    assert.equal(await $(card + " button.full").isEnabled(), false);
    const rejection = await browser.tauri.execute(async (tauri, id) => {
      try {
        await tauri.core.invoke("runtime_remove", { id });
        return "";
      } catch (error) {
        return String(error);
      }
    }, id);
    assert.match(rejection, /referenced by a project/);
    await invoke("project_forget", { id: project.id });
    await $(card + " button.full").waitForEnabled();
    await $(".filter-bar button[aria-pressed]").click();
    await $(card + " button.full").click();
    await browser.waitUntil(
      async () =>
        !(await invoke("snapshot")).runtimes.find((r) => r.artifact.id === id)
          .installed,
    );
    await $(card).waitForExist({ reverse: true });
    assert.match(
      await readFile(path.join(project.path, "server.mjs"), "utf8"),
      /ready to build/,
    );
    await $("nav button:nth-child(1)").click();
  }).timeout(180000);

  it("exports downloaded archives and checks them again through desktop IPC", async () => {
    const { runtimes } = await invoke("snapshot");
    const caddy = runtimes.find((r) => r.artifact.component === "caddy");
    assert.ok(caddy);
    if (!caddy.installed) {
      await invokeLong("runtime_install", {
        id: caddy.artifact.id,
        operationId: randomUUID(),
        offlineFolder: process.env.STACKCABIN_E2E_OFFLINE ?? null,
      });
    }
    await $("nav button:nth-child(3)").click();
    const parent = process.env.STACKCABIN_E2E_PROJECTS;
    await browser.execute((value) => {
      sessionStorage.setItem("stackcabin:e2e:next-folder", value);
    }, parent);
    await $("button=Export cached runtimes").click();
    const output = $(".export-summary .offline-path");
    await output.waitForDisplayed({ timeout: 90000 });
    const folder = await output.getText();
    assert.equal(path.dirname(folder), path.resolve(parent));
    const checks = await invokeLong("runtime_inspect_offline", {
      offlineFolder: folder,
      operationId: randomUUID(),
    });
    assert.equal(checks[caddy.artifact.id], "verified");
    await $(".export-summary button").click();
    await $("nav button:first-child").click();
  }).timeout(180000);

  it("reviews and installs two verified offline tools in one desktop operation", async () => {
    const { runtimes, dataDirectory } = await invoke("snapshot");
    const tools = runtimes.filter(({ artifact }) =>
      ["pnpm", "yarn"].includes(artifact.component),
    );
    assert.equal(tools.length, 2);
    const folder = await mkdtemp(path.join(tmpdir(), "StackCabin ชุดติดตั้ง "));
    const copies = [];
    try {
      for (const { artifact, installed } of tools) {
        if (!installed) {
          await invokeLong("runtime_install", {
            id: artifact.id,
            operationId: randomUUID(),
            offlineFolder: process.env.STACKCABIN_E2E_OFFLINE ?? null,
          });
        }
        const file = path.join(folder, artifact.sha256);
        await copyFile(
          path.join(dataDirectory, "downloads", artifact.sha256),
          file,
        );
        copies.push(file);
        await invoke("runtime_remove", { id: artifact.id });
      }
      await $("nav button:nth-child(3)").click();
      await browser.execute((value) => {
        sessionStorage.setItem("stackcabin:e2e:next-folder", value);
      }, folder);
      await $("button=Install from offline pack").click();
      const choose = $(".offline-summary .button.primary");
      await choose.waitForClickable();
      await browser.waitUntil(async () =>
        (await choose.getText()).includes("(2)"),
      );
      await choose.click();
      await $("dialog.offline-install").waitForDisplayed();
      assert.equal(
        (await $$("dialog .offline-choices input:checked")).length,
        2,
      );
      await $("dialog.offline-install .button.primary").click();
      await browser.waitUntil(
        async () => {
          const state = await invoke("snapshot");
          return tools.every(({ artifact }) =>
            state.runtimes.some(
              (item) => item.artifact.id === artifact.id && item.installed,
            ),
          );
        },
        { timeout: 90000 },
      );
      await $("button=Use downloads").waitForClickable();
      await $("button=Use downloads").click();
      await $("nav button:first-child").click();
    } finally {
      for (const file of copies) await unlink(file);
      await rmdir(folder);
    }
  }).timeout(180000);

  it("deletes one reviewed cache file without uninstalling its runtime or clearing other files", async () => {
    const state = await invoke("snapshot");
    const pnpm = state.runtimes.find((r) => r.artifact.component === "pnpm");
    assert.ok(pnpm);
    for (const runtime of state.runtimes.filter((r) =>
      ["pnpm", "yarn"].includes(r.artifact.component),
    )) {
      if (!runtime.installed)
        await invokeLong("runtime_install", {
          id: runtime.artifact.id,
          operationId: randomUUID(),
          offlineFolder: process.env.STACKCABIN_E2E_OFFLINE ?? null,
        });
    }
    const digest = pnpm.artifact.sha256;
    const before = await invoke("runtime_cached_archives");
    assert.ok(before.some((entry) => entry.sha256 === digest));
    assert.ok(before.length > 1);
    await $("nav button:nth-child(3)").click();
    await $(".runtime-storage button").click();
    const dialog = $("dialog.runtime-cache");
    await dialog.waitForDisplayed();
    const submit = dialog.$("button.danger");
    assert.equal(await submit.isEnabled(), false);
    await dialog.$(`input[data-archive="${digest}"]`).click();
    await submit.click();
    await dialog.waitForDisplayed({ reverse: true });
    await browser.waitUntil(
      async () =>
        !(await invoke("runtime_cached_archives")).some(
          (entry) => entry.sha256 === digest,
        ),
    );
    assert.deepEqual(
      await invoke("runtime_cached_archives"),
      before.filter((entry) => entry.sha256 !== digest),
    );
    assert.ok(
      (await invoke("snapshot")).runtimes.some(
        (r) => r.artifact.id === pnpm.artifact.id && r.installed,
      ),
    );
    await $("nav button:first-child").click();
  }).timeout(180000);
});

if (process.env.STACKCABIN_E2E_QA === "1" && process.env.STACKCABIN_E2E_OFFLINE)
  await import("./qa.e2e.mjs");
