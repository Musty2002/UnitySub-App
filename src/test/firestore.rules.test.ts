import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
const blueprint = JSON.parse(
  readFileSync(resolve(process.cwd(), "firebase-blueprint.json"), "utf8"),
) as {
  entities: Record<
    string,
    { properties: Record<string, { maxLength?: number }>; required?: string[] }
  >;
  firestore: Record<string, unknown>;
};

describe("Firestore security rules & Dirty Dozen invariants", () => {
  it("enforces global default-deny safety net and rules_version 2", () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain("match /{document=**}");
    expect(rules).toContain("allow read, write: if false;");
  });

  it("blocks unauthenticated reads and cross-user PII reads while permitting verified admin list", () => {
    expect(rules).toContain("function ownsUser(userId)");
    expect(rules).toContain("request.auth.uid == userId");
    expect(rules).toContain("allow get: if ownsUser(userId) || isAdmin();");
    expect(rules).toContain("allow list: if isVerifiedBootstrapAdmin();");
  });

  it("blocks shadow fields, secret storage, and role self-escalation", () => {
    expect(rules).toContain("function isValidUserProfile(data)");
    expect(rules).toContain("data.keys().hasOnly([");
    expect(rules).toContain("data.keys().hasAll([");
    expect(rules).not.toContain("'password'");
    expect(rules).not.toContain("'pin'");
    expect(rules).not.toContain("'nin'");
    expect(rules).toContain("match /admins/{adminId}");
    expect(rules).toContain("allow create, update, delete: if false;");
  });

  it("requires verified email for bootstrapped admin access (anti-spoofing)", () => {
    expect(rules).toContain("request.auth.token.email_verified == true");
  });

  it("requires cryptographic token proof before phoneVerified can be true", () => {
    expect(rules).toContain("data.phoneNumber == request.auth.token.phone_number");
    expect(rules).toContain("data.phoneVerified == false");
  });

  it("enforces immutable createdAt and server-verified request.time timestamps", () => {
    expect(rules).toContain("incoming().createdAt == request.time");
    expect(rules).toContain("incoming().createdAt == existing().createdAt");
    expect(rules).toContain("data.updatedAt == request.time");
  });

  it("wraps every update in validation blueprint and action-based affectedKeys allowlists", () => {
    expect(rules).toContain("isValidUserProfile(incoming())");
    expect(rules).toContain("isValidUserPreferences(incoming())");
    expect(rules).toContain("affectedKeys().hasOnly(");
  });

  it("gates preferences subcollection on parent user existence and preferenceId == 'app'", () => {
    expect(rules).toContain("preferenceId == 'app'");
    expect(rules).toContain("exists(/databases/$(database)/documents/users/$(userId))");
  });

  it("keeps blueprint maxLength constraints synchronized with firestore.rules", () => {
    const profileProps = blueprint.entities["UserProfile"]?.properties;
    expect(profileProps?.["displayName"]?.maxLength).toBe(100);
    expect(profileProps?.["nickname"]?.maxLength).toBe(24);
    expect(profileProps?.["phoneNumber"]?.maxLength).toBe(20);
    expect(rules).toContain("data.displayName.size() <= 100");
    expect(rules).toContain("data.nickname.size() <= 24");
    expect(rules).toContain("data.phoneNumber.size() <= 20");
  });

  it("maps normalized phone numbers to deterministic internal auth emails without leaking aliases into profiles", async () => {
    const helperSource = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase-profile.js"),
      "utf8",
    );
    const helperUrl = `data:text/javascript;base64,${Buffer.from(helperSource).toString("base64")}`;
    const { createProfileRecord, isPhoneAliasEmail, phoneToAuthEmail } = await import(helperUrl);

    expect(phoneToAuthEmail("08012345678")).toBe("phone.2348012345678@unitysub.app");
    expect(phoneToAuthEmail("+2348012345678")).toBe("phone.2348012345678@unitysub.app");
    expect(phoneToAuthEmail("invalid")).toBe("");
    expect(isPhoneAliasEmail("phone.2348012345678@unitysub.app")).toBe(true);
    expect(isPhoneAliasEmail("amina@example.com")).toBe(false);

    const record = createProfileRecord({
      displayName: "Musa Abdullahi",
      email: "phone.2348012345678@unitysub.app",
      phoneNumber: "08012345678",
    });
    expect(record.email).toBe("");
    expect(record.phoneNumber).toBe("+2348012345678");
  });

  it("targets the default provisioned Firebase project and loads the local same-origin SDK bundle", () => {
    const appFirebase = readFileSync(resolve(process.cwd(), "src/lib/firebase.ts"), "utf8");
    const customerFirebase = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase.js"),
      "utf8",
    );
    const config = JSON.parse(
      readFileSync(resolve(process.cwd(), "firebase-applet-config.json"), "utf8"),
    ) as { projectId: string; firestoreDatabaseId: string };

    expect(config.projectId).toBe("gen-lang-client-0044102200");
    expect(config.firestoreDatabaseId).toBe(
      "ai-studio-unitysub-c568ff52-8f9c-471f-b919-6b50d674db4b",
    );
    expect(appFirebase).toContain("firebase-applet-config.json");
    expect(appFirebase).toContain("FetchProvider.initialize");
    expect(customerFirebase).toContain("/unitysub-firebase-sdk.js");
    expect(customerFirebase).toContain("gen-lang-client-0044102200");
    expect(customerFirebase).toContain(config.firestoreDatabaseId);
    expect(customerFirebase).not.toContain("gstatic.com/firebasejs");
    expect(customerFirebase).not.toContain("await loadFirebaseConfig");

    const sdkBundle = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase-sdk.js"),
      "utf8",
    );
    expect(sdkBundle).toContain("globalThis.fetch(");
    expect(sdkBundle).toContain("/api/firebase-auth-proxy");
  });
});
