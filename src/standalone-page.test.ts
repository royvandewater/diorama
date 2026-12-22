import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createStandalonePage } from "./standalone-page.ts";

const hostPolicy = "script-src 'self' 'unsafe-inline'";

const sceneWith = (body: string): string =>
  `export default function buildScene({ THREE, scene, addLabel }) {\n${body}\n}\n`;

describe("a standalone page", () => {
  let browser: Browser;
  let page: Page;
  let server: Server;
  let requests: string[];
  let errors: string[];

  beforeAll(async () => {
    browser = await chromium.launch({
      channel: "chrome",
      args: ["--enable-unsafe-swiftshader"],
    });
  });

  afterAll(async () => {
    await browser.close();
  });

  const open = async (code: string, title: string): Promise<void> => {
    const html = await createStandalonePage(code, title);
    server = createServer((_request, response) => {
      response.writeHead(200, {
        "content-type": "text/html",
        "content-security-policy": hostPolicy,
      });
      response.end(html);
    });
    server.listen(0, "localhost");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    await page.goto(`http://localhost:${port}/shared/page.html`);
  };

  beforeEach(async () => {
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    requests = [];
    errors = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
  });

  afterEach(async () => {
    await page.close();
    server.closeAllConnections();
    server.close();
  });

  describe("on a host that only allows inline scripts", () => {
    beforeEach(async () => {
      await open(
        sceneWith(`
          const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
          scene.add(box);
          addLabel(box, "Order </script> <!-- <script> $& queue");
        `),
        "Fish & <Chips>",
      );
      await page.getByText("Order </script> <!-- <script> $& queue").waitFor({ timeout: 5000 });
    });

    it("loads without errors", () => {
      expect(errors).toEqual([]);
    });

    it("requests nothing but itself", () => {
      expect(requests.filter((path) => path.startsWith("/"))).toEqual(["/shared/page.html"]);
    });

    it("shows its title", async () => {
      expect(await page.title()).toBe("Fish & <Chips>");
    });

    it("blocks network requests from the scene", async () => {
      const outcome = await page.evaluate(() =>
        fetch("https://example.com", { mode: "no-cors" }).then(
          () => "sent",
          () => "blocked",
        ),
      );
      expect(outcome).toBe("blocked");
    });
  });

  describe("when its scene fails", () => {
    beforeEach(async () => {
      await open(sceneWith(`throw new Error("no such gear");`), "Broken");
      await page.getByText("This scene hit an error").waitFor({ timeout: 5000 });
    });

    it("shows the error", async () => {
      expect(await page.getByRole("alert").textContent()).toContain("no such gear");
    });

    it("does not offer a repair", async () => {
      expect(await page.getByRole("alert").textContent()).not.toMatch(/Claude|diorama again/);
    });

    it("does not report the error to its host", () => {
      expect(requests).not.toContain("/errors");
    });
  });
});
