import { createPaths } from "./paths.js";
import { createShapes } from "./shapes.js";
import { surface } from "./surfaces.js";

export const createKit = (scene) => {
  const { shapes, toMaterial } = createShapes(scene);
  const { path, update } = createPaths({ toMaterial });
  return { kit: { ...shapes, path, surface }, update };
};
