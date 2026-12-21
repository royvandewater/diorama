import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
const fakeClaudeDirectory = fileURLToPath(new URL("./test/bin", import.meta.url));
const fakeClaudePath = [fakeClaudeDirectory, process.env.PATH].join(delimiter);

type Result = { status: number | null; stdout: string; stderr: string };

const run = (args: string[], env: Record<string, string> = {}): Promise<Result> =>
  new Promise((resolve) => {
    const child = execFile(
      cli,
      args,
      { env: { ...process.env, PATH: fakeClaudePath, ...env } },
      (_error, stdout, stderr) => resolve({ status: child.exitCode, stdout, stderr }),
    );
  });

const firstLine = async (child: ChildProcess): Promise<string> => {
  assert(child.stdout, new Error("diorama has no stdout"));
  for await (const line of createInterface({ input: child.stdout })) return line;
  throw new Error("diorama exited without printing anything");
};

describe("diorama", () => {
  describe("when run without a directory", () => {
    let result: Result;

    beforeEach(async () => {
      result = await run([]);
    });

    it("prints its usage", () => {
      expect(result.stderr).toBe("Usage: diorama <directory>\n");
    });

    it("exits with status 2", () => {
      expect(result.status).toBe(2);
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
        env: { ...process.env, PATH: fakeClaudePath },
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
      const response = await fetch(new URL("/scene.js", line));
      expect(await response.text()).toBe(code);
    });

    it("leaves the project untouched", async () => {
      expect(await readdir(project)).toEqual(["scene-from-claude.js"]);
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
