#!/usr/bin/env node
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { generateScene } from "./generate-scene.ts";
import { serveScene } from "./server.ts";

const fail = (message: string, exitCode: number): never => {
  console.error(message);
  process.exit(exitCode);
};

const [argument] = process.argv.slice(2);
if (argument === undefined) fail("Usage: diorama <directory>", 2);
else {
  const directory = resolve(argument);
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory())
    fail(`diorama: ${argument} is not a directory`, 2);

  try {
    console.error(`Claude is reading ${directory} and building a scene. This takes a few minutes.`);
    const code = await generateScene(directory);
    const { url } = await serveScene(code);
    console.log(url);
  } catch (error) {
    fail(`diorama: ${error instanceof Error ? error.message : error}`, 1);
  }
}
