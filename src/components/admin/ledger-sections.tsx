import { useMemo, useState, type ReactNode } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminEmpty } from "@/components/admin-empty";
import { useAdminOverview } from "@/hooks/use-admin-data";
import { errorText, naira, shortDate, typeLabel } from "./format";
import { StatusBadge } from "./status-badge";

function Table({ columns, children, empty, loading }: { columns: string[]; children: ReactNode[]; empty: string; loading: boolean }) {
  return (
    <div className="overflow-x-auto border-y border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted"><tr>{columns.map((c) => <th key={c} className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground">{c}</th>)}</tr></thead>
        <tbody className="divide-y divide-border bg-card">
          {children.length ? children : <tr><td colSpan={columns.length}><AdminEmpty title={loading ? "Loading live records…" : empty} description="Records update from your Firebase database." /></td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Toolbar({ children, onRefresh, refreshing }: { children?: ReactNode; onRefresh: () => void; refreshing: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {children}
      <Button variant="outline" size="sm" className="sm:ml-auto" disabled={refreshing} onClick={onRefresh}>
        <RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} /> Refresh
      </Button>
    </div>
  );
}

export function TransactionsSection() {
  const overview = useAdminOverview();
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const rows = overview.data?.transactions ?? [];
  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((tx) => (type === "all" || tx.type === type) && (status === "all" || tx.status === status)
      && (!query || [tx.reference, tx.userName, tx.phone, tx.name].some((v) => String(v).toLowerCase().includes(query))));
  }, [rows, search, type, status]);
  return (
    <section className="mt-6 space-y-5">
      {overview.error && <p role="alert" className="text-sm text-destructive">{errorText(overview.error)}</p>}
      <Toolbar onRefresh={() => void overview.refetch()} refreshing={overview.isFetching}>
        <div className="relative min-w-0 grow sm:max-w-sm">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input aria-label="Search transactions" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, user, phone…"
            className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          <option value="all">All types</option>
          {Object.entries(typeLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          <option value="all">All statuses</option><option value="success">Success</option><option value="pending">Pending</option><option value="failed">Failed</option>
        </select>
      </Toolbar>
      <Table columns={["Reference", "User", "Service", "Amount", "Status", "Date"]} empty="No transactions yet" loading={overview.isLoading}>
        {shown.map((tx) => (
          <tr key={`${tx.uid}-${tx.reference}-${tx.createdAt}`}>
            <td className="max-w-48 truncate px-4 py-3 font-mono text-xs">{tx.reference}</td>
            <td className="whitespace-nowrap px-4 py-3">{tx.userName}</td>
            <td className="px-4 py-3"><div>{tx.name || typeLabel[tx.type] || tx.type}</div><div className="text-xs text-muted-foreground">{typeLabel[tx.type] ?? tx.type}{tx.phone ? ` · ${tx.phone}` : ""}</div></td>
            <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">{tx.direction === "credit" ? "+" : "−"}{naira(tx.amountMinor)}</td>
            <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
            <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">{shortDate(tx.createdAt)}</td>
          </tr>
        ))}
      </Table>
      <p className="text-xs text-muted-foreground">Showing {shown.length} of {rows.length} transactions</p>
    </section>
  );
}

export function WalletsSection() {
  const overview = useAdminOverview();
  const users = [...(overview.data?.users ?? [])].sort((a, b) => b.balanceMinor - a.balanceMinor);
  const total = users.reduce((sum, user) => sum + user.balanceMinor, 0);
  return (
    <section className="mt-6 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card label="Total wallet balance" value={naira(total)} />
        <Card label="Funded wallets" value={String(users.filter((u) => u.balanceMinor > 0).length)} />
        <Card label="Customers" value={String(users.length)} />
      </div>
      <Toolbar onRefresh={() => void overview.refetch()} refreshing={overview.isFetching} />
      <Table columns={["Owner", "Email", "Phone", "Balance", "Status"]} empty="No wallets yet" loading={overview.isLoading}>
        {users.map((user) => (
          <tr key={user.id}>
            <td className="px-4 py-3 font-medium">{user.displayName}</td>
            <td className="px-4 py-3 text-muted-foreground">{user.email || "—"}</td>
            <td className="px-4 py-3 text-muted-foreground">{user.phoneNumber || "—"}</td>
            <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{naira(user.balanceMinor)}</td>
            <td className="px-4 py-3 text-xs">{user.blocked ? "Blocked" : "Active"}</td>
          </tr>
        ))}
      </Table>
      <p className="text-xs text-muted-foreground">To add or deduct funds, open the user from the Users page.</p>
    </section>
  );
}

export function ProfitSection() {
  const overview = useAdminOverview();
  const rows = overview.data?.profit ?? [];
  const totals = rows.reduce((acc, row) => ({ revenue: acc.revenue + row.revenueMinor, cost: acc.cost + row.costMinor, profit: acc.profit + row.profitMinor }), { revenue: 0, cost: 0, profit: 0 });
  return (
    <section className="mt-6 space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card label="Revenue (delivered sales)" value={naira(totals.revenue)} />
        <Card label="SMEPlug cost" value={naira(totals.cost)} />
        <Card label="Profit" value={naira(totals.profit)} />
      </div>
      <Toolbar onRefresh={() => void overview.refetch()} refreshing={overview.isFetching} />
      <Table columns={["Service", "Transactions", "Revenue", "Cost", "Profit"]} empty="No delivered sales yet" loading={overview.isLoading}>
        {rows.map((row) => (
          <tr key={row.service}>
            <td className="px-4 py-3 font-medium">{row.service}</td>
            <td className="px-4 py-3 tabular-nums">{row.count}</td>
            <td className="px-4 py-3 tabular-nums">{naira(row.revenueMinor)}</td>
            <td className="px-4 py-3 tabular-nums">{naira(row.costMinor)}</td>
            <td className="px-4 py-3 font-semibold tabular-nums text-primary">{naira(row.profitMinor)}</td>
          </tr>
        ))}
      </Table>
      <p className="text-xs text-muted-foreground">Profit is your app price minus the SMEPlug price recorded at the time of each delivered order.</p>
    </section>
  );
}

export function TopResellersSection() {
  const overview = useAdminOverview();
  const rows = overview.data?.top ?? [];
  return (
    <section className="mt-6 space-y-5">
      <Toolbar onRefresh={() => void overview.refetch()} refreshing={overview.isFetching} />
      <Table columns={["Rank", "Customer", "Transactions", "Volume"]} empty="No delivered sales yet" loading={overview.isLoading}>
        {rows.map((row, index) => (
          <tr key={row.uid}>
            <td className="px-4 py-3 font-semibold">#{index + 1}</td>
            <td className="px-4 py-3">{row.name}</td>
            <td className="px-4 py-3 tabular-nums">{row.count}</td>
            <td className="px-4 py-3 font-semibold tabular-nums">{naira(row.volumeMinor)}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
