// Verifies Firebase ID tokens sent by the customer app and admin pages. Server-only.
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import firebaseConfig from "../../firebase-applet-config.json";
import { getDoc } from "./firestore-admin.server";

export const BOOTSTRAP_ADMIN_EMAIL = "mustaphashehuyana@gmail.com";
let keys: ReturnType<typeof createRemoteJWKSet> | null = null;

export interface FirebaseCaller { uid: string; email: string; emailVerified: boolean; authTime: number }

export class HttpError extends Error {
  constructor(public status: number, message: string, public safeToRetry = false) { super(message); }
}

export async function verifyIdToken(authorization: string | null | undefined): Promise<FirebaseCaller> {
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new HttpError(401, "Sign in to your UNITYSUB account first.", true);
  keys ??= createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keys, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
      algorithms: ["RS256"],
    }));
  } catch {
    throw new HttpError(401, "Your session has expired. Sign in again.", true);
  }
  if (!payload.sub) throw new HttpError(401, "Sign in to your UNITYSUB account first.", true);
  return {
    uid: payload.sub,
    email: typeof payload["email"] === "string" ? payload["email"] : "",
    emailVerified: payload["email_verified"] === true,
    authTime: Number(payload["auth_time"]) || 0,
  };
}

export async function requireAdmin(authorization: string | null | undefined): Promise<FirebaseCaller> {
  const caller = await verifyIdToken(authorization);
  if (caller.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && caller.emailVerified) return caller;
  if (await getDoc(`admins/${caller.uid}`)) return caller;
  throw new HttpError(403, "Admin access required.");
}

/** Converts thrown errors into the JSON shape the customer app expects. */
export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ error: error.message, safeToRetry: error.safeToRetry }, { status: error.status });
  console.error("UNITYSUB server error", error);
  return Response.json({ error: "We could not confirm the request. Check your transaction history before trying again." }, { status: 503 });
}
