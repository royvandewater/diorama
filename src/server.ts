import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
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

type Content = { type: string; body: string | Buffer };

const readViewer = async (version: number): Promise<string> => {
  const page = await readFile(new URL("./viewer/index.html", import.meta.url), "utf8");
  return page.replace("SCENE_VERSION", String(version));
};

const readContent = async (
  pathname: string,
  scene: RepairableScene,
): Promise<Content | undefined> => {
  const { code, version } = scene.current();
  if (pathname === "/scene.js") return { type: javascript, body: code };
  if (pathname === "/") return { type: html, body: await readViewer(version) };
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

export const serveScene = async (
  code: string,
  repair: Repair,
): Promise<{ server: Server; url: string }> => {
  const scene = createRepairableScene(code, repair);
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "POST" && pathname === "/errors") {
      await answerErrorReport(request, response, scene);
      return;
    }
    const content = await readContent(pathname, scene).catch(() => undefined);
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
