import type { Server } from "node:http";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { repairPrompt, scenePrompt } from "./scene-prompt.ts";
import { serveScene } from "./server.ts";

const sceneWith = (body: string): string => `
export default function buildScene({ THREE, scene, camera, addLabel, kit }) {
  scene.background = new THREE.Color("#000000");
  scene.add(new THREE.AmbientLight("#ffffff", 3));
  camera.position.set(0, 0, 10);
  const show = (value) => addLabel(scene, "result: " + JSON.stringify(value), [0, -4, 0]);
  const round = (vector) => vector.toArray().map((value) => Math.round(value * 100) / 100 + 0);
  const sizeOf = (object) => round(new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()));
  const animate = (() => { ${body} })();
  addLabel(scene, "Built");
  return animate;
}
`;

describe("kit", () => {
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

  const result = async (): Promise<unknown> => {
    const text = await page.getByText("result: ").textContent();
    return JSON.parse((text ?? "").replace("result: ", ""));
  };

  const colorsBelow = async (x: number, y: number, count: number): Promise<number[][]> => {
    const image = (await page.screenshot()).toString("base64");
    return page.evaluate(
      async ([source, left, top, height]) => {
        const picture = new Image();
        picture.src = `data:image/png;base64,${source}`;
        await picture.decode();
        const canvas = document.createElement("canvas");
        canvas.width = picture.width;
        canvas.height = picture.height;
        const context = canvas.getContext("2d");
        context?.drawImage(picture, 0, 0);
        const data = [...(context?.getImageData(left, top, 1, height).data ?? [])];
        return Array.from({ length: height }, (_, row) => data.slice(row * 4, row * 4 + 3));
      },
      [image, x, y, count] as const,
    );
  };

  const colorAt = async (x: number, y: number): Promise<number[]> =>
    (await colorsBelow(x, y, 1)).flat();

  describe("its functions", () => {
    beforeEach(async () => {
      await openWorking(`show([
        ...Object.keys(kit).map((name) => "kit." + name),
        ...Object.keys(kit.path([[0, 0, 0], [1, 0, 0]])).map((name) => "path." + name),
      ]);`);
    });

    it("are all explained to Claude", async () => {
      const names = (await result()) as string[];
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((name) => !scenePrompt(undefined).includes(name))).toEqual([]);
      expect(names.filter((name) => !repairPrompt("", "", undefined).includes(name))).toEqual([]);
    });
  });

  describe("a box", () => {
    beforeEach(async () => {
      await openWorking(`
        const group = kit.group(scene, [1, 0, 0]);
        const box = kit.box(group, [2, 3, 4], "#ff0000", [0, 0, -2]);
        show({ size: sizeOf(box), center: round(box.getWorldPosition(new THREE.Vector3())), scale: round(box.scale) });
      `);
    });

    it("has the given size and position, unscaled", async () => {
      expect(await result()).toEqual({ size: [2, 3, 4], center: [1, 0, -2], scale: [1, 1, 1] });
    });

    it("is drawn in the given color", async () => {
      const [red, green, blue] = await colorAt(480, 330);
      expect(red).toBeGreaterThan(150);
      expect(green).toBeLessThan(80);
      expect(blue).toBeLessThan(80);
    });
  });

  describe.each([
    ["a rounded box", `kit.box(scene, [2, 3, 4], "#fff", [0, 0, 0], { round: 0.3 })`, [2, 3, 4]],
    [
      "a flat rounded box",
      `kit.box(scene, [9, 0.2, 9], "#fff", [0, 0, 0], { round: 2 })`,
      [9, 0.2, 9],
    ],
    ["a cylinder", `kit.cylinder(scene, [1, 2, 5], "#fff")`, [4, 5, 4]],
    ["a sphere", `kit.sphere(scene, 1.5, "#fff")`, [3, 3, 3]],
    ["any geometry", `kit.mesh(scene, new THREE.BoxGeometry(1, 2, 3), "#fff")`, [1, 2, 3]],
  ])("%s", (_name, expression, size) => {
    beforeEach(async () => {
      await openWorking(`show(sizeOf(${expression}));`);
    });

    it("has the given size", async () => {
      expect(await result()).toEqual(size);
    });
  });

  describe("materials", () => {
    beforeEach(async () => {
      await openWorking(`
        const own = kit.material("#00ff00", { glow: 0.5, roughness: 0.2 });
        const before = [own.emissive.getHexString(), own.emissiveIntensity, own.roughness];
        kit.paint(own, "#0000ff", 2);
        const one = kit.box(scene, [1, 1, 1], "#123456");
        const two = kit.sphere(scene, 1, "#123456");
        show({
          before,
          after: [own.color.getHexString(), own.emissive.getHexString(), own.emissiveIntensity],
          shared: one.material === two.material,
        });
      `);
    });

    it("glow in their own color, can be repainted, and are shared between equal colors", async () => {
      expect(await result()).toEqual({
        before: ["00ff00", 0.5, 0.2],
        after: ["0000ff", "0000ff", 2],
        shared: true,
      });
    });
  });

  describe("lights", () => {
    beforeEach(async () => {
      await openWorking(`
        const { sun, sky } = kit.lights({ reach: 20, from: [0, 30, 0], sun: "#ff0000", sky: "#00ff00" });
        show({
          sun: sun.color.getHexString(),
          sky: sky.color.getHexString(),
          shadows: sun.castShadow,
          covered: sun.shadow.camera.right >= 20 && sun.shadow.camera.far >= 50,
          inScene: sun.parent === scene && sky.parent === scene,
        });
      `);
    });

    it("cast shadows over the whole scene in the given colors", async () => {
      expect(await result()).toEqual({
        sun: "ff0000",
        sky: "00ff00",
        shadows: true,
        covered: true,
        inScene: true,
      });
    });
  });

  describe("a path", () => {
    beforeEach(async () => {
      await openWorking(`
        const path = kit.path([[0, 0, 0], [4, 0, 0], [4, 0, 4]], { corner: 0 });
        const item = kit.box(scene, [1, 1, 1], "#fff");
        const at = (fraction) => { path.place(item, fraction); return round(item.position); };
        const positions = [-1, 0, 0.25, 0.75, 1, 2].map(at);
        path.place(item, 0.25, { turn: true });
        const front = round(new THREE.Vector3(0, 0, 1).applyQuaternion(item.quaternion));
        show({ length: Math.round(path.length), positions, front });
      `);
    });

    it("places an object at a fraction of its length and turns it on request", async () => {
      expect(await result()).toEqual({
        length: 8,
        positions: [
          [0, 0, 0],
          [0, 0, 0],
          [2, 0, 0],
          [4, 0, 2],
          [4, 0, 4],
          [4, 0, 4],
        ],
        front: [1, 0, 0],
      });
    });
  });

  describe("paths with other bends", () => {
    beforeEach(async () => {
      await openWorking(`
        const points = [[0, 0, 0], [4, 0, 0], [4, 0, 4]];
        const nearest = (path) => {
          const item = new THREE.Object3D();
          let distance = Infinity;
          for (let i = 0; i <= 400; i++) {
            path.place(item, i / 400);
            distance = Math.min(distance, item.position.distanceTo(new THREE.Vector3(4, 0, 0)));
          }
          return distance;
        };
        const rounded = nearest(kit.path(points, { corner: 1 }));
        show({
          rounded: rounded > 0.2 && rounded < 1,
          curved: nearest(kit.path(points, { curved: true })) < 0.05,
          tight: Number.isFinite(kit.path(points, { corner: 50 }).length),
          repeated: Math.round(kit.path([[0, 0, 0], [0, 0, 0], [3, 0, 0]]).length),
        });
      `);
    });

    it("cut rounded corners and pass smoothly through the points of a curve", async () => {
      expect(await result()).toEqual({ rounded: true, curved: true, tight: true, repeated: 3 });
    });
  });

  describe("a drawn path", () => {
    beforeEach(async () => {
      await openWorking(`
        const path = kit.path([[0, 1, 0], [6, 1, 0]]);
        const tube = path.draw(scene, "#fff", { width: 0.5 });
        const strip = path.draw(scene, "#fff", { width: 0.5, flat: true });
        const arrow = path.draw(scene, "#fff", { width: 0.5, arrow: true });
        show({ tube: sizeOf(tube), strip: sizeOf(strip), arrow: sizeOf(arrow)[1] > 0.9 });
      `);
    });

    it("is a tube or a flat strip of the given width, with an arrow on request", async () => {
      expect(await result()).toEqual({ tube: [6, 0.5, 0.5], strip: [6, 0, 0.5], arrow: true });
    });
  });

  describe("a flat path seen from above", () => {
    beforeEach(async () => {
      await openWorking(`
        camera.position.set(0, 10, 0.01);
        kit.path([[-3, 0, 0], [3, 0, 0]]).draw(scene, "#00ff00", { width: 2, flat: true });
      `);
    });

    it("is visible", async () => {
      const [red, green] = await colorAt(300, 300);
      expect(green).toBeGreaterThan(150);
      expect(red).toBeLessThan(80);
    });
  });

  describe("a stream along a path", () => {
    beforeEach(async () => {
      await openWorking(`
        const packet = kit.box(scene, [1, 1, 1], "#fff");
        const path = kit.path([[0, 0, 0], [8, 0, 0]]);
        const stream = path.stream(scene, packet, { count: 4, seconds: 2 });
        const label = show(null);
        const start = stream.children.map((item) => item.position.x);
        let elapsed = 0;
        return (seconds, delta) => {
          elapsed += delta;
          if (elapsed < 0.3 || label.element.textContent !== "result: null") return;
          const gaps = stream.children.map((item, i) => item.position.x - start[i]);
          label.element.textContent = "result: " + JSON.stringify({
            start: start.map(Math.round),
            moved: gaps.every((gap) => gap > 0.1 || gap < -5),
            original: packet.parent === null,
          });
        };
      `);
    });

    it("keeps evenly spaced copies moving without scene code", async () => {
      await expect
        .poll(result, { timeout: 5000 })
        .toEqual({ start: [0, 2, 4, 6], moved: true, original: true });
    });
  });

  describe("a text surface", () => {
    const fillsWith = (color: string) =>
      `(context, width, height) => { context.fillStyle = "${color}"; context.fillRect(0, 0, width, height); }`;

    describe("with text", () => {
      beforeEach(async () => {
        await openWorking(`
          const surface = kit.surface(scene, [6, 4], { background: "#0000ff", color: "#ffff00", textSize: 3 });
          surface.write(["█████"]);
          show(sizeOf(surface));
        `);
      });

      it("has the given size", async () => {
        expect(await result()).toEqual([6, 4, 0]);
      });

      it("shows the text in its color", async () => {
        expect(await colorAt(300, 210)).toEqual([255, 255, 0]);
      });

      it("shows its background", async () => {
        expect(await colorAt(300, 400)).toEqual([0, 0, 255]);
      });
    });

    describe("with more text than fits", () => {
      beforeEach(async () => {
        await openWorking(`
          const surface = kit.surface(scene, [6, 4], { background: "#0000ff", color: "#ffff00", textSize: 1 });
          surface.write([...Array(30).fill("long words that have to wrap"), { text: "█████████████████████████████████", color: "#ff0000" }]);
        `);
      });

      it("shrinks the text until all of it fits", async () => {
        const colors = await colorsBelow(230, 360, 66);
        expect(colors.some(([red = 0, , blue = 0]) => red > 100 && blue < 150)).toBe(true);
      });
    });

    describe("that is drawn again", () => {
      beforeEach(async () => {
        await openWorking(`
          const surface = kit.surface(scene, [6, 4]);
          surface.draw(${fillsWith("#ff0000")});
          let seconds = 0;
          return (_elapsed, delta) => {
            seconds += delta;
            if (seconds > 0.3) surface.draw(${fillsWith("#00ff00")});
          };
        `);
      });

      it("shows the new drawing", async () => {
        await expect.poll(() => colorAt(400, 200), { timeout: 5000 }).toEqual([0, 255, 0]);
      });
    });

    describe("seen from behind", () => {
      beforeEach(async () => {
        await openWorking(`
          camera.position.set(0, 0, -10);
          kit.surface(scene, [2, 2], { position: [2, 0, 0], background: "#ff0000", twoSided: true });
          kit.surface(scene, [2, 2], { position: [-2, 0, 0], background: "#ff0000" });
        `);
      });

      it("is visible when it has two sides", async () => {
        expect(await colorAt(270, 280)).toEqual([255, 0, 0]);
      });

      it("is not visible when it has one side", async () => {
        expect(await colorAt(530, 280)).toEqual([0, 0, 0]);
      });
    });
  });

  describe.each([
    [
      "a shape without a parent",
      `kit.box([1, 1, 1], "#fff");`,
      "kit.box needs a THREE.Object3D as its parent",
    ],
    [
      "a box without a size",
      `kit.box(scene, 2, "#fff");`,
      "kit.box needs its size as an array of 3 numbers",
    ],
    [
      "a shape with a vector as its position",
      `kit.sphere(scene, 1, "#fff", new THREE.Vector3());`,
      "kit.sphere needs its position as an array of 3 numbers",
    ],
    [
      "a path with one point",
      `kit.path([[0, 0, 0]]);`,
      "kit.path needs at least two different points",
    ],
    [
      "a surface with text that is not in an array",
      `kit.surface(scene, [2, 2]).write("hello");`,
      "write needs an array of lines",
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
