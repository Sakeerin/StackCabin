import { describe, expect, it } from "vitest";
import { environmentRows, reviewEnvironment } from "./environment";

describe("project environment", () => {
  it("round-trips quoted text, multiline values, blank strings and prototype-like names", () => {
    const values = {
      APP: 'ไทย "quoted": \\ \n next',
      EMPTY: "",
      ["__proto__"]: "plain",
      constructor: "demo",
    };
    for (const draft of [JSON.stringify(values), environmentRows(values)]) {
      expect(reviewEnvironment(draft, true)).toEqual({ values, issue: null });
    }
  });

  it("does not let JSON parsing collapse escaped duplicate names", () => {
    expect(
      reviewEnvironment('{"A":"first","\\u0041":"second"}', false).issue
        ?.message,
    ).toBe("envDuplicate");
  });

  it("compares keys without case on Windows only", () => {
    const draft = environmentRows({ Message: "one", MESSAGE: "two" });
    expect(reviewEnvironment(draft, true).issue).toEqual({
      row: 1,
      message: "envDuplicate",
    });
    expect(reviewEnvironment(draft, false).issue).toBeNull();
  });

  it("rejects invalid shapes, names, reserved names and null characters", () => {
    for (const raw of [
      "",
      "null",
      "[]",
      '{"A":null}',
      '{"A":{}}',
      '{"A":1}',
      '{"A":false}',
    ])
      expect(reviewEnvironment(raw, true).issue?.message).toBe("envJsonError");
    for (const name of ["", "BAD NAME", "NAME=", "ง", "X.Y"])
      expect(
        reviewEnvironment(environmentRows({ [name]: "ok" }), false).issue
          ?.message,
      ).toBe("envNameError");
    for (const name of [
      "PATH",
      "node_options",
      "ld_preload",
      "Ld_Library_Path",
      "dyld_insert_libraries",
    ])
      expect(
        reviewEnvironment(environmentRows({ [name]: "" }), false).issue
          ?.message,
      ).toBe("envReserved");
    expect(
      reviewEnvironment('{"A":"bad\\u0000value"}', false).issue?.message,
    ).toBe("envValueError");
  });
});
