import { parseAst } from "rolldown/parseAst";

export type Draft = {
  append: (text: string) => boolean;
  code: () => string | undefined;
};

const closeScene = (code: string): string | undefined => {
  const closed = `${code}}`;
  try {
    const last = parseAst(closed).body.at(-1);
    return last?.type === "ExportDefaultDeclaration" ? closed : undefined;
  } catch {
    return undefined;
  }
};

export const createDraft = (): Draft => {
  let written = "";
  let runnable: string | undefined;

  return {
    append: (text) => {
      const alreadyChecked = written.length;
      written += text;
      let end = written.lastIndexOf("\n") + 1;
      while (end > alreadyChecked) {
        const closed = closeScene(written.slice(0, end));
        if (closed !== undefined) {
          runnable = closed;
          return true;
        }
        end = written.lastIndexOf("\n", end - 2) + 1;
      }
      return false;
    },
    code: () => runnable,
  };
};
