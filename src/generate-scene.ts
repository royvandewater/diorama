import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import type { Readable } from "node:stream";
import { z } from "zod";
import { createClaudeStreamReader } from "./claude-stream.ts";
import type { ReportProgress } from "./generation.ts";
import type { Subject } from "./saved-scenes.ts";
import { repairPrompt, scenePrompt } from "./scene-prompt.ts";

const sceneSchema = z.object({ code: z.string().min(1) });

const responseSchema = z.discriminatedUnion("is_error", [
  z.object({
    type: z.literal("result"),
    is_error: z.literal(true),
    result: z.string().nullish(),
  }),
  z.object({
    type: z.literal("result"),
    is_error: z.literal(false),
    structured_output: sceneSchema,
  }),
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
  "stream-json",
  "--verbose",
  "--include-partial-messages",
  "--json-schema",
  JSON.stringify(z.toJSONSchema(sceneSchema, { target: "draft-7" })),
];

const readLines = async function* (stream: Readable): AsyncIterableIterator<string> {
  let pending = "";
  stream.setEncoding("utf8");
  for await (const chunk of stream) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop() ?? "";
    yield* lines;
  }
  if (pending !== "") yield pending;
};

const parseJson = (output: string): unknown => {
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
};

const askClaude = async (
  directory: string,
  prompt: string,
  report: ReportProgress,
): Promise<string> => {
  const readMessage = createClaudeStreamReader(await realpath(directory), report);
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
  const readLastLine = async (): Promise<string> => {
    let lastLine = "";
    for await (const line of readLines(child.stdout)) {
      readMessage(parseJson(line));
      lastLine = line;
    }
    return lastLine;
  };
  const [lastLine] = await Promise.all([readLastLine(), spawned]);
  return lastLine;
};

const requestScene = async (
  directory: string,
  prompt: string,
  report: ReportProgress,
): Promise<string> => {
  const output = await askClaude(directory, prompt, report);
  const response = responseSchema.safeParse(parseJson(output));
  assert(response.success, new Error(`Claude returned no scene: ${output.slice(0, 1000)}`));
  assert(
    !response.data.is_error,
    new Error(`Claude failed: ${response.data.is_error ? response.data.result : ""}`),
  );
  return response.data.structured_output.code;
};

export const generateScene = (
  { directory, question }: Subject,
  report: ReportProgress,
): Promise<string> => requestScene(directory, scenePrompt(question), report);

export const repairScene = (
  { directory, question }: Subject,
  code: string,
  error: string,
): Promise<string> => requestScene(directory, repairPrompt(code, error, question), () => {});
