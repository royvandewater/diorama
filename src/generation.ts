import type { ServerResponse } from "node:http";
import { createDraft } from "./draft.ts";

export type Progress =
  | { type: "thinking" }
  | { type: "activity"; kind: "read" | "search" | "note"; text: string }
  | { type: "code-started" }
  | { type: "code"; text: string };

type DraftReady = { type: "draft"; version: number };

type Outcome = { type: "ready" } | { type: "failed"; reason: string };

type Published = Exclude<Progress, { type: "code" }> | DraftReady | Outcome;

export type ReportProgress = (progress: Progress) => void;

export type Generate = (report: ReportProgress) => Promise<string>;

export type Generation = {
  report: ReportProgress;
  draft: () => string | undefined;
  follow: (response: ServerResponse) => void;
  finish: (outcome: Outcome) => Promise<void>;
};

const format = (event: unknown): string => `data: ${JSON.stringify(event)}\n\n`;

const endResponse = (response: ServerResponse): Promise<void> =>
  new Promise((resolve) => {
    response.once("close", resolve);
    response.end();
  });

export const createGeneration = (): Generation => {
  const startedAt = performance.now();
  const history: Published[] = [];
  const followers = new Set<ServerResponse>();
  let finished = false;
  let draft = createDraft();
  let version = 0;

  const publish = (event: Published): void => {
    history.push(event);
    for (const follower of followers) follower.write(format(event));
  };

  return {
    report: (progress) => {
      if (progress.type === "code") {
        if (!draft.append(progress.text)) return;
        version += 1;
        publish({ type: "draft", version });
        return;
      }
      if (progress.type === "code-started") draft = createDraft();
      publish(progress);
    },
    draft: () => draft.code(),
    follow: (response) => {
      const elapsedSeconds = (performance.now() - startedAt) / 1000;
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "close",
      });
      response.write([{ type: "started", elapsedSeconds }, ...history].map(format).join(""));
      if (finished) {
        response.end();
        return;
      }
      followers.add(response);
      response.once("close", () => followers.delete(response));
    },
    finish: async (outcome) => {
      publish(outcome);
      finished = true;
      await Promise.all([...followers].map(endResponse));
    },
  };
};
