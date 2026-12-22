#!/usr/bin/env node
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { generateScene, repairScene } from "./generate-scene.ts";
import type { ReportProgress } from "./generation.ts";
import { readSavedScene, saveScene } from "./saved-scenes.ts";
import { serveGeneration, serveScene } from "./server.ts";
import { createStandalonePage } from "./standalone-page.ts";

const fail = (message: string, exitCode: number): never => {
  console.error(message);
  process.exit(exitCode);
};

const generateAndSaveScene = async (directory: string, report: ReportProgress): Promise<string> => {
  const code = await generateScene(directory, report);
  await saveScene(directory, code);
  return code;
};

const repairAndSaveScene = async (
  directory: string,
  code: string,
  error: string,
): Promise<string> => {
  console.error(`The scene failed, so Claude is fixing it.\n${error}`);
  try {
    const repairedCode = await repairScene(directory, code, error);
    await saveScene(directory, repairedCode);
    console.error("Claude returned a fixed scene.");
    return repairedCode;
  } catch (failure) {
    console.error(`The repair failed: ${failure instanceof Error ? failure.message : failure}`);
    throw failure;
  }
};

const exportScene = async (directory: string, file: string): Promise<void> => {
  const code = await readSavedScene(directory);
  assert(
    code !== undefined,
    new Error(`${directory} has no saved scene. Run diorama on it first.`),
  );
  await writeFile(file, await createStandalonePage(code, `${basename(directory)} diorama`));
  console.log(file);
};

const parseArguments = () => {
  try {
    const { values, positionals } = parseArgs({
      options: {
        regenerate: { type: "boolean", default: false },
        export: { type: "string" },
      },
      allowPositionals: true,
    });
    assert(!(values.regenerate && values.export !== undefined));
    return {
      argument: positionals[0],
      regenerate: values.regenerate,
      exportFile: values.export,
    };
  } catch {
    return { argument: undefined, regenerate: false, exportFile: undefined };
  }
};

const { argument, regenerate, exportFile } = parseArguments();
if (argument === undefined) fail("Usage: diorama [--regenerate | --export <file>] <directory>", 2);
else {
  const directory = resolve(argument);
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory())
    fail(`diorama: ${argument} is not a directory`, 2);

  try {
    if (exportFile !== undefined) {
      await exportScene(directory, resolve(exportFile));
      process.exit();
    }
    const repair = (brokenCode: string, error: string) =>
      repairAndSaveScene(directory, brokenCode, error);
    const savedCode = regenerate ? undefined : await readSavedScene(directory);
    if (savedCode !== undefined) console.log((await serveScene(savedCode, repair)).url);
    else {
      const { url, finished } = await serveGeneration(
        (report) => generateAndSaveScene(directory, report),
        repair,
      );
      console.error(
        `Claude is reading ${directory} and building a scene. This takes a few minutes. Open the URL to follow along.`,
      );
      console.log(url);
      await finished;
      console.error("The scene is ready.");
    }
  } catch (error) {
    fail(`diorama: ${error instanceof Error ? error.message : error}`, 1);
  }
}
