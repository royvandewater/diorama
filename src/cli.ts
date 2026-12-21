#!/usr/bin/env node
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { generateScene, repairScene } from "./generate-scene.ts";
import type { ReportProgress } from "./generation.ts";
import { readSavedScene, saveScene } from "./saved-scenes.ts";
import { serveGeneration, serveScene } from "./server.ts";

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

const parseArguments = () => {
  try {
    const { values, positionals } = parseArgs({
      options: { regenerate: { type: "boolean", default: false } },
      allowPositionals: true,
    });
    return { argument: positionals[0], regenerate: values.regenerate };
  } catch {
    return { argument: undefined, regenerate: false };
  }
};

const { argument, regenerate } = parseArguments();
if (argument === undefined) fail("Usage: diorama [--regenerate] <directory>", 2);
else {
  const directory = resolve(argument);
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory())
    fail(`diorama: ${argument} is not a directory`, 2);

  try {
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
