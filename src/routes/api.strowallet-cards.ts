import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const cardIdSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{3,128}$/, "Invalid card ID.");

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("enroll"),
    firstname: z.string().trim().min(2, "Enter your first name.").max(80),
    lastname: z.string().trim().min(2, "Enter your last name.").max(80),
    phone: z.string().trim().min(10, "Enter a valid Nigerian phone number.").max(20),
    nin: z.string().trim().regex(/^\d{11}$/, "Enter a valid 11-digit NIN."),
    dob: z.string().trim().min(8, "Enter your date of birth.").max(16),
    line1: z.string().trim().min(4, "Enter your street address.").max(200),
    city: z.string().trim().min(2, "Enter your city.").max(80),
    state: z.string().trim().min(2, "Enter your state.").max(40),
    provider: z.enum(["black", "white"]).default("black"),
  }),
  z.object({
    action: z.literal("create"),
    type: z.enum(["virtual", "physical"]),
    brand: z.enum(["Verve", "AfriGo"]).default("Verve"),
    provider: z.enum(["black", "white"]).default("black"),
    number: z.string().trim().regex(/^\d{12,19}$/, "Enter a valid physical card PAN.").optional(),
    deliveryAddress: z.string().trim().max(260).optional(),
    pendingOrderId: cardIdSchema.optional(),
    pin: z.string().regex(/^\d{4}$/, "Enter your 4-digit UNITYSUB Payment PIN."),
  }),
  z.object({
    action: z.literal("view"),
    id: cardIdSchema,
  }),
  z.object({
    action: z.literal("toggle-status"),
    id: cardIdSchema,
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("history"),
    id: cardIdSchema,
  }),
  z.object({
    action: z.literal("set-pin"),
    id: cardIdSchema,
    mode: z.enum(["change", "reset"]),
    oldPin: z.string().regex(/^\d{4}$/).optional(),
    newPin: z.string().regex(/^\d{4}$/, "New card PIN must be 4 digits."),
    cvv: z.string().regex(/^\d{3,4}$/).optional(),
    paymentPin: z.string().regex(/^\d{4}$/, "Enter your 4-digit UNITYSUB Payment PIN."),
  }),
]);

export const Route = createFileRoute("/api/strowallet-cards")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const parsed = actionSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) {
          const message = parsed.error.issues[0]?.message || "Invalid card request.";
          return Response.json({ error: message }, { status: 400 });
        }
        const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
        try {
          const caller = await verifyIdToken(request.headers.get("authorization"));
          const cards = await import("@/lib/cards.server");
          const data = parsed.data;
          switch (data.action) {
            case "list":
              return Response.json(await cards.customerCardsOverview(caller.uid), { headers: { "Cache-Control": "private, no-store" } });
            case "enroll":
              return Response.json(await cards.enrollCardCustomer(caller, data), { headers: { "Cache-Control": "private, no-store" } });
            case "create":
              return Response.json(await cards.issueCustomerCard(caller, data), { headers: { "Cache-Control": "private, no-store" } });
            case "view":
              return Response.json(await cards.getCustomerCardDetails(caller.uid, data.id), { headers: { "Cache-Control": "private, no-store" } });
            case "toggle-status":
              return Response.json(await cards.setCustomerCardFreeze(caller, data.id, data.active), { headers: { "Cache-Control": "private, no-store" } });
            case "history":
              return Response.json(await cards.fetchCustomerCardTransactions(caller.uid, data.id), { headers: { "Cache-Control": "private, no-store" } });
            case "set-pin":
              return Response.json(await cards.updateCustomerCardPin(caller, data), { headers: { "Cache-Control": "private, no-store" } });
          }
        } catch (error) {
          return errorResponse(error);
        }
      },
    },
  },
});
