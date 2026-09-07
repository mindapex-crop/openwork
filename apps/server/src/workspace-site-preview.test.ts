import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { createSitePreviewService, SITE_PREVIEW_PATH_PREFIX } from "./workspace-site-preview.js";

const ROOT = join(`${process.cwd()}`, "fixtures", "site-root");

function serviceWithClock(now: { value: number }) {
  return createSitePreviewService(() => now.value);
}

describe("site preview service", () => {
  test("issues an unguessable token and maps only in-root paths", () => {
    const service = createSitePreviewService();
    const preview = service.issue({ workspaceId: "ws_1", root: ROOT, entry: "reports/index.html" });

    expect(preview.token).toHaveLength(24);
    expect(preview.root).toBe(join(process.cwd(), "fixtures", "site-root"));
    expect(service.fileFor(preview, `${SITE_PREVIEW_PATH_PREFIX}${preview.token}/app.js`))
      .toBe(join(ROOT, "app.js"));
  });

  test("rejects traversal, dotfiles, absolute paths, and other tokens", () => {
    const service = createSitePreviewService();
    const preview = service.issue({ workspaceId: "ws_1", root: ROOT, entry: "reports/index.html" });
    const other = service.issue({ workspaceId: "ws_1", root: ROOT, entry: "other.html" });
    const prefix = `${SITE_PREVIEW_PATH_PREFIX}${preview.token}/`;

    for (const path of [
      `${prefix}../secret.txt`,
      `${prefix}a/../../secret.txt`,
      `${prefix}.env`,
      `${prefix}assets/../../.git/config`,
      `${prefix}./x`,
      `${prefix}//etc/passwd`,
      `${prefix}`,
      `${prefix}bad%`,
      `${prefix}nul\u0000byte`,
      `${prefix}${join(ROOT, "escape.txt")}`,
    ]) {
      expect(service.fileFor(preview, path)).toBeNull();
    }

    expect(service.fileFor(preview, `${SITE_PREVIEW_PATH_PREFIX}${other.token}/app.js`)).toBeNull();
    expect(service.fileFor(other, `${SITE_PREVIEW_PATH_PREFIX}${preview.token}/app.js`)).toBeNull();
  });

  test("drops tokens once they age out", () => {
    const now = { value: 1_000 };
    const service = serviceWithClock(now);
    const preview = service.issue({ workspaceId: "ws_1", root: ROOT, entry: "index.html" });

    expect(service.resolveToken(preview.token)).not.toBeNull();
    now.value += 30 * 60 * 1000;
    expect(service.resolveToken(preview.token)).toBeNull();
    expect(service.fileFor(preview, `${SITE_PREVIEW_PATH_PREFIX}${preview.token}/app.js`)).toBe(join(ROOT, "app.js"));
  });

  test("revoke takes the preview down immediately", () => {
    const service = createSitePreviewService();
    const preview = service.issue({ workspaceId: "ws_1", root: ROOT, entry: "index.html" });

    expect(service.revoke(preview.token)).toBe(true);
    expect(service.resolveToken(preview.token)).toBeNull();
    expect(service.revoke(preview.token)).toBe(false);
  });

  test("bounds how many previews are alive at once", () => {
    const service = createSitePreviewService();
    const tokens: string[] = [];
    for (let index = 0; index < 40; index += 1) {
      tokens.push(service.issue({ workspaceId: "ws_1", root: ROOT, entry: `page-${index}.html` }).token);
    }

    expect(service.resolveToken(tokens[0])).toBeNull();
    expect(service.resolveToken(tokens[tokens.length - 1])).not.toBeNull();
  });
});
