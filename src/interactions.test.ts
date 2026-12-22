import type { Server } from "node:http";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { serveScene } from "./server.ts";

const setup = `
  scene.background = new THREE.Color("#203040");
  camera.position.set(0, 0, 10);
  const addBox = (x, name) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
    box.position.x = x;
    scene.add(box);
    addLabel(box, name, [0, 2, 0]);
    return box;
  };
  const queue = addBox(-3, "Queue label");
  const worker = addBox(3, "Worker label");
`;

const sceneWith = (body: string): string => `
export default function buildScene({
  THREE, scene, camera, controls, addLabel, describePart, addWalkthrough, addButton,
}) {
  ${setup}
  ${body}
}
`;

describe("interactions", () => {
  let browser: Browser;
  let server: Server;
  let page: Page;
  let repairs: string[];

  beforeAll(async () => {
    browser = await chromium.launch({
      channel: "chrome",
      args: ["--enable-unsafe-swiftshader"],
    });
  });

  afterAll(async () => {
    await browser.close();
  });

  const open = async (body: string): Promise<void> => {
    repairs = [];
    const served = await serveScene(sceneWith(body), (_code, error) => {
      repairs.push(error);
      return new Promise(() => {});
    });
    server = served.server;
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.goto(served.url);
  };

  const openWorking = async (body: string): Promise<void> => {
    await open(body);
    await page.getByText("Queue label").waitFor({ timeout: 5000 });
  };

  afterEach(async () => {
    await page.close();
    server.closeAllConnections();
    server.close();
  });

  const queuePosition = { x: 210, y: 300 };
  const workerPosition = { x: 590, y: 300 };

  const cursor = (): Promise<string> =>
    page.locator("canvas").evaluate((canvas) => getComputedStyle(canvas).cursor);

  describe("a scene with described parts", () => {
    const details = () => page.getByRole("complementary");

    beforeEach(async () => {
      await openWorking(`
        const lid = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
        lid.position.z = 0.5;
        queue.add(lid);
        describePart(queue, {
          name: "Order queue",
          purpose: "Holds <b>orders</b> until a worker is free.",
          files: ["src/queue.ts", "src/orders.ts"],
        });
        const ghost = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
        ghost.position.y = -3;
        ghost.visible = false;
        scene.add(ghost);
        describePart(ghost, { name: "Ghost", purpose: "Is hidden.", files: [] });
      `);
    });

    it("shows no details at first", async () => {
      expect(await details().isVisible()).toBe(false);
    });

    describe("when the pointer is over a described part", () => {
      beforeEach(async () => {
        await page.mouse.move(queuePosition.x, queuePosition.y);
      });

      it("shows that the part can be clicked", async () => {
        await expect.poll(cursor).toBe("pointer");
      });
    });

    describe("when the pointer is over a part without a description", () => {
      beforeEach(async () => {
        await page.mouse.move(queuePosition.x, queuePosition.y);
        await page.mouse.move(workerPosition.x, workerPosition.y);
      });

      it("does not suggest a click", async () => {
        await expect.poll(cursor).not.toBe("pointer");
      });
    });

    describe("when a described part is clicked", () => {
      beforeEach(async () => {
        await page.mouse.click(queuePosition.x, queuePosition.y);
        await details().waitFor({ timeout: 2000 });
      });

      it("shows its name", async () => {
        expect(await details().getByRole("heading").textContent()).toBe("Order queue");
      });

      it("shows its purpose as plain text", async () => {
        expect(await details().textContent()).toContain(
          "Holds <b>orders</b> until a worker is free.",
        );
      });

      it("shows its source files", async () => {
        expect(await details().getByRole("listitem").allTextContents()).toEqual([
          "src/queue.ts",
          "src/orders.ts",
        ]);
      });

      it.each([
        ["its close button is clicked", () => page.getByRole("button", { name: "Close" }).click()],
        ["Escape is pressed", () => page.keyboard.press("Escape")],
        ["empty space is clicked", () => page.mouse.click(400, 550)],
      ])("hides the details after %s", async (_action, act) => {
        await act();
        await expect.poll(() => details().isVisible()).toBe(false);
      });
    });

    describe("when the label of a described part is clicked", () => {
      beforeEach(async () => {
        const box = await page.getByText("Queue label").boundingBox();
        await page.mouse.click((box?.x ?? 0) + 5, (box?.y ?? 0) + 5);
      });

      it("shows the part's details", async () => {
        await expect.poll(() => details().isVisible()).toBe(true);
      });
    });

    describe("when the scene is dragged from a described part", () => {
      beforeEach(async () => {
        await page.mouse.move(queuePosition.x, queuePosition.y);
        await page.mouse.down();
        await page.mouse.move(queuePosition.x + 40, queuePosition.y, { steps: 4 });
        await page.mouse.up();
      });

      it("does not show details", async () => {
        expect(await details().isVisible()).toBe(false);
      });
    });

    describe("when a hidden part is clicked", () => {
      beforeEach(async () => {
        await page.mouse.click(400, 480);
      });

      it("does not show details", async () => {
        expect(await details().isVisible()).toBe(false);
      });
    });
  });

  describe("a scene with a walkthrough", () => {
    const horizontalPosition = async (text: string): Promise<number> => {
      const box = await page.getByText(text).boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0) / 2;
    };
    const walkthrough = () => page.getByRole("region", { name: "Follow an order" });
    const clickButton = (name: string) => page.getByRole("button", { name }).click();

    beforeEach(async () => {
      await openWorking(`
        const log = addLabel(scene, "log:", [0, -3, 0]);
        const write = (text) => { log.element.textContent += " " + text; };
        addWalkthrough({
          title: "Follow an order",
          steps: [
            {
              title: "The order waits",
              text: "The queue holds it.",
              focus: queue,
              onEnter: () => write("enter-queue"),
              onLeave: () => write("leave-queue"),
            },
            {
              title: "A worker takes it",
              text: "The worker handles it.",
              focus: worker,
              onEnter: () => write("enter-worker"),
              animate: (seconds, delta) => {
                if (seconds > 0 && seconds < 0.5 && delta > 0) worker.name = "started-near-zero";
                if (seconds > 0.6 && worker.name !== "done") {
                  write(worker.name);
                  worker.name = "done";
                }
              },
            },
            { title: "All done", text: "The order is complete." },
          ],
        });
      `);
    });

    it("offers it without starting it", async () => {
      expect(await walkthrough().isVisible()).toBe(false);
    });

    describe("when it is started", () => {
      beforeEach(async () => {
        await clickButton("Follow an order");
        await walkthrough().waitFor({ timeout: 2000 });
      });

      it("explains the first step", async () => {
        const text = await walkthrough().textContent();
        expect(text).toContain("The order waits");
        expect(text).toContain("The queue holds it.");
        expect(text).toContain("1 of 3");
      });

      it("enters the first step", async () => {
        expect(await page.getByText("log:").textContent()).toBe("log: enter-queue");
      });

      it("moves the camera to the step's part", async () => {
        await expect
          .poll(() => horizontalPosition("Queue label"), { timeout: 4000 })
          .toBeCloseTo(400, -1);
      });

      it("has no previous step", async () => {
        expect(await page.getByRole("button", { name: "Back" }).isDisabled()).toBe(true);
      });

      describe("and the next step is chosen", () => {
        beforeEach(async () => {
          await clickButton("Next");
        });

        it("explains that step", async () => {
          expect(await walkthrough().textContent()).toContain("A worker takes it");
        });

        it("leaves the first step before it enters the next", async () => {
          expect(await page.getByText("log:").textContent()).toContain(
            "enter-queue leave-queue enter-worker",
          );
        });

        it("runs the step's animation from its start", async () => {
          await expect
            .poll(() => page.getByText("log:").textContent(), { timeout: 4000 })
            .toContain("started-near-zero");
        });

        it("moves the camera to that step's part", async () => {
          await expect
            .poll(() => horizontalPosition("Worker label"), { timeout: 4000 })
            .toBeCloseTo(400, -1);
        });

        it("can go back", async () => {
          await clickButton("Back");
          expect(await walkthrough().textContent()).toContain("The order waits");
        });
      });

      describe("and the last step is finished", () => {
        beforeEach(async () => {
          await clickButton("Next");
          await clickButton("Next");
          await clickButton("Finish");
        });

        it("closes the walkthrough", async () => {
          expect(await walkthrough().isVisible()).toBe(false);
        });

        it("shows the whole scene again", async () => {
          await expect
            .poll(() => horizontalPosition("Queue label"), { timeout: 4000 })
            .toBeCloseTo(210, -1);
        });
      });

      describe("and Escape is pressed", () => {
        beforeEach(async () => {
          await page.keyboard.press("Escape");
        });

        it("closes the walkthrough", async () => {
          expect(await walkthrough().isVisible()).toBe(false);
        });

        it("leaves the step", async () => {
          expect(await page.getByText("log:").textContent()).toBe("log: enter-queue leave-queue");
        });
      });

      describe("and the scene is dragged while the camera moves", () => {
        let released: number;

        beforeEach(async () => {
          await clickButton("Next");
          await page.mouse.move(400, 100);
          await page.mouse.down();
          await page.mouse.move(410, 100);
          await page.mouse.up();
          await page.waitForTimeout(700);
          released = await horizontalPosition("Worker label");
          await page.waitForTimeout(700);
        });

        it("leaves the camera to the user", async () => {
          expect(await horizontalPosition("Worker label")).toBeCloseTo(released, -1);
        });
      });
    });
  });

  describe("a walkthrough step about several parts", () => {
    const centerOf = async (text: string): Promise<number> => {
      const box = await page.getByText(text).boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0) / 2;
    };

    beforeEach(async () => {
      await openWorking(`
        camera.position.set(0, 0, 40);
        const store = addBox(12, "Store label");
        addLabel(scene, "Middle", [7.5, 0, 0]);
        addWalkthrough({
          title: "Tour",
          steps: [{ title: "Hand over", text: "The worker stores it.", focus: [worker, store] }],
        });
      `);
      await page.getByRole("button", { name: "Tour" }).click();
    });

    it("moves the camera to the middle of them and shows them all", async () => {
      await expect
        .poll(async () => (await centerOf("Worker label")) + (await centerOf("Store label")), {
          timeout: 4000,
        })
        .toBeCloseTo(800, -1);
      expect(await centerOf("Worker label")).toBeGreaterThan(80);
      expect(await centerOf("Worker label")).toBeLessThan(200);
    });

    it("keeps them above the text", async () => {
      const middleOfWindow = 300;
      await page.waitForTimeout(1500);
      const panel = await page.getByRole("region", { name: "Tour" }).boundingBox();
      const label = await page.getByText("Middle").boundingBox();
      const middle = (label?.y ?? 0) + (label?.height ?? 0) / 2;
      expect(middle).toBeLessThan(middleOfWindow);
      expect(middle).toBeCloseTo((panel?.y ?? 0) / 2, -1.5);
    });
  });

  describe("a walkthrough step about parts that span the scene", () => {
    const queueLabelPosition = async (): Promise<number> => {
      const box = await page.getByText("Queue label").boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0) / 2;
    };
    let positionAtHome: number;

    beforeEach(async () => {
      await openWorking(`
        camera.position.set(0, 0, 8);
        addWalkthrough({
          title: "Tour",
          steps: [{ title: "Look", text: "Look at both.", focus: [queue, worker] }],
        });
      `);
      positionAtHome = await queueLabelPosition();
      await page.getByRole("button", { name: "Tour" }).click();
      await page.waitForTimeout(1500);
    });

    it("does not move the camera farther away than the whole scene needs", async () => {
      expect(await queueLabelPosition()).toBeCloseTo(positionAtHome, -1);
    });
  });

  describe("a scene with a button", () => {
    beforeEach(async () => {
      await openWorking(`
        let failures = 0;
        const button = addButton("Fail a worker", () => {
          failures += 1;
          button.textContent = "Failed workers: " + failures;
        });
      `);
      await page.getByRole("button", { name: "Fail a worker" }).click();
    });

    it("runs its action", async () => {
      await page.getByRole("button", { name: "Failed workers: 1" }).waitFor({ timeout: 2000 });
    });
  });

  describe("a scene with a button that fails", () => {
    beforeEach(async () => {
      await openWorking(`addButton("Explode", () => { throw new Error("gear exploded"); });`);
      await page.getByRole("button", { name: "Explode" }).click();
    });

    it("is sent for repair", async () => {
      await expect.poll(() => repairs).toEqual([expect.stringContaining("gear exploded")]);
    });
  });

  describe.each([
    {
      problem: "describes something that is not an object",
      body: `describePart(undefined, { name: "Queue", purpose: "Holds orders.", files: [] });`,
      error: "describePart needs a THREE.Object3D",
    },
    {
      problem: "has a walkthrough without steps",
      body: `addWalkthrough({ title: "Tour", steps: [] });`,
      error: "addWalkthrough needs at least one step",
    },
    {
      problem: "has a later step that focuses on something that is not an object",
      body: `addWalkthrough({ title: "Tour", steps: [
        { title: "One", text: "One." }, { title: "Two", text: "Two.", focus: "worker" },
      ] });`,
      error: "The focus of a walkthrough step must be a THREE.Object3D",
    },
  ])("a scene that $problem", ({ body, error }) => {
    beforeEach(async () => {
      await open(body);
    });

    it("is sent for repair with a clear error", async () => {
      await expect.poll(() => repairs, { timeout: 5000 }).toEqual([expect.stringContaining(error)]);
    });
  });
});
