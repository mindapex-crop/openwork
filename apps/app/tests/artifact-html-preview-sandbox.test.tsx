/** @jsxImportSource react */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { HTMLPreview } from "../src/react-app/domains/session/artifacts/preview";

function iframeFor(props: Parameters<typeof HTMLPreview>[0]) {
  const markup = renderToStaticMarkup(<HTMLPreview {...props} />);
  return markup.match(/<iframe[^>]*>/)?.[0] ?? "";
}

describe("HTMLPreview sandbox", () => {
  test("runs srcDoc previews in an opaque origin", () => {
    const iframe = iframeFor({ type: "text", title: "report.html", content: "<h1>hi</h1>" });

    expect(iframe).toContain('sandbox="allow-scripts"');
    expect(iframe).not.toContain("allow-same-origin");
  });

  test("runs url previews in an opaque origin", () => {
    const iframe = iframeFor({ type: "binary", title: "report.html", url: "blob:http://localhost/5c1e0b" });

    expect(iframe).toContain('sandbox="allow-scripts"');
    expect(iframe).not.toContain("allow-same-origin");
  });
});
