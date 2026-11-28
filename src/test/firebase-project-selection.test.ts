import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("UNITYSUB Firebase project selection", () => {
  it("keeps web auth, Firestore, Firebase CLI, and callable auth on the selected project", () => {
    const root = process.cwd();
    const webConfig = JSON.parse(
      readFileSync(resolve(root, "firebase-applet-config.json"), "utf8"),
    ) as { projectId: string; apiKey: string };
    const cliConfig = JSON.parse(readFileSync(resolve(root, ".firebaserc"), "utf8")) as {
      projects: { default: string };
    };
    const functionConfig = readFileSync(
      resolve(root, "firebase/functions/firebase-config.js"),
      "utf8",
    );

    expect(webConfig.projectId).toBe("gen-lang-client-0044102200");
    expect(cliConfig.projects.default).toBe(webConfig.projectId);
    expect(functionConfig).toContain(webConfig.apiKey);
  });
});