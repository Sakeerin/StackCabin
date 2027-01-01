import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  api,
  emptySnapshot,
  pickArchive,
  pickDirectory,
  subscribe,
} from "./lib/api";
import type {
  AppEvent,
  ProcessState,
  Project,
  ProjectPlan,
  RuntimeInfo,
} from "./lib/types";
import App from "./App";

vi.mock("./lib/api", async (original) => ({
  ...(await original<typeof import("./lib/api")>()),
  desktop: true,
  pickDirectory: vi.fn(),
  pickArchive: vi.fn(),
  api: {
    snapshot: vi.fn(),
    detect: vi.fn(),
    template: vi.fn(),
    create: vi.fn(),
    import: vi.fn(),
    inspectBackup: vi.fn(),
    restore: vi.fn(),
    plan: vi.fn(),
    saveProject: vi.fn(),
    prepare: vi.fn(),
    install: vi.fn(),
    installOfflineBatch: vi.fn(),
    cancel: vi.fn(),
    inspectOffline: vi.fn(),
    exportOffline: vi.fn(),
    cachedArchives: vi.fn(),
    clearCachedArchives: vi.fn(),
    remove: vi.fn(),
    logs: vi.fn().mockResolvedValue([]),
    queryDatabase: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    restart: vi.fn(),
  },
  subscribe: vi.fn().mockResolvedValue(() => {}),
}));
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

function databaseProject(id: string): Project {
  return {
    id,
    path: `D:/${id}`,
    trusted: true,
    createdAt: "2026-11-24",
    spec: {
      schemaVersion: 1,
      name: id,
      preset: "static",
      runtimes: [],
      processes: [],
      environment: {},
      database: { engine: "sqlite", name: "app.sqlite", username: "", port: 0 },
    },
  };
}

function catalogRuntime(component: string, version: string): RuntimeInfo {
  return {
    artifact: {
      id: component + "-" + version,
      component,
      version,
      platform: "windows",
      arch: "x64",
      url: "",
      sha256: "",
      archive: "zip",
      stripComponents: 0,
      executables: {},
      license: "",
      sourceUrl: "",
      size: 1,
    },
    installed: false,
    requiredBy: [],
    path: null,
    diskBytes: 0,
  };
}

it("reviews each cached archive once and deletes only explicit selections without uninstalling tools", async () => {
  const node = catalogRuntime("node", "24.1.0");
  const other = catalogRuntime("node", "22.1.0");
  const php = catalogRuntime("php", "8.4.1");
  node.installed = true;
  node.artifact.sha256 = other.artifact.sha256 = "a".repeat(64);
  php.artifact.sha256 = "b".repeat(64);
  const entries = [
    { sha256: node.artifact.sha256, bytes: 1024, modified: "100" },
    { sha256: php.artifact.sha256, bytes: 2048, modified: "200" },
  ];
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [node, other, php],
  });
  vi.mocked(api.cachedArchives)
    .mockResolvedValueOnce(entries)
    .mockResolvedValueOnce(entries);
  vi.mocked(api.clearCachedArchives).mockResolvedValueOnce(undefined);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  const review = screen.getByRole("button", { name: "Manage download cache" });
  fireEvent.click(review);
  const first = within(await screen.findByRole("dialog"));
  expect(first.getAllByRole("checkbox")).toHaveLength(2);
  expect(
    first.getByRole("button", { name: "Delete selected archives (0)" }),
  ).toBeDisabled();
  fireEvent.click(first.getByRole("button", { name: "Select all" }));
  fireEvent.click(first.getByRole("button", { name: "Cancel" }));
  expect(api.clearCachedArchives).not.toHaveBeenCalled();
  fireEvent.click(review);
  const second = within(await screen.findByRole("dialog"));
  fireEvent.click(
    second.getByRole("checkbox", { name: /Node.js 24.1.0 \/ Node.js 22.1.0/ }),
  );
  expect(
    second.getByText("Selected · 1/2 · 1.0 KB / 3.0 KB"),
  ).toBeInTheDocument();
  fireEvent.click(
    second.getByRole("button", { name: "Delete selected archives (1)" }),
  );
  expect(
    await screen.findByText("Cached archives deleted · 1"),
  ).toBeInTheDocument();
  expect(api.clearCachedArchives).toHaveBeenCalledExactlyOnceWith([entries[0]]);
  expect(api.remove).not.toHaveBeenCalled();
});

it("discards a stale cache review and loads remaining downloads on retry", async () => {
  const node = catalogRuntime("node", "24.1.0");
  node.artifact.sha256 = "c".repeat(64);
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [node],
  });
  vi.mocked(api.cachedArchives)
    .mockResolvedValueOnce([
      { sha256: node.artifact.sha256, bytes: 8, modified: "10" },
    ])
    .mockResolvedValueOnce([]);
  vi.mocked(api.clearCachedArchives).mockRejectedValueOnce(
    new Error("Cache changed"),
  );
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  const review = screen.getByRole("button", { name: "Manage download cache" });
  fireEvent.click(review);
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(
    dialog.getByRole("button", { name: "Delete selected archives (1)" }),
  );
  expect(await screen.findByText("Cache changed")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(review);
  const empty = within(await screen.findByRole("dialog"));
  expect(
    empty.getByText("No cached runtime archives for this platform."),
  ).toBeInTheDocument();
  expect(empty.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(api.clearCachedArchives).toHaveBeenCalledTimes(1);
});

it("exports a partial cache without changing the selected offline install folder", async () => {
  const node = catalogRuntime("node", "24.1.0");
  const php = catalogRuntime("php", "8.4.1");
  const parent = "D:/ชุด ทดสอบ";
  const folder = parent + "/StackCabin-windows-x64-example";
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [node, php],
  });
  vi.mocked(pickDirectory)
    .mockResolvedValueOnce("D:/source")
    .mockResolvedValueOnce(parent);
  vi.mocked(api.inspectOffline).mockResolvedValueOnce({
    [node.artifact.id]: "verified",
  });
  vi.mocked(api.exportOffline).mockResolvedValueOnce({
    folder,
    checks: { [node.artifact.id]: "verified", [php.artifact.id]: "damaged" },
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Install from offline pack" }),
  );
  await screen.findByText("Offline packages verified · 1/2");
  const button = screen.getByRole("button", { name: "Export cached runtimes" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(
    await screen.findByText("Runtimes exported · 1/2"),
  ).toBeInTheDocument();
  expect(api.exportOffline).toHaveBeenCalledExactlyOnceWith(
    parent,
    expect.any(String),
  );
  expect(screen.getByText(folder)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Show file status"));
  expect(screen.getByText("Size or checksum mismatch")).toBeVisible();
  expect(screen.getByText("D:/source")).toBeInTheDocument();
  expect(api.install).not.toHaveBeenCalled();
  expect(api.inspectOffline).toHaveBeenCalledTimes(1);
});

it("handles a cancelled export picker and an empty cache", async () => {
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [catalogRuntime("node", "24.1.0")],
  });
  vi.mocked(pickDirectory)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce("D:/output");
  vi.mocked(api.exportOffline).mockResolvedValueOnce({
    folder: null,
    checks: { "node-24.1.0": "missing" },
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  const button = screen.getByRole("button", { name: "Export cached runtimes" });
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeEnabled());
  expect(api.exportOffline).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(
    await screen.findByText("No verified downloads to export"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(
    screen.queryByText("No verified downloads to export"),
  ).not.toBeInTheDocument();
});

it("restricts installs to checked offline files, clears stale results on failure and lets users switch back", async () => {
  const node = catalogRuntime("node", "24.1.0");
  const php = catalogRuntime("php", "8.4.1");
  const folder = "D:/ชุดออฟไลน์ ทดสอบ";
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [node, php],
  });
  vi.mocked(pickDirectory).mockResolvedValueOnce(folder);
  vi.mocked(api.inspectOffline)
    .mockResolvedValueOnce({
      [node.artifact.id]: "verified",
      [php.artifact.id]: "damaged",
    })
    .mockRejectedValueOnce(new Error("Offline check cancelled"));
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Install from offline pack" }),
  );
  expect(
    await screen.findByText("Offline packages verified · 1/2"),
  ).toBeInTheDocument();
  expect(api.inspectOffline).toHaveBeenCalledWith(folder, expect.any(String));
  expect(api.install).not.toHaveBeenCalled();
  const install = (v: string) =>
    within(screen.getByText(v).closest("article")!).getByRole("button", {
      name: "Install",
    });
  expect(install("8.4.1")).toBeDisabled();
  expect(screen.getByText("Size or checksum mismatch")).toBeInTheDocument();
  await waitFor(() => expect(install("24.1.0")).toBeEnabled());
  fireEvent.click(install("24.1.0"));
  expect(api.install).toHaveBeenCalledExactlyOnceWith(
    node.artifact.id,
    expect.any(String),
    folder,
  );
  const recheck = screen.getByRole("button", { name: "Check again" });
  await waitFor(() => expect(recheck).toBeEnabled());
  fireEvent.click(recheck);
  expect(
    await screen.findByText("Offline check cancelled"),
  ).toBeInTheDocument();
  expect(install("24.1.0")).toBeDisabled();
  expect(install("8.4.1")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Use downloads" }));
  fireEvent.click(install("8.4.1"));
  await waitFor(() =>
    expect(api.install).toHaveBeenLastCalledWith(
      php.artifact.id,
      expect.any(String),
      null,
    ),
  );
});

it("only offers verified uninstalled runtimes and submits exactly the reviewed selection", async () => {
  const node = catalogRuntime("node", "24.1.0");
  const php = catalogRuntime("php", "8.5.1");
  const caddy = { ...catalogRuntime("caddy", "2.1.0"), installed: true };
  const yarn = catalogRuntime("yarn", "1.2.3");
  const folder = "D:/ทดสอบ offline";
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [node, php, caddy, yarn],
  });
  vi.mocked(pickDirectory).mockResolvedValueOnce(folder);
  vi.mocked(api.inspectOffline).mockResolvedValueOnce({
    [node.artifact.id]: "verified",
    [php.artifact.id]: "verified",
    [caddy.artifact.id]: "verified",
    [yarn.artifact.id]: "damaged",
  });
  vi.mocked(api.installOfflineBatch).mockResolvedValueOnce(undefined);
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Install from offline pack" }),
  );
  const choose = await screen.findByRole("button", {
    name: "Choose runtimes (2)",
  });
  await waitFor(() => expect(choose).toBeEnabled());
  fireEvent.click(choose);
  const review = within(screen.getByRole("dialog"));
  expect(review.getAllByRole("checkbox")).toHaveLength(2);
  expect(review.getByText(folder)).toBeVisible();
  fireEvent.click(review.getByRole("button", { name: "Clear selection" }));
  expect(
    review.getByRole("button", { name: "Install selected (0)" }),
  ).toBeDisabled();
  fireEvent.click(review.getByRole("button", { name: "Select all" }));
  fireEvent.click(review.getByRole("checkbox", { name: "PHP 8.5.1" }));
  expect(api.installOfflineBatch).not.toHaveBeenCalled();
  fireEvent.click(review.getByRole("button", { name: "Install selected (1)" }));
  expect(await screen.findByText("Offline runtimes ready · 1")).toBeVisible();
  expect(api.installOfflineBatch).toHaveBeenCalledExactlyOnceWith(
    folder,
    [node.artifact.id],
    expect.any(String),
  );
  expect(api.install).not.toHaveBeenCalled();
});

it("cancels the whole offline batch and requires a recheck without switching to downloads", async () => {
  const node = catalogRuntime("node", "22.1.0");
  const php = catalogRuntime("php", "8.4.1");
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [node, php],
  });
  vi.mocked(pickDirectory).mockResolvedValueOnce("D:/offline");
  vi.mocked(api.inspectOffline).mockResolvedValueOnce({
    [node.artifact.id]: "verified",
    [php.artifact.id]: "verified",
  });
  let reject!: (reason: Error) => void;
  vi.mocked(api.installOfflineBatch).mockImplementationOnce(
    () =>
      new Promise<void>((_, fail) => {
        reject = fail;
      }),
  );
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Install from offline pack" }),
  );
  const choose = await screen.findByRole("button", {
    name: "Choose runtimes (2)",
  });
  await waitFor(() => expect(choose).toBeEnabled());
  fireEvent.click(choose);
  fireEvent.click(screen.getByRole("button", { name: "Install selected (2)" }));
  const [, ids, operationId] = vi.mocked(api.installOfflineBatch).mock.calls[0];
  expect(ids).toEqual([node.artifact.id, php.artifact.id]);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(api.cancel).toHaveBeenCalledWith(operationId);
  reject(new Error("Installation cancelled"));
  await screen.findByText("Installation cancelled");
  expect(screen.queryByRole("button", { name: /Choose runtimes/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled();
  for (const button of screen.getAllByRole("button", { name: "Install" }))
    expect(button).toBeDisabled();
  expect(api.install).not.toHaveBeenCalled();
});

it("carries the selected folder into project review and blocks partial setup until rechecked", async () => {
  const project = databaseProject("offline-shop");
  const runtimes = [
    catalogRuntime("node", "24.1.0"),
    catalogRuntime("caddy", "2.1.0"),
  ];
  const [node, caddy] = runtimes.map((r) => r.artifact.id);
  const folder = "D:/offline";
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    projects: [project],
    runtimes,
  });
  vi.mocked(api.plan).mockResolvedValue({
    commands: [],
    processes: [],
    requirements: runtimes.map(({ artifact: a }) => ({
      component: a.component,
      version: a.version,
      artifactId: a.id,
      installed: false,
      downloadBytes: 1,
    })),
  });
  vi.mocked(pickDirectory).mockResolvedValueOnce(folder);
  vi.mocked(api.inspectOffline)
    .mockResolvedValueOnce({ [node]: "verified", [caddy]: "missing" })
    .mockResolvedValueOnce({ [node]: "verified", [caddy]: "verified" });
  render(<App />);
  const click = async (name: string) => {
    const button = await screen.findByRole("button", { name });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
  };
  const review = async () => {
    await click("StackCabin home");
    fireEvent.click(
      await screen.findByText("offline-shop", { selector: ".project-title" }),
    );
    await click("Set up runtimes");
    return within(await screen.findByRole("dialog"));
  };
  await click("Runtimes");
  await click("Install from offline pack");
  await screen.findByText("Offline packages verified · 1/2");
  const blocked = await review();
  expect(await blocked.findByText("File missing")).toBeInTheDocument();
  expect(blocked.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(api.install).not.toHaveBeenCalled();
  expect(api.installOfflineBatch).not.toHaveBeenCalled();
  await click("Cancel");
  await click("Runtimes");
  await click("Check again");
  await screen.findByText("Offline packages verified · 2/2");
  const ready = await review();
  expect(await ready.findByText(folder)).toBeInTheDocument();
  await click("Continue");
  await waitFor(() =>
    expect(api.installOfflineBatch).toHaveBeenCalledExactlyOnceWith(
      folder,
      [node, caddy],
      expect.any(String),
    ),
  );
  expect(api.install).not.toHaveBeenCalled();
});

it("shows which projects need a runtime and removes only an unused installed version", async () => {
  const project = databaseProject("ร้านค้า");
  const pinned = {
    ...catalogRuntime("node", "24.1.0"),
    installed: true,
    requiredBy: [project.id],
    diskBytes: 4096,
  };
  const unused = {
    ...catalogRuntime("node", "22.1.0"),
    installed: true,
    diskBytes: 2048,
  };
  const missing = {
    ...catalogRuntime("caddy", "2.0.0"),
    requiredBy: [project.id],
  };
  const state = {
    ...emptySnapshot,
    projects: [project],
    runtimes: [pinned, unused, missing],
  };
  vi.mocked(api.snapshot).mockResolvedValue(state);
  vi.mocked(api.remove).mockImplementationOnce(async () => {
    vi.mocked(api.snapshot).mockResolvedValue({
      ...state,
      runtimes: [pinned, missing],
    });
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
  const card = (version: string) =>
    within(screen.getByText(version).closest("article")!);
  const remove = card("24.1.0").getByRole("button", { name: "Remove" });
  expect(remove).toBeDisabled();
  fireEvent.click(remove);
  expect(api.remove).not.toHaveBeenCalled();
  expect(card("2.0.0").getByRole("button", { name: "Install" })).toBeEnabled();
  fireEvent.click(card("24.1.0").getByRole("button", { name: "ร้านค้า" }));
  expect(
    await screen.findByRole("heading", { name: "ร้านค้า" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Runtimes" }));
  fireEvent.click(screen.getByRole("button", { name: "Unused · 2.0 KB" }));
  expect(screen.queryByText("24.1.0")).not.toBeInTheDocument();
  expect(screen.queryByText("2.0.0")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(
    await screen.findByText("No unused installations"),
  ).toBeInTheDocument();
  expect(api.remove).toHaveBeenCalledExactlyOnceWith(unused.artifact.id);
});

it.each(["service", "project"])(
  "blocks removal while a %s is active but allows installation",
  async (kind) => {
    const state = {
      ...emptySnapshot,
      runtimes: [
        {
          ...catalogRuntime("node", "22.1.0"),
          installed: true,
          diskBytes: 512,
        },
        catalogRuntime("node", "24.1.0"),
      ],
      services:
        kind === "service"
          ? [
              {
                id: "postgres",
                name: "PostgreSQL",
                state: "running" as const,
                installed: true,
                detail: "",
                port: 5433,
              },
            ]
          : [],
      statuses:
        kind === "project"
          ? [
              {
                projectId: "site",
                url: null,
                fallbackUrl: null,
                processes: (["failed", "starting"] as const).map((state) => ({
                  name: state,
                  state,
                  pid: null,
                  url: null,
                  port: null,
                  error: null,
                })),
              },
            ]
          : [],
    };
    vi.mocked(api.snapshot).mockResolvedValue(state);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Runtimes" }));
    expect(
      await screen.findByText(/Stop all projects and services/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Install" })).toBeEnabled();
  },
);

it("restores the selected backup to a new folder and clears the source on a fresh restore", async () => {
  const first = {
    id: "old-shop",
    projectName: "ร้านค้า",
    createdAt: "2026-12-01T10:00:00Z",
    bytes: 1200,
    path: "D:/สำรอง/old-shop.zip",
    hasDatabase: false,
  };
  const second = {
    ...first,
    id: "new-shop",
    path: "D:/สำรอง/new-shop.zip",
    createdAt: "2026-12-02T10:00:00Z",
    hasDatabase: true,
  };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    backups: [first, second],
  });
  vi.mocked(api.restore)
    .mockRejectedValueOnce("Destination already exists")
    .mockResolvedValueOnce(databaseProject("copy"));
  vi.mocked(pickDirectory).mockResolvedValueOnce("D:/งาน");
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Backups" }));
  const row = within(await screen.findByRole("row", { name: /new-shop/ }));
  fireEvent.click(row.getByRole("button", { name: "Restore backup" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("textbox", { name: "Backup ZIP file" })).toHaveValue(
    second.path,
  );
  expect(dialog.getByRole("button", { name: "Restore backup" })).toBeDisabled();
  expect(pickArchive).not.toHaveBeenCalled();
  fireEvent.change(dialog.getByPlaceholderText("my-next-idea"), {
    target: { value: "กู้คืน" },
  });
  fireEvent.click(dialog.getByTitle("Choose folder"));
  const submit = dialog.getByRole("button", { name: "Restore backup" });
  const trust = dialog.getByRole("checkbox");
  await waitFor(() => expect(trust).toBeEnabled());
  expect(trust).toBeRequired();
  expect(trust).not.toBeChecked();
  expect(submit).toBeDisabled();
  fireEvent.click(trust);
  fireEvent.click(submit);
  expect(await dialog.findByRole("alert")).toHaveTextContent(
    "Destination already exists",
  );
  expect(api.restore).toHaveBeenCalledExactlyOnceWith(
    second.path,
    "D:/งาน/กู้คืน",
    true,
  );
  fireEvent.change(dialog.getByPlaceholderText("my-next-idea"), {
    target: { value: "สำเนาใหม่" },
  });
  expect(dialog.queryByRole("alert")).toBeNull();
  expect(trust).not.toBeChecked();
  fireEvent.click(trust);
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  await waitFor(() =>
    expect(api.restore).toHaveBeenLastCalledWith(
      second.path,
      "D:/งาน/สำเนาใหม่",
      true,
    ),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Backups" }));
  fireEvent.click(screen.getByRole("button", { name: "Restore from ZIP" }));
  const external = within(screen.getByRole("dialog"));
  expect(
    external.getByRole("textbox", { name: "Backup ZIP file" }),
  ).toHaveValue("");
  vi.mocked(pickArchive).mockResolvedValueOnce("D:/export.zip");
  vi.mocked(api.inspectBackup).mockResolvedValueOnce({
    ...first,
    path: "D:/export.zip",
  });
  fireEvent.click(
    external.getByRole("button", { name: "Choose a backup ZIP" }),
  );
  await waitFor(() =>
    expect(
      external.getByRole("textbox", { name: "Backup ZIP file" }),
    ).toHaveValue("D:/export.zip"),
  );
  expect(api.inspectBackup).toHaveBeenCalledWith("D:/export.zip");
  expect(external.getByRole("checkbox")).not.toBeRequired();
});

it("inspects external backups, resets trust on replacement and keeps file-only restore optional", async () => {
  vi.mocked(api.snapshot).mockResolvedValue(emptySnapshot);
  const backup = {
    id: "archive",
    projectName: "Archive",
    createdAt: "2026-12-16T10:00:00Z",
    bytes: 42,
    path: "D:/database.zip",
    hasDatabase: true,
  };
  vi.mocked(pickDirectory).mockResolvedValueOnce("D:/projects");
  vi.mocked(pickArchive)
    .mockResolvedValueOnce(backup.path)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce("D:/broken.zip")
    .mockResolvedValueOnce("D:/files.zip");
  vi.mocked(api.inspectBackup)
    .mockResolvedValueOnce(backup)
    .mockRejectedValueOnce("Missing backup.json")
    .mockResolvedValueOnce({
      ...backup,
      path: "D:/files.zip",
      hasDatabase: false,
    });
  vi.mocked(api.restore).mockResolvedValueOnce(databaseProject("restored"));
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Backups" }));
  fireEvent.click(screen.getByRole("button", { name: "Restore from ZIP" }));
  const dialog = within(screen.getByRole("dialog"));
  const choose = dialog.getByRole("button", { name: "Choose a backup ZIP" });
  const trust = dialog.getByRole("checkbox");
  const submit = dialog.getByRole("button", { name: "Restore backup" });
  fireEvent.change(dialog.getByPlaceholderText("my-next-idea"), {
    target: { value: "copy" },
  });
  fireEvent.click(dialog.getByTitle("Choose folder"));
  await waitFor(() => expect(choose).toBeEnabled());
  fireEvent.click(choose);
  await waitFor(() => expect(trust).toBeRequired());
  expect(submit).toBeDisabled();
  fireEvent.click(trust);
  fireEvent.click(choose);
  await waitFor(() => expect(submit).toBeEnabled());
  expect(trust).toBeChecked();
  fireEvent.click(choose);
  expect(await dialog.findByRole("alert")).toHaveTextContent(
    "Missing backup.json",
  );
  expect(trust).not.toBeChecked();
  expect(submit).toBeDisabled();
  expect(api.restore).not.toHaveBeenCalled();
  fireEvent.click(choose);
  await waitFor(() => expect(submit).toBeEnabled());
  expect(dialog.queryByRole("alert")).toBeNull();
  fireEvent.click(submit);
  await waitFor(() =>
    expect(api.restore).toHaveBeenCalledExactlyOnceWith(
      "D:/files.zip",
      "D:/projects/copy",
      false,
    ),
  );
});

it("creates a Laravel starter with the two runtime pins last reviewed", async () => {
  const path = "D:/งาน ใหม่";
  const template: Project["spec"] = {
    ...databaseProject("preview").spec,
    preset: "laravel",
    database: null,
    runtimes: [
      { component: "php", version: "8.5" },
      { component: "node", version: "24" },
    ],
  };
  const plan: ProjectPlan = { requirements: [], processes: [], commands: [] };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [
      catalogRuntime("php", "8.4.1"),
      catalogRuntime("node", "22.1.0"),
    ],
  });
  vi.mocked(api.template).mockImplementation(async (preset) =>
    preset === "laravel"
      ? template
      : {
          ...template,
          preset,
          runtimes: [{ component: "node", version: "24" }],
        },
  );
  vi.mocked(api.plan).mockResolvedValue(plan);
  vi.mocked(pickDirectory).mockResolvedValueOnce(path);
  vi.mocked(api.create).mockResolvedValueOnce(databaseProject("ร้าน"));
  render(<App />);
  fireEvent.click(screen.getAllByRole("button", { name: "New project" })[0]);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: /Laravel/ }));
  fireEvent.change(dialog.getByPlaceholderText("my-next-idea"), {
    target: { value: "ร้าน" },
  });
  fireEvent.click(dialog.getByTitle("Choose folder"));
  const php = await dialog.findByRole("combobox", { name: "PHP" });
  expect(php).toHaveValue("8.5");
  expect(dialog.getByRole("combobox", { name: "Node.js" })).toHaveValue("24");
  fireEvent.change(php, { target: { value: "8.4.1" } });
  const trust = dialog.getByRole("checkbox");
  await waitFor(() => expect(trust).toBeEnabled());
  fireEvent.click(trust);
  let finish!: (plan: ProjectPlan) => void;
  vi.mocked(api.plan).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.change(dialog.getByRole("combobox", { name: "Node.js" }), {
    target: { value: "22.1.0" },
  });
  expect(trust).not.toBeChecked();
  expect(trust).toBeDisabled();
  const pins = [
    { component: "php", version: "8.4.1" },
    { component: "node", version: "22.1.0" },
  ];
  expect(api.plan).toHaveBeenLastCalledWith(
    "laravel",
    { ...template, runtimes: pins },
    null,
  );
  await act(async () => finish(plan));
  fireEvent.click(trust);
  fireEvent.click(dialog.getByRole("button", { name: "Create project" }));
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledExactlyOnceWith(
      path,
      "ร้าน",
      "laravel",
      true,
      pins,
    ),
  );
  expect(api.prepare).not.toHaveBeenCalled();
});

it("drops a starter's edits and ignores its late template response after switching to Static", async () => {
  const base = { ...databaseProject("preview").spec, database: null };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    runtimes: [catalogRuntime("node", "22.1.0")],
  });
  let failLaravel!: (error: Error) => void;
  vi.mocked(api.template).mockImplementation((preset) =>
    preset === "laravel"
      ? new Promise((_, reject) => {
          failLaravel = reject;
        })
      : Promise.resolve({
          ...base,
          preset,
          runtimes:
            preset === "node" ? [{ component: "node", version: "24" }] : [],
        }),
  );
  vi.mocked(api.plan).mockResolvedValue({
    requirements: [],
    commands: [],
    processes: [],
  });
  render(<App />);
  fireEvent.click(screen.getAllByRole("button", { name: "New project" })[0]);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(await dialog.findByRole("combobox", { name: "Node.js" }), {
    target: { value: "22.1.0" },
  });
  await waitFor(() => expect(dialog.getByRole("checkbox")).toBeEnabled());
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(dialog.getByRole("button", { name: /Laravel/ }));
  expect(dialog.getByRole("checkbox")).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: /Static/ }));
  await waitFor(() => expect(dialog.getByRole("checkbox")).toBeEnabled());
  await act(async () => failLaravel(new Error("Old template error")));
  expect(dialog.queryByRole("alert")).toBeNull();
  expect(dialog.queryByRole("combobox")).toBeNull();
  expect(dialog.getByRole("checkbox")).not.toBeChecked();
  expect(api.plan).toHaveBeenLastCalledWith(
    "static",
    { ...base, preset: "static" },
    null,
  );
});

it("reviews independent runtime choices for an import and clears trust when a pin changes", async () => {
  const project = databaseProject("ร้านค้า");
  project.path = "D:/โปรเจกต์ ทดสอบ/ร้านค้า";
  project.spec.preset = "laravel";
  project.spec.environment = { APP_ENV: "local" };
  project.spec.runtimes = [
    { component: "php", version: "8.5" },
    { component: "node", version: "20.1.0" },
  ];
  const plan: ProjectPlan = {
    requirements: [],
    processes: [],
    commands: [{ tool: "yarn", args: ["install"], condition: null }],
  };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    settings: { ...emptySnapshot.settings, language: "th" },
    runtimes: [
      catalogRuntime("php", "8.4.1"),
      catalogRuntime("node", "22.1.0"),
    ],
  });
  vi.mocked(pickDirectory).mockResolvedValueOnce(project.path);
  vi.mocked(api.detect).mockResolvedValueOnce(project.spec);
  vi.mocked(api.plan).mockResolvedValue(plan);
  vi.mocked(api.import).mockResolvedValueOnce(project);
  render(<App />);
  fireEvent.click(
    await screen.findByRole("button", { name: "นำเข้าโปรเจกต์" }),
  );
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByTitle("เลือกโฟลเดอร์"));
  await dialog.findByText("yarn install");
  expect(dialog.getByText("ประเภทโปรเจกต์ที่ตรวจพบ · Laravel")).toBeVisible();
  const php = dialog.getByRole("combobox", { name: "PHP" });
  const node = dialog.getByRole("combobox", { name: "Node.js" });
  expect(node).toHaveValue("20.1.0");
  expect(within(php).queryByRole("option", { name: "22.1.0" })).toBeNull();
  fireEvent.change(php, { target: { value: "8.4.1" } });
  await dialog.findByText("yarn install");
  fireEvent.click(dialog.getByRole("checkbox"));
  let finish!: (plan: ProjectPlan) => void;
  vi.mocked(api.plan).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.change(node, { target: { value: "22.1.0" } });
  expect(dialog.getByRole("checkbox")).not.toBeChecked();
  expect(dialog.getByRole("checkbox")).toBeDisabled();
  expect(
    within(node).getByRole("option", { name: "20.1.0" }),
  ).toBeInTheDocument();
  const expected = {
    ...project.spec,
    runtimes: [
      { component: "php", version: "8.4.1" },
      { component: "node", version: "22.1.0" },
    ],
  };
  expect(api.plan).toHaveBeenLastCalledWith("laravel", expected, project.path);
  await act(async () => finish(plan));
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(dialog.getByRole("button", { name: "เพิ่มโปรเจกต์" }));
  await waitFor(() =>
    expect(api.import).toHaveBeenCalledExactlyOnceWith(
      project.path,
      expected,
      true,
    ),
  );
  expect(api.prepare).not.toHaveBeenCalled();
});

it("keeps the reviewed import on picker cancellation and discards it when another folder fails detection", async () => {
  vi.mocked(api.snapshot).mockResolvedValue(emptySnapshot);
  vi.mocked(pickDirectory)
    .mockResolvedValueOnce("D:/first")
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce("D:/second");
  vi.mocked(api.detect)
    .mockResolvedValueOnce(databaseProject("first").spec)
    .mockRejectedValueOnce(new Error("Invalid project manifest"));
  vi.mocked(api.plan).mockResolvedValue({
    processes: [],
    commands: [],
    requirements: [],
  });
  render(<App />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Import project" }),
  );
  const dialog = within(screen.getByRole("dialog"));
  const choose = dialog.getByTitle("Choose folder");
  const trust = dialog.getByRole("checkbox");
  fireEvent.click(choose);
  await waitFor(() => expect(trust).toBeEnabled());
  expect(dialog.queryByRole("combobox")).toBeNull();
  fireEvent.click(trust);
  fireEvent.click(choose);
  await waitFor(() => expect(choose).toBeEnabled());
  expect(trust).toBeChecked();
  expect(api.detect).toHaveBeenCalledTimes(1);
  fireEvent.click(choose);
  await screen.findByText("Invalid project manifest");
  expect(trust).not.toBeChecked();
  expect(dialog.getByRole("button", { name: "Add project" })).toBeDisabled();
  expect(api.import).not.toHaveBeenCalled();
});

it("restarts the selected running project once and disables duplicate actions until it finishes", async () => {
  const project = databaseProject("shop");
  const status = {
    projectId: project.id,
    url: null,
    fallbackUrl: null,
    processes: [
      {
        name: "web",
        pid: 2,
        state: "running" as const,
        port: 3030,
        url: null,
        error: null,
      },
    ],
  };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    projects: [project],
    statuses: [status],
  });
  let finish!: (value: typeof status) => void;
  vi.mocked(api.restart).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<App />);
  fireEvent.click(
    await screen.findByText("shop", { selector: ".project-title" }),
  );
  const restart = screen.getByRole("button", { name: "Restart" });
  fireEvent.click(restart);
  expect(restart).toBeDisabled();
  fireEvent.click(restart);
  expect(api.restart).toHaveBeenCalledExactlyOnceWith("shop");
  await act(async () => finish(status));
  expect(restart).toBeEnabled();
});

it("offers Stop and Restart on a Thai dashboard card while a sibling still runs", async () => {
  const project = databaseProject("shop");
  const web = {
    name: "web",
    state: "running" as const,
    pid: 42,
    port: 3000,
    url: null,
    error: null,
  };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    settings: { ...emptySnapshot.settings, language: "th" },
    projects: [project],
    statuses: [
      {
        projectId: project.id,
        url: null,
        fallbackUrl: null,
        processes: [web, { ...web, name: "vite", state: "stopped", pid: null }],
      },
    ],
  });
  render(<App />);
  expect(
    await screen.findByRole("button", { name: "เริ่มใหม่ shop" }),
  ).toBeEnabled();
  expect(screen.getByText("ต้องตรวจสอบ")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "หยุด shop" }));
  await waitFor(() =>
    expect(api.stop).toHaveBeenCalledExactlyOnceWith(project.id),
  );
  expect(api.start).not.toHaveBeenCalled();
});

it.each(["starting", "stopping"] as const)(
  "blocks a duplicate action while a project is %s",
  async (state) => {
    const project = databaseProject("shop");
    const process = {
      name: "web",
      state,
      pid: null,
      port: null,
      url: null,
      error: null,
    };
    vi.mocked(api.snapshot).mockResolvedValue({
      ...emptySnapshot,
      projects: [project, { ...databaseProject("untrusted"), trusted: false }],
      statuses: [
        {
          projectId: project.id,
          url: null,
          fallbackUrl: null,
          processes: [process],
        },
      ],
    });
    render(<App />);
    const label = state === "starting" ? "Starting" : "Stopping";
    expect(
      await screen.findByRole("button", { name: `${label} shop` }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Start untrusted" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Restart shop" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("shop", { selector: ".project-title" }));
    expect(screen.getByRole("button", { name: label })).toBeDisabled();
  },
);

it.each([
  ["running", true],
  ["stopped", false],
] as const)(
  "shows supervisor errors and gates project changes when a sibling is %s",
  async (siblingState: ProcessState, active: boolean) => {
    const project = databaseProject("shop");
    project.spec.database = null;
    project.spec.processes = [
      {
        name: "web",
        tool: "node",
        args: ["server.mjs"],
        cwd: ".",
        port: 3000,
        healthPath: "/",
      },
    ];
    const web = {
      name: "web",
      state: siblingState,
      pid: null,
      port: null,
      url: null,
      error: null,
    };
    vi.mocked(api.snapshot).mockResolvedValue({
      ...emptySnapshot,
      projects: [project],
      statuses: [
        {
          projectId: project.id,
          url: null,
          fallbackUrl: null,
          processes: [
            web,
            { ...web, state: "failed", error: "Web route returned 503" },
            {
              ...web,
              name: "local-proxy",
              state: "failed",
              error: "Caddy stopped unexpectedly.",
            },
          ],
        },
      ],
    });
    vi.mocked(api.plan).mockResolvedValue({
      requirements: [],
      processes: [],
      commands: [],
    });
    render(<App />);
    fireEvent.click(
      await screen.findByText("shop", { selector: ".project-title" }),
    );
    expect(screen.getByText(/Web route returned 503/)).toBeVisible();
    expect(screen.getByText(/Caddy stopped unexpectedly/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Install dependencies" }),
    ).toHaveProperty("disabled", active);
    fireEvent.click(screen.getByRole("button", { name: "Configuration" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save changes" }),
      ).toHaveProperty("disabled", active),
    );
    fireEvent.click(screen.getByRole("button", { name: "Database" }));
    expect(
      screen.getByRole("button", { name: "Create project database" }),
    ).toHaveProperty("disabled", active);
  },
);

it("edits environment rows without losing saved values or granting trust to a changed draft", async () => {
  const project = databaseProject("env-shop");
  project.trusted = false;
  project.spec.environment = {
    APP_ENV: "local",
    EMPTY: "",
    PRESERVE: "  คงเดิม\r\nsecond  ",
  };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    platform: "windows",
    projects: [project],
  });
  vi.mocked(api.plan).mockResolvedValue({
    requirements: [],
    processes: [],
    commands: [],
  });
  vi.mocked(api.saveProject).mockResolvedValueOnce(project);
  render(<App />);
  fireEvent.click(
    await screen.findByText("env-shop", { selector: ".project-title" }),
  );
  fireEvent.click(
    screen.getByText("Configuration", { selector: ".detail-tabs button" }),
  );
  const save = screen.getByRole("button", { name: "Save changes" });
  const trust = screen.getByRole("checkbox", { name: /I trust this project/ });
  await waitFor(() => expect(trust).toBeEnabled());
  expect(screen.queryByDisplayValue("local")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show value 1" }));
  expect(screen.getByDisplayValue("local")).toBeVisible();
  fireEvent.click(trust);
  fireEvent.click(screen.getByRole("button", { name: "Add variable" }));
  expect(trust).not.toBeChecked();
  expect(save).toBeDisabled();
  const key = screen.getByRole("textbox", { name: "Variable name 4" });
  fireEvent.change(key, { target: { value: "app_env" } });
  expect(screen.getByText(/Each variable needs a unique name/)).toBeVisible();
  expect(save).toBeDisabled();
  fireEvent.change(key, { target: { value: "pAtH" } });
  expect(screen.getByText(/reserves this name/)).toBeVisible();
  fireEvent.change(key, { target: { value: "GREETING" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Value 4" }), {
    target: { value: "  สวัสดี=ไทย\nline 2  " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Remove variable 1" }));
  expect(screen.getByRole("textbox", { name: "Value 3" })).toHaveValue(
    "  สวัสดี=ไทย\nline 2  ",
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit JSON" }));
  const expected = {
    EMPTY: "",
    PRESERVE: "  คงเดิม\r\nsecond  ",
    GREETING: "  สวัสดี=ไทย\nline 2  ",
  };
  expect(screen.getByRole("textbox", { name: "Edit JSON" })).toHaveValue(
    JSON.stringify(expected, null, 2),
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit as rows" }));
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() =>
    expect(api.saveProject).toHaveBeenCalledExactlyOnceWith(
      project.id,
      { ...project.spec, environment: expected },
      false,
    ),
  );
});

it("rejects malformed configuration and waits for the current native review before saving", async () => {
  const project = databaseProject("env-config");
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    projects: [project],
  });
  vi.mocked(api.plan).mockResolvedValue({
    requirements: [],
    processes: [],
    commands: [],
  });
  render(<App />);
  fireEvent.click(
    await screen.findByText("env-config", { selector: ".project-title" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Configuration" }));
  const save = screen.getByRole("button", { name: "Save changes" });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Edit JSON" }));
  const editor = screen.getByRole("textbox", { name: "Edit JSON" });
  fireEvent.change(editor, { target: { value: '{"A":"1","A":"2"}' } });
  expect(save).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit as rows" })).toBeDisabled();
  fireEvent.change(editor, { target: { value: '{"A":1}' } });
  expect(screen.getByText(/string value for each variable/)).toBeVisible();
  expect(save).toBeDisabled();
  const commands = screen.getByRole("textbox", {
    name: /Process configuration/,
  });
  fireEvent.change(commands, { target: { value: "[" } });
  fireEvent.change(editor, { target: { value: '{"A":"1"}' } });
  expect(screen.getByText(/Enter a JSON array/)).toBeVisible();
  expect(save).toBeDisabled();
  let finish!: (plan: ProjectPlan) => void;
  vi.mocked(api.plan).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.change(commands, { target: { value: "[]" } });
  expect(save).toBeDisabled();
  expect(api.saveProject).not.toHaveBeenCalled();
  await act(async () =>
    finish({ requirements: [], processes: [], commands: [] }),
  );
  expect(save).toBeEnabled();
});

it("merges overlapping history and live events once in sequence for each project", async () => {
  const projects = ["shop", "blog"].map(databaseProject);
  vi.mocked(api.snapshot).mockResolvedValue({ ...emptySnapshot, projects });
  let registered!: (unlisten: () => void) => void;
  vi.mocked(subscribe).mockReturnValueOnce(
    new Promise((resolve) => {
      registered = resolve;
    }),
  );
  let finishHistory!: (events: AppEvent[]) => void;
  vi.mocked(api.logs).mockReturnValueOnce(
    new Promise((resolve) => {
      finishHistory = resolve;
    }),
  );
  const view = render(<App />);
  expect(api.logs).not.toHaveBeenCalled();
  const unlisten = vi.fn();
  await act(async () => registered(unlisten));
  expect(api.logs).toHaveBeenCalledWith(null);
  const receive = vi.mocked(subscribe).mock.calls[0][0];
  const line = (
    sequence: number,
    message: string,
    subject = "shop",
  ): AppEvent => ({
    sequence,
    subject,
    message,
    kind: "log",
    stream: null,
    operationId: "",
    progress: null,
    timestamp: "2026-11-24T12:00:00Z",
  });
  act(() => {
    receive(line(5, "last line"));
    receive(line(3, "same line"));
    receive(line(4, "blog only", "blog"));
  });
  await act(async () =>
    finishHistory([
      line(1, "first line"),
      line(2, "same line"),
      line(3, "same line"),
    ]),
  );
  fireEvent.click(screen.getByText("shop", { selector: ".project-title" }));
  fireEvent.click(screen.getByRole("button", { name: "Logs" }));
  expect(
    Array.from(
      view.container.querySelectorAll(".log-lines pre"),
      (el) => el.textContent,
    ),
  ).toEqual(["first line", "same line", "same line", "last line"]);
  fireEvent.click(screen.getByRole("button", { name: "StackCabin home" }));
  fireEvent.click(screen.getByText("blog", { selector: ".project-title" }));
  fireEvent.click(screen.getByRole("button", { name: "Logs" }));
  expect(
    Array.from(
      view.container.querySelectorAll(".log-lines pre"),
      (el) => el.textContent,
    ),
  ).toEqual(["blog only"]);
  view.unmount();
  expect(unlisten).toHaveBeenCalledOnce();
});

it("clears the last SQL result on retry and keeps a late reply with its original project", async () => {
  const projects = ["shop", "blog"].map(databaseProject);
  vi.mocked(api.snapshot).mockResolvedValue({ ...emptySnapshot, projects });
  let finishQuery!: (result: string) => void;
  vi.mocked(api.queryDatabase)
    .mockResolvedValueOnce("shop row")
    .mockRejectedValueOnce(new Error("invalid column"))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishQuery = resolve;
        }),
    )
    .mockResolvedValueOnce("");
  render(<App />);
  fireEvent.click(
    await screen.findByText("shop", { selector: ".project-title" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Database" }));
  const run = screen.getByRole("button", { name: "Run SQL" });
  fireEvent.click(run);
  expect(await screen.findByText("shop row")).toBeInTheDocument();
  fireEvent.click(run);
  expect(await screen.findByText("invalid column")).toBeInTheDocument();
  expect(screen.queryByText("shop row")).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "SQL" }), {
    target: { value: "SELECT 2" },
  });
  fireEvent.click(run);
  expect(api.queryDatabase).toHaveBeenLastCalledWith("shop", "SELECT 2");
  fireEvent.click(screen.getByRole("button", { name: "StackCabin home" }));
  fireEvent.click(screen.getByText("blog", { selector: ".project-title" }));
  fireEvent.click(screen.getByRole("button", { name: "Database" }));
  await act(async () => finishQuery("late shop row"));
  expect(screen.queryByText("late shop row")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Run SQL" }));
  expect(api.queryDatabase).toHaveBeenLastCalledWith("blog", "SELECT 1;");
  expect(
    await screen.findByText("Query completed with no output."),
  ).toBeInTheDocument();
});

it.each(["older success", "older failure", "newer failure"])(
  "ignores out-of-order snapshot results: %s",
  async (scenario) => {
    vi.useFakeTimers();
    type State = Awaited<ReturnType<typeof api.snapshot>>;
    let finishFirst!: (value: State) => void;
    let failFirst!: (reason: Error) => void;
    let finishSecond!: (value: State) => void;
    let failSecond!: (reason: Error) => void;
    const first = new Promise<State>((resolve, reject) => {
      finishFirst = resolve;
      failFirst = reject;
    });
    const second = new Promise<State>((resolve, reject) => {
      finishSecond = resolve;
      failSecond = reject;
    });
    const state = (name: string): State => ({
      ...emptySnapshot,
      projects: [
        {
          id: "snapshot-project",
          path: "D:/snapshot-project",
          trusted: true,
          createdAt: "2026-11-20",
          spec: {
            schemaVersion: 1,
            name,
            preset: "static",
            runtimes: [],
            processes: [],
            environment: {},
            database: null,
          },
        },
      ],
    });
    vi.mocked(api.snapshot)
      .mockReset()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second)
      .mockResolvedValue(emptySnapshot);
    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(api.snapshot).toHaveBeenCalledTimes(2);
    await act(async () => {
      if (scenario === "newer failure")
        failSecond(new Error("latest refresh failed"));
      else finishSecond(state("current-project"));
    });
    await act(async () => {
      if (scenario === "older failure")
        failFirst(new Error("outdated refresh failed"));
      else finishFirst(state("outdated-project"));
    });
    expect(
      screen.queryByText("outdated-project", { selector: ".project-title" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("outdated refresh failed"),
    ).not.toBeInTheDocument();
    if (scenario === "newer failure") {
      expect(screen.getByText("latest refresh failed")).toBeInTheDocument();
      expect(
        screen.queryByText("current-project", { selector: ".project-title" }),
      ).not.toBeInTheDocument();
    } else {
      expect(
        screen.getByText("current-project", { selector: ".project-title" }),
      ).toBeInTheDocument();
    }
  },
);

it("waits for explicit trust to be saved before preparation; cancelling a review does neither", async () => {
  const project: Project = {
    id: "approval-id",
    path: "D:/approval-project",
    trusted: false,
    createdAt: "2026-10-30",
    spec: {
      schemaVersion: 1,
      name: "approval-project",
      preset: "node",
      runtimes: [{ component: "node", version: "24.0.0" }],
      processes: [
        {
          name: "web",
          tool: "npm",
          args: ["run", "dev"],
          cwd: ".",
          port: 3000,
          healthPath: "/",
        },
      ],
      environment: {},
      database: null,
    },
  };
  const plan: ProjectPlan = {
    requirements: [
      {
        component: "node",
        version: "24.0.0",
        artifactId: "node-24",
        installed: true,
        downloadBytes: 1,
      },
    ],
    commands: [{ tool: "npm", args: ["install"], condition: null }],
    processes: project.spec.processes,
  };
  vi.mocked(api.snapshot).mockResolvedValue({
    ...emptySnapshot,
    projects: [project],
  });
  vi.mocked(api.plan).mockResolvedValue(plan);
  vi.mocked(api.prepare).mockResolvedValue(undefined);
  let finishTrust!: (project: Project) => void;
  vi.mocked(api.saveProject).mockImplementation(
    () =>
      new Promise((resolve) => {
        finishTrust = resolve;
      }),
  );
  render(<App />);
  fireEvent.click(
    await screen.findByText("approval-project", { selector: ".project-title" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Install dependencies" }));
  let dialog = within(screen.getByRole("dialog"));
  await dialog.findByText("npm install");
  expect(dialog.getByRole("checkbox")).not.toBeChecked();
  expect(dialog.getByRole("button", { name: "Continue" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(api.saveProject).not.toHaveBeenCalled();
  expect(api.prepare).not.toHaveBeenCalled();
  expect(api.install).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Install dependencies" }));
  dialog = within(screen.getByRole("dialog"));
  await dialog.findByText("npm install");
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(api.saveProject).toHaveBeenCalledWith(
      project.id,
      project.spec,
      true,
    ),
  );
  expect(api.prepare).not.toHaveBeenCalled();
  await act(async () => {
    finishTrust({ ...project, trusted: true });
  });
  await waitFor(() =>
    expect(api.prepare).toHaveBeenCalledWith(project.id, expect.any(String)),
  );
});
