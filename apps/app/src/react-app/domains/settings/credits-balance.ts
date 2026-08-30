/** @jsxImportSource react */
import { useCallback, useEffect, useState } from "react";

import { createDenClient, readDenSettings, type DenCreditsBalance } from "@/app/lib/den";

export type CreditsBalanceState = {
  /**
   * signed-out means there is no org/token to ask, which is different from a
   * failed request — the hub shows a sign-in prompt only for the first.
   */
  status: "signed-out" | "loading" | "ready" | "error";
  balance: DenCreditsBalance | null;
};

export function useCreditsBalance(): CreditsBalanceState & { refresh: () => Promise<void> } {
  const [state, setState] = useState<CreditsBalanceState>({ status: "signed-out", balance: null });

  const refresh = useCallback(async () => {
    const settings = readDenSettings();
    const orgId = settings.activeOrgId?.trim();
    const token = settings.authToken?.trim();
    if (!orgId || !token) {
      setState({ status: "signed-out", balance: null });
      return;
    }

    setState((previous) => ({ status: "loading", balance: previous.balance }));
    try {
      const balance = await createDenClient({ baseUrl: settings.baseUrl, token }).getCreditsBalance(orgId);
      setState({ status: "ready", balance });
    } catch {
      setState({ status: "error", balance: null });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { ...state, refresh };
}
