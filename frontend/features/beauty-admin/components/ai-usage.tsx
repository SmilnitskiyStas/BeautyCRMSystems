"use client";

import { useId } from "react";
import { useFormat, useT } from "@/lib/i18n";
import { useAiUsage } from "../hooks/use-beauty-admin";
import { monthIn } from "../ai-settings/messages";
import type { AiRoleId } from "../types";
import { Table, TD } from "./ui";

const money = (n: number, cur: string) => `${cur === "USD" ? "$" : ""}${n.toFixed(2).replace(".", ",")}${cur === "USD" ? "" : ` ${cur}`}`;
/** Використання за поточний місяць (UTC) і ліміти (§20.9 п. 7). */
export function AiUsageBlock({ roleLabels }: { roleLabels: Record<AiRoleId, string> }) {
  const t = useT("aiSettings");
  const f = useFormat();
  const nf = (n: number) => f.number(n);
  const q = useAiUsage(6);
  const id = useId();
  if (q.isPending) return <p role="status" className="text-sm text-(--muted)">{t("usage.loading")}</p>;
  if (q.isError || !q.data) return <p role="alert" className="text-sm text-[#8A1F1F]">{t("usage.loadFailed")}</p>;
  const u = q.data;
  const tokens = u.current.inputTokens + u.current.outputTokens;
  const tl = u.limits.monthlyTokens;
  const rl = u.limits.monthlyRequests;
  const pct = (n: number, max: number) => Math.min(100, Math.round((n / max) * 100));
  const month = monthIn(u.period.from, t);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-tok`} className="text-sm">
          {tl !== null
            ? t("usage.tokensOf", { used: nf(tokens), limit: nf(tl), pct: pct(tokens, tl), month })
            : t("usage.tokensNoLimit", { used: nf(tokens), month })}
        </label>
        {tl !== null ? <progress id={`${id}-tok`} value={tokens} max={tl} className="h-3 w-full" /> : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-req`} className="text-sm">
          {rl !== null
            ? t("usage.requestsOf", { used: nf(u.current.requests), limit: nf(rl), pct: pct(u.current.requests, rl) })
            : t("usage.requestsNoLimit", { used: nf(u.current.requests) })}
          {u.current.errors > 0 ? t("usage.errors", { count: nf(u.current.errors) }) : ""}
        </label>
        {rl !== null ? <progress id={`${id}-req`} value={u.current.requests} max={rl} className="h-3 w-full" /> : null}
      </div>
      {tl !== null || rl !== null ? <p className="text-[13px] text-(--muted)">{t(`usage.source.${u.limits.source}`)}</p> : null}
      {u.current.estimatedCost !== null ? (
        <p className="text-sm">{t("usage.cost", { cost: money(u.current.estimatedCost, u.current.currency) })}</p>
      ) : null}

      {u.byModel.length > 0 ? (
        <Table headers={[t("usage.scenario"), t("usage.model"), t("usage.requests"), t("usage.tokens"), t("usage.costColumn")]} minWidth={520}>
          {u.byModel.map((r) => (
            <tr key={`${r.role}-${r.provider}-${r.model}-${r.keySource}`} className="border-t border-(--line)">
              <td className={`${TD} font-semibold`}>{roleLabels[r.role]}</td>
              <td className={`${TD} break-all`}>{r.model}</td>
              <td className={TD}>{nf(r.requests)}</td>
              <td className={TD}>
                {nf(r.inputTokens)} / {nf(r.outputTokens)}
              </td>
              <td className={TD}>{r.estimatedCost === null ? "—" : money(r.estimatedCost, u.current.currency)}</td>
            </tr>
          ))}
        </Table>
      ) : null}
    </div>
  );
}
