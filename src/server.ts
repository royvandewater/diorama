import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { createGeneration, type Generate, type Generation } from "./generation.ts";
import {
  createRepairableScene,
  errorReportSchema,
  type Repair,
  type RepairableScene,
} from "./repairable-scene.ts";

const html = "text/html; charset=utf-8";
const javascript = "text/javascript; charset=utf-8";
const threeRoot = new URL("../", import.meta.resolve("three"));

const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "connect-src 'self'",
].join("; ");

type Site = { scene?: RepairableScene; generation?: Generation };

type Content = { type: string; body: string | Buffer };

const readViewer = async (version: number): Promise<string> => {
  const page = await readFile(new URL("./viewer/index.html", import.meta.url), "utf8");
  return page.replace("SCENE_VERSION", String(version));
};

const readProgressPage = (): Promise<Buffer> =>
  readFile(new URL("./viewer/progress.html", import.meta.url));

const readContent = async (
  pathname: string,
  { scene, generation }: Site,
): Promise<Content | undefined> => {
  const current = scene?.current();
  if (pathname === "/scene.js") return current && { type: javascript, body: current.code };
  if (pathname === "/draft.js") {
    const draft = generation?.draft();
    return draft === undefined ? undefined : { type: javascript, body: draft };
  }
  if (pathname === "/")
    return {
      type: html,
      body: await (current ? readViewer(current.version) : readProgressPage()),
    };
  if (/^\/[\w-]+\.js$/.test(pathname))
    return {
      type: javascript,
      body: await readFile(new URL(`./viewer${pathname}`, import.meta.url)),
    };
  if (/^\/three\/(build|examples\/jsm)\/[\w./-]+\.js$/.test(pathname))
    return {
      type: javascript,
      body: await readFile(new URL(pathname.slice("/three/".length), threeRoot)),
    };
  return undefined;
};

const answerErrorReport = async (
  request: IncomingMessage,
  response: ServerResponse,
  scene: RepairableScene,
): Promise<void> => {
  if (request.headers.origin !== `http://localhost:${request.socket.localPort}`) {
    response.writeHead(403).end();
    return;
  }
  const report = errorReportSchema.safeParse(await json(request).catch(() => undefined));
  if (!report.success) {
    response.writeHead(400).end();
    return;
  }
  response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(scene.reportError(report.data)));
};

const serve = async (site: Site): Promise<{ server: Server; url: string }> => {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const { scene, generation } = site;
    if (scene && request.method === "POST" && pathname === "/errors") {
      await answerErrorReport(request, response, scene);
      return;
    }
    if (generation && pathname === "/progress") {
      generation.follow(response);
      return;
    }
    const content = await readContent(pathname, site).catch(() => undefined);
    if (content === undefined) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "content-type": content.type,
      "content-security-policy": contentSecurityPolicy,
      "cache-control": "no-store",
    });
    response.end(content.body);
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://localhost:${port}` };
};

export const serveScene = (
  code: string,
  repair: Repair,
): Promise<{ server: Server; url: string }> =>
  serve({ scene: createRepairableScene(code, repair) });

export const serveGeneration = async (
  generate: Generate,
  repair: Repair,
): Promise<{ server: Server; url: string; finished: Promise<void> }> => {
  const generation = createGeneration();
  const site: Site = { generation };
  const served = await serve(site);

  const run = async (): Promise<void> => {
    try {
      site.scene = createRepairableScene(await generate(generation.report), repair);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await generation.finish({ type: "failed", reason });
      throw error;
    }
    await generation.finish({ type: "ready" });
  };

  return { ...served, finished: run() };
};
