import { createFlows } from "./flows.js";
import { createPaths } from "./paths.js";
import { createShapes } from "./shapes.js";
import { surface } from "./surfaces.js";

export const createKit = (scene, { leaveWalkthrough }) => {
  const { shapes, toMaterial } = createShapes(scene);
  const paths = createPaths({ toMaterial });
  const flows = createFlows({ toPath: paths.path, leaveWalkthrough });
  return {
    kit: { ...shapes, path: paths.path, surface, flow: flows.flow },
    flows,
    update: (deltaSeconds) => {
      paths.update(deltaSeconds);
      flows.update(deltaSeconds);
    },
  };
};
