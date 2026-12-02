// Admin-only reads and writes. Every caller must pass requireAdmin first.
import { batchGet, getDoc, listDocs, listGroup, runTransaction } from "./firestore-admin.server";
import { loadSmeplugCatalog } from "./smeplug.server";
import { mergeAdminPlans, planKey, profitSummary, topSpenders, type LedgerEntry, type SavedPlan } from "./wallet-logic";
import { toSavedPlan } from "./wallet.server";

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const str = (value: unknown) => (typeof value === "string" ? value : "");

export async function adminPlans() {
  const [catalog, savedDocs] = await Promise.all([
    loadSmeplugCatalog().catch((error: unknown) => ({ error: error instanceof Error ? error.message : "SMEPlug is unavailable." })),
    listDocs("dataPlans", 2000),
  ]);
  const saved = savedDocs.map((doc) => toSavedPlan(doc.data));
  if ("error" in catalog) return { rows: mergeAdminPlans([], saved, {}), networks: {} as Record<string, string>, providerError: catalog.error };
  return { rows: mergeAdminPlans(catalog.plans, saved, catalog.networks), networks: catalog.networks, providerError: "" };
}

export async function savePlans(plans: SavedPlan[], adminEmail: string) {
  await runTransaction(async (tx) => {
    for (const plan of plans) tx.set(`dataPlans/${planKey(plan.networkId, plan.planId)}`, { ...plan, updatedAt: new Date(), updatedBy: adminEmail });
  });
  return { saved: plans.length };
}

export interface LedgerRow extends LedgerEntry {
  reference: string; name: string; phone: string; costMinor: number; note: string; adminEmail: string; message: string; createdAt: string;
}

function ledgerFromPath(path: string, data: Record<string, unknown>): LedgerRow {
  const uid = path.split("/")[1] ?? "";
  return { uid, reference: str(data["reference"]), type: str(data["type"]), name: str(data["name"]), phone: str(data["phone"]), status: str(data["status"]),
    direction: str(data["direction"]), amountMinor: num(data["amountMinor"]), costMinor: num(data["costMinor"]), note: str(data["note"]),
    adminEmail: str(data["adminEmail"]), message: str(data["message"]), createdAt: str(data["createdAt"]) };
}

async function userDirectory() {
  const users = await listDocs("users", 5000);
  const [wallets, controls] = await Promise.all([
    batchGet(users.map((user) => `users/${user.id}/wallets/NGN`)),
    batchGet(users.map((user) => `userControls/${user.id}`)),
  ]);
  return users.map((user) => ({
    id: user.id,
    displayName: str(user.data["displayName"]) || "UNITYSUB User",
    email: str(user.data["email"]),
    phoneNumber: str(user.data["phoneNumber"]),
    state: str(user.data["state"]),
    createdAt: str(user.data["createdAt"]),
    balanceMinor: num(wallets.get(`users/${user.id}/wallets/NGN`)?.data["balanceMinor"]),
    blocked: controls.get(`userControls/${user.id}`)?.data["blocked"] === true,
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function adminOverview() {
  const [users, docs] = await Promise.all([userDirectory(), listGroup("transactions", 5000)]);
  const names = new Map(users.map((user) => [user.id, user.displayName]));
  const transactions = docs.map((doc) => ledgerFromPath(doc.path, doc.data))
    .map((entry) => ({ ...entry, userName: names.get(entry.uid) ?? entry.uid }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const profit = profitSummary(transactions);
  const top = topSpenders(transactions).map((row) => ({ ...row, name: names.get(row.uid) ?? row.uid }));
  const today = new Date().toISOString().slice(0, 10);
  return {
    users,
    transactions: transactions.slice(0, 1000),
    profit,
    top,
    stats: {
      totalUsers: users.length,
      totalBalanceMinor: users.reduce((sum, user) => sum + user.balanceMinor, 0),
      salesTodayMinor: transactions.filter((t) => ["data", "airtime", "verification"].includes(t.type) && t.status === "success" && t.createdAt.startsWith(today)).reduce((s, t) => s + t.amountMinor, 0),
      pendingOrders: transactions.filter((t) => ["data", "airtime", "verification"].includes(t.type) && t.status === "pending").length,
      profitMinor: profit.reduce((sum, row) => sum + row.profitMinor, 0),
    },
  };
}

export async function adminUserDetail(uid: string) {
  const [profile, wallet, accounts, transactions, control] = await Promise.all([
    getDoc(`users/${uid}`), getDoc(`users/${uid}/wallets/NGN`), listDocs(`users/${uid}/virtualAccounts`, 10),
    listDocs(`users/${uid}/transactions`, 1000), getDoc(`userControls/${uid}`),
  ]);
  if (!profile) return null;
  const p = profile.data;
  return {
    id: uid,
    profile: { displayName: str(p["displayName"]), email: str(p["email"]), phoneNumber: str(p["phoneNumber"]), state: str(p["state"]), address: str(p["address"]),
      gender: str(p["gender"]), dateOfBirth: str(p["dateOfBirth"]), nickname: str(p["nickname"]), loginMethod: str(p["loginMethod"]), createdAt: str(p["createdAt"]) },
    balanceMinor: num(wallet?.data["balanceMinor"]),
    blocked: control?.data["blocked"] === true,
    blockedReason: str(control?.data["reason"]),
    accounts: accounts.map((doc) => ({ bank: doc.id, status: str(doc.data["status"]), bankName: str(doc.data["bankName"]), accountNumber: str(doc.data["accountNumber"]),
      accountName: str(doc.data["accountName"]), message: str(doc.data["message"]) })),
    transactions: transactions.map((doc) => ledgerFromPath(doc.path, doc.data)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export async function setUserBlocked(uid: string, blocked: boolean, reason: string, adminEmail: string) {
  await runTransaction(async (tx) => { tx.set(`userControls/${uid}`, { blocked, reason: reason.slice(0, 200), updatedAt: new Date(), updatedBy: adminEmail }); });
  return { blocked };
}
