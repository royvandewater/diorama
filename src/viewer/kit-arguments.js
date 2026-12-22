import { assert } from "./assert.js";

export const assertParent = (name, parent) =>
  assert(parent?.isObject3D, new TypeError(`${name} needs a THREE.Object3D as its parent`));

export const assertNumbers = (name, what, value, count) =>
  assert(
    Array.isArray(value) && value.length === count && value.every(Number.isFinite),
    new TypeError(`${name} needs ${what} as an array of ${count} numbers`),
  );
