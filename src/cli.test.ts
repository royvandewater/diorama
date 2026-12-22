import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
const fakeClaudeDirectory = fileURLToPath(new URL("./test/bin", import.meta.url));
const fakeClaudePath = [fakeClaudeDirectory, process.env.PATH].join(delimiter);

const usage = "Usage: diorama [--regenerate | --export <file>] <directory> [question]\n";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "diorama-home-"));
});

afterEach(async () => {
  await rm(home, { recursive: true });
});

type Result = { status: number | null; stdout: string; stderr: string };

const run = (args: string[], env: Record<string, string> = {}): Promise<Result> =>
  new Promise((resolve) => {
    const child = execFile(
      cli,
      args,
      { env: { ...process.env, HOME: home, PATH: fakeClaudePath, ...env } },
      (_error, stdout, stderr) => resolve({ status: child.exitCode, stdout, stderr }),
    );
  });

const firstLine = async (child: ChildProcess): Promise<string> => {
  assert(child.stdout, new Error("diorama has no stdout"));
  for await (const line of createInterface({ input: child.stdout })) return line;
  throw new Error("diorama exited without printing anything");
};

const sceneAt = async (url: string): Promise<string> => {
  const getScene = () => fetch(new URL("/scene.js", url));
  await expect.poll(async () => (await getScene()).status, { timeout: 4000 }).toBe(200);
  return (await getScene()).text();
};

const progressAt = async function* (url: string): AsyncIterableIterator<unknown> {
  const response = await fetch(new URL("/progress", url));
  assert(response.body, new Error("diorama reported no progress"));
  let pending = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const messages = (pending + chunk).split("\n\n");
    pending = messages.pop() ?? "";
    for (const message of messages) yield JSON.parse(message.replace(/^data: /, ""));
  }
};

const servedScene = async (args: string[], env: Record<string, string> = {}): Promise<string> => {
  const child = spawn(cli, args, {
    env: { ...process.env, HOME: home, PATH: fakeClaudePath, ...env },
    stdio: ["ignore", "pipe", "ignore"],
  });
  try {
    return await sceneAt(await firstLine(child));
  } finally {
    child.kill();
  }
};

describe("diorama", () => {
  describe("when run without a directory", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run([]);
    });

    it("prints its usage", () => {
      expect(result.stderr).toBe(usage);
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
    });
  });

  describe("when run with an unknown option", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run(["--unknown", tmpdir()]);
    });

    it("prints its usage", () => {
      expect(result.stderr).toContain(usage);
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
    });
  });

  describe("when run with a question that is not quoted", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run([tmpdir(), "How", "are", "orders", "retried?"]);
    });

    it("prints its usage", () => {
      expect(result.stderr).toBe(usage);
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
    });
  });

  describe("when run with a blank question", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run([tmpdir(), " "]);
    });

    it("prints its usage", () => {
      expect(result.stderr).toBe(usage);
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
    });
  });

  describe("when run with both --export and --regenerate", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run(["--regenerate", "--export", join(home, "page.html"), tmpdir()]);
    });

    it("prints its usage", () => {
      expect(result.stderr).toBe(usage);
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
    });
  });

  describe("when exporting a project without a scene", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run(["--export", join(home, "page.html"), tmpdir()]);
    });

    it("asks to generate the scene first", () => {
      expect(result.stderr).toBe(
        `diorama: ${tmpdir()} has no saved scene. Run diorama on it first.\n`,
      );
    });

    it("exits with status 1", () => {
      expect(result.status).toBe(1);
    });
  });

  describe("when the directory does not exist", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run(["/does/not/exist"]);
    });

    it("says so", () => {
      expect(result.stderr).toBe("diorama: /does/not/exist is not a directory\n");
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
    });
  });

  describe("when run on a project", () => {
    const code = "export default () => {};\n";
    let project: string;
    let child: ChildProcess;
    let line: string;

    beforeEach(async () => {
      project = await mkdtemp(join(tmpdir(), "diorama-project-"));
      await writeFile(join(project, "scene-from-claude.js"), code);
      child = spawn(cli, [project], {
        env: { ...process.env, HOME: home, PATH: fakeClaudePath },
        stdio: ["ignore", "pipe", "ignore"],
      });
      line = await firstLine(child);
    });

    afterEach(async () => {
      child.kill();
      await rm(project, { recursive: true });
    });

    it("prints a localhost URL", () => {
      expect(line).toMatch(/^http:\/\/localhost:\d+$/);
    });

    it("serves the scene Claude wrote about that project", async () => {
      expect(await sceneAt(line)).toBe(code);
    });

    it("leaves the project untouched", async () => {
      expect(await readdir(project)).toEqual(["scene-from-claude.js"]);
    });
  });

  describe("while Claude is still working on a project", () => {
    let project: string;
    let child: ChildProcess;
    let url: string;
    let progress: AsyncIterableIterator<unknown>;

    beforeEach(async () => {
      project = await mkdtemp(join(tmpdir(), "diorama-project-"));
      await writeFile(
        join(project, "scene-from-claude.js"),
        'export default () => {\n  const name = "\\n☃";\n};\n',
      );
      child = spawn(cli, [project], {
        env: { ...process.env, HOME: home, PATH: fakeClaudePath, FAKE_CLAUDE_HANGS: "yes" },
        stdio: ["ignore", "pipe", "ignore"],
      });
      url = await firstLine(child);
      progress = progressAt(url);
    });

    afterEach(async () => {
      child.kill();
      await rm(project, { recursive: true });
    });

    it("has no scene yet", async () => {
      expect((await fetch(new URL("/scene.js", url))).status).toBe(404);
    });

    it("reports what Claude reads and builds", async () => {
      const events: unknown[] = [];
      for await (const event of progress) {
        events.push(event);
        if ((event as { type: string; version?: number }).version === 2) break;
      }
      expect(events).toEqual([
        { type: "started", elapsedSeconds: expect.any(Number) },
        { type: "thinking" },
        { type: "activity", kind: "search", text: "**/*.js" },
        { type: "activity", kind: "search", text: "queue" },
        { type: "activity", kind: "read", text: "scene-from-claude.js" },
        { type: "activity", kind: "note", text: "I will build a clock." },
        { type: "code-started" },
        { type: "draft", version: 1 },
        { type: "draft", version: 2 },
      ]);
    });

    it("serves the finished part of the scene", async () => {
      for await (const event of progress)
        if ((event as { type: string; version?: number }).version === 2) break;
      expect(await (await fetch(new URL("/draft.js", url))).text()).toBe(
        'export default () => {\n  const name = "\\n☃";\n}',
      );
    });
  });

  describe("when a project already has a scene", () => {
    const code = "export default () => {};\n";
    let project: string;

    beforeEach(async () => {
      project = await mkdtemp(join(tmpdir(), "diorama-project-"));
      await writeFile(join(project, "scene-from-claude.js"), code);
      await servedScene([project]);
    });

    afterEach(async () => {
      await rm(project, { recursive: true });
    });

    describe("and diorama runs on it again", () => {
      let scene: string;

      beforeEach(async () => {
        scene = await servedScene([project], { FAKE_CLAUDE_ERROR: "Claude was asked again" });
      });

      it("serves the saved scene without asking Claude", () => {
        expect(scene).toBe(code);
      });
    });

    describe("and diorama runs on it with --regenerate", () => {
      const newCode = "export default () => () => {};\n";
      let scene: string;

      beforeEach(async () => {
        await writeFile(join(project, "scene-from-claude.js"), newCode);
        scene = await servedScene(["--regenerate", project]);
      });

      it("serves a new scene", () => {
        expect(scene).toBe(newCode);
      });

      it("saves the new scene for the next run", async () => {
        expect(await servedScene([project])).toBe(newCode);
      });
    });

    describe("and diorama runs on it with --export", () => {
      let file: string;
      let result: Result;

      beforeEach(async () => {
        file = join(home, "page.html");
        result = await run(["--export", file, project], {
          FAKE_CLAUDE_ERROR: "Claude was asked again",
        });
      });

      it("writes a page named after the project", async () => {
        expect(await readFile(file, "utf8")).toContain(
          `<title>${basename(project)} diorama</title>`,
        );
      });

      it("prints the file's path", () => {
        expect(result.stdout).toBe(`${file}\n`);
      });

      it("exits with status 0", () => {
        expect(result.status).toBe(0);
      });
    });

    describe("and regenerating it fails", () => {
      beforeEach(async () => {
        await run(["--regenerate", project], { FAKE_CLAUDE_ERROR: "Please run /login" });
      });

      it("keeps the saved scene", async () => {
        expect(await servedScene([project])).toBe(code);
      });
    });

    describe("and diorama runs on another project with the same name", () => {
      const otherCode = "export default () => undefined;\n";
      let parent: string;
      let scene: string;

      beforeEach(async () => {
        parent = await mkdtemp(join(tmpdir(), "diorama-parent-"));
        const other = join(parent, basename(project));
        await mkdir(other);
        await writeFile(join(other, "scene-from-claude.js"), otherCode);
        scene = await servedScene([other]);
      });

      afterEach(async () => {
        await rm(parent, { recursive: true });
      });

      it("serves a scene of that project", () => {
        expect(scene).toBe(otherCode);
      });
    });
  });

  describe("when asked a question about a project that already has a scene", () => {
    const question = "How are <failed> orders retried?";
    const code = "export default () => {};\n";
    const answerCode = "export default () => () => {};\n";
    let project: string;
    let promptFile: string;
    let scene: string;

    beforeEach(async () => {
      project = await mkdtemp(join(tmpdir(), "diorama-project-"));
      promptFile = join(home, "prompt.txt");
      await writeFile(join(project, "scene-from-claude.js"), code);
      await servedScene([project]);
      await writeFile(join(project, "scene-from-claude.js"), answerCode);
      scene = await servedScene([project, question], { FAKE_CLAUDE_PROMPT_FILE: promptFile });
    });

    afterEach(async () => {
      await rm(project, { recursive: true });
    });

    it("sends the question to Claude", async () => {
      expect(await readFile(promptFile, "utf8")).toContain(question);
    });

    it("serves a new scene", () => {
      expect(scene).toBe(answerCode);
    });

    it("keeps the scene of the whole project", async () => {
      expect(await servedScene([project], { FAKE_CLAUDE_ERROR: "Claude was asked again" })).toBe(
        code,
      );
    });

    describe("and asked the same question again", () => {
      beforeEach(async () => {
        scene = await servedScene([project, question], {
          FAKE_CLAUDE_ERROR: "Claude was asked again",
        });
      });

      it("serves the saved answer without asking Claude", () => {
        expect(scene).toBe(answerCode);
      });
    });

    describe("and asked another question", () => {
      const otherCode = "export default () => undefined;\n";

      beforeEach(async () => {
        await writeFile(join(project, "scene-from-claude.js"), otherCode);
        scene = await servedScene([project, "How are orders stored?"]);
      });

      it("serves a scene for that question", () => {
        expect(scene).toBe(otherCode);
      });
    });

    describe("and the answer is exported", () => {
      let page: string;

      beforeEach(async () => {
        const file = join(home, "page.html");
        await run(["--export", file, project, question]);
        page = await readFile(file, "utf8");
      });

      it("writes a page named after the project and the question", () => {
        expect(page).toContain(
          `<title>${basename(project)} diorama: How are &lt;failed&gt; orders retried?</title>`,
        );
      });
    });
  });

  describe("when exporting the answer to a question that was not asked before", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run(["--export", join(home, "page.html"), tmpdir(), "How does it work?"]);
    });

    it("asks to generate that scene first", () => {
      expect(result.stderr).toBe(
        `diorama: ${tmpdir()} has no saved scene for that question. Run diorama with it first.\n`,
      );
    });
  });

  describe("when the viewer reports an error in the scene", () => {
    const code = "export default () => { throw new Error(); };\n";
    const repairedCode = "export default () => {};\n";
    let project: string;
    let promptFile: string;
    let child: ChildProcess;
    let url: string;

    const reportError = async (): Promise<unknown> => {
      const response = await fetch(new URL("/errors", url), {
        method: "POST",
        headers: { origin: url },
        body: JSON.stringify({ version: 1, error: "Error: no such gear" }),
      });
      return response.json();
    };

    beforeEach(async () => {
      project = await mkdtemp(join(tmpdir(), "diorama-project-"));
      promptFile = join(home, "prompt.txt");
      await writeFile(join(project, "scene-from-claude.js"), code);
      await writeFile(join(project, "repaired-scene-from-claude.js"), repairedCode);
      child = spawn(cli, [project], {
        env: {
          ...process.env,
          HOME: home,
          PATH: fakeClaudePath,
          FAKE_CLAUDE_PROMPT_FILE: promptFile,
        },
        stdio: ["ignore", "pipe", "ignore"],
      });
      url = await firstLine(child);
      await sceneAt(url);
      await expect.poll(reportError, { timeout: 4000 }).toEqual({ status: "repaired" });
    });

    afterEach(async () => {
      child.kill();
      await rm(project, { recursive: true });
    });

    it("sends the error to Claude", async () => {
      expect(await readFile(promptFile, "utf8")).toContain("Error: no such gear");
    });

    it("serves the scene Claude repaired", async () => {
      const response = await fetch(new URL("/scene.js", url));
      expect(await response.text()).toBe(repairedCode);
    });

    it("saves the repaired scene for the next run", async () => {
      expect(await servedScene([project])).toBe(repairedCode);
    });
  });

  describe("when the viewer reports an error in the answer to a question", () => {
    const question = "How are orders retried?";
    const repairedCode = "export default () => {};\n";
    let project: string;
    let promptFile: string;
    let child: ChildProcess;

    beforeEach(async () => {
      project = await mkdtemp(join(tmpdir(), "diorama-project-"));
      promptFile = join(home, "prompt.txt");
      await writeFile(
        join(project, "scene-from-claude.js"),
        "export default () => { throw new Error(); };\n",
      );
      await writeFile(join(project, "repaired-scene-from-claude.js"), repairedCode);
      child = spawn(cli, [project, question], {
        env: {
          ...process.env,
          HOME: home,
          PATH: fakeClaudePath,
          FAKE_CLAUDE_PROMPT_FILE: promptFile,
        },
        stdio: ["ignore", "pipe", "ignore"],
      });
      const url = await firstLine(child);
      await sceneAt(url);
      const reportError = async (): Promise<unknown> => {
        const response = await fetch(new URL("/errors", url), {
          method: "POST",
          headers: { origin: url },
          body: JSON.stringify({ version: 1, error: "Error: no such gear" }),
        });
        return response.json();
      };
      await expect.poll(reportError, { timeout: 4000 }).toEqual({ status: "repaired" });
    });

    afterEach(async () => {
      child.kill();
      await rm(project, { recursive: true });
    });

    it("sends the question to Claude with the error", async () => {
      expect(await readFile(promptFile, "utf8")).toContain(question);
    });

    it("saves the repaired scene as the answer to that question", async () => {
      expect(await servedScene([project, question])).toBe(repairedCode);
    });
  });

  describe("when Claude reports an error", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run([tmpdir()], { FAKE_CLAUDE_ERROR: "Please run /login" });
    });

    it("prints Claude's error", () => {
      expect(result.stderr).toContain("diorama: Claude failed: Please run /login\n");
    });

    it("exits with status 1", () => {
      expect(result.status).toBe(1);
    });
  });

  describe("when the Claude CLI is not installed", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run([tmpdir()], { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` });
    });

    it("says it is needed", () => {
      expect(result.stderr).toContain("diorama: could not find the claude command");
    });

    it("exits with status 1", () => {
      expect(result.status).toBe(1);
    });
  });
});
