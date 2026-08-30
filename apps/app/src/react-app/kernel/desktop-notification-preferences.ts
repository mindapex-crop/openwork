import { LOCAL_PREFERENCES_KEY } from "./local-preferences-storage";

export const DESKTOP_NOTIFICATION_PREFERENCE_VALUES = ["off", "important", "all"] as const;

export type DesktopNotificationPreference =
  (typeof DESKTOP_NOTIFICATION_PREFERENCE_VALUES)[number];

export const DEFAULT_DESKTOP_NOTIFICATION_PREFERENCE: DesktopNotificationPreference = "off";

export const DEFAULT_DESKTOP_NOTIFICATION_SOUND = true;

export type DesktopNotificationSettings = {
  preference: DesktopNotificationPreference;
  sound: boolean;
};

export function isDesktopNotificationPreference(
  value: unknown,
): value is DesktopNotificationPreference {
  return value === "off" || value === "important" || value === "all";
}

export const DEFAULT_DESKTOP_NOTIFICATION_SETTINGS: DesktopNotificationSettings = {
  preference: DEFAULT_DESKTOP_NOTIFICATION_PREFERENCE,
  sound: DEFAULT_DESKTOP_NOTIFICATION_SOUND,
};

export function parseDesktopNotificationSettings(
  raw: string | null,
): DesktopNotificationSettings {
  if (!raw) return DEFAULT_DESKTOP_NOTIFICATION_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_DESKTOP_NOTIFICATION_SETTINGS;
    const preference = Reflect.get(parsed, "desktopNotifications");
    const sound = Reflect.get(parsed, "desktopNotificationSound");
    return {
      preference: isDesktopNotificationPreference(preference)
        ? preference
        : DEFAULT_DESKTOP_NOTIFICATION_PREFERENCE,
      sound: typeof sound === "boolean" ? sound : DEFAULT_DESKTOP_NOTIFICATION_SOUND,
    };
  } catch {
    return DEFAULT_DESKTOP_NOTIFICATION_SETTINGS;
  }
}

export function readDesktopNotificationSettings(): DesktopNotificationSettings {
  if (typeof window === "undefined") return DEFAULT_DESKTOP_NOTIFICATION_SETTINGS;
  return parseDesktopNotificationSettings(window.localStorage.getItem(LOCAL_PREFERENCES_KEY));
}
