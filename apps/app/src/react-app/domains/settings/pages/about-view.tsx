/** @jsxImportSource react */
import { Download, Github, MessageCircle, RefreshCcw, Users } from "lucide-react";

import { t } from "@/i18n";
import { readDesktopDistributionInfo } from "@/app/lib/desktop";
import type { SettingsTab } from "../../../../app/types";
import { SettingsActionRow, SettingsFactRow, SettingsList } from "../settings-list";
import { SettingsInset } from "../settings-section";
import {
  LayoutSection,
  LayoutSectionDescription,
  LayoutSectionHeader,
  LayoutSectionTitle,
  LayoutStack,
} from "../settings-layout";

export type AboutViewProps = {
  version: string | null;
  gitSha: string | null;
  platformLabel: string | null;
  autoUpdateAvailable: boolean;
  onNavigateTab: (tab: SettingsTab) => void;
  exportingLogs: boolean;
  onExportLogs: () => void;
  onSendFeedback: () => void;
  onJoinDiscord: () => void;
  onReportIssue: () => void;
};

export function AboutView(props: AboutViewProps) {
  const distribution = readDesktopDistributionInfo();

  return (
    <LayoutStack>
      <SettingsInset className="space-y-1">
        <SettingsFactRow label={t("settings.about.app")} value={distribution.appName} />
        <SettingsFactRow
          label={t("settings.about.version")}
          value={props.version ?? t("settings.hub.version_unknown")}
          mono
        />
        {props.gitSha ? (
          <SettingsFactRow label={t("settings.about.build")} value={props.gitSha} mono />
        ) : null}
        {props.platformLabel ? (
          <SettingsFactRow label={t("settings.about.platform")} value={props.platformLabel} />
        ) : null}
      </SettingsInset>

      <LayoutSection>
        <LayoutSectionHeader>
          <LayoutSectionTitle>{t("settings.hub.group_advanced")}</LayoutSectionTitle>
        </LayoutSectionHeader>
        <SettingsList>
          <SettingsActionRow
            icon={RefreshCcw}
            title={t("settings.updates_title")}
            value={props.autoUpdateAvailable ? undefined : t("settings.hub.desktop_only")}
            onClick={() => props.onNavigateTab("updates")}
          />
          <SettingsActionRow
            icon={Download}
            title={t("settings.hub.export_logs")}
            value={props.exportingLogs ? t("settings.hub.exporting_logs") : t("settings.hub.export_logs_hint")}
            disabled={props.exportingLogs}
            onClick={props.onExportLogs}
          />
        </SettingsList>
      </LayoutSection>

      <LayoutSection>
        <LayoutSectionHeader>
          <LayoutSectionTitle>{t("settings.hub.group_support")}</LayoutSectionTitle>
        </LayoutSectionHeader>
        <SettingsList>
          <SettingsActionRow icon={MessageCircle} title={t("settings.send_feedback")} onClick={props.onSendFeedback} />
          <SettingsActionRow icon={Users} title={t("settings.join_discord")} onClick={props.onJoinDiscord} />
          <SettingsActionRow icon={Github} title={t("settings.report_issue")} onClick={props.onReportIssue} />
        </SettingsList>
      </LayoutSection>
    </LayoutStack>
  );
}
