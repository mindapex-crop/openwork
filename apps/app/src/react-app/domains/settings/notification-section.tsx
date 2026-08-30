/** @jsxImportSource react */
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

import { t } from "@/i18n";
import {
  DESKTOP_NOTIFICATION_PREFERENCE_VALUES,
  isDesktopNotificationPreference,
  type DesktopNotificationPreference,
} from "@/react-app/kernel/desktop-notification-preferences";
import {
  LayoutSection,
  LayoutSectionDescription,
  LayoutSectionHeader,
  LayoutSectionItem,
  LayoutSectionItemDescription,
  LayoutSectionItemHeader,
  LayoutSectionItemHeaderActions,
  LayoutSectionItemTitle,
  LayoutSectionTitle,
} from "./settings-layout";

export type DesktopNotificationSectionProps = {
  busy: boolean;
  desktopNotifications: DesktopNotificationPreference;
  onDesktopNotificationsChange: (value: DesktopNotificationPreference) => void;
  desktopNotificationSound: boolean;
  onToggleDesktopNotificationSound: () => void;
};

function modeLabel(value: DesktopNotificationPreference) {
  switch (value) {
    case "important":
      return t("settings.desktop_notifications.important");
    case "all":
      return t("settings.desktop_notifications.all");
    case "off":
      return t("settings.desktop_notifications.off");
  }
}

/**
 * The native-notification controls, shared by Preferences and the Notifications
 * tab so the two surfaces cannot drift.
 */
export function DesktopNotificationSection(props: DesktopNotificationSectionProps) {
  const soundDisabled = props.busy || props.desktopNotifications === "off";

  return (
    <LayoutSection>
      <LayoutSectionHeader>
        <LayoutSectionTitle>{t("settings.desktop_notifications.title")}</LayoutSectionTitle>
        <LayoutSectionDescription>{t("settings.desktop_notifications.section_desc")}</LayoutSectionDescription>
      </LayoutSectionHeader>

      <LayoutSectionItem>
        <LayoutSectionItemHeader>
          <LayoutSectionItemTitle>{t("settings.desktop_notifications.mode")}</LayoutSectionItemTitle>
          <LayoutSectionItemDescription>{t("settings.desktop_notifications.mode_desc")}</LayoutSectionItemDescription>
          <LayoutSectionItemHeaderActions>
            <div className="w-44 max-w-full">
              <Select
                value={props.desktopNotifications}
                items={DESKTOP_NOTIFICATION_PREFERENCE_VALUES.map((value) => ({
                  value,
                  label: modeLabel(value),
                }))}
                onValueChange={(value) => {
                  if (isDesktopNotificationPreference(value)) {
                    props.onDesktopNotificationsChange(value);
                  }
                }}
                disabled={props.busy}
              >
                <SelectTrigger className="w-full" aria-label={t("settings.desktop_notifications.mode")}>
                  <SelectValue placeholder={t("settings.desktop_notifications.off")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {DESKTOP_NOTIFICATION_PREFERENCE_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {modeLabel(value)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </LayoutSectionItemHeaderActions>
        </LayoutSectionItemHeader>
      </LayoutSectionItem>

      <LayoutSectionItem>
        <LayoutSectionItemHeader>
          <LayoutSectionItemTitle>{t("settings.desktop_notifications.sound")}</LayoutSectionItemTitle>
          <LayoutSectionItemDescription>{t("settings.desktop_notifications.sound_desc")}</LayoutSectionItemDescription>
          <LayoutSectionItemHeaderActions>
            <Switch
              aria-label={t("settings.desktop_notifications.sound")}
              checked={props.desktopNotificationSound}
              disabled={soundDisabled}
              onCheckedChange={props.onToggleDesktopNotificationSound}
            />
          </LayoutSectionItemHeaderActions>
        </LayoutSectionItemHeader>
      </LayoutSectionItem>
    </LayoutSection>
  );
}
