import type { ProjectSpec } from "./types";

export type VariableRow = { id: string; name: string; value: string };
export type EnvironmentDraft = VariableRow[] | string;
type Problem =
  | "envJsonError"
  | "envNameError"
  | "envDuplicate"
  | "envReserved"
  | "envValueError";
export type EnvironmentReview =
  | { values: Record<string, string>; issue: null }
  | { values: null; issue: { message: Problem; row?: number } };

// Match project::validate_spec. The native validator also runs on import and save.
const reserved = new Set([
  "PATH",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "NODE_OPTIONS",
]);

export function environmentRows(
  values: ProjectSpec["environment"],
): VariableRow[] {
  return Object.entries(values).map(([name, value]) => ({
    id: crypto.randomUUID(),
    name,
    value: value ?? "",
  }));
}

export function reviewEnvironment(
  draft: EnvironmentDraft,
  windows: boolean,
): EnvironmentReview {
  let entries: [string, string][];
  if (typeof draft === "string") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(draft);
    } catch {
      return { values: null, issue: { message: "envJsonError" } };
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      Object.values(parsed).some((value) => typeof value !== "string")
    ) {
      return { values: null, issue: { message: "envJsonError" } };
    }
    entries = Object.entries(parsed);
    // JSON.parse keeps only the last occurrence of a key. In a flat string
    // map every surviving entry must account for exactly two string tokens.
    const tokens = draft.match(/"(?:[^"\\]|\\.)*"/g);
    if ((tokens?.length ?? 0) !== entries.length * 2) {
      return { values: null, issue: { message: "envDuplicate" } };
    }
  } else {
    entries = draft.map(({ name, value }) => [name, value]);
  }
  const seen = new Set<string>();
  for (const [row, [name, value]] of entries.entries()) {
    const key = windows ? name.toUpperCase() : name;
    let message: Problem | undefined;
    if (!/^[a-zA-Z0-9_]+$/.test(name)) message = "envNameError";
    else if (reserved.has(name.toUpperCase())) message = "envReserved";
    else if (seen.has(key)) message = "envDuplicate";
    else if (value.includes("\0")) message = "envValueError";
    if (message) return { values: null, issue: { message, row } };
    seen.add(key);
  }
  return { values: Object.fromEntries(entries), issue: null };
}
