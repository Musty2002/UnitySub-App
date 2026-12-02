import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { auth } from "./firebase";

/** Sends the signed-in admin's Firebase ID token and verifies it on the server. */
const firebaseAdmin = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const token = await auth.currentUser?.getIdToken();
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  })
  .server(async ({ next }) => {
    const { requireAdmin } = await import("./firebase-auth.server");
    const admin = await requireAdmin(getRequestHeader("authorization"));
    return next({ context: { admin } });
  });

export const getAdminOverview = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .handler(async () => {
    const { adminOverview } = await import("./admin-data.server");
    return adminOverview();
  });

export const getAdminPlans = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .handler(async () => {
    const { adminPlans } = await import("./admin-data.server");
    return adminPlans();
  });

const planSchema = z.object({
  networkId: z.number().int().min(1).max(4),
  planId: z.number().int().positive(),
  name: z.string().trim().min(1).max(200),
  networkName: z.string().max(40),
  apiPriceMinor: z.number().int().positive(),
  appPriceMinor: z.number().int().positive().max(100_000_000),
  active: z.boolean(),
});

export const saveAdminPlans = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .inputValidator((data: unknown) => z.object({ plans: z.array(planSchema).min(1).max(400) }).parse(data))
  .handler(async ({ data, context }) => {
    const { savePlans } = await import("./admin-data.server");
    return savePlans(data.plans, context.admin.email);
  });

const uidSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export const getAdminUser = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .inputValidator((data: unknown) => z.object({ uid: uidSchema }).parse(data))
  .handler(async ({ data }) => {
    const { adminUserDetail } = await import("./admin-data.server");
    return adminUserDetail(data.uid);
  });

export const adjustAdminWallet = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .inputValidator((data: unknown) =>
    z.object({
      uid: uidSchema,
      direction: z.enum(["credit", "debit"]),
      amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter a valid naira amount."),
      note: z.string().trim().max(200),
      reference: z.string().regex(/^ADM_[A-Za-z0-9]{16,64}$/),
    }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { adminAdjustWallet } = await import("./wallet.server");
    const { nairaToMinor } = await import("./wallet-logic");
    return adminAdjustWallet(context.admin, { uid: data.uid, direction: data.direction, amountMinor: nairaToMinor(data.amount), note: data.note, reference: data.reference });
  });

export const setAdminUserBlocked = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .inputValidator((data: unknown) => z.object({ uid: uidSchema, blocked: z.boolean(), reason: z.string().trim().max(200) }).parse(data))
  .handler(async ({ data, context }) => {
    const { setUserBlocked } = await import("./admin-data.server");
    return setUserBlocked(data.uid, data.blocked, data.reason, context.admin.email);
  });

export const confirmAdminDeposit = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .inputValidator((data: unknown) =>
    z.object({
      uid: uidSchema,
      sessionId: z.string().trim().regex(/^[A-Za-z0-9_-]{6,128}$/, "Enter the session ID exactly as it appears on the bank receipt."),
      amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter the amount that was sent."),
      fee: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter StroWallet's fee, or 0."),
    }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { adminConfirmDeposit } = await import("./wallet.server");
    const { nairaToMinor } = await import("./wallet-logic");
    const feeMinor = Number(data.fee) === 0 ? 0 : nairaToMinor(data.fee);
    return adminConfirmDeposit(context.admin, { uid: data.uid, sessionId: data.sessionId, sentMinor: nairaToMinor(data.amount), feeMinor });
  });

export const getAdminDepositSetup = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .handler(async () => {
    const { depositWebhookPath } = await import("./wallet.server");
    return { webhookPath: depositWebhookPath(), ready: Boolean(process.env["STROWALLET_WEBHOOK_TOKEN"]) };
  });

export const getAdminVerificationServices = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .handler(async () => {
    const { adminVerificationServices } = await import("./verification.server");
    return adminVerificationServices();
  });

export const saveAdminVerificationServices = createServerFn({ method: "POST" })
  .middleware([firebaseAdmin])
  .inputValidator((data: unknown) =>
    z.object({
      services: z.array(z.object({
        id: z.enum(["nin", "bvn", "cac", "voter"]),
        apiCostMinor: z.number().int().min(0).max(100_000_000),
        appPriceMinor: z.number().int().min(0).max(100_000_000),
        active: z.boolean(),
      })).min(1).max(10),
    }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { saveVerificationServices } = await import("./verification.server");
    return saveVerificationServices(data.services, context.admin.email);
  });
