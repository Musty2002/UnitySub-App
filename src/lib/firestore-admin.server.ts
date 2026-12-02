// Privileged Firestore access for the app server (REST API + service account).
// Server-only: never import from components.
import { importPKCS8, SignJWT } from "jose";
import firebaseConfig from "../../firebase-applet-config.json";

const PROJECT = firebaseConfig.projectId;
const DATABASE = firebaseConfig.firestoreDatabaseId;
const ROOT = `projects/${PROJECT}/databases/${DATABASE}/documents`;
const API = `https://firestore.googleapis.com/v1/${ROOT}`;

export type DocData = Record<string, unknown>;
export interface FirestoreDoc { id: string; path: string; data: DocData; updateTime: string }

let cachedToken: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const raw = process.env["FIREBASE_SERVICE_ACCOUNT"];
  if (!raw) throw new Error("Firebase service access is not configured.");
  const account = JSON.parse(raw) as { client_email: string; private_key: string; project_id: string };
  if (account.project_id !== PROJECT) throw new Error("Firebase service key belongs to another project.");
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/datastore" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const result = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!response.ok || !result?.access_token) {
    console.error("Firebase token exchange failed", response.status);
    throw new Error("Firebase service access was refused.");
  }
  cachedToken = { value: result.access_token, expires: Date.now() + (result.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

async function call<T>(url: string, init: RequestInit = {}): Promise<{ status: number; body: T | null }> {
  const token = await accessToken();
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20000),
  });
  const body = (await response.json().catch(() => null)) as T | null;
  if (!response.ok && response.status !== 404) {
    console.error("Firestore request failed", response.status, JSON.stringify(body).slice(0, 500));
    const error = new Error("Firebase database request failed.") as Error & { status: number; code: string };
    error.status = response.status;
    error.code = String((body as { error?: { status?: string } } | null)?.error?.status ?? "");
    throw error;
  }
  return { status: response.status, body };
}

// ---- value encoding ----
type FsValue = Record<string, unknown>;
function encode(value: unknown): FsValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === "object") return { mapValue: { fields: encodeFields(value as DocData) } };
  return { stringValue: String(value) };
}
export function encodeFields(data: DocData): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [key, value] of Object.entries(data)) if (value !== undefined) out[key] = encode(value);
  return out;
}
function decode(value: FsValue): unknown {
  if ("stringValue" in value) return value["stringValue"];
  if ("integerValue" in value) return Number(value["integerValue"]);
  if ("doubleValue" in value) return Number(value["doubleValue"]);
  if ("booleanValue" in value) return value["booleanValue"];
  if ("timestampValue" in value) return value["timestampValue"];
  if ("nullValue" in value) return null;
  if ("mapValue" in value) return decodeFields(((value["mapValue"] as { fields?: Record<string, FsValue> }).fields) ?? {});
  if ("arrayValue" in value) return (((value["arrayValue"] as { values?: FsValue[] }).values) ?? []).map(decode);
  return null;
}
export function decodeFields(fields: Record<string, FsValue>): DocData {
  const out: DocData = {};
  for (const [key, value] of Object.entries(fields)) out[key] = decode(value);
  return out;
}

interface RawDoc { name: string; fields?: Record<string, FsValue>; updateTime: string }
function toDoc(raw: RawDoc): FirestoreDoc {
  const path = raw.name.slice(ROOT.length + 1);
  return { id: path.split("/").pop() ?? "", path, data: decodeFields(raw.fields ?? {}), updateTime: raw.updateTime };
}
function safePath(path: string): string {
  if (!/^[A-Za-z0-9_\-]+(\/[A-Za-z0-9_\-]+)*$/.test(path)) throw new Error("Invalid record path.");
  return path;
}

export async function getDoc(path: string, transaction?: string): Promise<FirestoreDoc | null> {
  const query = transaction ? `?transaction=${encodeURIComponent(transaction)}` : "";
  const { status, body } = await call<RawDoc>(`${API}/${safePath(path)}${query}`);
  return status === 404 || !body ? null : toDoc(body);
}

export async function batchGet(paths: string[]): Promise<Map<string, FirestoreDoc>> {
  const result = new Map<string, FirestoreDoc>();
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100).map((path) => `${ROOT}/${safePath(path)}`);
    if (!chunk.length) continue;
    const { body } = await call<Array<{ found?: RawDoc }>>(`${API}:batchGet`, { method: "POST", body: JSON.stringify({ documents: chunk }) });
    for (const item of body ?? []) if (item.found) { const doc = toDoc(item.found); result.set(doc.path, doc); }
  }
  return result;
}

export async function listDocs(collectionPath: string, max = 1000): Promise<FirestoreDoc[]> {
  const docs: FirestoreDoc[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({ pageSize: "300" });
    if (pageToken) params.set("pageToken", pageToken);
    const { status, body } = await call<{ documents?: RawDoc[]; nextPageToken?: string }>(`${API}/${safePath(collectionPath)}?${params}`);
    if (status === 404 || !body) break;
    for (const raw of body.documents ?? []) docs.push(toDoc(raw));
    pageToken = body.nextPageToken ?? "";
  } while (pageToken && docs.length < max);
  return docs.slice(0, max);
}

/** Collection-group read across every user (e.g. all `transactions`). */
export async function listGroup(collectionId: string, limit = 1000): Promise<FirestoreDoc[]> {
  const { body } = await call<Array<{ document?: RawDoc }>>(`${API}:runQuery`, {
    method: "POST",
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId, allDescendants: true }], limit } }),
  });
  return (body ?? []).flatMap((row) => (row.document ? [toDoc(row.document)] : []));
}

// ---- writes & transactions ----
interface WriteOptions { merge?: boolean; mustNotExist?: boolean; mustExist?: boolean }
export interface Write { update: { name: string; fields: Record<string, FsValue> }; updateMask?: { fieldPaths: string[] }; currentDocument?: { exists: boolean } }
export function setWrite(path: string, data: DocData, options: WriteOptions = {}): Write {
  const write: Write = { update: { name: `${ROOT}/${safePath(path)}`, fields: encodeFields(data) } };
  if (options.merge) write.updateMask = { fieldPaths: Object.keys(data).map((key) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : `\`${key}\``)) };
  if (options.mustNotExist) write.currentDocument = { exists: false };
  if (options.mustExist) write.currentDocument = { exists: true };
  return write;
}

export async function commit(writes: Write[], transaction?: string): Promise<void> {
  await call(`${API}:commit`, { method: "POST", body: JSON.stringify(transaction ? { writes, transaction } : { writes }) });
}

export interface Tx { get: (path: string) => Promise<FirestoreDoc | null>; set: (path: string, data: DocData, options?: WriteOptions) => void }

/** Read-then-write transaction with automatic retry on contention. */
export async function runTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { body } = await call<{ transaction: string }>(`${API}:beginTransaction`, { method: "POST", body: JSON.stringify({ options: { readWrite: {} } }) });
    const id = body?.transaction;
    if (!id) throw new Error("Firebase transaction could not start.");
    const writes: Write[] = [];
    const tx: Tx = { get: (path) => getDoc(path, id), set: (path, data, options) => { writes.push(setWrite(path, data, options)); } };
    let result: T;
    try { result = await work(tx); }
    catch (error) {
      await call(`${API}:rollback`, { method: "POST", body: JSON.stringify({ transaction: id }) }).catch(() => undefined);
      throw error;
    }
    try { await commit(writes, id); return result; }
    catch (error) {
      if ((error as { code?: string }).code === "ABORTED") continue; // contention: retry with fresh reads
      throw error;
    }
  }
  throw new Error("The wallet is busy. Please try again.");
}
