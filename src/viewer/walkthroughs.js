import { assert } from "./assert.js";

export const createWalkthroughs = ({ addButton, cameraMoves, flows }) => {
  const panel = document.querySelector(".walkthrough");
  const [back, next, close] = panel.querySelectorAll("button");
  let current;

  const leaveStep = () => current?.walkthrough.steps[current.index].onLeave?.();

  const enterStep = (walkthrough, index) => {
    leaveStep();
    const { title, steps } = walkthrough;
    const step = steps[index];
    const isLast = index === steps.length - 1;
    current = { walkthrough, index, seconds: 0 };
    panel.setAttribute("aria-label", title);
    panel.querySelector(".progress").textContent = `${title} · ${index + 1} of ${steps.length}`;
    panel.querySelector("h2").textContent = step.title;
    panel.querySelector("p").textContent = step.text;
    back.disabled = index === 0;
    next.textContent = isLast ? "Finish" : "Next";
    panel.hidden = false;
    flows.showStep(step.flow);
    step.onEnter?.();
    if (step.focus === undefined) cameraMoves.goHome();
    else cameraMoves.goTo(step.focus, step.from);
  };

  const stop = () => {
    if (current === undefined) return;
    leaveStep();
    current = undefined;
    flows.endWalkthrough();
    panel.hidden = true;
    cameraMoves.goHome();
  };

  back.addEventListener("click", () => enterStep(current.walkthrough, current.index - 1));
  next.addEventListener("click", () => {
    const { walkthrough, index } = current;
    if (index === walkthrough.steps.length - 1) stop();
    else enterStep(walkthrough, index + 1);
  });
  close.addEventListener("click", stop);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") stop();
  });

  return {
    stop,
    addWalkthrough: (walkthrough) => {
      const { title, steps } = walkthrough;
      assert(steps?.length > 0, new TypeError("addWalkthrough needs at least one step"));
      steps.forEach(({ focus, flow }) => {
        assert(
          focus === undefined || focus?.isObject3D,
          new TypeError("The focus of a walkthrough step must be a THREE.Object3D"),
        );
        assert(
          flow === undefined || flows.isFlow(flow),
          new TypeError("The flow of a walkthrough step must come from kit.flow"),
        );
      });
      addButton(title, () => {
        enterStep(walkthrough, 0);
        next.focus();
      });
    },
    update: (deltaSeconds) => {
      if (current === undefined) return;
      current.seconds += deltaSeconds;
      const { walkthrough, index, seconds } = current;
      walkthrough.steps[index].animate?.(seconds, deltaSeconds);
    },
  };
};
