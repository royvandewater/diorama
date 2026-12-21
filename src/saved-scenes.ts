import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

const scenePath = async (directory: string): Promise<string> => {
  const project = await realpath(directory);
  const hash = createHash("sha256").update(project).digest("hex").slice(0, 16);
  return join(homedir(), "Projects", "diorama-scenes", `${basename(project)}-${hash}.js`);
};

export const readSavedScene = async (directory: string): Promise<string | undefined> => {
  try {
    return await readFile(await scenePath(directory), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

export const saveScene = async (directory: string, code: string): Promise<void> => {
  const path = await scenePath(directory);
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(temporaryPath, code);
  await rename(temporaryPath, path);
};
