import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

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

const readContent = async (pathname: string, code: string): Promise<Content | undefined> => {
  if (pathname === "/scene.js") return { type: javascript, body: code };
  if (pathname === "/")
    return {
      type: html,
      body: await readFile(new URL("./viewer/index.html", import.meta.url)),
    };
  if (pathname === "/viewer.js")
    return {
      type: javascript,
      body: await readFile(new URL("./viewer/viewer.js", import.meta.url)),
    };
  if (/^\/three\/(build|examples\/jsm)\/[\w./-]+\.js$/.test(pathname))
    return {
      type: javascript,
      body: await readFile(new URL(pathname.slice("/three/".length), threeRoot)),
    };
  return undefined;
};

export const serveScene = async (code: string): Promise<{ server: Server; url: string }> => {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const content = await readContent(pathname, code).catch(() => undefined);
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
