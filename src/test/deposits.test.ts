import { describe, expect, it } from "vitest";
import { depositCreditMinor, minorToNairaText, sameSecret, sessionConfirmed } from "@/lib/wallet-logic";

describe("bank deposit confirmation", () => {
  it("credits only when StroWallet says the transfer was received", () => {
    expect(sessionConfirmed({ message: "Transaction received.", status: 200 })).toBe(true);
    expect(sessionConfirmed({ message: "Transaction not received.", status: 400 })).toBe(false);
    expect(sessionConfirmed({ message: "Transaction not received.", status: 200 })).toBe(false);
    expect(sessionConfirmed(null)).toBe(false);
  });
  it("sends StroWallet the amount as naira text", () => {
    expect(minorToNairaText(10000)).toBe("100");
    expect(minorToNairaText(10050)).toBe("100.50");
  });
  it("accepts a deposit alert only with the exact shared token", () => {
    expect(sameSecret("abc123", "abc123")).toBe(true);
    expect(sameSecret("abc124", "abc123")).toBe(false);
    expect(sameSecret("", "")).toBe(false);
    expect(sameSecret("abc", "abc123")).toBe(false);
  });
});

describe("deposit credit after StroWallet's fee", () => {
  it("credits the settled amount StroWallet reports", () => {
    expect(depositCreditMinor("100", 99.1, 0.9)).toBe(9910);
  });
  it("credits amount sent minus fee when no settled amount is given", () => {
    expect(depositCreditMinor("100", undefined, 0.9)).toBe(9910);
    expect(depositCreditMinor(100)).toBe(10000);
  });
  it("never credits more than was sent", () => {
    expect(depositCreditMinor("100", 150)).toBe(10000);
    expect(() => depositCreditMinor("100", undefined, 100)).toThrow();
  });
});

describe("static account alerts", () => {
  it("still takes the fee off when StroWallet reports settled equal to sent", () => {
    expect(depositCreditMinor(100, 100, 0.900000000000000022)).toBe(9910);
  });
});
