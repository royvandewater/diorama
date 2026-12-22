import type { Server } from "node:http";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { repairPrompt, scenePrompt } from "./scene-prompt.ts";
import { serveScene } from "./server.ts";

const sceneWith = (body: string): string => `
export default function buildScene({ THREE, scene, camera, addLabel, addWalkthrough, addButton, kit }) {
  scene.background = new THREE.Color("#000000");
  scene.add(new THREE.AmbientLight("#ffffff", 3));
  camera.position.set(0, 0, 10);
  const log = addLabel(scene, "log:", [0, -3, 0]);
  const write = (text) => { log.element.textContent += " " + text; };
  const state = addLabel(scene, "state:", [0, -4, 0]);
  const show = (value) => { state.element.textContent = "state: " + JSON.stringify(value); };
  const round = (vector) => vector.toArray().map((value) => Math.round(value * 10) / 10 + 0);
  const packet = kit.box(scene, [1, 1, 1], "#fff");
  const reply = kit.box(scene, [1, 1, 1], "#fff");
  const there = [[-4, 0, 0], [4, 0, 0]];
  const animate = (() => { ${body} })();
  addLabel(scene, "Built");
  return animate;
}
`;

describe("flows", () => {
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
    await page.getByText("Built").waitFor({ timeout: 5000 });
  };

  afterEach(async () => {
    await page.close();
    server.closeAllConnections();
    server.close();
  });

  const clickButton = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const log = () => page.getByText("log:").textContent();
  const state = async (): Promise<unknown> => {
    const text = await page.getByText("state:").textContent();
    return JSON.parse((text ?? "").replace("state: ", ""));
  };
  const expectLog = (text: string) => expect.poll(log, { timeout: 5000 }).toContain(text);

  describe("their functions", () => {
    beforeEach(async () => {
      await openWorking(`
        const flow = kit.flow({ legs: [{ item: packet, path: there }] });
        show(Object.keys(flow).map((name) => "flow." + name));
      `);
    });

    it("are all explained to Claude", async () => {
      const names = (await state()) as string[];
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((name) => !scenePrompt(undefined).includes(name))).toEqual([]);
      expect(names.filter((name) => !repairPrompt("", "", undefined).includes(name))).toEqual([]);
    });
  });

  describe("a flow that a button plays", () => {
    beforeEach(async () => {
      await openWorking(`
        const seen = { packet: [], reply: [], during: [] };
        const flow = kit.flow({
          item: packet,
          legs: [
            { path: there, seconds: 0.4, onStart: () => write("sent"), onEnd: () => write("arrived") },
            { seconds: 0.2, during: (progress) => seen.during.push(progress) },
            { item: reply, path: kit.path(there), back: true, stay: true, seconds: 0.4, onEnd: () => write("answered") },
          ],
        });
        addButton("Send", flow);
        return () => {
          if (packet.visible) seen.packet.push(packet.position.x);
          if (reply.visible) seen.reply.push(reply.position.x);
          const rises = (values) => values.every((value, i) => i === 0 || value >= values[i - 1]);
          show({
            packet: [packet.visible, seen.packet.length > 1 && rises(seen.packet)],
            reply: [reply.visible, seen.reply.length > 1 && rises([...seen.reply].reverse()), round(reply.position)],
            during: [rises(seen.during.slice(1)), seen.during.at(-1)],
          });
        };
      `);
    });

    it("hides its items until it is played", async () => {
      await expect.poll(state).toMatchObject({
        packet: [false, false],
        reply: [false, false, [0, 0, 0]],
      });
      expect(await log()).toBe("log:");
    });

    describe("when the button is pressed", () => {
      beforeEach(async () => {
        await clickButton("Send");
        await expectLog("answered");
      });

      it("runs its legs in order, once", async () => {
        await page.waitForTimeout(1800);
        expect(await log()).toBe("log: sent arrived answered");
      });

      it("moves each item along its path, and leaves only the ones that stay", async () => {
        await expect.poll(state).toEqual({
          packet: [false, true],
          reply: [true, true, [-4, 0, 0]],
          during: [true, 1],
        });
      });
    });
  });

  describe("legs that run at the same time", () => {
    beforeEach(async () => {
      await openWorking(`
        const flow = kit.flow({
          legs: [
            [
              { item: packet, path: there, seconds: 0.2, onStart: () => write("one"), onEnd: () => write("one-done") },
              { item: reply, path: there, seconds: 0.2, wait: 0.5, onStart: () => write("two"), onEnd: () => write("two-done") },
            ],
            { seconds: 0.1, onStart: () => write("next") },
          ],
        });
        addButton("Send", () => flow.play());
      `);
      await clickButton("Send");
    });

    it("can wait, and all finish before the next leg", async () => {
      await expectLog("log: one one-done two two-done next");
    });
  });

  describe("a flow that loops", () => {
    beforeEach(async () => {
      await openWorking(`
        kit.flow({
          item: packet,
          legs: [{ path: there, seconds: 0.2, onStart: () => write("tick") }],
          reset: () => write("reset"),
        }).loop();
        addButton("Interrupt", kit.flow({
          item: reply,
          legs: [{ path: there, seconds: 1.5, onStart: () => write("begin"), onEnd: () => write("end") }],
        }));
        addWalkthrough({ title: "Tour", steps: [{ title: "Look", text: "Look around." }] });
      `);
      await expectLog("tick");
    });

    it("starts by itself and repeats from its reset state", async () => {
      await expectLog("reset tick reset tick");
    });

    it("pauses while another flow plays, and returns afterwards", async () => {
      await clickButton("Interrupt");
      await expectLog("begin end");
      await expect.poll(log, { timeout: 9000 }).toMatch(/begin end.* tick/);
    }, 15000);

    it("pauses during a walkthrough", async () => {
      await clickButton("Tour");
      const before = await log();
      await page.waitForTimeout(2000);
      expect(await log()).toBe(before);
      await clickButton("Finish");
      await expect.poll(log, { timeout: 5000 }).not.toBe(before);
    });
  });

  describe("a flow that a walkthrough plays in parts", () => {
    beforeEach(async () => {
      await openWorking(`
        let height = 0;
        let stored = 0;
        const flow = kit.flow({
          item: packet,
          legs: [
            { name: "ask", path: there, seconds: 0.3, stay: true, onEnd: () => { stored += 1; } },
            { name: "work", seconds: 0.3, during: (progress) => { height = progress; } },
            { name: "answer", item: reply, path: there, seconds: 0.3, stay: true, onEnd: () => { stored += 1; write("answered"); } },
          ],
          reset: () => { stored = 0; },
        });
        addWalkthrough({
          title: "Tour",
          steps: [
            { title: "One", text: "One.", flow: flow.part("ask"), onEnter: () => write("entered") },
            { title: "Two", text: "Two.", flow: flow.part("work", "answer") },
          ],
        });
        addButton("Run", flow);
        return () => show({ height, stored, packet: packet.visible, reply: reply.visible });
      `);
      await clickButton("Tour");
    });

    const first = { height: 0, stored: 1, packet: true, reply: false };
    const second = { height: 1, stored: 2, packet: true, reply: true };

    it("plays only the first step's part", async () => {
      await expect.poll(state, { timeout: 5000 }).toEqual(first);
      await page.waitForTimeout(1000);
      expect(await state()).toMatchObject({ height: 0, reply: false });
      expect(await log()).toBe("log: entered");
    });

    describe("and the next step is entered before the part ends", () => {
      beforeEach(async () => {
        await clickButton("Next");
      });

      it("continues from the end of the earlier legs", async () => {
        await expect.poll(state, { timeout: 5000 }).toEqual(second);
      });

      it("repeats while the step is shown", async () => {
        await expectLog("answered answered");
      });

      it("shows the earlier state again after going back", async () => {
        await expect.poll(state, { timeout: 5000 }).toEqual(second);
        await clickButton("Back");
        await expect.poll(state, { timeout: 5000 }).toEqual(first);
      });

      it("returns to the start after the walkthrough is closed", async () => {
        await expect.poll(state, { timeout: 5000 }).toEqual(second);
        await clickButton("Finish");
        await expect.poll(state).toEqual({ height: 0, stored: 0, packet: false, reply: false });
      });
    });

    it("gives way to the whole flow when its button is pressed", async () => {
      await clickButton("Run");
      expect(await page.getByRole("region", { name: "Tour" }).isVisible()).toBe(false);
      await expect.poll(state, { timeout: 5000 }).toEqual(second);
    });
  });

  describe("a walkthrough step with a flow and no focus", () => {
    const positionOf = async (text: string): Promise<number> => {
      const box = await page.getByText(text).boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0) / 2;
    };

    beforeEach(async () => {
      await openWorking(`
        camera.position.set(0, 0, 60);
        const yard = kit.group(scene, [10, 0, 0]);
        yard.add(packet);
        addLabel(yard, "Start", [2, 0, 0]);
        addLabel(yard, "Finish line", [8, 0, 0]);
        const flow = kit.flow({ item: packet, legs: [
          { name: "arrive", path: [[-30, 0, 0], [2, 0, 0]] },
          { name: "cross", path: [[2, 0, 0], [8, 0, 0]] },
          { name: "leave", path: [[8, 0, 0], [38, 0, 0]] },
          { name: "work" },
        ] });
        addLabel(yard, "Part at the end", [44.5, 0, 0]);
        addWalkthrough({ title: "Tour", steps: [
          { title: "Cross", text: "It crosses.", flow: flow.part("cross") },
          { title: "Leave", text: "It leaves.", flow: flow.part("leave") },
          { title: "Work", text: "It works.", flow: flow.part("work") },
        ] });
      `);
      await clickButton("Tour");
    });

    it("zooms in on the route of that part of the flow", async () => {
      await expect
        .poll(async () => (await positionOf("Start")) + (await positionOf("Finish line")), {
          timeout: 4000,
        })
        .toBeCloseTo(800, -1);
      const width = (await positionOf("Finish line")) - (await positionOf("Start"));
      expect(width).toBeGreaterThan(150);
      expect(width).toBeLessThan(800);
    });

    it("leaves room for the parts at the ends of the route", async () => {
      await clickButton("Next");
      await page.waitForTimeout(1500);
      expect(await positionOf("Part at the end")).toBeLessThan(800);
    });

    it("shows the whole scene when nothing moves along a path", async () => {
      await clickButton("Next");
      await clickButton("Next");
      await expect.poll(() => positionOf("Built"), { timeout: 4000 }).toBeCloseTo(400, -1);
    });
  });

  describe("a flow that starts another flow when it ends", () => {
    beforeEach(async () => {
      await openWorking(`
        const second = kit.flow({ item: reply, legs: [{ path: there, seconds: 0.2, stay: true, onEnd: () => write("second") }] });
        const first = kit.flow({ item: packet, legs: [
          { path: there, seconds: 0.2, onEnd: () => second.play() },
          { path: there, seconds: 0.2, onStart: () => write("skipped") },
        ] });
        addButton("Run", first);
      `);
      await clickButton("Run");
    });

    it("hands over to it", async () => {
      await expectLog("second");
      expect(await log()).toBe("log: second");
    });
  });

  describe.each([
    ["a flow without legs", `kit.flow({ legs: [] });`, "kit.flow needs at least one leg"],
    [
      "a path without an item",
      `kit.flow({ legs: [{ path: there }] });`,
      "A leg with a path needs a THREE.Object3D as its item",
    ],
    [
      "one item in two places",
      `kit.flow({ item: packet, legs: [[{ path: there }, { path: there }]] });`,
      "Legs that run at the same time need different items",
    ],
    [
      "a leg that takes no time",
      `kit.flow({ legs: [{ seconds: 0 }] });`,
      "A leg needs seconds as a number above 0",
    ],
    [
      "an unknown part",
      `kit.flow({ legs: [{ name: "ask" }] }).part("answer");`,
      'flow.part found no leg named "answer"',
    ],
    [
      "a step with something else as its flow",
      `addWalkthrough({ title: "Tour", steps: [{ title: "One", text: "One.", flow: {} }] });`,
      "The flow of a walkthrough step must come from kit.flow",
    ],
  ])("a scene that asks for %s", (_name, body, error) => {
    beforeEach(async () => {
      await open(body);
    });

    it("is sent for repair with a clear error", async () => {
      await expect.poll(() => repairs, { timeout: 5000 }).toEqual([expect.stringContaining(error)]);
    });
  });
});
