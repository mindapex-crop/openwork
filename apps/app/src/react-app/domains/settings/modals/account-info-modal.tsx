/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";

import { readAppBuild } from "@/app/lib/app-version";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";
import { accountInitials } from "../../session/sidebar/account-status-menu";

export type AccountInfoModalProps = {
  open: boolean;
  name: string | null;
  email: string;
  organization: string | null;
  busy: boolean;
  onClose: () => void;
  onSignOut: () => void;
};

function AccountInfoRow(props: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="shrink-0 text-sm text-muted-foreground">{props.label}</span>
      <span className="min-w-0 truncate text-right text-sm text-dls-text">{props.value}</span>
    </div>
  );
}

export function AccountInfoModal(props: AccountInfoModalProps) {
  // Undefined means the version read is still in flight; null means the
  // runtime genuinely does not report one.
  const [version, setVersion] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!props.open || version !== undefined) return;
    let cancelled = false;
    void readAppBuild().then((build) => {
      if (!cancelled) setVersion(build?.version ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [props.open, version]);

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("settings.account_info.title")}</DialogTitle>
          <DialogDescription>{t("settings.account_info.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 py-2">
          <div
            data-testid="account-info-avatar"
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-base font-semibold text-primary"
          >
            {accountInitials(props.name, props.email)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-dls-text">
              {props.name?.trim() || props.email}
            </div>
            <div className="truncate text-xs text-muted-foreground">{props.email}</div>
          </div>
        </div>

        <div className="divide-y divide-border/60 border-t border-border/60">
          <AccountInfoRow label={t("settings.account_info.email")} value={props.email} />
          {props.organization ? (
            <AccountInfoRow label={t("settings.account_info.organization")} value={props.organization} />
          ) : null}
          <AccountInfoRow
            label={t("settings.account_info.version")}
            value={version === undefined ? t("settings.loading") : version || t("settings.account_info.version_unknown")}
          />
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={props.onClose}>{t("common.close")}</Button>
          <Button
            variant="destructive"
            disabled={props.busy}
            onClick={props.onSignOut}
            className="gap-2"
          >
            <LogOut size={14} />
            {t("settings.account_info.sign_out")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
