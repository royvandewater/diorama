import * as THREE from "three";
import { assert } from "./assert.js";

const pauseBetweenRepeats = 1.2;
const restBeforeLoops = 5;

const showItem = (leg, visible) => {
  if (leg.item !== undefined) leg.item.visible = visible;
};

const moveLeg = (leg, progress) => {
  leg.path?.place(leg.item, leg.back ? 1 - progress : progress, { turn: leg.turn });
  leg.during?.(progress);
};

const startLeg = (leg) => {
  leg.onStart?.();
  moveLeg(leg, 0);
  showItem(leg, true);
};

const endLeg = (leg) => {
  moveLeg(leg, 1);
  showItem(leg, leg.stay === true);
  leg.onEnd?.();
};

const rewind = ({ stages, reset }) => {
  stages
    .flat()
    .reverse()
    .forEach((leg) => {
      showItem(leg, false);
      leg.during?.(0);
    });
  reset?.();
};

const skipStage = (stage) => {
  stage.forEach(startLeg);
  stage.forEach(endLeg);
};

const pointsAlongPath = 24;

const boxAroundRoute = ({ flow, first, last }) => {
  const box = new THREE.Box3();
  flow.stages
    .slice(first, last + 1)
    .flat()
    .filter((leg) => leg.path !== undefined)
    .forEach(({ item, path }) => {
      item.parent?.updateWorldMatrix(true, false);
      path.curve.getPoints(pointsAlongPath).forEach((point) => {
        box.expandByPoint(item.parent === null ? point : item.parent.localToWorld(point));
      });
    });
  return box;
};

const endOf = ({ wait, seconds }) => wait + seconds;

const createRun = ({ flow, first, last }, { repeats }) => {
  let stopped = false;
  let index;
  let seconds;
  let waiting;
  let moving;

  const enterStage = () => {
    waiting = new Set(flow.stages[index]);
    moving = new Set();
  };

  const restart = () => {
    rewind(flow);
    flow.stages.slice(0, first).forEach(skipStage);
    index = first;
    seconds = 0;
    enterStage();
  };

  const advanceStage = () => {
    for (const leg of waiting) {
      if (stopped) return;
      if (seconds < leg.wait) continue;
      waiting.delete(leg);
      moving.add(leg);
      startLeg(leg);
    }
    for (const leg of moving) {
      if (stopped) return;
      if (seconds < endOf(leg)) {
        moveLeg(leg, THREE.MathUtils.smoothstep(seconds, leg.wait, endOf(leg)));
      } else {
        moving.delete(leg);
        endLeg(leg);
      }
    }
  };

  const advance = (deltaSeconds) => {
    seconds += deltaSeconds;
    while (!stopped && index <= last) {
      const duration = Math.max(...flow.stages[index].map(endOf));
      advanceStage();
      if (seconds < duration) return;
      seconds -= duration;
      index += 1;
      if (index <= last) enterStage();
    }
    if (!stopped && repeats && seconds > pauseBetweenRepeats) restart();
  };

  restart();

  return {
    advance,
    hasEnded: () => index > last,
    stop: () => {
      stopped = true;
      rewind(flow);
    },
  };
};

export const createFlows = ({ toPath, leaveWalkthrough }) => {
  const playables = new WeakMap();
  const loops = new Map();
  let current;
  let touring = false;
  let restSeconds = 0;

  const stopEverything = () => {
    const runs = [current, ...loops.values()];
    current = undefined;
    loops.forEach((_run, playable) => loops.set(playable, undefined));
    runs.forEach((run) => run?.stop());
  };

  const start = (playable, options) => {
    restSeconds = 0;
    const run = createRun(playables.get(playable), options);
    current = run;
    run.advance(0);
  };

  const createPlayable = (flow, first, last) => {
    const indexOf = (name) => {
      const index = flow.stages.findIndex((stage) => stage.some((leg) => leg.name === name));
      assert(index !== -1, new TypeError(`flow.part found no leg named "${name}"`));
      return index;
    };
    const playable = {
      part: (from, to = from) => {
        const [start, end] = [indexOf(from), indexOf(to)];
        assert(start <= end, new TypeError(`flow.part needs "${from}" to come before "${to}"`));
        return createPlayable(flow, start, end);
      },
      play: () => {
        leaveWalkthrough();
        stopEverything();
        start(playable, { repeats: false });
      },
      loop: () => {
        loops.set(playable, loops.get(playable));
      },
    };
    playables.set(playable, { flow, first, last });
    return playable;
  };

  const createLeg = (leg, defaultItem) => {
    const { path, seconds = 1.5, wait = 0 } = leg;
    const item = leg.item ?? (path === undefined ? undefined : defaultItem);
    assert(
      path === undefined || item?.isObject3D,
      new TypeError("A leg with a path needs a THREE.Object3D as its item"),
    );
    assert(
      Number.isFinite(seconds) && seconds > 0,
      new TypeError("A leg needs seconds as a number above 0"),
    );
    assert(
      Number.isFinite(wait) && wait >= 0,
      new TypeError("A leg needs wait as a number of seconds"),
    );
    return { ...leg, item, seconds, wait, path: Array.isArray(path) ? toPath(path) : path };
  };

  const flow = ({ item, legs, reset }) => {
    assert(
      Array.isArray(legs) && legs.length > 0,
      new TypeError("kit.flow needs at least one leg"),
    );
    const stages = legs.map((stage) => [stage].flat().map((leg) => createLeg(leg, item)));
    stages.forEach((stage) => {
      assert(stage.length > 0, new TypeError("Legs that run at the same time cannot be empty"));
      const items = stage.map((leg) => leg.item).filter((used) => used !== undefined);
      assert(
        new Set(items).size === items.length,
        new TypeError("Legs that run at the same time need different items"),
      );
    });
    stages.flat().forEach((leg) => showItem(leg, false));
    return createPlayable({ stages, reset }, 0, stages.length - 1);
  };

  return {
    flow,
    isFlow: (value) => playables.has(value),
    boxAroundRoute: (playable) => boxAroundRoute(playables.get(playable)),
    showStep: (playable) => {
      stopEverything();
      touring = true;
      if (playable !== undefined) start(playable, { repeats: true });
    },
    endWalkthrough: () => {
      stopEverything();
      touring = false;
    },
    update: (deltaSeconds) => {
      if (current !== undefined) {
        current.advance(deltaSeconds);
        if (touring || loops.size === 0 || current?.hasEnded() !== true) return;
        restSeconds += deltaSeconds;
        if (restSeconds > restBeforeLoops) stopEverything();
        return;
      }
      if (touring) return;
      for (const playable of loops.keys()) {
        const run = loops.get(playable) ?? createRun(playables.get(playable), { repeats: true });
        loops.set(playable, run);
        run.advance(deltaSeconds);
        if (current !== undefined) return;
      }
    },
  };
};
