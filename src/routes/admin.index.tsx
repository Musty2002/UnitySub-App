import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Receipt, RefreshCw, TrendingUp, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminEmpty } from "@/components/admin-empty";
import { useAdminLive } from "@/lib/admin-live";
import { useAdminOverview } from "@/hooks/use-admin-data";
import { naira } from "@/components/admin/format";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [
      { title: "Admin Dashboard | UNITYSUB" },
      {
        name: "description",
        content:
          "UNITYSUB administration dashboard for users, wallets, transactions and digital services.",
      },
      { property: "og:title", content: "Admin Dashboard | UNITYSUB" },
      {
        property: "og:description",
        content: "UNITYSUB users, wallet balances and transaction activity overview.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminDashboard,
});

function formatShortDate(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function AdminDashboard() {
  const { users, stats, loadingRecords, connectionError, refreshRecords } = useAdminLive();
  const overview = useAdminOverview();
  const ledger = overview.data?.stats;
  const txCount = overview.data?.transactions.length;

  const kpis = [
    {
      title: "Total Users",
      value: loadingRecords && users.length === 0 ? "…" : String(stats.totalUsers),
      icon: Users,
      color: "bg-admin-blue-soft text-admin-blue",
      unit: stats.newToday > 0 ? `+${stats.newToday} joined today` : "Live registered accounts",
    },
    {
      title: "Total Wallet Balance",
      value: ledger ? naira(ledger.totalBalanceMinor) : "…",
      icon: Wallet,
      color: "bg-admin-green-soft text-primary",
      unit: "Across all customer wallets",
    },
    {
      title: "Total Transactions",
      value: txCount === undefined ? "…" : String(txCount),
      icon: Receipt,
      color: "bg-admin-violet-soft text-admin-violet",
      unit: ledger ? `${ledger.pendingOrders} data orders pending` : "Wallet ledger",
    },
    {
      title: "Data Sales Today",
      value: ledger ? naira(ledger.salesTodayMinor) : "…",
      icon: TrendingUp,
      color: "bg-admin-gold-soft text-admin-warning",
      unit: ledger ? `Total profit ${naira(ledger.profitMinor)}` : "Delivered orders · NGN",
    },
  ];

  const recentUsers = users.slice(0, 5);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Live UNITYSUB user records and administration overview
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={loadingRecords}
          onClick={() => { void refreshRecords(); void overview.refetch(); }}
        >
          <RefreshCw className={loadingRecords ? "size-4 animate-spin" : "size-4"} />
          Refresh
        </Button>
      </div>

      {connectionError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {connectionError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((stat) => (
          <article
            key={stat.title}
            className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-5"
          >
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">{stat.title}</p>
              <p className="my-3 text-3xl font-bold tabular-nums">{stat.value}</p>
              <p className="text-xs text-muted-foreground">{stat.unit}</p>
            </div>
            <div
              className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${stat.color}`}
            >
              <stat.icon className="size-5" />
            </div>
          </article>
        ))}
      </div>

      <div className="grid gap-8 xl:grid-cols-2">
        <section className="min-w-0">
          <h2 className="mb-4 text-lg font-semibold">Live Account Summary</h2>
          <div className="divide-y divide-border border-y border-border">
            {[
              { label: "Total Registered Users", value: String(stats.totalUsers) },
              { label: "New Sign-Ups Today", value: String(stats.newToday) },
              { label: "Profiles With Phone Number", value: String(stats.withPhone) },
              { label: "States Represented", value: String(stats.statesCount) },
            ].map((row) => (
              <div key={row.label} className="flex justify-between gap-3 py-4 text-sm">
                <span className="text-muted-foreground">{row.label}</span>
                <span className="font-semibold tabular-nums">
                  {loadingRecords && users.length === 0 ? "…" : row.value}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="min-w-0">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Recent Users</h2>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/$section" params={{ section: "users" }}>
                View all
                <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="border-y border-border">
            {recentUsers.length === 0 ? (
              <AdminEmpty
                title={loadingRecords ? "Loading live user records…" : "No registered users yet"}
              />
            ) : (
              <div className="divide-y divide-border">
                {recentUsers.map((record) => (
                  <div
                    key={record.id}
                    className="flex items-center justify-between gap-3 py-3.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{record.displayName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {record.email || "No email"}
                        {record.phoneNumber ? ` · ${record.phoneNumber}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatShortDate(record.createdAt ?? record.updatedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="border-t border-border pt-6">
        <h2 className="mb-4 text-lg font-semibold">Management</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { slug: "users", label: "Users", icon: Users },
            { slug: "wallets", label: "Wallets", icon: Wallet },
            { slug: "data-pricing", label: "Data Pricing", icon: TrendingUp },
          ].map((item) => (
            <Button
              key={item.slug}
              variant="outline"
              asChild
              className="h-14 justify-start bg-card"
            >
              <Link to="/admin/$section" params={{ section: item.slug }}>
                <item.icon className="text-primary" />
                {item.label}
                <ArrowRight className="ml-auto text-muted-foreground" />
              </Link>
            </Button>
          ))}
        </div>
      </section>
    </>
  );
}
