import { appBuildInfo, type AppBuildInfo } from "./desktop";
import { isDesktopRuntime } from "../utils";

const ENV_APP_VERSION = String(import.meta.env.VITE_OPENWORK_APP_VERSION ?? "").trim();

/**
 * The packaged build reports through the desktop IPC; the web build only knows
 * what vite injected at build time. Null means we genuinely do not know, which
 * the UI has to show instead of inventing a version.
 */
export async function readAppBuild(): Promise<AppBuildInfo | null> {
  if (isDesktopRuntime()) {
    try {
      const info = await appBuildInfo();
      if (info?.version) return info;
    } catch {
      // fall through to the build-time version below
    }
  }
  return ENV_APP_VERSION ? { version: ENV_APP_VERSION } : null;
}
