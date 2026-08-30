/** @jsxImportSource react */
import { beforeAll, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { setLocale } from "../src/i18n";
import { AboutView, type AboutViewProps } from "../src/react-app/domains/settings/pages/about-view";
import { NotificationsView } from "../src/react-app/domains/settings/pages/notifications-view";
import type { DesktopNotificationPreference } from "../src/react-app/kernel/desktop-notification-preferences";

beforeAll(() => setLocale("en"));

const noop = () => {};

function textOf(markup: string) {
  return markup.replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
}

function aboutProps(overrides: Partial<AboutViewProps> = {}): AboutViewProps {
  return {
    version: null,
    gitSha: null,
    platformLabel: null,
    autoUpdateAvailable: false,
    onNavigateTab: noop,
    exportingLogs: false,
    onExportLogs: noop,
    onSendFeedback: noop,
    onJoinDiscord: noop,
    onReportIssue: noop,
    ...overrides,
  };
}

/**
 * `about` and `notifications` both had labels and icons but no route case, so a
 * direct link or an agent `settings.open` silently landed on General.
 */
describe("about view", () => {
  test("reports the app identity it can actually see", () => {
    const text = textOf(renderToStaticMarkup(
      <AboutView {...aboutProps({
        version: "0.9.41",
        gitSha: "a1b2c3d",
        platformLabel: "darwin · arm64",
      })} />,
    ));

    expect(text).toContain("OpenWork");
    expect(text).toContain("0.9.41");
    expect(text).toContain("a1b2c3d");
    expect(text).toContain("darwin · arm64");
  });

  test("says so when the runtime reports nothing", () => {
    const text = textOf(renderToStaticMarkup(<AboutView {...aboutProps()} />));

    expect(text).toContain("Version unavailable");
    expect(text).not.toContain("undefined");
  });

  test("keeps update and export actions reachable and honest about the platform", () => {
    const web = textOf(renderToStaticMarkup(<AboutView {...aboutProps()} />));
    expect(web).toContain("Desktop app only");

    const desktop = textOf(renderToStaticMarkup(
      <AboutView {...aboutProps({ autoUpdateAvailable: true, exportingLogs: true })} />,
    ));
    expect(desktop).not.toContain("Desktop app only");
    expect(desktop).toContain("Preparing…");
  });

  test("lists the support routes the old help card offered", () => {
    const text = textOf(renderToStaticMarkup(<AboutView {...aboutProps()} />));
    expect(text).toContain("Send feedback");
    expect(text).toContain("Join Discord");
    expect(text).toContain("Report an issue");
  });
});

describe("notifications view", () => {
  function view(preference: DesktopNotificationPreference, sound: boolean) {
    return textOf(renderToStaticMarkup(
      <NotificationsView
        busy={false}
        desktopNotifications={preference}
        onDesktopNotificationsChange={noop}
        desktopNotificationSound={sound}
        onToggleDesktopNotificationSound={noop}
      />,
    ));
  }

  test("renders the shared section with its current values", () => {
    const text = view("important", true);

    expect(text).toContain("Desktop Notifications");
    expect(text).toContain("Notify me");
    expect(text).toContain("Play a sound");
    expect(text).toContain("Important");
  });

  test("shows the mode the user picked, not a default", () => {
    expect(view("all", false)).toContain("All");
    expect(view("off", true)).toContain("Off");
  });
});
