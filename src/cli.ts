#!/usr/bin/env node
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { generateScene, repairScene } from "./generate-scene.ts";
import type { ReportProgress } from "./generation.ts";
import { readSavedScene, saveScene, type Subject } from "./saved-scenes.ts";
import { serveGeneration, serveScene } from "./server.ts";
import { createStandalonePage } from "./standalone-page.ts";

const fail = (message: string, exitCode: number): never => {
  console.error(message);
  process.exit(exitCode);
};

const generateAndSaveScene = async (subject: Subject, report: ReportProgress): Promise<string> => {
  const code = await generateScene(subject, report);
  await saveScene(subject, code);
  return code;
};

const repairAndSaveScene = async (
  subject: Subject,
  code: string,
  error: string,
): Promise<string> => {
  console.error(`The scene failed, so Claude is fixing it.\n${error}`);
  try {
    const repairedCode = await repairScene(subject, code, error);
    await saveScene(subject, repairedCode);
    console.error("Claude returned a fixed scene.");
    return repairedCode;
  } catch (failure) {
    console.error(`The repair failed: ${failure instanceof Error ? failure.message : failure}`);
    throw failure;
  }
};

const exportScene = async (subject: Subject, file: string): Promise<void> => {
  const { directory, question } = subject;
  const code = await readSavedScene(subject);
  assert(
    code !== undefined,
    new Error(
      question === undefined
        ? `${directory} has no saved scene. Run diorama on it first.`
        : `${directory} has no saved scene for that question. Run diorama with it first.`,
    ),
  );
  const projectTitle = `${basename(directory)} diorama`;
  const title = question === undefined ? projectTitle : `${projectTitle}: ${question}`;
  await writeFile(file, await createStandalonePage(code, title));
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
    assert(positionals.length <= 2);
    const question = positionals[1]?.trim();
    assert(question !== "");
    return {
      argument: positionals[0],
      question,
      regenerate: values.regenerate,
      exportFile: values.export,
    };
  } catch {
    return { argument: undefined, question: undefined, regenerate: false, exportFile: undefined };
  }
};

const { argument, question, regenerate, exportFile } = parseArguments();
if (argument === undefined)
  fail("Usage: diorama [--regenerate | --export <file>] <directory> [question]", 2);
else {
  const directory = resolve(argument);
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory())
    fail(`diorama: ${argument} is not a directory`, 2);

  const subject = { directory, question };
  try {
    if (exportFile !== undefined) {
      await exportScene(subject, resolve(exportFile));
      process.exit();
    }
    const repair = (brokenCode: string, error: string) =>
      repairAndSaveScene(subject, brokenCode, error);
    const savedCode = regenerate ? undefined : await readSavedScene(subject);
    if (savedCode !== undefined) console.log((await serveScene(savedCode, repair)).url);
    else {
      const { url, finished } = await serveGeneration(
        (report) => generateAndSaveScene(subject, report),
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
