import { Fragment, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2, Save, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AdminEmpty } from "@/components/admin-empty";
import { adminKeys, useAdminPlans } from "@/hooks/use-admin-data";
import { saveAdminPlans } from "@/lib/admin.functions";
import { PLAN_CATEGORIES, type AdminPlanRow } from "@/lib/wallet-logic";
import { errorText, naira, networkLabel } from "./format";
import { cn } from "@/lib/utils";

const NETWORKS = [
  { id: 1, label: "MTN" },
  { id: 2, label: "Airtel" },
  { id: 4, label: "Glo" },
  { id: 3, label: "9mobile" },
];

const categoryRank = (category: string) => {
  const index = (PLAN_CATEGORIES as readonly string[]).indexOf(category);
  return index === -1 ? PLAN_CATEGORIES.length : index;
};

type Edit = { appPrice?: string; active?: boolean };

export function DataPricingSection() {
  const plans = useAdminPlans();
  const queryClient = useQueryClient();
  const save = useServerFn(saveAdminPlans);
  const [network, setNetwork] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [category, setCategory] = useState("all");
  const [markup, setMarkup] = useState("");
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [notice, setNotice] = useState("");

  const rows = plans.data?.rows ?? [];
  const current = (row: AdminPlanRow) => {
    const edit = edits[row.key];
    const appMinor = edit?.appPrice !== undefined ? Math.round(Number(edit.appPrice) * 100) : row.appPriceMinor;
    return { appMinor, active: edit?.active ?? row.active };
  };
  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (row.networkId !== network) return false;
      if (category !== "all" && row.category !== category) return false;
      const active = edits[row.key]?.active ?? row.active;
      if (filter === "active" && !active) return false;
      if (filter === "inactive" && active) return false;
      return !query || row.name.toLowerCase().includes(query) || String(row.planId).includes(query);
    }).sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || a.apiPriceMinor - b.apiPriceMinor);
  }, [rows, network, category, search, filter, edits]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) if (row.networkId === network) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => categoryRank(a[0]) - categoryRank(b[0]));
  }, [rows, network]);

  const editedKeys = Object.keys(edits);
  const mutation = useMutation({
    mutationFn: async () => {
      const payload = rows.filter((row) => edits[row.key]).map((row) => {
        const { appMinor, active } = current(row);
        if (!Number.isSafeInteger(appMinor) || appMinor <= 0) throw new Error(`Enter a valid selling price for ${row.name}.`);
        return { networkId: row.networkId, planId: row.planId, name: row.name, networkName: networkLabel(row.networkName, row.networkId),
          apiPriceMinor: row.apiPriceMinor, appPriceMinor: appMinor, active };
      });
      return save({ data: { plans: payload } });
    },
    onSuccess: async (result) => {
      setEdits({});
      setNotice(`${result.saved} plan${result.saved === 1 ? "" : "s"} saved. Customers now see the updated list.`);
      await queryClient.invalidateQueries({ queryKey: adminKeys.plans });
    },
    onError: (error) => setNotice(errorText(error)),
  });

  const edit = (key: string, change: Edit) => { setNotice(""); setEdits((prev) => ({ ...prev, [key]: { ...prev[key], ...change } })); };
  const applyMarkup = () => {
    const amount = Number(markup);
    if (!Number.isFinite(amount) || amount < 0) { setNotice("Enter a markup in naira, e.g. 20."); return; }
    setEdits((prev) => {
      const next = { ...prev };
      for (const row of shown) next[row.key] = { ...next[row.key], appPrice: ((row.apiPriceMinor + Math.round(amount * 100)) / 100).toFixed(2) };
      return next;
    });
    setNotice(`Markup of ₦${amount} applied to ${shown.length} plans. Press Save to publish.`);
  };
  const activateShown = (active: boolean) => setEdits((prev) => {
    const next = { ...prev };
    for (const row of shown) next[row.key] = { ...next[row.key], active };
    return next;
  });

  const activeCount = rows.filter((row) => row.networkId === network && current(row).active).length;

  return (
    <section className="mt-6 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Plans from SMEPlug" value={String(rows.filter((r) => r.availableAtProvider).length)} />
        <Stat label="Active in app" value={String(rows.filter((r) => current(r).active).length)} />
        <Stat label="Unsaved changes" value={String(editedKeys.length)} />
      </div>

      {plans.data?.providerError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          SMEPlug plans could not be fetched: {plans.data.providerError}
        </p>
      )}
      {plans.error && <p role="alert" className="text-sm text-destructive">{errorText(plans.error)}</p>}

      <div role="tablist" aria-label="Network" className="flex flex-wrap gap-2">
        {NETWORKS.map((item) => (
          <button key={item.id} role="tab" type="button" aria-selected={network === item.id} onClick={() => { setNetwork(item.id); setCategory("all"); }}
            className={cn("rounded-full border px-4 py-2 text-sm font-medium", network === item.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground")}>
            {item.label}
          </button>
        ))}
      </div>

      {categories.length > 0 && (
        <div role="group" aria-label="Plan category" className="flex flex-wrap gap-2">
          {[["all", categories.reduce((sum, [, count]) => sum + count, 0)] as const, ...categories].map(([id, count]) => (
            <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}
              className={cn("rounded-md border px-3 py-1.5 text-xs font-medium", category === id ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground")}>
              {id === "all" ? "All categories" : id} <span className="tabular-nums opacity-70">{count}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 grow sm:max-w-xs">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input aria-label="Search plans" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search plans…"
            className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <select aria-label="Filter plans" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          <option value="all">All plans</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </select>
        <div className="flex items-center gap-2">
          <input aria-label="Markup in naira" value={markup} onChange={(e) => setMarkup(e.target.value)} inputMode="decimal" placeholder="Markup ₦"
            className="h-10 w-28 rounded-md border border-input bg-card px-3 text-sm" />
          <Button variant="outline" size="sm" onClick={applyMarkup} disabled={!shown.length}>Apply to shown</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Button variant="outline" size="sm" onClick={() => activateShown(true)} disabled={!shown.length}>Activate shown</Button>
          <Button variant="outline" size="sm" onClick={() => activateShown(false)} disabled={!shown.length}>Deactivate shown</Button>
          <Button variant="outline" size="sm" disabled={plans.isFetching} onClick={() => void plans.refetch()}>
            {plans.isFetching ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Fetch from SMEPlug
          </Button>
          <Button size="sm" disabled={!editedKeys.length || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Save changes
          </Button>
        </div>
      </div>

      {notice && <p role="status" className="text-sm font-medium text-primary">{notice}</p>}

      <div className="overflow-x-auto border-y border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>
              {["Plan", "API price", "App price (₦)", "Profit", "Active"].map((column) => (
                <th key={column} className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {shown.length === 0 ? (
              <tr><td colSpan={5}><AdminEmpty title={plans.isLoading ? "Fetching plans from SMEPlug…" : "No plans match"} description="Plans come live from SMEPlug. Set a selling price and activate the ones customers should see." /></td></tr>
            ) : shown.map((row, index) => {
              const { appMinor, active } = current(row);
              const margin = appMinor - row.apiPriceMinor;
              const startsGroup = index === 0 || shown[index - 1]?.category !== row.category;
              return (
                <Fragment key={row.key}>
                {startsGroup && (
                  <tr className="bg-muted/60">
                    <th colSpan={5} scope="colgroup" className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-foreground">
                      {row.category} <span className="font-normal normal-case text-muted-foreground">· {shown.filter((r) => r.category === row.category).length} plans</span>
                    </th>
                  </tr>
                )}
                <tr className={edits[row.key] ? "bg-accent/40" : undefined}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{row.name}</div>
                    <div className="text-xs text-muted-foreground">
                      ID {row.planId}{!row.availableAtProvider && " · no longer offered by SMEPlug"}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{naira(row.apiPriceMinor)}</td>
                  <td className="px-4 py-3">
                    <input aria-label={`App price for ${row.name}`} inputMode="decimal" className="h-9 w-28 rounded-md border border-input bg-background px-2 text-sm tabular-nums"
                      value={edits[row.key]?.appPrice ?? (row.appPriceMinor / 100).toFixed(2)}
                      onChange={(e) => edit(row.key, { appPrice: e.target.value })} />
                  </td>
                  <td className={cn("whitespace-nowrap px-4 py-3 tabular-nums", margin < 0 ? "text-destructive" : "text-primary")}>
                    {Number.isFinite(margin) ? naira(margin) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Switch aria-label={`Activate ${row.name}`} checked={active} onCheckedChange={(value) => edit(row.key, { active: value })} />
                  </td>
                </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {activeCount} active of {rows.filter((r) => r.networkId === network).length} {NETWORKS.find((n) => n.id === network)?.label} plans. Only active plans appear in the customer app, at your app price.
      </p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
