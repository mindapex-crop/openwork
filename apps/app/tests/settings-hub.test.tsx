/** @jsxImportSource react */
import { beforeAll, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { setLocale } from "../src/i18n";
import {
  GeneralSettingsView,
  type GeneralSettingsViewProps,
} from "../src/react-app/domains/settings/pages/general-view";
import type { CreditsBalanceState } from "../src/react-app/domains/settings/credits-balance";

beforeAll(() => setLocale("en"));

const noop = () => {};

function hubProps(overrides: Partial<GeneralSettingsViewProps> = {}): GeneralSettingsViewProps {
  return {
    busy: false,
    onNavigateTab: noop,
    developerMode: false,
    onToggleDeveloperMode: noop,
    language: "en",
    onSelectLanguage: noop,
    themeMode: "system",
    onSelectThemeMode: noop,
    desktopNotifications: "important",
    onDesktopNotificationsChange: noop,
    desktopNotificationSound: true,
    onToggleDesktopNotificationSound: noop,
    account: { signedIn: false, name: null, email: "", organization: null },
    onOpenAccountInfo: noop,
    onSignOut: noop,
    credits: { status: "signed-out", balance: null },
    autoUpdateAvailable: false,
    appVersion: null,
    updateState: "idle",
    onCheckForUpdates: noop,
    exportingLogs: false,
    onExportLogs: noop,
    onSendFeedback: noop,
    onJoinDiscord: noop,
    onReportIssue: noop,
    ...overrides,
  };
}

function textOf(markup: string) {
  return markup.replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
}

function switchMarkup(markup: string, label: string) {
  return markup.match(new RegExp(`<[a-z]+[^>]*role="switch"[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? "";
}

describe("settings hub — 行式概览", () => {
  test("renders every group with its rows", () => {
    const text = textOf(renderToStaticMarkup(<GeneralSettingsView {...hubProps()} />));

    for (const heading of ["General", "Account", "Advanced", "Support"]) {
      expect(text).toContain(`|${heading}|`);
    }
    for (const row of [
      "Usage",
      "Account information",
      "Developer mode",
      "Export logs",
      "Play a sound",
    ]) {
      expect(text).toContain(row);
    }
  });

  test("credits row states are the real ones, never a made-up number", () => {
    const signedOut = textOf(renderToStaticMarkup(<GeneralSettingsView {...hubProps()} />));
    expect(signedOut).toContain("Sign in to see your balance");

    const ready: CreditsBalanceState = {
      status: "ready",
      balance: {
        orgId: "org_1",
        tier: "pro",
        balance: 1464,
        totalPurchased: 2000,
        totalConsumed: 536,
        multiplier: 1,
      },
    };
    expect(textOf(renderToStaticMarkup(<GeneralSettingsView {...hubProps({ credits: ready })} />)))
      .toContain("1464 credits left");

    const failed = textOf(renderToStaticMarkup(
      <GeneralSettingsView {...hubProps({ credits: { status: "error", balance: null } })} />,
    ));
    expect(failed).toContain("Balance unavailable");
    expect(failed).not.toContain("0 credits left");
  });

  test("account rows follow the session: sign-out only exists while signed in", () => {
    const signedOut = textOf(renderToStaticMarkup(<GeneralSettingsView {...hubProps()} />));
    expect(signedOut).toContain("Not signed in");
    expect(signedOut).not.toContain("|Sign out|");

    const signedIn = textOf(renderToStaticMarkup(
      <GeneralSettingsView
        {...hubProps({
          account: { signedIn: true, name: "Ada", email: "ada@example.com", organization: "Acme" },
        })}
      />,
    ));
    expect(signedIn).toContain("ada@example.com");
    expect(signedIn).toContain("|Sign out|");
  });

  test("update row states come from the updater, and web says desktop-only", () => {
    const web = textOf(renderToStaticMarkup(<GeneralSettingsView {...hubProps()} />));
    expect(web).toContain("Desktop app only");

    const checking = textOf(renderToStaticMarkup(
      <GeneralSettingsView {...hubProps({ autoUpdateAvailable: true, updateState: "checking" })} />,
    ));
    expect(checking).toContain("Checking for updates…");

    const installed = textOf(renderToStaticMarkup(
      <GeneralSettingsView
        {...hubProps({ autoUpdateAvailable: true, appVersion: "0.9.41", updateState: "idle" })}
      />,
    ));
    expect(installed).toContain("0.9.41");
    expect(installed).not.toContain("Desktop app only");
  });

  test("notification sound is inert while notifications are off", () => {
    const off = switchMarkup(
      renderToStaticMarkup(<GeneralSettingsView {...hubProps({ desktopNotifications: "off" })} />),
      "Play a sound",
    );
    expect(off).not.toBe("");
    expect(off).toContain('aria-disabled="true"');

    const on = switchMarkup(
      renderToStaticMarkup(<GeneralSettingsView {...hubProps({ desktopNotifications: "all" })} />),
      "Play a sound",
    );
    expect(on).not.toBe("");
    expect(on).not.toContain('aria-disabled="true"');
  });

  test("theme choices follow the active locale", () => {
    // Building the option list at module scope froze these labels in whatever
    // locale was active on import, so a Chinese UI still read "System".
    setLocale("zh");
    try {
      const text = textOf(renderToStaticMarkup(<GeneralSettingsView {...hubProps()} />));
      expect(text).toContain("系统");
      expect(text).not.toContain("System");
      expect(text).toContain("开启通知声音");
    } finally {
      setLocale("en");
    }
  });
});
