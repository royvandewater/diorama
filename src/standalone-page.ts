import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
].join("; ");

const bundleViewer = async (sceneCode: string): Promise<string> => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("./viewer/viewer.js", import.meta.url)),
    platform: "browser",
    plugins: [
      {
        name: "scene",
        resolveId: (id) => (id === "/scene.js" ? "\0scene.js" : null),
        load: (id) => (id === "\0scene.js" ? sceneCode : null),
      },
    ],
  });
  try {
    const { output } = await bundle.generate({
      format: "esm",
      codeSplitting: false,
      minify: true,
    });
    assert(output.length === 1, new Error("the viewer was not bundled into one script"));
    return output[0].code;
  } finally {
    await bundle.close();
  }
};

const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const escapeScript = (code: string): string => code.replace(/<(?=\/script|script|!--)/gi, "\\x3C");

const replaceOnce = (page: string, target: string | RegExp, replacement: string): string => {
  const replaced = page.replace(target, () => replacement);
  assert(replaced !== page, new Error(`the viewer page has no ${target}`));
  return replaced;
};

export const createStandalonePage = async (sceneCode: string, title: string): Promise<string> => {
  const [page, script] = await Promise.all([
    readFile(new URL("./viewer/index.html", import.meta.url), "utf8"),
    bundleViewer(sceneCode),
  ]);
  const replacements: [string | RegExp, string][] = [
    ["SCENE_VERSION", "standalone"],
    [
      "<title>diorama</title>",
      `<meta http-equiv="content-security-policy" content="${contentSecurityPolicy}" />
    <title>${escapeHtml(title)}</title>`,
    ],
    [/<script type="importmap">[\s\S]*?<\/script>\s*/, ""],
    [
      '<script type="module" src="/viewer.js"></script>',
      `<script type="module">${escapeScript(script)}</script>`,
    ],
  ];
  return replacements.reduce(
    (current, [target, replacement]) => replaceOnce(current, target, replacement),
    page,
  );
};
