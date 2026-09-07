/** @jsxImportSource react */
import { useState } from "react";
import { CircleOff, ExternalLink, Link2, Loader2, MessageSquareText, Unlink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

import {
  connectorWiringLabel,
  resolveConnectorImDefinition,
  type ConnectorCatalogEntry,
} from "../connectors/connector-catalog";
import type { ConnectorConnectionStatus } from "../connectors/connector-connection-state";
import { connectorsText, pickConnectorsDict } from "./connectors-labels";

export type ConnectorDetailDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: ConnectorCatalogEntry | null;
  status: ConnectorConnectionStatus;
  busy: boolean;
  /** 上一次动作的失败/阻断原因（真实文案，不是占位）。 */
  notice?: string;
  /** mcp-oauth / mcp-local：直接发起，不需要用户提供凭据。 */
  onConnect: () => void;
  /** im-webhook：需要用户粘贴平台机器人的 Webhook。 */
  onConnectWebhook: (values: { webhookUrl: string; token?: string }) => void;
  onDisconnect: () => void;
  onTryExample: (prompt: string) => void;
};

/** 图九的「双 logo + 虚线」头部：左边 OpenWork，右边连接器自己的品牌图标。 */
function ConnectionHeader(props: { entry: ConnectorCatalogEntry }) {
  const im = resolveConnectorImDefinition(props.entry);
  const iconSrc = props.entry.iconSrc;
  return (
    <div className="flex items-center justify-center gap-4 py-2">
      <img src="/openwork-mark.svg" alt="" className="size-12 rounded-xl border border-border/60 object-contain p-1.5" />
      <div className="flex items-center gap-1 text-muted-foreground">
        <span className="h-px w-8 border-t border-dashed border-current" />
        <Link2 className="size-4" />
        <span className="h-px w-8 border-t border-dashed border-current" />
      </div>
      {iconSrc ? (
        <img src={iconSrc} alt="" className="size-12 rounded-xl border border-border/60 object-contain p-1.5" />
      ) : im ? (
        <div className={cn("flex size-12 items-center justify-center rounded-xl border border-border/60 text-white", im.accent)}>
          <im.icon className="size-5" />
        </div>
      ) : (
        <div className="flex size-12 items-center justify-center rounded-xl border border-border/60 bg-muted text-foreground/70">
          <Link2 className="size-5" />
        </div>
      )}
    </div>
  );
}

export function ConnectorDetailDialog(props: ConnectorDetailDialogProps) {
  const dict = pickConnectorsDict();
  const entry = props.entry;
  const [webhookUrl, setWebhookUrl] = useState("");
  const [secret, setSecret] = useState("");

  if (!entry) return null;

  const im = resolveConnectorImDefinition(entry);
  const documentationUrl = entry.documentationUrl ?? im?.documentationUrl;
  const connected = props.status === "connected";
  const examples = entry.examples;
  const isWebhook = entry.wiring === "im-webhook";
  const trimmedWebhook = webhookUrl.trim();
  const webhookValid = /^https?:\/\/\S+$/i.test(trimmedWebhook);

  const connectLabel = props.status === "needs_auth"
    ? connectorsText(dict, "connectors.action.reconnect")
    : connectorsText(dict, "connectors.action.connect");

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden p-0">
        <div className="px-6 pt-6">
          <ConnectionHeader entry={entry} />
          <DialogTitle className="mt-3 text-center text-lg font-semibold">
            {connectorsText(dict, "connectors.detail.connectHeading", { name: entry.name })}
          </DialogTitle>
          <DialogDescription className="mt-2 text-center text-[13px] leading-relaxed text-muted-foreground">
            {entry.description}
          </DialogDescription>
        </div>

        <ScrollArea className="max-h-[46vh] px-6">
          <div className="space-y-4 pb-5 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="rounded-md text-[11px] font-normal">
                {connectorsText(dict, "connectors.detail.backends")}
              </Badge>
              <span className="text-[13px] text-muted-foreground">{connectorWiringLabel(entry)}</span>
            </div>

            {entry.unsupported ? (
              <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-[13px] text-muted-foreground">
                <CircleOff className="mt-0.5 size-4 shrink-0" />
                {connectorsText(dict, "connectors.unsupported.hint")}
              </p>
            ) : null}

            {entry.requirement === "platform-app" && !entry.unsupported ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[13px] leading-relaxed text-amber-900 dark:text-amber-200">
                {connectorsText(dict, "connectors.im.notice", { name: entry.name })}
              </p>
            ) : null}

            {entry.requirement === "cloud" ? (
              <p className="rounded-lg bg-muted/60 p-3 text-[13px] text-muted-foreground">
                {connectorsText(dict, "connectors.requirement.cloud")}
              </p>
            ) : null}

            {props.notice ? (
              <p className="rounded-lg bg-destructive/10 p-3 text-[13px] text-destructive">{props.notice}</p>
            ) : null}

            {isWebhook && !entry.unsupported ? (
              <div className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium">{connectorsText(dict, "connectors.im.webhookLabel")}</span>
                  <Input
                    value={webhookUrl}
                    onChange={(event) => setWebhookUrl(event.target.value)}
                    placeholder={connectorsText(dict, "connectors.im.webhookPlaceholder")}
                    data-test-id="connector-webhook-url"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-[13px] font-medium">{connectorsText(dict, "connectors.im.tokenLabel")}</span>
                  <Input
                    value={secret}
                    onChange={(event) => setSecret(event.target.value)}
                    placeholder={connectorsText(dict, "connectors.im.tokenPlaceholder")}
                    data-test-id="connector-webhook-secret"
                  />
                </label>
              </div>
            ) : null}

            {examples.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-sm font-medium">{connectorsText(dict, "connectors.detail.try")}</h4>
                <p className="text-[12px] text-muted-foreground">{connectorsText(dict, "connectors.detail.tryHint")}</p>
                <ul className="space-y-1.5">
                  {examples.map((example) => (
                    <li key={example}>
                      <button
                        type="button"
                        onClick={() => props.onTryExample(example)}
                        className="flex w-full items-start gap-2 rounded-lg border border-border/70 px-3 py-2 text-left text-[13px] leading-relaxed transition-colors hover:bg-muted/60"
                      >
                        <MessageSquareText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0">{example}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {documentationUrl ? (
              <a
                href={documentationUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {connectorsText(dict, "connectors.detail.docs")}
                <ExternalLink className="size-3" />
              </a>
            ) : null}
          </div>
        </ScrollArea>

        <div className="flex items-center gap-2 border-t border-border/70 bg-card px-6 py-4">
          {props.status === "unsupported" ? (
            <Button variant="outline" className="flex-1" disabled>
              {connectorsText(dict, "connectors.status.unsupported")}
            </Button>
          ) : connected ? (
            <Button
              variant="outline"
              className="flex-1"
              disabled={props.busy}
              onClick={props.onDisconnect}
              data-test-id="connector-disconnect"
            >
              <Unlink className="size-4" />
              {connectorsText(dict, "connectors.action.disconnect")}
            </Button>
          ) : isWebhook ? (
            <Button
              className="flex-1 bg-foreground text-background hover:bg-foreground/90"
              disabled={props.busy || !webhookValid}
              onClick={() => props.onConnectWebhook({ webhookUrl: trimmedWebhook, token: secret.trim() || undefined })}
              data-test-id="connector-connect"
            >
              {props.busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {props.busy
                ? connectorsText(dict, "connectors.im.saving")
                : connectorsText(dict, "connectors.im.save")}
            </Button>
          ) : (
            <Button
              className="flex-1 bg-foreground text-background hover:bg-foreground/90"
              disabled={props.busy}
              onClick={props.onConnect}
              data-test-id="connector-connect"
            >
              {props.busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {connectLabel}
            </Button>
          )}
          <Button variant="ghost" onClick={() => props.onOpenChange(false)}>
            {connectorsText(dict, "connectors.detail.close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
