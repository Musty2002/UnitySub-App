import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileText, Loader2, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AdminEmpty } from "@/components/admin-empty";
import { adminKeys, useAdminCacApplications } from "@/hooks/use-admin-data";
import { getAdminCacDocument, updateAdminCacApplication } from "@/lib/admin.functions";
import { CAC_DOCUMENTS, CAC_STATUSES, cacReviewError, type CacDocumentKey, type CacStatus } from "@/lib/verification-logic";
import { errorText, naira, shortDate } from "./format";
import { StatusBadge } from "./status-badge";

type Application = NonNullable<ReturnType<typeof useAdminCacApplications>["data"]>["rows"][number];
const keyOf = (row: Application) => `${row.uid}/${row.reference}`;

export function CacApplicationsSection() {
  const applications = useAdminCacApplications();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const rows = applications.data?.rows ?? [];
  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => (filter === "all" || row.status === filter)
      && (!query || [row.proposedName1, row.reference, row.applicant.fullName, row.applicant.phone, row.userEmail].some((value) => value.toLowerCase().includes(query))));
  }, [rows, search, filter]);
  const open = rows.find((row) => keyOf(row) === selected) ?? null;

  return (
    <section className="mt-6 space-y-5">
      <p className="text-sm text-muted-foreground">
        Customers pay for and submit these registration forms in the app. Review the details and documents, file the registration with CAC, then update the status so the customer sees it.
      </p>
      {applications.error && <p role="alert" className="text-sm text-destructive">{errorText(applications.error)}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 grow sm:max-w-sm">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input aria-label="Search applications" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, reference…"
            className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm capitalize">
          <option value="all">All statuses</option>
          {CAC_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
        </select>
        <Button variant="outline" size="sm" className="sm:ml-auto" disabled={applications.isFetching} onClick={() => void applications.refetch()}>
          <RefreshCw className={applications.isFetching ? "size-4 animate-spin" : "size-4"} /> Refresh
        </Button>
      </div>

      <div className="overflow-x-auto border-y border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>{["Proposed name", "Type", "Applicant", "Paid", "Status", "Submitted"].map((column) => <th key={column} className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground">{column}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {shown.length === 0 ? (
              <tr><td colSpan={6}><AdminEmpty title={applications.isLoading ? "Loading applications…" : "No applications"} description="CAC registration forms customers submit appear here." /></td></tr>
            ) : shown.map((row) => (
              <tr key={keyOf(row)} onClick={() => setSelected(keyOf(row))} className="cursor-pointer transition-colors hover:bg-muted/50">
                <td className="px-4 py-3.5 font-medium">{row.proposedName1}</td>
                <td className="px-4 py-3.5">{row.label}</td>
                <td className="px-4 py-3.5"><div>{row.applicant.fullName}</div><div className="text-xs text-muted-foreground">{row.applicant.phone}</div></td>
                <td className="whitespace-nowrap px-4 py-3.5 tabular-nums">{naira(row.amountMinor)}</td>
                <td className="px-4 py-3.5"><StatusBadge status={row.status} /></td>
                <td className="whitespace-nowrap px-4 py-3.5 text-muted-foreground">{shortDate(row.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{shown.length} application{shown.length === 1 ? "" : "s"}</p>

      <Sheet open={Boolean(open)} onOpenChange={(next) => { if (!next) setSelected(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {open && <ApplicationDetail key={keyOf(open)} application={open} />}
        </SheetContent>
      </Sheet>
    </section>
  );
}

function ApplicationDetail({ application: a }: { application: Application }) {
  const queryClient = useQueryClient();
  const fetchDocument = useServerFn(getAdminCacDocument);
  const update = useServerFn(updateAdminCacApplication);
  const [status, setStatus] = useState<CacStatus>((CAC_STATUSES as readonly string[]).includes(a.status) ? (a.status as CacStatus) : "pending");
  const [note, setNote] = useState(a.adminNote);
  const [refund, setRefund] = useState(false);
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{ label: string; dataUrl: string } | null>(null);

  const document = useMutation({
    mutationFn: async (doc: { key: CacDocumentKey; label: string }) => ({ label: doc.label, ...(await fetchDocument({ data: { uid: a.uid, reference: a.reference, key: doc.key } })) }),
    onSuccess: (result) => setPreview(result),
    onError: (error) => setNotice(errorText(error)),
  });
  const save = useMutation({
    mutationFn: async () => {
      const problem = cacReviewError(status, note);
      if (problem) throw new Error(problem);
      return update({ data: { uid: a.uid, reference: a.reference, status, note, refund: refund && status === "rejected" } });
    },
    onSuccess: async (result) => {
      setNotice(result.refunded ? "Saved. The fee was returned to the customer's wallet." : "Saved. The customer can now see this status.");
      await Promise.all([queryClient.invalidateQueries({ queryKey: adminKeys.cacApplications }), queryClient.invalidateQueries({ queryKey: adminKeys.overview })]);
    },
    onError: (error) => setNotice(errorText(error)),
  });

  const details: [string, string][] = [
    ["Registration type", a.label], ["Amount paid", naira(a.amountMinor)], ["Proposed name 1", a.proposedName1], ["Proposed name 2", a.proposedName2],
    ["Nature of business", a.natureOfBusiness], ["Business address", a.businessAddress],
    ["Surname", a.applicant.surname], ["First name", a.applicant.firstName], ["Other name", a.applicant.otherName], ["Date of birth", a.applicant.dateOfBirth],
    ["Gender", a.applicant.gender], ["Phone", a.applicant.phone], ["Email", a.applicant.email], ["NIN", a.applicant.nin], ["Residential address", a.residentialAddress],
    ["Account", `${a.userName}${a.userEmail ? ` · ${a.userEmail}` : ""}`], ["Reference", a.reference], ["Submitted", shortDate(a.createdAt)],
  ];

  return (
    <>
      <SheetHeader>
        <SheetTitle>{a.proposedName1}</SheetTitle>
        <SheetDescription>{a.label} · {a.applicant.fullName}</SheetDescription>
      </SheetHeader>
      <div className="space-y-6 px-4 pb-8">
        <dl className="divide-y divide-border border-y border-border text-sm">
          {details.filter(([, value]) => value).map(([name, value]) => (
            <div key={name} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2.5">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="break-words font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <div>
          <h3 className="mb-2 text-sm font-semibold">Documents</h3>
          <div className="flex flex-wrap gap-2">
            {CAC_DOCUMENTS.map((doc) => (
              <Button key={doc.key} variant="outline" size="sm" disabled={document.isPending} onClick={() => document.mutate(doc)}>
                {document.isPending && document.variables?.key === doc.key ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />} {doc.label}
              </Button>
            ))}
          </div>
          {preview && (
            <figure className="mt-3 space-y-2">
              <img src={preview.dataUrl} alt={preview.label} className="max-h-96 w-full rounded-md border border-border bg-muted object-contain" />
              <figcaption className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {preview.label}
                <a className="font-medium text-primary underline" href={preview.dataUrl} download={`${a.reference}-${preview.label.replace(/\s+/g, "-").toLowerCase()}`}>Download</a>
              </figcaption>
            </figure>
          )}
        </div>

        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          <h3 className="text-sm font-semibold">Decision</h3>
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">Status</span>
            <select value={status} onChange={(e) => { setStatus(e.target.value as CacStatus); setNotice(""); }} className="h-10 w-full rounded-md border border-input bg-background px-3 capitalize">
              {CAC_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">Note to the customer {status === "rejected" ? "(required)" : "(e.g. the BN/RC number)"}</span>
            <textarea value={note} maxLength={500} onChange={(e) => { setNote(e.target.value); setNotice(""); }} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2" />
          </label>
          {status === "rejected" && !a.refunded && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={refund} onChange={(e) => setRefund(e.target.checked)} className="size-4" />
              Return the {naira(a.amountMinor)} fee to the customer's wallet
            </label>
          )}
          {a.refunded && <p className="text-sm text-muted-foreground">The fee for this application has been refunded.</p>}
          {notice && <p role="status" className="text-sm font-medium text-primary">{notice}</p>}
          <Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="size-4 animate-spin" />} Save decision</Button>
        </form>
      </div>
    </>
  );
}
