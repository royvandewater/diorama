import { createDraftView } from "./draft-view.js";

export const createDrafts = (panel) => {
  let view;
  let wanted;
  let loading = false;

  const load = async (version) => {
    try {
      return await import(`/draft.js?version=${version}`);
    } catch (error) {
      console.debug("The unfinished scene could not be loaded.", error);
      return undefined;
    }
  };

  const showLatest = async () => {
    if (loading) return;
    loading = true;
    let shown;
    while (wanted !== undefined && wanted !== shown) {
      const version = wanted;
      const draft = await load(version);
      shown = version;
      if (wanted === undefined || draft === undefined) continue;
      panel.hidden = false;
      view ??= createDraftView(panel);
      view.show(draft.default);
    }
    loading = false;
  };

  return {
    show: (version) => {
      wanted = version;
      return showLatest();
    },
    clear: () => {
      wanted = undefined;
      panel.hidden = true;
      view?.clear();
    },
  };
};
