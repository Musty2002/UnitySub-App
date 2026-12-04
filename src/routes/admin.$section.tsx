import { createFileRoute, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getAdminDepositSetup } from "@/lib/admin.functions";
import { Copy, Download, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminEmpty } from "@/components/admin-empty";
import { useAdminLive } from "@/lib/admin-live";
import { DataPricingSection } from "@/components/admin/data-pricing";
import { VerificationPricingSection } from "@/components/admin/verification-pricing";
import { CacApplicationsSection } from "@/components/admin/cac-applications";
import { UsersSection } from "@/components/admin/users-admin";
import { ProfitSection, TopResellersSection, TransactionsSection, WalletsSection } from "@/components/admin/ledger-sections";
import { getAdminSection } from "@/lib/admin-sections";

export const Route = createFileRoute("/admin/$section")({
  loader: ({ params }) => {
    const section = getAdminSection(params.section);
    if (!section) throw notFound();
    return { label: section.label };
  },
  head: ({ loaderData }) => {
    const label = loaderData?.label ?? "Unavailable";
    const description = `UNITYSUB administration: ${label.toLowerCase()}.`;
    return {
      meta: [
        { title: `${label} | UNITYSUB Admin` },
        { name: "description", content: description },
        { property: "og:title", content: `${label} | UNITYSUB Admin` },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: AdminSection,
});


function AdminSection() {
  const { section: slug } = Route.useParams();
  const section = getAdminSection(slug);
  if (!section) return null;
  const body = (() => {
    switch (slug) {
      case "settings": return <AdminSettings />;
      case "users": return <UsersSection />;
      case "data-pricing": return <DataPricingSection />;
      case "verification-pricing": return <VerificationPricingSection />;
      case "cac-applications": return <CacApplicationsSection />;
      case "transactions": return <TransactionsSection />;
      case "wallets": return <WalletsSection />;
      case "profit": return <ProfitSection />;
      case "top-resellers": return <TopResellersSection />;
      default: return <Records label={section.label} columns={section.columns ?? []} slug={slug} />;
    }
  })();
  return (
    <div key={slug}>
      <h1 className="text-2xl font-bold">{section.label}</h1>
      <p className="mt-1 text-sm text-muted-foreground">UNITYSUB Administration</p>
      {body}
    </div>
  );
}

function Records({ label, columns, slug }: { label: string; columns: string[]; slug: string }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const statuses =
    slug === "transactions"
      ? ["Completed", "Pending", "Failed"]
      : slug === "wallets"
        ? ["Active", "Inactive"]
        : ["Active", "Pending"];
  return (
    <section className="mt-6">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 grow sm:max-w-sm">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input
            aria-label={`Search ${label.toLowerCase()}`}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${label.toLowerCase()}…`}
            className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          <option value="all">All statuses</option>
          {statuses.map((item) => (
            <option key={item} value={item.toLowerCase()}>
              {item}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          disabled
          className="sm:ml-auto"
          title="No records available to export"
        >
          <Download />
          Export
        </Button>
      </div>
      <div className="overflow-x-auto border-y border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>
              {columns.map((column) => (
                <th
                  key={column}
                  className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={columns.length}>
                <AdminEmpty
                  title={
                    search || status !== "all"
                      ? "No matching records"
                      : `No ${label.toLowerCase()} available`
                  }
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">0 records</p>
    </section>
  );
}

function AdminSettings() {
  const { user, projectId, databaseId, users } = useAdminLive();
  return (
    <div className="mt-8 max-w-3xl space-y-8">
      {[
        {
          title: "Application",
          rows: [
            ["Application name", "UNITYSUB"],
            ["Currency", "NGN · Nigerian Naira"],
            ["Customer app", "Original supplied application"],
          ],
        },
        {
          title: "Connections",
          rows: [
            ["Live user records", `Connected (${users.length} synced)`],
            ["Firebase project", projectId],
            ["Firestore database", databaseId],
            ["Admin sign-in", `Verified (${user?.email ?? "Admin"})`],
            ["Data plans", "SMEPlug (live)"],
            ["Wallet ledger", "Firebase (server-managed)"],
            ["Bank accounts", "StroWallet (Paga and Sterling Bank)"],
            ["Identity services", "IDFixer (NIN, BVN and CAC retrieval)"],
            ["CAC registration", "Reviewed by admin (CAC Applications)"],
          ],
        },
      ].map((group) => (
        <section key={group.title}>
          <h2 className="mb-3 text-lg font-semibold">{group.title}</h2>
          <dl className="divide-y divide-border border-y border-border">
            {group.rows.map(([name, value]) => (
              <div key={name} className="flex flex-wrap justify-between gap-2 py-4 text-sm">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <DepositAlerts />
      <div className="flex items-start gap-3 border-l-2 border-primary pl-4">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="text-sm leading-6 text-muted-foreground">
          Live customer account profiles are connected to Firestore with verified admin access.
          Wallet balances, data sales and manual adjustments are recorded in Firestore by the app server.
        </p>
      </div>
    </div>
  );
}

function DepositAlerts() {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchSetup = useServerFn(getAdminDepositSetup);
  const setup = useQuery({ queryKey: ["admin", "deposit-setup"], queryFn: () => fetchSetup(), enabled: isVerifiedAdmin });
  const [copied, setCopied] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const isPreview = /id-preview--|lovableproject\.com|localhost/.test(origin);
  const url = setup.data ? `${origin}${setup.data.webhookPath}` : "";
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">Bank deposit alerts</h2>
      <div className="space-y-3 border-y border-border py-4 text-sm">
        <p className="text-muted-foreground">
          Paste this address into StroWallet's webhook URL setting so transfers to customers' accounts are credited automatically.
          Keep it private: it contains the key that proves an alert came from StroWallet.
        </p>
        {isPreview && (
          <p role="alert" className="font-medium text-destructive">
            This is the preview address, which StroWallet cannot reach. Publish the app, open Admin → Settings on the published site and copy the address from there.
          </p>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <code className="truncate rounded-md bg-muted px-3 py-2 text-xs">{setup.isLoading ? "Loading…" : url || "Not available"}</code>
          <Button variant="outline" size="sm" disabled={!url} onClick={() => { void navigator.clipboard.writeText(url).then(() => setCopied(true)); }}>
            <Copy className="size-4" /> {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>
    </section>
  );
}
