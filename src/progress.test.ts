import assert from "node:assert/strict";
import type { Server } from "node:http";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ReportProgress } from "./generation.ts";
import { serveGeneration } from "./server.ts";

const sceneCode = `
export default function buildScene({ THREE, scene, addLabel }) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(box);
  addLabel(box, "Order queue");
}
`;

describe("following progress", () => {
  let browser: Browser;
  let server: Server;
  let page: Page;
  let url: string;
  let finished: Promise<unknown>;
  let report: ReportProgress;
  let finishScene: (code: string) => void;
  let failScene: (error: Error) => void;

  beforeAll(async () => {
    browser = await chromium.launch({
      channel: "chrome",
      args: ["--enable-unsafe-swiftshader"],
    });
  });

  afterAll(async () => {
    await browser.close();
  });

  beforeEach(async () => {
    let reportToPage: ReportProgress | undefined;
    const served = await serveGeneration(
      (reportProgress) => {
        reportToPage = reportProgress;
        return new Promise((resolve, reject) => {
          finishScene = resolve;
          failScene = reject;
        });
      },
      async () => {
        throw new Error("the scene needed a repair");
      },
    );
    assert(reportToPage, new Error("generation did not start"));
    report = reportToPage;
    ({ server, url } = served);
    finished = served.finished.catch((error: unknown) => error);
    page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    await page.goto(url);
    await page.getByRole("heading", { name: "Claude is starting" }).waitFor({ timeout: 5000 });
  });

  afterEach(async () => {
    await page.close();
    server.closeAllConnections();
    server.close();
  });

  const heading = (name: string) => page.getByRole("heading", { name }).waitFor({ timeout: 5000 });

  const activities = () => page.getByRole("log", { name: "Activity" }).getByRole("listitem");

  it("shows how long Claude has been working", async () => {
    await page.getByRole("timer").getByText("0:01").waitFor({ timeout: 5000 });
  });

  describe("when Claude reads the project", () => {
    beforeEach(async () => {
      report({ type: "activity", kind: "search", text: "**/*.ts" });
      report({ type: "activity", kind: "read", text: "src/<b>queue</b>.ts" });
      report({ type: "activity", kind: "note", text: "I will build a clock." });
      await heading("Claude is reading the project");
    });

    it("lists what it does", async () => {
      await expect
        .poll(() => activities().allTextContents())
        .toEqual(["Searched **/*.ts", "Read src/<b>queue</b>.ts", "I will build a clock."]);
    });

    describe("and the page is reloaded", () => {
      beforeEach(async () => {
        await page.reload();
      });

      it("still lists all of it", async () => {
        await expect.poll(() => activities().count()).toBe(3);
      });
    });
  });

  describe("when Claude reads more files than fit on the page", () => {
    beforeEach(() => {
      for (let index = 1; index <= 80; index += 1)
        report({ type: "activity", kind: "read", text: `src/file-${index}.ts` });
    });

    it("keeps the latest file in view", async () => {
      await expect.poll(async () => (await activities().last().boundingBox())?.y).toBeLessThan(600);
    });
  });

  describe("when Claude thinks", () => {
    beforeEach(() => {
      report({ type: "thinking" });
    });

    it("says so", async () => {
      await heading("Claude is thinking");
    });
  });

  describe("when Claude writes the scene", () => {
    const code = () => page.getByRole("region", { name: "Scene code" });

    beforeEach(async () => {
      report({ type: "code-started" });
      report({ type: "code", text: "const gear = 1;\nconst " });
      report({ type: "code", text: "wheel = 2;" });
      await heading("Claude is writing the scene");
    });

    it("shows the code so far", async () => {
      await expect
        .poll(() => code().locator("pre").textContent())
        .toBe("const gear = 1;\nconst wheel = 2;");
    });

    it("counts its lines", async () => {
      await code().getByText("2 lines").waitFor({ timeout: 5000 });
    });

    describe("and starts over", () => {
      beforeEach(() => {
        report({ type: "code-started" });
        report({ type: "code", text: "const cog = 3;" });
      });

      it("shows only the new code", async () => {
        await expect.poll(() => code().locator("pre").textContent()).toBe("const cog = 3;");
      });
    });
  });

  describe("when the scene is ready", () => {
    beforeEach(() => {
      finishScene(sceneCode);
    });

    it("shows the scene", async () => {
      await page.getByText("Order queue").waitFor({ timeout: 8000 });
    });
  });

  describe("when generating the scene fails", () => {
    beforeEach(async () => {
      failScene(new Error("Please run /login"));
      await finished;
      server.closeAllConnections();
      server.close();
      await heading("The scene could not be generated");
    });

    it("shows why", async () => {
      expect(await page.getByRole("alert").textContent()).toContain("Please run /login");
    });
  });

  describe("when diorama is stopped", () => {
    beforeEach(() => {
      server.closeAllConnections();
      server.close();
    });

    it("says so", async () => {
      await heading("Lost contact with diorama");
    });
  });
});
