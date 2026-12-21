import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";

const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));

type Result = { status: number | null; stdout: string; stderr: string };

const run = (args: string[]): Promise<Result> =>
  new Promise((resolve) => {
    const child = execFile(cli, args, (_error, stdout, stderr) =>
      resolve({ status: child.exitCode, stdout, stderr }),
    );
  });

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
});
