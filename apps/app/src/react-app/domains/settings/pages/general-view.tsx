/** @jsxImportSource react */
import {
  Bell,
  Bug,
  Download,
  Github,
  Info,
  Languages,
  LogOut,
  MessageCircle,
  Palette,
  RefreshCcw,
  Users,
  Volume2,
  Wallet,
} from "lucide-react";
import type * as React from "react";

import { LANGUAGE_OPTIONS, t, type Language } from "@/i18n";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { SettingsTab } from "../../../../app/types";
import {
  DESKTOP_NOTIFICATION_PREFERENCE_VALUES,
  type DesktopNotificationPreference,
} from "@/react-app/kernel/desktop-notification-preferences";
import type { CreditsBalanceState } from "../credits-balance";
import type { SettingsUpdateStatus } from "../state/electron-updater-state";
import { SettingsActionRow, SettingsList } from "../settings-list";
import {
  LayoutSection,
  LayoutSectionHeader,
  LayoutSectionTitle,
  LayoutStack,
} from "../settings-layout";

type ThemeMode = "light" | "dark" | "system";
type UpdateState = NonNullable<SettingsUpdateStatus>["state"];

export type GeneralSettingsViewProps = {
  busy: boolean;
  onNavigateTab: (tab: SettingsTab) => void;
  developerMode: boolean;
  onToggleDeveloperMode: () => void;
  language: Language;
  onSelectLanguage: (value: Language) => void;
  themeMode: ThemeMode;
  onSelectThemeMode: (value: ThemeMode) => void;
  desktopNotifications: DesktopNotificationPreference;
  onDesktopNotificationsChange: (value: DesktopNotificationPreference) => void;
  desktopNotificationSound: boolean;
  onToggleDesktopNotificationSound: () => void;
  account: {
    signedIn: boolean;
    name: string | null;
    email: string;
    organization: string | null;
  };
  onOpenAccountInfo: () => void;
  onSignOut: () => void;
  credits: CreditsBalanceState;
  autoUpdateAvailable: boolean;
  appVersion: string | null;
  updateState: UpdateState;
  onCheckForUpdates: () => void;
  exportingLogs: boolean;
  onExportLogs: () => void;
  onSendFeedback: () => void;
  onJoinDiscord: () => void;
  onReportIssue: () => void;
};

function themeModeLabel(value: ThemeMode) {
  switch (value) {
    case "dark":
      return t("settings.theme_dark");
    case "light":
      return t("settings.theme_light");
    case "system":
      return t("settings.theme_system");
  }
}

function notificationModeLabel(value: DesktopNotificationPreference) {
  switch (value) {
    case "all":
      return t("settings.desktop_notifications.all");
    case "important":
      return t("settings.desktop_notifications.important");
    case "off":
      return t("settings.desktop_notifications.off");
  }
}

function creditsValue(credits: CreditsBalanceState) {
  if (credits.status === "signed-out") return t("settings.hub.credits_signed_out");
  if (credits.status === "error") return t("settings.hub.credits_unavailable");
  if (!credits.balance) return t("settings.loading");
  return t("settings.hub.credits_remaining").replace("{count}", String(credits.balance.balance));
}

function updateRowValue(
  autoUpdateAvailable: boolean,
  appVersion: string | null,
  state: UpdateState,
) {
  if (!autoUpdateAvailable) return t("settings.hub.desktop_only");
  if (state === "checking") return t("settings.hub.checking_updates");
  if (state === "available") return t("settings.hub.update_available");
  if (state === "downloading") return t("settings.hub.update_downloading");
  if (state === "ready") return t("settings.hub.update_ready");
  if (state === "error") return t("settings.hub.update_failed");
  return appVersion ?? t("settings.hub.version_unknown");
}

function HubSelect<T extends string>(props: {
  label: string;
  value: T;
  items: ReadonlyArray<{ value: T; label: string }>;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <Select
      value={props.value}
      items={props.items}
      onValueChange={(value) => {
        const next = props.items.find((item) => item.value === value)?.value;
        if (next) props.onChange(next);
      }}
      disabled={props.disabled}
    >
      <SelectTrigger className="h-7 w-40 text-[12px]" aria-label={props.label}>
        <SelectValue placeholder={props.label} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {props.items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function HubSection(props: { title: string; children: React.ReactNode }) {
  return (
    <LayoutSection>
      <LayoutSectionHeader>
        <LayoutSectionTitle>{props.title}</LayoutSectionTitle>
      </LayoutSectionHeader>
      <SettingsList>{props.children}</SettingsList>
    </LayoutSection>
  );
}

export function GeneralSettingsView(props: GeneralSettingsViewProps) {
  const languageItems = LANGUAGE_OPTIONS.map((option) => ({
    value: option.value as Language,
    label: option.nativeName,
  }));
  const notificationItems = DESKTOP_NOTIFICATION_PREFERENCE_VALUES.map((value) => ({
    value,
    label: notificationModeLabel(value),
  }));
  const themeItems = (["system", "light", "dark"] as const).map((value) => ({
    value,
    label: themeModeLabel(value),
  }));
  const soundDisabled = props.busy || props.desktopNotifications === "off";

  return (
    <LayoutStack>
      <HubSection title={t("settings.hub.group_general")}>
        <SettingsActionRow
          icon={Languages}
          title={t("settings.language")}
          control={(
            <HubSelect
              label={t("settings.language")}
              value={props.language}
              items={languageItems}
              disabled={props.busy}
              onChange={props.onSelectLanguage}
            />
          )}
        />
        <SettingsActionRow
          icon={Palette}
          title={t("settings.theme_title")}
          control={(
            <HubSelect
              label={t("settings.theme_title")}
              value={props.themeMode}
              items={themeItems}
              disabled={props.busy}
              onChange={props.onSelectThemeMode}
            />
          )}
        />
        <SettingsActionRow
          icon={Bell}
          title={t("settings.desktop_notifications.mode")}
          control={(
            <HubSelect
              label={t("settings.desktop_notifications.mode")}
              value={props.desktopNotifications}
              items={notificationItems}
              disabled={props.busy}
              onChange={props.onDesktopNotificationsChange}
            />
          )}
        />
        <SettingsActionRow
          icon={Volume2}
          title={t("settings.desktop_notifications.sound")}
          disabled={soundDisabled}
          control={(
            <Switch
              aria-label={t("settings.desktop_notifications.sound")}
              checked={props.desktopNotificationSound}
              disabled={soundDisabled}
              onCheckedChange={props.onToggleDesktopNotificationSound}
            />
          )}
        />
      </HubSection>

      <HubSection title={t("settings.hub.group_account")}>
        <SettingsActionRow
          icon={Wallet}
          title={t("settings.hub.usage_status")}
          value={creditsValue(props.credits)}
          onClick={() => props.onNavigateTab("usage")}
        />
        <SettingsActionRow
          icon={Info}
          title={t("settings.hub.account_info")}
          value={props.account.signedIn ? props.account.email : t("settings.hub.signed_out")}
          onClick={() => {
            if (props.account.signedIn) props.onOpenAccountInfo();
            else props.onNavigateTab("cloud-account");
          }}
        />
        {props.account.signedIn ? (
          <SettingsActionRow
            icon={LogOut}
            title={t("settings.hub.sign_out")}
            danger
            onClick={props.onSignOut}
          />
        ) : null}
      </HubSection>

      <HubSection title={t("settings.hub.group_advanced")}>
        <SettingsActionRow
          icon={Bug}
          title={t("settings.hub.developer_mode")}
          disabled={props.busy}
          control={(
            <Switch
              aria-label={t("settings.hub.developer_mode")}
              checked={props.developerMode}
              disabled={props.busy}
              onCheckedChange={props.onToggleDeveloperMode}
            />
          )}
        />
        <SettingsActionRow
          icon={RefreshCcw}
          title={t("settings.updates_title")}
          value={updateRowValue(props.autoUpdateAvailable, props.appVersion, props.updateState)}
          disabled={props.updateState === "checking"}
          onClick={() => {
            if (props.autoUpdateAvailable) props.onCheckForUpdates();
            else props.onNavigateTab("updates");
          }}
        />
        <SettingsActionRow
          icon={Download}
          title={t("settings.hub.export_logs")}
          value={props.exportingLogs ? t("settings.hub.exporting_logs") : t("settings.hub.export_logs_hint")}
          disabled={props.exportingLogs}
          onClick={props.onExportLogs}
        />
      </HubSection>

      <HubSection title={t("settings.hub.group_support")}>
        <SettingsActionRow icon={MessageCircle} title={t("settings.send_feedback")} onClick={props.onSendFeedback} />
        <SettingsActionRow icon={Users} title={t("settings.join_discord")} onClick={props.onJoinDiscord} />
        <SettingsActionRow icon={Github} title={t("settings.report_issue")} onClick={props.onReportIssue} />
      </HubSection>

      <div className="text-[12px] text-muted-foreground">
        {t("settings.hub.more_in_sidebar")}
      </div>
    </LayoutStack>
  );
}
