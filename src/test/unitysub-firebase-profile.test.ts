import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("Firebase profile records", () => {
  it("does not request NIN during sign-up", () => {
    const html = readFileSync(
      resolve(process.cwd(), "public/UNITYSUB_PHYSICAL_CARD_DISPLAY_FIXED.html"),
      "utf8",
    );
    const firebaseSource = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase.js"),
      "utf8",
    );

    expect(html).not.toContain('id="createNin"');
    expect(html).not.toContain('id="createKycConsent"');
    expect(firebaseSource).not.toContain("createNin");
    expect(firebaseSource).not.toContain("createKycConsent");
  });

  it("does not request residential address during sign-up", () => {
    const html = readFileSync(
      resolve(process.cwd(), "public/UNITYSUB_PHYSICAL_CARD_DISPLAY_FIXED.html"),
      "utf8",
    );
    const firebaseSource = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase.js"),
      "utf8",
    );

    expect(html).not.toContain("createAddress");
    expect(firebaseSource).not.toContain("createAddress");
  });

  it("keeps profile fields while excluding passwords, PINs, and NIN values", async () => {
    const helperSource = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase-profile.js"),
      "utf8",
    );
    const helperUrl = `data:text/javascript;base64,${Buffer.from(helperSource).toString("base64")}`;
    const { createProfileRecord } = await import(helperUrl);
    const profile = createProfileRecord({
      displayName: "Amina Bello",
      email: "AMINA@example.com",
      address: "12 Unity Road",
      state: "Lagos",
      dateOfBirth: "1994-05-12",
      gender: "Female",
      phoneNumber: "08012345678",
      nickname: "Amina",
      password: "not-a-real-password",
      pin: "1234",
      nin: "12345678901",
    });

    expect(profile).toEqual({
      displayName: "Amina Bello",
      email: "amina@example.com",
      address: "12 Unity Road",
      state: "Lagos",
      dateOfBirth: "1994-05-12",
      gender: "Female",
      phoneNumber: "+2348012345678",
      nickname: "Amina",
    });
  });

  it("normalizes optional phone numbers when provided", async () => {
    const helperSource = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase-profile.js"),
      "utf8",
    );
    const helperUrl = `data:text/javascript;base64,${Buffer.from(helperSource).toString("base64")}`;
    const { normalizePhoneNumber } = await import(helperUrl);

    expect(normalizePhoneNumber("08012345678")).toBe("+2348012345678");
    expect(normalizePhoneNumber("2348012345678")).toBe("+2348012345678");
    expect(normalizePhoneNumber("+1 (415) 555-2671")).toBe("+14155552671");
    expect(normalizePhoneNumber("")).toBe("");
    expect(normalizePhoneNumber("12345")).toBe("");
  });

  it("uses email-only auth without requiring email verification", () => {
    const firebaseSource = readFileSync(
      resolve(process.cwd(), "public/unitysub-firebase.js"),
      "utf8",
    );
    const html = readFileSync(
      resolve(process.cwd(), "public/UNITYSUB_PHYSICAL_CARD_DISPLAY_FIXED.html"),
      "utf8",
    );

    expect(firebaseSource).toContain("createUserWithEmailAndPassword");
    expect(firebaseSource).toContain("signInWithEmailAndPassword");
    expect(firebaseSource).not.toContain("sendEmailVerification");
    expect(firebaseSource).not.toContain("PhoneAuthProvider");
    expect(firebaseSource).not.toContain("signInWithPhoneNumber");
    expect(firebaseSource).not.toContain("signInWithCustomToken");
    expect(html).not.toContain("Email or phone number");
    expect(html).not.toContain('id="unitysubSmsLoginSection"');
    expect(html).not.toContain('id="unitysubSignupModePhone"');
  });

  it("replaces Refer & Earn with StroWallet Virtual and Physical Cards navigation", () => {
    const html = readFileSync(
      resolve(process.cwd(), "public/UNITYSUB_PHYSICAL_CARD_DISPLAY_FIXED.html"),
      "utf8",
    );

    expect(html).toContain('id="cardsPage"');
    expect(html).toContain("go('cards')");
    expect(html).toContain('id="unityVirtualCard"');
    expect(html).toContain('id="unityPhysicalCard"');
    expect(html).toContain('/assets/aistudio/WhatsApp_Image_2026-11-22_at_1.19.30_PM_5bc76058.jpeg');
    expect(html).toContain('id="unityCardFreezeLabel"');
    expect(html).not.toContain('id="referralPage"');
    expect(html).not.toContain("Refer & Earn");
  });

  it("limits profile reads to the owner or verified admin", () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");

    expect(rules).toContain("request.auth.uid == userId");
    expect(rules).toContain("allow get: if ownsUser(userId) || isAdmin();");
    expect(rules).toContain("allow list: if isVerifiedBootstrapAdmin();");
  });

  it("prevents profile and preference deletion", () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");

    expect(rules).toContain("allow delete: if false;");
  });
});
