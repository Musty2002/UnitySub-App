import { describe, expect, it, vi } from "vitest";
import firebaseConfig from "../../firebase-applet-config.json";
import { forwardFirebaseAuthRequest } from "../routes/api.firebase-auth-proxy";

function makeRequest(url: string): Request {
  return new Request("https://unitysub.example/api/firebase-auth-proxy", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "must-not-forward",
      },
      body: "{\"email\":\"member@example.com\"}",
    }),
  });
}

describe("Firebase authentication proxy", () => {
  it("rejects valid JSON that is not a request object", async () => {
    const response = await forwardFirebaseAuthRequest(
      new Request("https://unitysub.example/api/firebase-auth-proxy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "null",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { message: "INVALID_JSON" } });
  });

  it("rejects targets outside the selected Firebase Auth hosts", async () => {
    const upstreamFetch = vi.fn<typeof fetch>();
    const response = await forwardFirebaseAuthRequest(
      makeRequest(`https://example.com/v1/accounts:signIn?key=${firebaseConfig.apiKey}`),
      upstreamFetch,
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: { message: "FORBIDDEN_TARGET" } });
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it("forwards only approved headers to the selected Firebase Auth project", async () => {
    let forwardedUrl = "";
    let forwardedInit: RequestInit | undefined;
    const upstreamFetch: typeof fetch = async (input, init) => {
      forwardedUrl = String(input);
      forwardedInit = init;
      return new Response("{\"ok\":true}", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseConfig.apiKey}`;

    const response = await forwardFirebaseAuthRequest(makeRequest(url), upstreamFetch);
    const forwardedHeaders = new Headers(forwardedInit?.headers);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(forwardedUrl).toBe(url);
    expect(forwardedHeaders.get("content-type")).toBe("application/json");
    expect(forwardedHeaders.get("authorization")).toBeNull();
  });
});