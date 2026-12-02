import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, Landmark, Loader2, RefreshCw, Search, UserCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AdminEmpty } from "@/components/admin-empty";
import { adminKeys, useAdminOverview, useAdminUser } from "@/hooks/use-admin-data";
import { adjustAdminWallet, confirmAdminDeposit, setAdminUserBlocked } from "@/lib/admin.functions";
import { errorText, naira, newReference, shortDate, typeLabel } from "./format";
import { StatusBadge } from "./status-badge";
import { cn } from "@/lib/utils";

export function UsersSection() {
  const overview = useAdminOverview();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const users = overview.data?.users ?? [];
  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((user) => {
      if (filter === "blocked" && !user.blocked) return false;
      if (filter === "funded" && user.balanceMinor <= 0) return false;
      if (filter === "no-phone" && user.phoneNumber) return false;
      return !query || [user.displayName, user.email, user.phoneNumber, user.id].some((value) => value.toLowerCase().includes(query));
    });
  }, [users, search, filter]);

  return (
    <section className="mt-6 space-y-5">
      {overview.error && <p role="alert" className="text-sm text-destructive">{errorText(overview.error)}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 grow sm:max-w-sm">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <input aria-label="Search users" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, phone…"
            className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <select aria-label="Filter users" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          <option value="all">All users</option>
          <option value="funded">With wallet balance</option>
          <option value="blocked">Blocked</option>
          <option value="no-phone">No phone number</option>
        </select>
        <Button variant="outline" size="sm" className="sm:ml-auto" disabled={overview.isFetching} onClick={() => void overview.refetch()}>
          <RefreshCw className={overview.isFetching ? "size-4 animate-spin" : "size-4"} /> Refresh
        </Button>
      </div>

      <div className="overflow-x-auto border-y border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted">
            <tr>{["Name", "Email", "Phone", "Wallet", "Status", "Joined"].map((c) => <th key={c} className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-muted-foreground">{c}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {shown.length === 0 ? (
              <tr><td colSpan={6}><AdminEmpty title={overview.isLoading ? "Loading users…" : "No matching users"} description="Registered UNITYSUB customers appear here." /></td></tr>
            ) : shown.map((user) => (
              <tr key={user.id} onClick={() => setSelected(user.id)} className="cursor-pointer transition-colors hover:bg-muted/50">
                <td className="px-4 py-3.5 font-medium">{user.displayName}</td>
                <td className="whitespace-nowrap px-4 py-3.5 text-muted-foreground">{user.email || "—"}</td>
                <td className="whitespace-nowrap px-4 py-3.5 text-muted-foreground">{user.phoneNumber || "—"}</td>
                <td className="whitespace-nowrap px-4 py-3.5 font-medium tabular-nums">{naira(user.balanceMinor)}</td>
                <td className="whitespace-nowrap px-4 py-3.5">
                  <span className={cn("text-xs font-medium", user.blocked ? "text-destructive" : "text-primary")}>{user.blocked ? "Blocked" : "Active"}</span>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-xs text-muted-foreground">{shortDate(user.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Showing {shown.length} of {users.length} users · click a user for details, funding and history</p>

      <Sheet open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {selected && <UserDetail uid={selected} />}
        </SheetContent>
      </Sheet>
    </section>
  );
}

function UserDetail({ uid }: { uid: string }) {
  const detail = useAdminUser(uid);
  const queryClient = useQueryClient();
  const adjust = useServerFn(adjustAdminWallet);
  const block = useServerFn(setAdminUserBlocked);
  const confirmTransfer = useServerFn(confirmAdminDeposit);
  const [sessionId, setSessionId] = useState("");
  const [sentAmount, setSentAmount] = useState("");
  const [fee, setFee] = useState("");
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [reference, setReference] = useState(() => newReference("ADM_"));

  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: adminKeys.user(uid) }), queryClient.invalidateQueries({ queryKey: adminKeys.overview })]);
  };
  const fund = useMutation({
    mutationFn: () => adjust({ data: { uid, direction, amount: amount.trim(), note, reference } }),
    onSuccess: async (result) => {
      setMessage(result.duplicate ? "This adjustment was already applied." : `${direction === "credit" ? "Credited" : "Debited"} ₦${amount}. New balance ${naira(result.balanceMinor)}.`);
      setAmount(""); setNote(""); setReference(newReference("ADM_"));
      await refresh();
    },
    onError: (error) => setMessage(errorText(error)),
  });
  const toggleBlock = useMutation({
    mutationFn: (blocked: boolean) => block({ data: { uid, blocked, reason } }),
    onSuccess: async (result) => { setMessage(result.blocked ? "User blocked from purchases and bank account setup." : "User unblocked."); setReason(""); await refresh(); },
    onError: (error) => setMessage(errorText(error)),
  });

  const deposit = useMutation({
    mutationFn: () => confirmTransfer({ data: { uid, sessionId: sessionId.trim(), amount: sentAmount.trim(), fee: fee.trim() || "0" } }),
    onSuccess: async (result) => {
      setMessage(result.duplicate ? "This transfer was already credited to this customer." : `StroWallet confirmed the transfer. Credited ${naira(result.creditedMinor ?? 0)} after fee. New balance ${naira(result.balanceMinor)}.`);
      setSessionId(""); setSentAmount(""); setFee("");
      await refresh();
    },
    onError: (error) => setMessage(errorText(error)),
  });
  const submitDeposit = (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(sessionId.trim())) { setMessage("Enter the session ID exactly as it appears on the bank receipt."); return; }
    if (!/^\d+(\.\d{1,2})?$/.test(sentAmount.trim()) || Number(sentAmount) <= 0) { setMessage("Enter the amount that was sent."); return; }
    if (fee.trim() && (!/^\d+(\.\d{1,2})?$/.test(fee.trim()) || Number(fee) >= Number(sentAmount))) { setMessage("The fee must be less than the amount sent."); return; }
    deposit.mutate();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || Number(amount) <= 0) { setMessage("Enter an amount greater than zero."); return; }
    fund.mutate();
  };

  if (detail.isLoading) return <div className="flex h-60 items-center justify-center"><Loader2 className="size-6 animate-spin text-primary" /></div>;
  if (detail.error) return <p role="alert" className="p-4 text-sm text-destructive">{errorText(detail.error)}</p>;
  const user = detail.data;
  if (!user) return <p className="p-4 text-sm">User not found.</p>;

  return (
    <div className="space-y-6">
      <SheetHeader>
        <SheetTitle>{user.profile.displayName || "UNITYSUB User"}</SheetTitle>
        <SheetDescription>UID {user.id}</SheetDescription>
      </SheetHeader>

      <div className="rounded-lg border border-border bg-muted/40 p-4">
        <p className="text-xs text-muted-foreground">Wallet balance</p>
        <p className="text-3xl font-bold tabular-nums">{naira(user.balanceMinor)}</p>
        {user.blocked && <p className="mt-2 text-xs font-medium text-destructive">Blocked{user.blockedReason ? `: ${user.blockedReason}` : ""}</p>}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {[
          ["Email", user.profile.email], ["Phone", user.profile.phoneNumber], ["State", user.profile.state], ["Gender", user.profile.gender],
          ["Date of birth", user.profile.dateOfBirth], ["Nickname", user.profile.nickname], ["Sign-in", user.profile.loginMethod], ["Joined", shortDate(user.profile.createdAt)],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="truncate font-medium">{value || "—"}</dd></div>
        ))}
        <div className="col-span-2"><dt className="text-xs text-muted-foreground">Address</dt><dd className="font-medium">{user.profile.address || "—"}</dd></div>
      </dl>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Bank accounts</h3>
        {user.accounts.length === 0 ? <p className="text-sm text-muted-foreground">No bank account issued yet.</p> : (
          <ul className="space-y-2 text-sm">
            {user.accounts.map((account) => (
              <li key={account.bank} className="rounded-md border border-border p-3">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{account.bankName || account.bank}</span><StatusBadge status={account.status === "ready" ? "success" : account.status} /></div>
                <p className="tabular-nums">{account.accountNumber || "Not issued"} {account.accountName && `· ${account.accountName}`}</p>
                {account.message && <p className="text-xs text-muted-foreground">{account.message}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={submitDeposit} className="space-y-3 rounded-lg border border-border p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Landmark className="size-4 text-primary" /> Confirm bank transfer</h3>
        <p className="text-xs text-muted-foreground">For a transfer to this customer's Paga or Sterling account that did not reach their wallet. StroWallet must confirm the session ID and amount sent; each transfer can only be credited once.</p>
        <label className="block text-xs text-muted-foreground" htmlFor="adminDepositSession">Session ID (from the bank receipt)</label>
        <input id="adminDepositSession" value={sessionId} maxLength={128} onChange={(e) => setSessionId(e.target.value)} placeholder="e.g. 100004261202005912345678901234"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
        <label className="block text-xs text-muted-foreground" htmlFor="adminDepositAmount">Amount sent (₦)</label>
        <input id="adminDepositAmount" inputMode="decimal" value={sentAmount} onChange={(e) => setSentAmount(e.target.value)} placeholder="e.g. 1000"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
        <label className="block text-xs text-muted-foreground" htmlFor="adminDepositFee">StroWallet fee (₦, from the transaction in your StroWallet dashboard)</label>
        <input id="adminDepositFee" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="e.g. 0.90"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
        <p className="text-xs text-muted-foreground">The wallet gets the amount sent minus this fee.</p>
        <Button type="submit" className="w-full" disabled={deposit.isPending}>
          {deposit.isPending && <Loader2 className="size-4 animate-spin" />}
          Confirm and credit wallet
        </Button>
      </form>

      <form onSubmit={submit} className="space-y-3 rounded-lg border border-border p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-primary" /> Manual wallet adjustment</h3>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Adjustment type">
          {(["credit", "debit"] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={direction === value} onClick={() => setDirection(value)}
              className={cn("h-10 rounded-md border text-sm font-medium capitalize", direction === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
              {value === "credit" ? "Add funds" : "Deduct funds"}
            </button>
          ))}
        </div>
        <label className="block text-xs text-muted-foreground" htmlFor="adminFundAmount">Amount (₦)</label>
        <input id="adminFundAmount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 5000"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
        <label className="block text-xs text-muted-foreground" htmlFor="adminFundNote">Note (shown in records)</label>
        <input id="adminFundNote" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Bank transfer received 02 Dec"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
        <Button type="submit" className="w-full" disabled={fund.isPending}>
          {fund.isPending && <Loader2 className="size-4 animate-spin" />}
          {direction === "credit" ? "Credit wallet" : "Debit wallet"}
        </Button>
      </form>

      <div className="space-y-2 rounded-lg border border-border p-4">
        <h3 className="text-sm font-semibold">Account access</h3>
        <input aria-label="Reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
        <Button variant={user.blocked ? "outline" : "destructive"} className="w-full" disabled={toggleBlock.isPending} onClick={() => toggleBlock.mutate(!user.blocked)}>
          {user.blocked ? <UserCheck className="size-4" /> : <Ban className="size-4" />}
          {user.blocked ? "Unblock user" : "Block user"}
        </Button>
      </div>

      {message && <p role="status" className="text-sm font-medium text-primary">{message}</p>}

      <section>
        <h3 className="mb-2 text-sm font-semibold">Transactions ({user.transactions.length})</h3>
        {user.transactions.length === 0 ? <p className="text-sm text-muted-foreground">No transactions yet.</p> : (
          <ul className="divide-y divide-border border-y border-border text-sm">
            {user.transactions.map((tx) => (
              <li key={tx.reference + tx.createdAt} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{tx.name || typeLabel[tx.type] || tx.type}</p>
                  <p className="truncate text-xs text-muted-foreground">{typeLabel[tx.type] ?? tx.type}{tx.phone ? ` · ${tx.phone}` : ""}{tx.note ? ` · ${tx.note}` : ""} · {shortDate(tx.createdAt)}</p>
                </div>
                <div className="text-right">
                  <p className={cn("font-semibold tabular-nums", tx.direction === "credit" ? "text-primary" : "text-foreground")}>{tx.direction === "credit" ? "+" : "−"}{naira(tx.amountMinor)}</p>
                  <StatusBadge status={tx.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
