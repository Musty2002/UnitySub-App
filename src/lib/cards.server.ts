// Server-owned StroWallet virtual & physical Naira card operations on Firestore.
import { getDoc, listDocs, runTransaction, type DocData } from "./firestore-admin.server";
import { HttpError, type FirebaseCaller } from "./firebase-auth.server";
import {
  changeStroWalletCardPin,
  createStroWalletCardCustomer,
  createStroWalletNairaCard,
  getStroWalletCardHistory,
  resetStroWalletCardPin,
  updateStroWalletCardStatus,
  viewStroWalletNairaCard,
  type StroWalletCardBrand,
  type StroWalletCardProvider,
  type StroWalletCardType,
} from "./strowallet.server";
import { assertNotBlocked, verifyPin } from "./wallet.server";

const str = (value: unknown) => (typeof value === "string" ? value : "");

const cardCustomerPath = (uid: string) => `users/${uid}/private/strowalletCardCustomer`;
const cardPath = (uid: string, cardId: string) => `users/${uid}/cards/${cardId}`;

function sanitizeCardDoc(id: string, data: DocData) {
  return {
    id,
    cardId: str(data["cardId"]),
    customerId: str(data["customerId"]),
    type: (str(data["type"]) === "physical" ? "physical" : "virtual") as StroWalletCardType,
    brand: (str(data["brand"]) === "AfriGo" ? "AfriGo" : "Verve") as StroWalletCardBrand,
    provider: (str(data["provider"]) === "white" ? "white" : "black") as StroWalletCardProvider,
    currency: str(data["currency"]) || "NGN",
    maskedPan: str(data["maskedPan"]) || "•••• •••• •••• ••••",
    expiryMonth: str(data["expiryMonth"]),
    expiryYear: str(data["expiryYear"]),
    status: str(data["status"]) || "active",
    cardholderName: str(data["cardholderName"]),
    deliveryAddress: str(data["deliveryAddress"]),
    createdAt: str(data["createdAt"]),
    updatedAt: str(data["updatedAt"]),
  };
}

export function toInternationalNigerianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (/^234[789][01]\d{8}$/.test(digits)) return digits;
  if (/^0[789][01]\d{8}$/.test(digits)) return `234${digits.slice(1)}`;
  if (/^[789][01]\d{8}$/.test(digits)) return `234${digits}`;
  return "";
}

export function normalizeStroWalletDob(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(trimmed)) return trimmed;
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[1]}/${iso[2]}/${iso[3]}`;
  return "";
}

export function normalizeNigerianStateCode(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    abia: "ab", adamawa: "ad", "akwa ibom": "ak", anambra: "an", bauchi: "ba", bayelsa: "by",
    benue: "be", borno: "bo", "cross river": "cr", delta: "de", ebonyi: "eb", edo: "ed",
    ekiti: "ek", enugu: "en", fct: "fc", abuja: "fc", gombe: "go", imo: "im", jigawa: "ji",
    kaduna: "kd", kano: "kn", katsina: "kt", kebbi: "ke", kogi: "ko", kwara: "kw",
    lagos: "lg", nasarawa: "na", niger: "ni", ogun: "og", ondo: "on", osun: "os",
    oyo: "oy", plateau: "pl", rivers: "ri", sokoto: "so", taraba: "ta", yobe: "yo", zamfara: "za",
  };
  if (map[cleaned]) return map[cleaned];
  if (/^[a-z]{2}$/.test(cleaned)) return cleaned;
  return cleaned.slice(0, 2);
}

export async function customerCardsOverview(uid: string) {
  const [customerDoc, cardDocs] = await Promise.all([
    getDoc(cardCustomerPath(uid)),
    listDocs(`users/${uid}/cards`, 20),
  ]);
  const cards = cardDocs
    .map((doc) => sanitizeCardDoc(doc.id, doc.data))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    enrolled: Boolean(customerDoc?.data["customerId"]),
    customerStatus: str(customerDoc?.data["status"]),
    provider: str(customerDoc?.data["provider"]) === "white" ? "white" : "black",
    cards,
  };
}

export async function enrollCardCustomer(
  caller: FirebaseCaller,
  input: {
    firstname: string;
    lastname: string;
    phone: string;
    nin: string;
    dob: string;
    line1: string;
    city: string;
    state: string;
    provider: StroWalletCardProvider;
  },
) {
  await assertNotBlocked(caller.uid);
  const existing = await getDoc(cardCustomerPath(caller.uid));
  if (existing?.data["customerId"]) {
    return {
      enrolled: true,
      customerId: str(existing.data["customerId"]),
      provider: str(existing.data["provider"]) === "white" ? "white" : "black",
    };
  }
  const email = caller.email.trim();
  if (!email) throw new HttpError(422, "Save your email address in Profile before activating StroWallet cards.");
  const phone = toInternationalNigerianPhone(input.phone);
  if (!phone) throw new HttpError(422, "Enter a valid Nigerian phone number (e.g. 08012345678).");
  const dob = normalizeStroWalletDob(input.dob);
  if (!dob) throw new HttpError(422, "Enter your date of birth as YYYY-MM-DD or YYYY/MM/DD.");
  const state = normalizeNigerianStateCode(input.state);
  if (!state) throw new HttpError(422, "Enter your state.");
  const username = `us_${caller.uid.slice(0, 12)}`.toLowerCase();

  let created: { customerId: string; status: string };
  try {
    created = await createStroWalletCardCustomer({
      firstname: input.firstname.trim(),
      lastname: input.lastname.trim(),
      email,
      phone,
      nin: input.nin.trim(),
      dob,
      name: username,
      line1: input.line1.trim(),
      city: input.city.trim(),
      state,
      provider: input.provider,
    });
  } catch (error) {
    throw new HttpError(422, error instanceof Error ? error.message : "Could not register your card profile with StroWallet.");
  }

  await runTransaction(async (tx) => {
    tx.set(cardCustomerPath(caller.uid), {
      customerId: created.customerId,
      status: created.status,
      provider: input.provider,
      city: input.city.trim(),
      state,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  return { enrolled: true, customerId: created.customerId, provider: input.provider };
}

export async function issueCustomerCard(
  caller: FirebaseCaller,
  input: {
    type: StroWalletCardType;
    brand: StroWalletCardBrand;
    provider: StroWalletCardProvider;
    number?: string | undefined;
    deliveryAddress?: string | undefined;
    pendingOrderId?: string | undefined;
    pin: string;
  },
) {
  await assertNotBlocked(caller.uid);
  await verifyPin(caller.uid, input.pin);
  const [customerDoc, profileDoc] = await Promise.all([
    getDoc(cardCustomerPath(caller.uid)),
    getDoc(`users/${caller.uid}`),
  ]);
  const customerId = str(customerDoc?.data["customerId"]);
  if (!customerId) {
    throw new HttpError(422, "Complete your StroWallet cardholder KYC verification first.");
  }
  const cardholderName = str(profileDoc?.data["displayName"]).trim() || "UNITYSUB USER";

  // Physical cards without a pre-issued PAN are recorded as physical delivery orders so an issuer PAN can be linked on dispatch.
  if (input.type === "physical" && !input.number) {
    const address = (input.deliveryAddress ?? "").trim();
    if (address.length < 8) {
      throw new HttpError(422, "Enter your delivery address (at least 8 characters) or enter an issued physical card PAN to link.");
    }
    const orderId = `PHYS_${Date.now().toString(36).toUpperCase()}`;
    const now = new Date().toISOString();
    const record = {
      cardId: "",
      customerId,
      type: "physical",
      brand: input.brand,
      provider: input.provider,
      currency: "NGN",
      maskedPan: "PENDING DISPATCH",
      expiryMonth: "",
      expiryYear: "",
      status: "requested",
      cardholderName,
      deliveryAddress: address,
      createdAt: now,
      updatedAt: now,
    };
    await runTransaction(async (tx) => {
      tx.set(cardPath(caller.uid, orderId), record);
    });
    return { card: sanitizeCardDoc(orderId, record), message: "Physical card request submitted. Once your card is dispatched, link its PAN to activate." };
  }

  let existingPending: { id: string; deliveryAddress: string; createdAt: string } | null = null;
  if (input.type === "physical" && input.number && input.pendingOrderId) {
    const pendingDoc = await getDoc(cardPath(caller.uid, input.pendingOrderId));
    if (pendingDoc && str(pendingDoc.data["status"]) === "requested" && !str(pendingDoc.data["cardId"])) {
      existingPending = {
        id: pendingDoc.id,
        deliveryAddress: str(pendingDoc.data["deliveryAddress"]),
        createdAt: str(pendingDoc.data["createdAt"]),
      };
    }
  }

  let issued;
  try {
    issued = await createStroWalletNairaCard({
      customerId,
      type: input.type,
      brand: input.brand,
      provider: input.provider,
      number: input.type === "physical" ? input.number : undefined,
    });
  } catch (error) {
    throw new HttpError(422, error instanceof Error ? error.message : "StroWallet could not issue this card.");
  }

  const now = new Date().toISOString();
  const targetDocId = existingPending ? existingPending.id : issued.cardId;
  const docData = {
    cardId: issued.cardId,
    customerId: issued.customerId,
    type: issued.type,
    brand: issued.brand,
    provider: issued.provider,
    currency: issued.currency,
    maskedPan: issued.maskedPan,
    expiryMonth: issued.expiryMonth,
    expiryYear: issued.expiryYear,
    status: issued.status,
    cardholderName,
    deliveryAddress: (input.deliveryAddress ?? existingPending?.deliveryAddress ?? "").trim(),
    createdAt: existingPending?.createdAt || now,
    updatedAt: now,
  };
  await runTransaction(async (tx) => {
    tx.set(cardPath(caller.uid, targetDocId), docData);
  });
  return {
    card: sanitizeCardDoc(targetDocId, docData),
    message: `${issued.brand} ${issued.type} card is ready.`,
  };
}

async function requireOwnedCard(uid: string, id: string) {
  const doc = await getDoc(cardPath(uid, id));
  if (!doc) throw new HttpError(404, "Card not found.");
  return { id: doc.id, card: sanitizeCardDoc(doc.id, doc.data) };
}

export async function getCustomerCardDetails(uid: string, id: string) {
  const { card } = await requireOwnedCard(uid, id);
  if (!card.cardId) {
    throw new HttpError(422, "This physical card is awaiting dispatch before live card details are available.");
  }
  try {
    const detail = await viewStroWalletNairaCard(card.cardId);
    const updatedStatus = detail.status || card.status;
    const updatedExpiryMonth = detail.expiryMonth || card.expiryMonth;
    const updatedExpiryYear = detail.expiryYear || card.expiryYear;
    await runTransaction(async (tx) => {
      tx.set(cardPath(uid, id), {
        status: updatedStatus,
        expiryMonth: updatedExpiryMonth,
        expiryYear: updatedExpiryYear,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
    });
    return {
      card: {
        ...card,
        status: updatedStatus,
        expiryMonth: updatedExpiryMonth,
        expiryYear: updatedExpiryYear,
      },
      detail,
    };
  } catch (error) {
    throw new HttpError(502, error instanceof Error ? error.message : "Could not load StroWallet card details.");
  }
}

export async function setCustomerCardFreeze(
  caller: FirebaseCaller,
  id: string,
  active: boolean,
) {
  await assertNotBlocked(caller.uid);
  const { card } = await requireOwnedCard(caller.uid, id);
  if (!card.cardId) {
    throw new HttpError(422, "Only activated cards can be frozen or unfrozen.");
  }
  const target: "active" | "inactive" = active ? "active" : "inactive";
  try {
    const result = await updateStroWalletCardStatus(card.cardId, target);
    await runTransaction(async (tx) => {
      tx.set(cardPath(caller.uid, id), { status: target, updatedAt: new Date().toISOString() }, { merge: true });
    });
    return { status: target, message: result.message };
  } catch (error) {
    throw new HttpError(502, error instanceof Error ? error.message : "Could not update card status.");
  }
}

export async function fetchCustomerCardTransactions(uid: string, id: string) {
  const { card } = await requireOwnedCard(uid, id);
  if (!card.cardId) return { transactions: [] };
  try {
    const transactions = await getStroWalletCardHistory(card.cardId);
    return { transactions };
  } catch (error) {
    throw new HttpError(502, error instanceof Error ? error.message : "Could not fetch card transactions.");
  }
}

export async function updateCustomerCardPin(
  caller: FirebaseCaller,
  input: {
    id: string;
    mode: "change" | "reset";
    oldPin?: string | undefined;
    newPin: string;
    cvv?: string | undefined;
    paymentPin: string;
  },
) {
  await assertNotBlocked(caller.uid);
  await verifyPin(caller.uid, input.paymentPin);
  const { card } = await requireOwnedCard(caller.uid, input.id);
  if (!card.cardId) {
    throw new HttpError(422, "Activate this card before setting a card PIN.");
  }
  try {
    if (input.mode === "change") {
      if (!input.oldPin || !/^\d{4}$/.test(input.oldPin)) {
        throw new HttpError(422, "Enter the current 4-digit card PIN.");
      }
      return await changeStroWalletCardPin(card.cardId, input.oldPin, input.newPin);
    }
    return await resetStroWalletCardPin(card.cardId, input.newPin, card.provider, input.cvv);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, error instanceof Error ? error.message : "Could not update card PIN.");
  }
}
