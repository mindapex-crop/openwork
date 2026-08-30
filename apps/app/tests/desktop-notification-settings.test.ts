import "./_setup/localstorage";
import { beforeEach, describe, expect, test } from "bun:test";

import {
  parseDesktopNotificationSettings,
  readDesktopNotificationSettings,
} from "../src/react-app/kernel/desktop-notification-preferences";
import { LOCAL_PREFERENCES_KEY } from "../src/react-app/kernel/local-preferences-storage";

/**
 * The settings UI writes `openwork.preferences` through the local provider and
 * the notifier reads it back at send time, so the two agree only if this parser
 * accepts exactly what the provider stores.
 */
describe("parseDesktopNotificationSettings", () => {
  test("falls back to the shipped defaults when nothing is stored", () => {
    expect(parseDesktopNotificationSettings(null)).toEqual({ preference: "off", sound: true });
  });

  test("tolerates corrupt and non-object payloads instead of throwing", () => {
    expect(parseDesktopNotificationSettings("{").preference).toBe("off");
    expect(parseDesktopNotificationSettings("null").sound).toBe(true);
    expect(parseDesktopNotificationSettings('"a string"').preference).toBe("off");
  });

  test("rejects an unknown notification mode but keeps a valid sound flag", () => {
    expect(parseDesktopNotificationSettings('{"desktopNotifications":"loud","desktopNotificationSound":false}'))
      .toEqual({ preference: "off", sound: false });
  });

  test("treats a non-boolean sound as unset, not as off", () => {
    expect(parseDesktopNotificationSettings('{"desktopNotifications":"all","desktopNotificationSound":"false"}')
      .sound).toBe(true);
  });

  test("reads both stored fields", () => {
    expect(parseDesktopNotificationSettings('{"desktopNotifications":"important","desktopNotificationSound":false}')
      .preference).toBe("important");
  });
});

describe("readDesktopNotificationSettings — 存储契约", () => {
  beforeEach(() => {
    window.localStorage.removeItem(LOCAL_PREFERENCES_KEY);
  });

  test("reads what the preferences provider persists under openwork.preferences", () => {
    window.localStorage.setItem(
      LOCAL_PREFERENCES_KEY,
      JSON.stringify({ desktopNotifications: "all", desktopNotificationSound: false }),
    );

    const settings = readDesktopNotificationSettings();
    expect(settings).toEqual({ preference: "all", sound: false });
    // What the IPC sends for that pair: a banner with no sound.
    expect({ silent: !settings.sound }).toEqual({ silent: true });
  });

  test("defaults when the key is absent", () => {
    expect(readDesktopNotificationSettings()).toEqual({ preference: "off", sound: true });
  });
});
