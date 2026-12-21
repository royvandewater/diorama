import { relative } from "node:path";
import { z } from "zod";
import type { ReportProgress } from "./generation.ts";

const contentSchema = z.union([
  z.object({
    type: z.literal("tool_use"),
    name: z.literal("Read"),
    input: z.object({ file_path: z.string() }),
  }),
  z.object({
    type: z.literal("tool_use"),
    name: z.enum(["Glob", "Grep"]),
    input: z.object({ pattern: z.string() }),
  }),
  z.object({ type: z.literal("text"), text: z.string() }),
]);

const messageSchema = z.object({
  type: z.literal("assistant"),
  message: z.object({ content: z.array(z.unknown()) }),
});

const eventSchema = z.object({
  type: z.literal("stream_event"),
  event: z.union([
    z.object({
      type: z.literal("content_block_start"),
      content_block: z.object({ type: z.string(), name: z.string().nullish() }),
    }),
    z.object({
      type: z.literal("content_block_delta"),
      delta: z.object({ type: z.literal("input_json_delta"), partial_json: z.string() }),
    }),
  ]),
});

const createCodeDecoder = (): ((partialJson: string) => string) => {
  let pending = "";
  let inCode = false;
  return (partialJson) => {
    pending += partialJson;
    if (!inCode) {
      const opening = /^\s*\{\s*"code"\s*:\s*"/.exec(pending);
      if (opening === null) return "";
      inCode = true;
      pending = pending.slice(opening[0].length);
    }
    const complete = /^(?:[^"\\]+|\\u[0-9a-fA-F]{4}|\\[^u])*/.exec(pending)?.[0] ?? "";
    pending = pending.slice(complete.length);
    return JSON.parse(`"${complete}"`) as string;
  };
};

const reportContent = (content: unknown, project: string, report: ReportProgress): void => {
  const { success, data } = contentSchema.safeParse(content);
  if (!success) return;
  if (data.type === "text") {
    const text = data.text.trim();
    if (text !== "") report({ type: "activity", kind: "note", text });
  } else if (data.name === "Read")
    report({ type: "activity", kind: "read", text: relative(project, data.input.file_path) });
  else report({ type: "activity", kind: "search", text: data.input.pattern });
};

export const createClaudeStreamReader = (
  project: string,
  report: ReportProgress,
): ((message: unknown) => void) => {
  let decodeCode: ((partialJson: string) => string) | undefined;

  return (message) => {
    const assistant = messageSchema.safeParse(message);
    if (assistant.success) {
      for (const content of assistant.data.message.content) reportContent(content, project, report);
      return;
    }
    const stream = eventSchema.safeParse(message);
    if (!stream.success) return;
    const { event } = stream.data;
    if (event.type === "content_block_delta") {
      const text = decodeCode?.(event.delta.partial_json) ?? "";
      if (text !== "") report({ type: "code", text });
      return;
    }
    decodeCode = undefined;
    if (event.content_block.type === "thinking") report({ type: "thinking" });
    if (event.content_block.name === "StructuredOutput") {
      decodeCode = createCodeDecoder();
      report({ type: "code-started" });
    }
  };
};
