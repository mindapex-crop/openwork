import { randomBytes } from "node:crypto";
import { resolve, sep } from "node:path";

export const SITE_PREVIEW_PATH_PREFIX = "/site/";

const SITE_PREVIEW_TTL_MS = 30 * 60 * 1000;
const SITE_PREVIEW_MAX_ENTRIES = 32;
const SITE_PREVIEW_TOKEN_BYTES = 18;

export type SitePreview = {
  token: string;
  workspaceId: string;
  /** Absolute directory the preview is rooted at; nothing outside it is reachable. */
  root: string;
  /** Workspace-relative file the panel opened, kept for display and revocation. */
  entry: string;
  expiresAt: number;
};

export type SitePreviewService = {
  issue: (input: { workspaceId: string; root: string; entry: string }) => SitePreview;
  resolveToken: (token: string) => SitePreview | null;
  revoke: (token: string) => boolean;
  /** Maps a /site/<token>/<rel> pathname onto a file inside the preview root, or null. */
  fileFor: (preview: SitePreview, pathname: string) => string | null;
};

function newToken(): string {
  return randomBytes(SITE_PREVIEW_TOKEN_BYTES).toString("base64url");
}

function isInsideRoot(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

/**
 * Sandboxed reads for workspace-authored sites. Generated HTML references
 * siblings by relative URL, so a blob preview cannot show it; these links hand
 * a browser an origin-shaped URL scoped to one directory for a short time.
 *
 * Tokens travel in the path because an <iframe> cannot attach an Authorization
 * header, so each one is high-entropy, single-directory, short-lived, and
 * revoked on restart — it is a preview capability, not an identity.
 */
export function createSitePreviewService(now: () => number = Date.now): SitePreviewService {
  const previews = new Map<string, SitePreview>();

  function prune() {
    const current = now();
    for (const [token, preview] of previews) {
      if (preview.expiresAt <= current) previews.delete(token);
    }
    while (previews.size >= SITE_PREVIEW_MAX_ENTRIES) {
      const oldest = previews.keys().next();
      if (oldest.done) break;
      previews.delete(oldest.value);
    }
  }

  return {
    issue(input) {
      prune();
      const preview: SitePreview = {
        token: newToken(),
        workspaceId: input.workspaceId,
        root: resolve(input.root),
        entry: input.entry,
        expiresAt: now() + SITE_PREVIEW_TTL_MS,
      };
      previews.set(preview.token, preview);
      return preview;
    },

    resolveToken(token) {
      const preview = previews.get(token);
      if (!preview) return null;
      if (preview.expiresAt <= now()) {
        previews.delete(token);
        return null;
      }
      return preview;
    },

    revoke(token) {
      return previews.delete(token);
    },

    fileFor(preview, pathname) {
      const prefix = `${SITE_PREVIEW_PATH_PREFIX}${preview.token}/`;
      if (!pathname.startsWith(prefix)) return null;

      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname.slice(prefix.length));
      } catch {
        return null;
      }
      if (!decoded || decoded.includes("\u0000")) return null;

      // Dotfile and dot-segment rejection keeps a preview from reading a
      // sibling .env or .git in the same directory, and from escaping at all.
      const segments = decoded.split("/");
      if (segments.some((segment) => !segment || segment === "." || segment === ".." || segment.startsWith("."))) {
        return null;
      }

      const candidate = resolve(preview.root, segments.join("/"));
      return isInsideRoot(preview.root, candidate) ? candidate : null;
    },
  };
}
