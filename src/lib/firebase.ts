import { FetchProvider } from "@firebase/auth/internal";
import { getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from "firebase/auth";
import { doc, getDocFromServer, getFirestore, initializeFirestore } from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

const FIREBASE_AUTH_ORIGINS = [
  "https://identitytoolkit.googleapis.com/",
  "https://securetoken.googleapis.com/",
];

const FORBIDDEN_XHR_HEADERS = new Set([
  "host",
  "origin",
  "referer",
  "content-length",
  "user-agent",
  "connection",
  "accept-encoding",
  "cookie",
]);

let proxyUnavailable = false;
let preferredTransport: string | null = null;

function serializeHeaders(headers: HeadersInit | undefined): Record<string, string> {
  const safeHeaders: Record<string, string> = {};
  if (!headers) return safeHeaders;
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      safeHeaders[key] = value;
    });
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      safeHeaders[key] = value;
    }
  } else {
    Object.assign(safeHeaders, headers);
  }
  return safeHeaders;
}

function getProxyUrl(): string | null {
  if (typeof window === "undefined" || !window.location?.origin) return null;
  const origin = window.location.origin;
  if (!origin.startsWith("http://") && !origin.startsWith("https://")) return null;
  return `${origin}/api/firebase-auth-proxy`;
}

function raceTimeout<T>(promise: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = globalThis.setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // Ignore cleanup errors.
      }
      reject(new Error(`timeout:${ms}ms`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  });
}

function parseXhrHeaders(rawHeaders: string): Headers {
  const headers = new Headers();
  if (!rawHeaders) return headers;
  for (const line of rawHeaders.trim().split(/[\r\n]+/)) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      const key = line.slice(0, colon).trim();
      const val = line.slice(colon + 1).trim();
      if (key) {
        try {
          headers.append(key, val);
        } catch {
          // Skip invalid header names.
        }
      }
    }
  }
  return headers;
}

function xhrSend(
  url: string,
  method: string,
  headersObj: Record<string, string>,
  body: string | undefined,
  withCredentials: boolean,
  timeoutMs: number,
): Promise<Response> {
  let xhr: XMLHttpRequest | undefined;
  const reqPromise = new Promise<Response>((resolve, reject) => {
    try {
      xhr = new globalThis.XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = timeoutMs;
      if (withCredentials) xhr.withCredentials = true;
      for (const [key, value] of Object.entries(headersObj)) {
        const lower = key.toLowerCase();
        if (
          !FORBIDDEN_XHR_HEADERS.has(lower) &&
          !lower.startsWith("sec-") &&
          !lower.startsWith("proxy-")
        ) {
          try {
            xhr.setRequestHeader(key, value);
          } catch {
            // Skip browser-restricted header.
          }
        }
      }
      xhr.onload = () => {
        if (!xhr || !xhr.status) {
          reject(new Error("xhr-status-0"));
          return;
        }
        const safeStatus = xhr.status >= 200 && xhr.status <= 599 ? xhr.status : 500;
        resolve(
          new globalThis.Response(xhr.responseText || "", {
            status: safeStatus,
            statusText: xhr.statusText || "",
            headers: parseXhrHeaders(xhr.getAllResponseHeaders()),
          }),
        );
      };
      xhr.onerror = () => reject(new Error("xhr-network-error"));
      xhr.ontimeout = () => reject(new Error("xhr-timeout"));
      xhr.onabort = () => reject(new Error("xhr-aborted"));
      xhr.send(method === "GET" || method === "HEAD" ? null : (body ?? null));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  return raceTimeout(reqPromise, timeoutMs + 400, () => xhr?.abort());
}

async function fetchWithHardTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  const controller =
    typeof AbortController !== "undefined" && !init?.signal ? new AbortController() : null;
  const fetchInit = controller ? { ...init, signal: controller.signal } : init;
  return await raceTimeout(globalThis.fetch(input, fetchInit), timeoutMs, () => {
    controller?.abort();
  });
}

function validateProxyResponse(response: Response | null): Response | null {
  if (!response) return null;
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return null;
  }
  if (response.status === 404 || response.status === 405) {
    proxyUnavailable = true;
    return null;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json") || response.status === 502) {
    return null;
  }
  return response;
}

async function unitySubFirebaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const isFirebaseAuthUrl = FIREBASE_AUTH_ORIGINS.some((origin) => url.startsWith(origin));
  if (!isFirebaseAuthUrl) {
    return await fetchWithHardTimeout(input, init, 15000);
  }

  const method = init?.method ?? "GET";
  const headers = serializeHeaders(init?.headers);
  const body = typeof init?.body === "string" ? init.body : undefined;
  const proxyUrl = getProxyUrl();

  const transports: [string, () => Promise<Response | null>][] = [
    [
      "xd",
      async () =>
        typeof globalThis.XMLHttpRequest === "function"
          ? await xhrSend(url, method, headers, body, false, 5000)
          : null,
    ],
    [
      "xp",
      async () => {
        if (typeof globalThis.XMLHttpRequest !== "function" || proxyUnavailable || !proxyUrl) {
          return null;
        }
        const res = await xhrSend(
          proxyUrl,
          "POST",
          { "Content-Type": "application/json" },
          JSON.stringify({ url, method, headers, body }),
          true,
          5000,
        );
        return validateProxyResponse(res);
      },
    ],
    ["fd", async () => await fetchWithHardTimeout(input, init, 5000)],
    [
      "fp",
      async () => {
        if (proxyUnavailable || !proxyUrl) return null;
        const res = await fetchWithHardTimeout(
          proxyUrl,
          {
            method: "POST",
            credentials: "same-origin",
            redirect: "manual",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url, method, headers, body }),
          },
          5000,
        );
        return validateProxyResponse(res);
      },
    ],
  ];

  const ordered = preferredTransport
    ? [
        ...transports.filter(([name]) => name === preferredTransport),
        ...transports.filter(([name]) => name !== preferredTransport),
      ]
    : transports;

  let lastError: unknown;
  for (const [name, run] of ordered) {
    try {
      const response = await run();
      if (response) {
        preferredTransport = name;
        return response;
      }
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Firebase Auth unreachable");
}

if (typeof globalThis.fetch === "function") {
  FetchProvider.initialize(
    unitySubFirebaseFetch as typeof fetch,
    typeof globalThis.Headers === "function" ? globalThis.Headers : undefined,
    typeof globalThis.Response === "function" ? globalThis.Response : undefined,
  );
}

const existingFirebaseApp = getApps()[0];
export const firebaseApp = existingFirebaseApp ?? initializeApp(firebaseConfig);
function createSafeAuth(): Auth {
  try {
    return initializeAuth(firebaseApp, {
      persistence: [browserLocalPersistence, inMemoryPersistence],
    });
  } catch {
    return getAuth(firebaseApp);
  }
}
export const auth = createSafeAuth();
function createSafeDb() {
  const settings = {
    experimentalAutoDetectLongPolling: true,
    useFetchStreams: false,
  };
  try {
    return firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== "(default)"
      ? initializeFirestore(firebaseApp, settings, firebaseConfig.firestoreDatabaseId)
      : initializeFirestore(firebaseApp, settings);
  } catch {
    return firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== "(default)"
      ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
      : getFirestore(firebaseApp);
  }
}
export const db = createSafeDb();

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested || typeof window === "undefined") return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
    // Permission errors on the probe doc are expected when default-deny rules are active.
  }
}
