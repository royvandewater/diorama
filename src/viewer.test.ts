import type { Server } from "node:http";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { serveScene } from "./server.ts";

const code = `
export default function buildScene({ THREE, scene, camera, controls, addLabel }) {
  scene.background = new THREE.Color("#ff0000");
  camera.position.set(0, 2, 10);
  controls.target.set(0, 0, 0);
  const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  box.position.x = 3;
  scene.add(box);
  addLabel(box, "Order queue", [0, 1, 0]);
  const clock = addLabel(box, "Not animated", [0, -1, 0]);
  return (elapsedSeconds, deltaSeconds) => {
    if (elapsedSeconds > 0 && deltaSeconds > 0) clock.element.textContent = "Animated";
  };
}
`;

const horizontalPosition = async (locator: Locator): Promise<number | undefined> =>
  (await locator.boundingBox())?.x;

describe("viewer", () => {
  let browser: Browser;
  let server: Server;
  let page: Page;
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

  beforeEach(async () => {
    const served = await serveScene(code, async () => {
      throw new Error("the scene needed a repair");
    });
    server = served.server;
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(served.url);
    await page.getByText("Order queue").waitFor({ timeout: 5000 });
  });

  afterEach(async () => {
    await page.close();
    server.closeAllConnections();
    server.close();
  });

  it("loads without errors", () => {
    expect(errors).toEqual([]);
  });

  it("shows a label at its part", async () => {
    expect(await horizontalPosition(page.getByText("Order queue"))).toBeGreaterThan(400);
  });

  it("runs the scene's animation", async () => {
    await page.getByText("Animated", { exact: true }).waitFor({ timeout: 5000 });
  });

  describe("when dragged", () => {
    let before: number | undefined;

    beforeEach(async () => {
      before = await horizontalPosition(page.getByText("Order queue"));
      await page.mouse.move(400, 300);
      await page.mouse.down();
      await page.mouse.move(600, 300, { steps: 5 });
      await page.mouse.up();
    });

    it("orbits around the scene", async () => {
      await expect
        .poll(() => horizontalPosition(page.getByText("Order queue")))
        .not.toBeCloseTo(before ?? 0, 0);
    });
  });

  describe("when the window is resized", () => {
    beforeEach(async () => {
      await page.setViewportSize({ width: 1200, height: 500 });
    });

    it("fills the window", async () => {
      await expect
        .poll(() => page.locator("canvas").boundingBox())
        .toEqual({ x: 0, y: 0, width: 1200, height: 500 });
    });
  });

  describe("when the scene makes a network request", () => {
    let request: Promise<string>;

    beforeEach(() => {
      request = page.evaluate(() =>
        fetch("https://example.com", { mode: "no-cors" }).then(
          () => "sent",
          () => "blocked",
        ),
      );
    });

    it("blocks it", async () => {
      expect(await request).toBe("blocked");
    });
  });
});
