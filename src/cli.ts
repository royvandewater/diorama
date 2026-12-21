#!/usr/bin/env node
import { statSync } from "node:fs";
import { resolve } from "node:path";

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
}
