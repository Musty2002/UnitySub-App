import { createFileRoute } from "@tanstack/react-router";
import firebaseConfig from "../../firebase-applet-config.json";

const ALLOWED_FIREBASE_AUTH_HOSTS = new Set([
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
]);

const ALLOWED_PROXY_HEADERS = new Set([
  "content-type",
  "x-client-version",
  "x-firebase-gmpid",
  "x-firebase-client",
  "x-firebase-locale",
  "x-firebase-appcheck",
]);

interface FirebaseProxyPayload {
  url?: unknown;
  method?: unknown;
  headers?: unknown;
  body?: unknown;
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function forwardFirebaseAuthRequest(
  request: Request,
  upstreamFetch: typeof fetch = fetch,
): Promise<Response> {
  let parsedPayload: unknown;
  try {
    parsedPayload = await request.json();
  } catch {
    return jsonError("INVALID_JSON", 400);
  }
  if (
    parsedPayload === null ||
    typeof parsedPayload !== "object" ||
    Array.isArray(parsedPayload)
  ) {
    return jsonError("INVALID_JSON", 400);
  }
  const payload = parsedPayload as FirebaseProxyPayload;

  if (typeof payload.url !== "string") {
    return jsonError("INVALID_TARGET_URL", 400);
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(payload.url);
  } catch {
    return jsonError("INVALID_TARGET_URL", 400);
  }

  const isAllowedHost = ALLOWED_FIREBASE_AUTH_HOSTS.has(targetUrl.hostname);
  const isAllowedPath =
    targetUrl.pathname.startsWith("/v1/") || targetUrl.pathname.startsWith("/v2/");
  const matchesProjectKey = targetUrl.searchParams.get("key") === firebaseConfig.apiKey;
  if (
    targetUrl.protocol !== "https:" ||
    targetUrl.port !== "" ||
    targetUrl.username !== "" ||
    targetUrl.password !== "" ||
    !isAllowedHost ||
    !isAllowedPath ||
    !matchesProjectKey
  ) {
    return jsonError("FORBIDDEN_TARGET", 403);
  }

  const method = payload.method === "GET" ? "GET" : "POST";
  const upstreamHeaders: Record<string, string> = {};
  if (payload.headers && typeof payload.headers === "object" && !Array.isArray(payload.headers)) {
    for (const [key, value] of Object.entries(payload.headers as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (ALLOWED_PROXY_HEADERS.has(lower) && typeof value === "string") {
        upstreamHeaders[lower] = value;
      }
    }
  }
  if (!upstreamHeaders["content-type"] && method === "POST") {
    upstreamHeaders["content-type"] = "application/json";
  }

  try {
    const upstreamInit: RequestInit = {
      method,
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(7000),
    };
    if (method === "POST" && typeof payload.body === "string") {
      upstreamInit.body = payload.body;
    }
    const upstreamResponse = await upstreamFetch(targetUrl.toString(), upstreamInit);
    const responseText = await upstreamResponse.text();
    return new Response(responseText, {
      status: upstreamResponse.status,
      headers: {
        "content-type":
          upstreamResponse.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return jsonError("UPSTREAM_UNREACHABLE", 502);
  }
}

export const Route = createFileRoute("/api/firebase-auth-proxy")({
  server: {
    handlers: {
      POST: ({ request }) => forwardFirebaseAuthRequest(request),
    },
  },
});