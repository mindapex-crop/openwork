import "./_setup/localstorage";
import { describe, expect, test } from "bun:test";

import {
  buildDiagnosticsBundleJson,
  diagnosticsBundleFilename,
} from "../src/app/lib/diagnostics-bundle";

const CAPTURED = new Date("2026-08-30T12:34:56.789Z");

describe("诊断包文件名", () => {
  test("uses an ISO-safe name with no colons or extra dots", () => {
    expect(diagnosticsBundleFilename(CAPTURED)).toBe(
      "openwork-diagnostics-2026-08-30T12-34-56-789Z.json",
    );
  });

  test("the downloaded name and the capturedAt inside the file are the same instant", async () => {
    const json = await buildDiagnosticsBundleJson(undefined, CAPTURED);
    const bundle: unknown = JSON.parse(json);
    const capturedAt = bundle && typeof bundle === "object"
      ? Reflect.get(bundle, "capturedAt")
      : undefined;

    expect(typeof capturedAt).toBe("string");
    expect(diagnosticsBundleFilename(new Date(capturedAt as string)))
      .toBe(diagnosticsBundleFilename(CAPTURED));
  });
});
