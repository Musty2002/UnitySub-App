import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminEmpty } from "@/components/admin-empty";
import { useAdminLive, type LiveUserRecord } from "@/lib/admin-live";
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

function formatDateTime(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function downloadUsersCsv(records: LiveUserRecord[]) {
  const header = ["UID", "Name", "Nickname", "Email", "Phone", "State", "Gender", "DOB", "Joined"];
  const rows = records.map((user) => [
    user.id,
    user.displayName,
    user.nickname,
    user.email,
    user.phoneNumber,
    user.state,
    user.gender,
    user.dateOfBirth,
    user.createdAt ? user.createdAt.toISOString() : "",
  ]);
  const csv = [header, ...rows]
    .map((line) => line.map((cell) => escapeCsvCell(cell)).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `unitysub-users-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function AdminSection() {
  const { section: slug } = Route.useParams();
  const section = getAdminSection(slug);
  if (!section) return null;
  return (
    <div key={slug}>
      <h1 className="text-2xl font-bold">{section.label}</h1>
      <p className="mt-1 text-sm text-muted-foreground">UNITYSUB Administration</p>
      {slug === "settings" ? (
        <AdminSettings />
      ) : slug === "users" ? (
        <LiveUsersSection columns={section.columns ?? []} />
      ) : (
        <Records label={section.label} columns={section.columns ?? []} slug={slug} />
      )}
    </div>
  );
}

function LiveUsersSection({ columns }: { columns: string[] }) {
  const { users, loadingRecords, connectionError, refreshRecords } = useAdminLive();
  const [search, setSearch] = useState("");
  const [phoneFilter, setPhoneFilter] = useState("all");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((record) => {
      if (phoneFilter === "with-phone" && !record.phoneNumber) return false;
      if (phoneFilter === "no-phone" && record.phoneNumber) return false;
      if (!query) return true;
      return (
        record.displayName.toLowerCase().includes(query) ||
        record.email.toLowerCase().includes(query) ||
        record.phoneNumber.toLowerCase().includes(query) ||
        record.state.toLowerCase().includes(query) ||
        record.nickname.toLowerCase().includes(query) ||
        record.id.toLowerCase().includes(query)
      );
    });
  }, [users, search, phoneFilter]);

  const selectedUser = useMemo(
    () => users.find((item) => item.id === selectedUserId) ?? null,
    [users, selectedUserId],
  );

  return (
    <section className="mt-6 space-y-5">
      {connectionError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {connectionError}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 grow sm:max-w-sm">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input
            aria-label="Search users"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, email, phone, state…"
            className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <select
          aria-label="Filter users"
          value={phoneFilter}
          onChange={(event) => setPhoneFilter(event.target.value)}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          <option value="all">All users</option>
          <option value="with-phone">With phone number</option>
          <option value="no-phone">No phone number</option>
        </select>
        <div className="flex items-center gap-2 sm:ml-auto">
          <Button
            variant="outline"
            size="sm"
            disabled={loadingRecords}
            onClick={() => void refreshRecords()}
          >
            <RefreshCw className={loadingRecords ? "size-4 animate-spin" : "size-4"} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={filteredUsers.length === 0}
            onClick={() => downloadUsersCsv(filteredUsers)}
          >
            <Download className="size-4" />
            Export CSV
          </Button>
        </div>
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
          <tbody className="divide-y divide-border bg-card">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>
                  <AdminEmpty
                    title={
                      loadingRecords
                        ? "Loading live users…"
                        : search || phoneFilter !== "all"
                          ? "No matching users"
                          : "No registered users yet"
                    }
                  />
                </td>
              </tr>
            ) : (
              filteredUsers.map((record) => {
                const isSelected = selectedUserId === record.id;
                return (
                  <tr
                    key={record.id}
                    onClick={() => setSelectedUserId(isSelected ? null : record.id)}
                    className={
                      isSelected
                        ? "cursor-pointer bg-accent/60 transition-colors"
                        : "cursor-pointer transition-colors hover:bg-muted/50"
                    }
                  >
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-foreground">{record.displayName}</div>
                      {record.state && (
                        <div className="text-xs text-muted-foreground">{record.state}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-muted-foreground">
                      {record.email || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-muted-foreground">
                      {record.phoneNumber || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                        <span className="size-1.5 rounded-full bg-primary" />
                        Active
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-muted-foreground">
                      {formatDateTime(record.createdAt ?? record.updatedAt)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Showing {filteredUsers.length} of {users.length}{" "}
        {users.length === 1 ? "live user record" : "live user records"}
      </p>

      {selectedUser && (
        <div className="rounded-lg border border-border bg-card p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">{selectedUser.displayName}</h2>
              <p className="text-xs text-muted-foreground">UID: {selectedUser.id}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close user details"
              onClick={() => setSelectedUserId(null)}
            >
              <X className="size-4" />
            </Button>
          </div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Email", selectedUser.email || "—"],
              ["Phone number", selectedUser.phoneNumber || "Not provided"],
              ["Nickname", selectedUser.nickname || "—"],
              ["State", selectedUser.state || "—"],
              ["Date of birth", selectedUser.dateOfBirth || "—"],
              ["Gender", selectedUser.gender || "—"],
              ["Joined", formatDateTime(selectedUser.createdAt)],
              ["Last updated", formatDateTime(selectedUser.updatedAt)],
            ].map(([label, value]) => (
              <div key={label} className="space-y-0.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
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
            ["Payment services", "Not connected"],
            ["Identity verification", "Not connected"],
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
      <div className="flex items-start gap-3 border-l-2 border-primary pl-4">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="text-sm leading-6 text-muted-foreground">
          Live customer account profiles are connected to Firestore with verified admin access.
          Wallet ledgers and payment providers remain unconnected until configured.
        </p>
      </div>
    </div>
  );
}
