import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { translator } from "../lib/i18n";
import { mergeLogEvents } from "../lib/log-history";
import type { AppEvent } from "../lib/types";
import { ProjectLogs } from "./ProjectLogs";

function line(
  sequence: number,
  message: string,
  overrides: Partial<AppEvent> = {},
): AppEvent {
  return {
    sequence,
    message,
    subject: "shop",
    operationId: "",
    progress: null,
    kind: "log",
    stream: "stdout",
    timestamp: "2026-12-22T12:00:00Z",
    ...overrides,
  };
}

function panel(events: AppEvent[], language = "en") {
  return (
    <ProjectLogs projectId="shop" events={events} t={translator(language)} />
  );
}

it("combines literal search with actual streams, errors and state events", () => {
  render(
    panel([
      line(1, "[php:stdout] [vite:stderr] Ready"),
      line(2, "[vite:stderr] READY", { stream: "stderr" }),
      line(3, "[vite:stderr] waiting", { stream: "stderr" }),
      line(4, "Ready failed", { kind: "error", stream: null }),
      line(5, "Ready to start", { kind: "state", stream: null }),
      line(6, "Other project", { subject: "blog" }),
    ]),
  );
  const type = screen.getByRole("combobox", { name: "Log type" });
  const search = screen.getByRole("searchbox", { name: "Search logs" });
  expect(screen.getByText("Log entries · 5 / 5")).toBeVisible();
  fireEvent.change(search, { target: { value: "  ready " } });
  for (const [value, message] of [
    ["stderr", "[vite:stderr] READY"],
    ["stdout", "[php:stdout] [vite:stderr] Ready"],
    ["error", "Ready failed"],
    ["state", "Ready to start"],
  ]) {
    fireEvent.change(type, { target: { value } });
    expect(screen.getByText("Log entries · 1 / 5")).toBeVisible();
    expect(screen.getByText(message)).toBeVisible();
  }
  fireEvent.change(type, { target: { value: "all" } });
  fireEvent.change(search, { target: { value: "[vite:.*" } });
  expect(screen.getByText("No entries match these filters.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  expect(search).toHaveValue("");
  expect(type).toHaveValue("all");
  expect(screen.getByText("Log entries · 5 / 5")).toBeVisible();
  expect(screen.queryByText("Other project")).toBeNull();
});

it("keeps a paused snapshot through history rollover and resumes with the same Thai search", () => {
  const initial = [line(1, "ระบบเดิม")];
  const view = render(panel(initial, "th"));
  fireEvent.click(screen.getByRole("button", { name: "พักการแสดงผล" }));
  const other = Array.from({ length: 2000 }, (_, i) =>
    line(i + 2, "blog", { subject: "blog" }),
  );
  const rolled = mergeLogEvents(initial, other);
  view.rerender(panel(rolled, "th"));
  expect(screen.getByRole("status")).toHaveTextContent("พักการแสดงผลอยู่");
  view.rerender(
    panel(
      mergeLogEvents(rolled, [line(2002, "ระบบใหม่"), line(2003, "unrelated")]),
      "th",
    ),
  );
  fireEvent.change(screen.getByRole("searchbox", { name: "ค้นหาในบันทึก" }), {
    target: { value: "ระบบ" },
  });
  expect(screen.getByRole("status")).toHaveTextContent("มีบันทึกใหม่");
  expect(screen.getByText("ระบบเดิม")).toBeVisible();
  expect(screen.queryByText("ระบบใหม่")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "แสดงผลต่อ" }));
  expect(screen.queryByText("ระบบเดิม")).toBeNull();
  expect(screen.getByText("ระบบใหม่")).toBeVisible();
  expect(screen.queryByText("unrelated")).toBeNull();
});

it("respects manual scrolling until the user jumps to the latest entry", () => {
  const view = render(panel([]));
  expect(screen.getByText(/Logs will appear/)).toBeVisible();
  const box = view.container.querySelector(".log-lines")!;
  Object.defineProperties(box, {
    scrollHeight: { value: 900 },
    clientHeight: { value: 200 },
  });
  view.rerender(panel([line(1, "first")]));
  expect(box.scrollTop).toBe(900);
  box.scrollTop = 40;
  fireEvent.scroll(box);
  view.rerender(panel([line(1, "first"), line(2, "second")]));
  expect(box.scrollTop).toBe(40);
  fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
  expect(box.scrollTop).toBe(900);
});
