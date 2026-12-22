import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export type Subject = { directory: string; question: string | undefined };

const shortHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

const scenePath = async ({ directory, question }: Subject): Promise<string> => {
  const project = await realpath(directory);
  const projectName = `${basename(project)}-${shortHash(project)}`;
  const name = question === undefined ? projectName : `${projectName}-${shortHash(question)}`;
  return join(homedir(), "Projects", "diorama-scenes", `${name}.js`);
};

export const readSavedScene = async (subject: Subject): Promise<string | undefined> => {
  try {
    return await readFile(await scenePath(subject), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

export const saveScene = async (subject: Subject, code: string): Promise<void> => {
  const path = await scenePath(subject);
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(temporaryPath, code);
  await rename(temporaryPath, path);
};
