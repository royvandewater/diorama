import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import { z } from "zod";
import { repairPrompt, scenePrompt } from "./scene-prompt.ts";

const sceneSchema = z.object({ code: z.string().min(1) });

const responseSchema = z.discriminatedUnion("is_error", [
  z.object({ is_error: z.literal(true), result: z.string().nullish() }),
  z.object({ is_error: z.literal(false), structured_output: sceneSchema }),
]);

const claudeArguments = [
  "--print",
  "--safe-mode",
  "--restricted",
  "--strict-mcp-config",
  "--no-session-persistence",
  "--tools",
  "Read,Glob,Grep",
  "--output-format",
  "json",
  "--json-schema",
  JSON.stringify(z.toJSONSchema(sceneSchema, { target: "draft-7" })),
];

const askClaude = async (directory: string, prompt: string): Promise<string> => {
  const child = spawn("claude", claudeArguments, {
    cwd: directory,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const spawned = new Promise<void>((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error("could not find the claude command. Install Claude Code and log in first.")
          : error,
      ),
    );
  });
  child.stdin.on("error", () => {});
  child.stdin.end(prompt);
  const [output] = await Promise.all([text(child.stdout), spawned]);
  return output;
};

const parseJson = (output: string): unknown => {
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
};

const requestScene = async (directory: string, prompt: string): Promise<string> => {
  const output = await askClaude(directory, prompt);
  const response = responseSchema.safeParse(parseJson(output));
  assert(response.success, new Error(`Claude returned no scene: ${output.slice(0, 1000)}`));
  assert(
    !response.data.is_error,
    new Error(`Claude failed: ${response.data.is_error ? response.data.result : ""}`),
  );
  return response.data.structured_output.code;
};

export const generateScene = (directory: string): Promise<string> =>
  requestScene(directory, scenePrompt);

export const repairScene = (directory: string, code: string, error: string): Promise<string> =>
  requestScene(directory, repairPrompt(code, error));
