/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2, Loader2, MessageSquareText, RefreshCw, Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import type { OpenworkMcpItem, OpenworkServerClient } from "@/app/lib/openwork-server";
import { t } from "@/i18n";

import {
  CONNECTOR_CATALOG,
  CONNECTOR_FILTERS,
  connectorWiringLabel,
  isConnectorAddable,
  isConnectorResolved,
  resolveConnectorMcpEntry,
  type ConnectorCatalogEntry,
  type ConnectorWiring,
} from "../connectors/connector-catalog";
import {
  connectorShowsAdd,
  connectorStatus,
  countConnected,
  filterConnectorCatalog,
  isConnectedStatus,
  type ConnectorConnectionStatus,
} from "../connectors/connector-connection-state";
import {
  openManagedAuthorizeUrl,
  planManagedConnect,
  resolveManagedConnection,
  runManagedOAuthConnect,
  type ManagedConnectBlockedReason,
} from "../connections/managed-oauth-connect";
import { useImConnectorStore } from "../settings/im-connector-store";
import { useOrgMcpConnections, resolveOrgMcpConnectionCardState } from "../connections/use-org-mcp-connections";

import {
  MarketplaceAddButton,
  MarketplaceCard,
  MarketplaceCardGrid,
  MarketplaceChipRail,
  MarketplaceSectionHeader,
} from "./marketplace-card";
import { ConnectorDetailDialog } from "./connector-detail-dialog";
import { connectorsText, pickConnectorsDict, type ConnectorsDict } from "./connectors-labels";
import type { ConnectorsTabProps } from "./marketplace-tab-props";

type EngineTarget =
  | { ok: true; client: OpenworkServerClient; workspaceId: string }
  | { ok: false; reason: ManagedConnectBlockedReason };

/** 阻断原因码 → 连接器字典里的本地化文案键。 */
const BLOCKED_KEY: Record<ManagedConnectBlockedReason, "connectors.blocked.no-server" | "connectors.blocked.not-local-desktop" | "connectors.blocked.missing-url"> = {
  "no-server": "connectors.blocked.no-server",
  "not-local-desktop": "connectors.blocked.not-local-desktop",
  "missing-url": "connectors.blocked.missing-url",
};

/**
 * 「免授权」类连接器里，只有远端 URL 这一种能在能力页直接写进工作区配置——
 * 与本机的 `resolveLocalMcpCommand` 无关。带 command 的扩展（computer-use）
 * 需要 Electron 桥解析可执行路径，那条路径只存在于「我的扩展」，所以这里把
 * 用户送到那个真的能装它的界面，而不是复制一份半对的命令解析。
 */
function canInstallLocallyFromMarketplace(entry: ConnectorCatalogEntry): boolean {
  if (entry.wiring !== "mcp-local") return true;
  const mcpEntry = resolveConnectorMcpEntry(entry);
  return Boolean(mcpEntry?.url && !mcpEntry.command);
}

function queryMatches(entry: ConnectorCatalogEntry, query: string): boolean {
  if (!query.trim()) return true;
  const haystack = [entry.name, entry.description, connectorWiringLabel(entry)].join(" ").toLowerCase();
  return haystack.includes(query.trim().toLowerCase());
}

/** chip 文案：目录里没有 oauth-hosted 的 chip（它不预置），所以单独兜一条。 */
function filterLabel(dict: ConnectorsDict, id: "all" | ConnectorWiring): string {
  switch (id) {
    case "all":
      return connectorsText(dict, "connectors.chip.all");
    case "mcp-oauth":
      return connectorsText(dict, "connectors.chip.mcp-oauth");
    case "mcp-local":
      return connectorsText(dict, "connectors.chip.mcp-local");
    case "im-webhook":
      return connectorsText(dict, "connectors.chip.im-webhook");
    case "oauth-hosted":
      return connectorsText(dict, "connectors.wiring.oauth-hosted");
  }
}

/** 只有需要解释的状态才打 tag；已连接用绿点表达，未连接保持安静。 */
function statusTagLabel(dict: ConnectorsDict, status: ConnectorConnectionStatus): string | undefined {
  switch (status) {
    case "unsupported":
      return connectorsText(dict, "connectors.status.unsupported");
    case "needs_auth":
      return connectorsText(dict, "connectors.status.needsAuth");
    case "disabled":
      return connectorsText(dict, "connectors.status.disabled");
    case "connected":
    case "connecting":
    case "disconnected":
      return undefined;
  }
}

/**
 * 能力页「连接器」tab（图二 / 图九）。
 *
 * 三条真实接线共用一份目录：managed OAuth 走 `managed-oauth-connect.ts`（与设置页
 * 同一引擎），IM webhook 走 `useImConnectorStore`（后端 /api/chat-channels），
 * 托管连接只渲染 Den 真返回的组织连接。绿点永远来自本机 server 或后端配置，
 * 没有任何本地伪造的「已连接」。
 */
export function ConnectorsTab(props: ConnectorsTabProps) {
  const dict = pickConnectorsDict();
  const [filter, setFilter] = useState<"all" | ConnectorWiring>("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | undefined>();
  const [mcpItems, setMcpItems] = useState<OpenworkMcpItem[]>([]);
  const [engine, setEngine] = useState<EngineTarget | null>(null);
  const [loading, setLoading] = useState(true);

  const imStates = useImConnectorStore((state) => state.states);
  const refreshIm = useImConnectorStore((state) => state.refresh);
  const connectIm = useImConnectorStore((state) => state.connect);
  const disconnectIm = useImConnectorStore((state) => state.disconnect);
  const org = useOrgMcpConnections();

  const refreshAll = useCallback(async () => {
    const target = await resolveManagedConnection();
    setEngine(target);
    if (target.ok) {
      const result = await target.client.listMcp(target.workspaceId).catch(() => null);
      setMcpItems(result?.items ?? []);
    } else {
      setMcpItems([]);
    }
    await refreshIm().catch(() => undefined);
    setLoading(false);
  }, [refreshIm]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const entries = useMemo(
    () => filterConnectorCatalog(CONNECTOR_CATALOG, { filter, matches: (entry) => queryMatches(entry, props.query) }),
    [filter, props.query],
  );

  const connectedTotal = useMemo(
    () => countConnected(CONNECTOR_CATALOG, mcpItems, imStates) + org.connections.filter((c) => c.connectedForMe || (c.credentialMode === "shared" && c.connected)).length,
    [mcpItems, imStates, org.connections],
  );

  const detailEntry = detailId ? CONNECTOR_CATALOG.find((entry) => entry.id === detailId) ?? null : null;

  function statusOf(entry: ConnectorCatalogEntry): ConnectorConnectionStatus {
    return connectorStatus(entry, mcpItems, imStates);
  }

  function requireEngine(): Extract<EngineTarget, { ok: true }> | null {
    if (!engine) {
      setNotice(connectorsText(dict, "connectors.blocked.no-server"));
      return null;
    }
    if (!engine.ok) {
      setNotice(connectorsText(dict, BLOCKED_KEY[engine.reason]));
      return null;
    }
    return engine;
  }

  async function startManagedOAuth(entry: ConnectorCatalogEntry) {
    const target = requireEngine();
    if (!target) return;
    const mcpEntry = resolveConnectorMcpEntry(entry);
    if (!mcpEntry) return;
    const existing = mcpItems.find((item) => item.name === entry.serverName);
    const mode = existing?.managedOAuth ? "reconnect" : "add";
    const plan = planManagedConnect({
      mode,
      serverName: entry.serverName ?? "",
      url: mcpEntry.url,
      entryType: mcpEntry.type,
      isRemoteWorkspace: false,
      hasWritableServer: true,
      oauth: mcpEntry.oauthConfig,
    });
    if (!plan.ok) {
      setNotice(connectorsText(dict, BLOCKED_KEY[plan.reason]));
      return;
    }
    setNotice(undefined);
    const outcome = await runManagedOAuthConnect(plan, {
      start: () => (plan.mode === "add"
        ? target.client.addManagedMcp(target.workspaceId, plan.payload)
        : target.client.connectManagedMcp(target.workspaceId, plan.serverName)),
      poll: () => target.client.getManagedMcp(target.workspaceId, plan.serverName),
      openAuthorizeUrl: openManagedAuthorizeUrl,
    }).catch((error: unknown) => ({
      ok: false as const,
      phase: "failed" as const,
      error: error instanceof Error ? error.message : String(error),
    }));
    await refreshAll();
    if (outcome.ok) {
      toast.success(`${entry.name} · ${connectorsText(dict, "connectors.status.connected")}`);
      return;
    }
    setNotice(connectorsText(dict, "connectors.oauth.failed", { message: outcome.error }));
    if (outcome.phase === "pending") {
      toast(`${entry.name} · ${connectorsText(dict, "connectors.oauth.pending")}`);
    }
  }

  async function addLocalMcp(entry: ConnectorCatalogEntry) {
    const target = requireEngine();
    if (!target) return;
    const mcpEntry = resolveConnectorMcpEntry(entry);
    if (!mcpEntry?.url) {
      setNotice(connectorsText(dict, BLOCKED_KEY["missing-url"]));
      return;
    }
    // 与设置页 connectMcp() 对「远端、无 header、oauth:false」这条路径写出的配置完全一致。
    await target.client.addMcp(target.workspaceId, {
      name: entry.serverName ?? entry.id,
      config: { type: "remote", enabled: true, url: mcpEntry.url },
    }).catch((error: unknown) => {
      setNotice(connectorsText(dict, "connectors.oauth.failed", {
        message: error instanceof Error ? error.message : String(error),
      }));
    });
    await refreshAll();
  }

  async function connect(entry: ConnectorCatalogEntry) {
    setBusyId(entry.id);
    try {
      if (entry.wiring === "mcp-oauth") await startManagedOAuth(entry);
      else await addLocalMcp(entry);
    } finally {
      setBusyId(null);
    }
  }

  async function connectWebhook(entry: ConnectorCatalogEntry, values: { webhookUrl: string; token?: string }) {
    if (!entry.platform) return;
    setBusyId(entry.id);
    try {
      await connectIm(entry.platform, values.webhookUrl, values.token);
      const state = useImConnectorStore.getState().states.find((s) => s.id === entry.platform);
      if (state?.status === "connected") {
        toast.success(connectorsText(dict, "connectors.im.success", { name: entry.name }));
        setDetailId(null);
      } else {
        setNotice(connectorsText(dict, "connectors.im.failed"));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function disconnect(entry: ConnectorCatalogEntry) {
    setBusyId(entry.id);
    try {
      if (entry.wiring === "im-webhook" && entry.platform) {
        await disconnectIm(entry.platform);
        toast(connectorsText(dict, "connectors.im.disconnected", { name: entry.name }));
        setDetailId(null);
        return;
      }
      const target = requireEngine();
      if (!target || !entry.serverName) return;
      await target.client.removeMcp(target.workspaceId, entry.serverName).catch(() => undefined);
      await refreshAll();
    } finally {
      setBusyId(null);
    }
  }

  const chipOptions = CONNECTOR_FILTERS.map((id) => ({
    id,
    label: filterLabel(dict, id),
    count: id === "all"
      ? CONNECTOR_CATALOG.length
      : CONNECTOR_CATALOG.filter((entry) => entry.wiring === id).length,
  }));

  return (
    <div className="space-y-5" data-test-id="marketplace-panel-connectors-body">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MarketplaceChipRail
          options={chipOptions}
          value={filter}
          onChange={(id) => setFilter(id as "all" | ConnectorWiring)}
          ariaLabel={connectorsText(dict, "connectors.detail.backends")}
        />
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span>{connectorsText(dict, "connectors.status.connected")} {connectedTotal}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void refreshAll()}
            disabled={loading}
            data-test-id="connectors-refresh"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {connectorsText(dict, "connectors.refresh")}
          </Button>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{connectorsText(dict, "connectors.empty")}</p>
      ) : (
        <MarketplaceCardGrid>
          {entries.map((entry) => {
            const status = statusOf(entry);
            const statusTag = statusTagLabel(dict, status);
            const addable = isConnectorAddable(entry) && isConnectorResolved(entry);
            const connected = isConnectedStatus(status);
            return (
              <MarketplaceCard
                key={entry.id}
                testId={`connector-card-${entry.id}`}
                iconSrc={entry.iconSrc}
                icon={entry.iconSrc ? undefined : <Link2 />}
                iconAlt={entry.name}
                title={entry.name}
                description={entry.description}
                statusDot={connected}
                tags={statusTag ? [statusTag] : undefined}
                onClick={() => {
                  setNotice(undefined);
                  setDetailId(entry.id);
                }}
                action={connected ? (
                  <button
                    type="button"
                    aria-label={connectorsText(dict, "connectors.detail.try")}
                    title={connectorsText(dict, "connectors.detail.try")}
                    onClick={(event) => {
                      event.stopPropagation();
                      const [firstExample] = entry.examples;
                      if (firstExample) props.onTryExample(firstExample);
                    }}
                    className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors hover:bg-muted-foreground/15 hover:text-foreground"
                    data-test-id={`connector-try-${entry.id}`}
                  >
                    <MessageSquareText className="size-4" />
                  </button>
                ) : connectorShowsAdd(entry, status, addable) ? (
                  <MarketplaceAddButton
                    label={connectorsText(dict, "connectors.action.add")}
                    onClick={() => {
                      setNotice(undefined);
                      setDetailId(entry.id);
                    }}
                  />
                ) : null}
              />
            );
          })}
        </MarketplaceCardGrid>
      )}

      {org.connections.length > 0 ? (
        <section className="space-y-3">
          <MarketplaceSectionHeader title={connectorsText(dict, "connectors.wiring.oauth-hosted")} />
          <MarketplaceCardGrid>
            {org.connections.map((connection) => {
              const cardState = resolveOrgMcpConnectionCardState(connection);
              const busy = org.connectingId === connection.id || org.disconnectingId === connection.id;
              return (
                <MarketplaceCard
                  key={connection.id}
                  testId={`connector-hosted-${connection.id}`}
                  icon={<Link2 />}
                  title={connection.name}
                  description={t(cardState.descriptionKey)}
                  statusDot={cardState.connected}
                  action={busy ? (
                    <span className="flex size-7 items-center justify-center">
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    </span>
                  ) : (
                    <Button
                      variant={cardState.connected ? "ghost" : "outline"}
                      size="sm"
                      onClick={() => void (cardState.connected
                        ? org.disconnect(connection.id)
                        : org.connect(connection.id))}
                      data-test-id={`connector-hosted-action-${connection.id}`}
                    >
                      {t(cardState.actionLabelKey)}
                    </Button>
                  )}
                />
              );
            })}
          </MarketplaceCardGrid>
        </section>
      ) : null}

      {org.error ? (
        <p className="text-[13px] text-destructive">
          {connectorsText(dict, "connectors.hosted.loadFailed", { message: org.error })}
        </p>
      ) : null}

      {notice ? (
        <p className="rounded-lg bg-destructive/10 p-3 text-[13px] text-destructive" data-test-id="connectors-notice">
          {notice}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/60 px-4 py-3">
        <p className="text-[13px] text-muted-foreground">{connectorsText(dict, "connectors.providers.moved")}</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={props.onOpenCustomConnector} data-test-id="connectors-custom">
            <Settings2 className="size-3.5" />
            {connectorsText(dict, "connectors.custom")}
          </Button>
        </div>
      </div>

      <ConnectorDetailDialog
        key={detailEntry?.id ?? "none"}
        open={Boolean(detailEntry)}
        onOpenChange={(open) => {
          if (!open) setDetailId(null);
        }}
        entry={detailEntry}
        status={detailEntry ? statusOf(detailEntry) : "disconnected"}
        busy={Boolean(detailEntry && busyId === detailEntry.id)}
        notice={notice}
        onConnect={() => {
          if (!detailEntry) return;
          if (!canInstallLocallyFromMarketplace(detailEntry)) {
            props.onOpenCustomConnector();
            return;
          }
          void connect(detailEntry);
        }}
        onConnectWebhook={(values) => {
          if (detailEntry) void connectWebhook(detailEntry, values);
        }}
        onDisconnect={() => {
          if (detailEntry) void disconnect(detailEntry);
        }}
        onTryExample={(prompt) => {
          props.onTryExample(prompt);
          setDetailId(null);
        }}
      />
    </div>
  );
}
