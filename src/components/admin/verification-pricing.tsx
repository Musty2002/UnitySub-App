import { Fragment, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CloudDownload, Loader2, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AdminEmpty } from "@/components/admin-empty";
import { adminKeys, useAdminIdentityRequests, useAdminVerificationServices } from "@/hooks/use-admin-data";
import { checkAdminIdentityRequest, refundAdminIdentityRequest, saveAdminVerificationServices, syncAdminVerificationPrices } from "@/lib/admin.functions";
import { VERIFICATION_CATEGORIES, type AdminVerificationRow } from "@/lib/verification-logic";
import { errorText, naira, shortDate } from "./format";
import { StatusBadge } from "./status-badge";
import { cn } from "@/lib/utils";

type Edit = { apiCost?: string; appPrice?: string; active?: boolean };
const toMinor = (text: string) => (text.trim() === "" ? 0 : Math.round(Number(text) * 100));

export function VerificationPricingSection() {
  const services = useAdminVerificationServices();
  const queryClient = useQueryClient();
  const save = useServerFn(saveAdminVerificationServices);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [notice, setNotice] = useState("");
  const rows = services.data?.rows ?? [];

  const current = (row: AdminVerificationRow) => {
    const edit = edits[row.id];
    return {
      apiCostMinor: edit?.apiCost !== undefined ? toMinor(edit.apiCost) : row.apiCostMinor,
      appPriceMinor: edit?.appPrice !== undefined ? toMinor(edit.appPrice) : row.appPriceMinor,
      active: edit?.active ?? row.active,
    };
  };
  const edit = (id: string, change: Edit) => { setNotice(""); setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...change } })); };

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = rows.filter((row) => edits[row.id]).map((row) => {
        const value = current(row);
        if (!Number.isSafeInteger(value.apiCostMinor) || value.apiCostMinor < 0) throw new Error(`Enter a valid API cost for ${row.label}.`);
        if (!Number.isSafeInteger(value.appPriceMinor) || value.appPriceMinor < 0) throw new Error(`Enter a valid selling price for ${row.label}.`);
        if (value.active && value.appPriceMinor <= 0) throw new Error(`Set a selling price for ${row.label} before activating it.`);
        return { id: row.id, ...value };
      });
      return save({ data: { services: payload } });
    },
    onSuccess: async (result) => {
      setEdits({});
      setNotice(`${result.saved} service${result.saved === 1 ? "" : "s"} saved. Customers now see the updated prices.`);
      await queryClient.invalidateQueries({ queryKey: adminKeys.verification });
    },
    onError: (error) => setNotice(errorText(error)),
  });
  const sync = useServerFn(syncAdminVerificationPrices);
  const syncMutation = useMutation({
    mutationFn: () => sync(),
    onSuccess: async (result) => {
      setEdits((prev) => Object.fromEntries(Object.entries(prev).map(([id, { apiCost: _apiCost, ...rest }]) => [id, rest]).filter(([, rest]) => Object.keys(rest as Edit).length)) as Record<string, Edit>);
      setNotice(result.updated ? `API cost updated for ${result.updated} service${result.updated === 1 ? "" : "s"} from IDFixer's price list.` : "IDFixer's price list had no matching services.");
      await queryClient.invalidateQueries({ queryKey: adminKeys.verification });
    },
    onError: (error) => setNotice(errorText(error)),
  });

  const balance = services.data?.providerBalanceMinor;
  const activeCount = rows.filter((row) => current(row).active).length;

  return (
    <section className="mt-6 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="IDFixer wallet balance" value={balance === null || balance === undefined ? "—" : naira(balance)} />
        <Stat label="Active services" value={String(activeCount)} />
        <Stat label="Unsaved changes" value={String(Object.keys(edits).length)} />
      </div>

      {services.data?.providerError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{services.data.providerError}</p>
      )}
      {services.error && <p role="alert" className="text-sm text-destructive">{errorText(services.error)}</p>}

      <p className="text-sm text-muted-foreground">
        API cost is what IDFixer charges your IDFixer wallet for each successful request. Press “Sync API prices” to copy it from IDFixer's live price list,
        then set the price customers pay. CAC registrations are filed by your team: the synced cost is IDFixer's filing price as a guide, so change it if your own cost differs.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={services.isFetching} onClick={() => void services.refetch()}>
          {services.isFetching ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Refresh
        </Button>
        <Button variant="outline" size="sm" disabled={syncMutation.isPending} onClick={() => syncMutation.mutate()}>
          {syncMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <CloudDownload className="size-4" />}
          Sync API prices
        </Button>
        <Button size="sm" className="sm:ml-auto" disabled={!Object.keys(edits).length || mutation.isPending} onClick={() => mutation.mutate()}>
          {mutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save changes
        </Button>
      </div>

      {notice && <p role="status" className="text-sm font-medium text-primary">{notice}</p>}

      <div className="overflow-x-auto border-y border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>
              {["Service", "API cost (₦)", "App price (₦)", "Profit", "Active"].map((column) => (
                <th key={column} className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {rows.length === 0 ? (
              <tr><td colSpan={5}><AdminEmpty title={services.isLoading ? "Loading verification services…" : "No services"} description="NIN, BVN and CAC services." /></td></tr>
            ) : VERIFICATION_CATEGORIES.map((category) => (
              <Fragment key={category}>
                <tr className="bg-muted/60">
                  <th colSpan={5} scope="colgroup" className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-foreground">{category}</th>
                </tr>
                {rows.filter((row) => row.category === category).map((row) => {
                  const value = current(row);
                  const margin = value.appPriceMinor - value.apiCostMinor;
                  return (
                    <tr key={row.id} className={edits[row.id] ? "bg-accent/40" : undefined}>
                      <td className="px-4 py-3">
                        <div className="font-medium">{row.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {MODE_NOTE[row.mode]}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <input aria-label={`API cost for ${row.label}`} inputMode="decimal" className="h-9 w-28 rounded-md border border-input bg-background px-2 text-sm tabular-nums"
                          value={edits[row.id]?.apiCost ?? (row.apiCostMinor / 100).toFixed(2)} onChange={(e) => edit(row.id, { apiCost: e.target.value })} />
                      </td>
                      <td className="px-4 py-3">
                        <input aria-label={`App price for ${row.label}`} inputMode="decimal" className="h-9 w-28 rounded-md border border-input bg-background px-2 text-sm tabular-nums"
                          value={edits[row.id]?.appPrice ?? (row.appPriceMinor / 100).toFixed(2)} onChange={(e) => edit(row.id, { appPrice: e.target.value })} />
                      </td>
                      <td className={cn("whitespace-nowrap px-4 py-3 tabular-nums", margin < 0 ? "text-destructive" : "text-primary")}>
                        {Number.isFinite(margin) ? naira(margin) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <Switch aria-label={`Activate ${row.label}`} checked={value.active} onCheckedChange={(next) => edit(row.id, { active: next })} />
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Only active services can be bought in the customer app, at your app price. Lookups IDFixer could not complete are refunded to the customer automatically.
      </p>
      <IdentityRequests />
    </section>
  );
}

const MODE_NOTE: Record<AdminVerificationRow["mode"], string> = {
  instant: "IDFixer · slip delivered instantly",
  async: "IDFixer · result within minutes",
  manual: "IDFixer · processed by their team",
  registration: "Customer fills a form · your team files it (see CAC Applications)",
};

function IdentityRequests() {
  const requests = useAdminIdentityRequests();
  const queryClient = useQueryClient();
  const check = useServerFn(checkAdminIdentityRequest);
  const refund = useServerFn(refundAdminIdentityRequest);
  const [notice, setNotice] = useState("");
  const done = async (text: string) => {
    setNotice(text);
    await Promise.all([queryClient.invalidateQueries({ queryKey: adminKeys.identityRequests }), queryClient.invalidateQueries({ queryKey: adminKeys.overview })]);
  };
  const action = useMutation({
    mutationFn: async (input: { kind: "check" | "refund"; uid: string; reference: string }) => {
      const data = { uid: input.uid, reference: input.reference };
      if (input.kind === "refund") { const result = await refund({ data }); return `${naira(result.refundedMinor)} was returned to the customer's wallet.`; }
      const result = await check({ data });
      return `Status: ${result.status}. ${result.message}`;
    },
    onSuccess: done,
    onError: (error) => setNotice(errorText(error)),
  });
  const rows = requests.data?.rows ?? [];
  return (
    <div className="space-y-3 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Customer requests</h2>
        <Button variant="outline" size="sm" className="ml-auto" disabled={requests.isFetching} onClick={() => void requests.refetch()}>
          <RefreshCw className={requests.isFetching ? "size-4 animate-spin" : "size-4"} /> Refresh
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        A request marked “review” was paid for but IDFixer's answer never arrived. Check it in your IDFixer transaction history, then refund the customer if nothing was delivered.
      </p>
      {requests.error && <p role="alert" className="text-sm text-destructive">{errorText(requests.error)}</p>}
      {notice && <p role="status" className="text-sm font-medium text-primary">{notice}</p>}
      <div className="overflow-x-auto border-y border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>{["Customer", "Service", "Amount", "Status", "Date", ""].map((column, index) => <th key={index} className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground">{column}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {rows.length === 0 ? (
              <tr><td colSpan={6}><AdminEmpty title={requests.isLoading ? "Loading requests…" : "No requests yet"} description="Slips and retrievals customers buy appear here." /></td></tr>
            ) : rows.map((row) => {
              const open = ["pending", "processing", "review"].includes(row.status);
              return (
                <tr key={`${row.uid}/${row.reference}`}>
                  <td className="px-4 py-3"><div className="font-medium">{row.userName}</div><div className="text-xs text-muted-foreground">{row.userEmail}</div></td>
                  <td className="px-4 py-3"><div>{row.label}</div><div className="text-xs text-muted-foreground">{row.summary}</div></td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{naira(row.amountMinor)}</td>
                  <td className="px-4 py-3"><StatusBadge status={row.status} /></td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{shortDate(row.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {row.canCheck && <Button variant="outline" size="sm" disabled={action.isPending} onClick={() => action.mutate({ kind: "check", uid: row.uid, reference: row.reference })}>Check status</Button>}
                      {open && <Button variant="outline" size="sm" disabled={action.isPending} onClick={() => { if (window.confirm(`Refund ${naira(row.amountMinor)} to ${row.userName}?`)) action.mutate({ kind: "refund", uid: row.uid, reference: row.reference }); }}>Refund</Button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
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
