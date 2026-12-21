import * as THREE from "three";
import { assert } from "./assert.js";

const maximumClickMovement = 5;

const isShown = (object) => object === null || (object.visible && isShown(object.parent));

const contains = ({ left, right, top, bottom }, { clientX, clientY }) =>
  clientX >= left && clientX < right && clientY >= top && clientY < bottom;

export const createParts = ({ scene, camera, canvas, labels }) => {
  const descriptions = new Map();
  const raycaster = new THREE.Raycaster();
  const panel = document.querySelector(".details");
  let outline;
  let pressed;

  const describedPart = (object) => {
    if (object === null || descriptions.has(object)) return object;
    return describedPart(object.parent);
  };

  const labelAt = (event) =>
    labels
      .filter(({ element }) => contains(element.getBoundingClientRect(), event))
      .sort((a, b) => Number(b.element.style.zIndex) - Number(a.element.style.zIndex))[0];

  const partAt = (event) => {
    const label = labelAt(event);
    if (label !== undefined) return describedPart(label);
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - left) / width) * 2 - 1,
      1 - ((event.clientY - top) / height) * 2,
    );
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster
      .intersectObjects([...descriptions.keys()])
      .find(({ object }) => isShown(object));
    return hit === undefined ? null : describedPart(hit.object);
  };

  const removeOutline = () => {
    outline?.removeFromParent();
    outline?.dispose();
    outline = undefined;
  };

  const close = () => {
    panel.hidden = true;
    removeOutline();
  };

  const show = (part) => {
    const { name, purpose, files } = descriptions.get(part);
    panel.querySelector("h2").textContent = name;
    panel.querySelector("p").textContent = purpose;
    panel.querySelector("ul").replaceChildren(
      ...files.map((file) => {
        const item = document.createElement("li");
        item.textContent = file;
        return item;
      }),
    );
    panel.hidden = false;
    removeOutline();
    outline = new THREE.BoxHelper(part, "#ffb020");
    scene.add(outline);
  };

  canvas.addEventListener("pointermove", (event) => {
    if (event.buttons !== 0 || descriptions.size === 0) return;
    canvas.style.cursor = partAt(event) === null ? "" : "pointer";
  });
  canvas.addEventListener("pointerdown", (event) => {
    pressed = event;
  });
  canvas.addEventListener("click", (event) => {
    const moved = Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY);
    if (moved > maximumClickMovement) return;
    const part = partAt(event);
    if (part === null) close();
    else show(part);
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  panel.querySelector("button").addEventListener("click", close);

  return {
    describePart: (object, { name, purpose, files }) => {
      assert(object?.isObject3D, new TypeError("describePart needs a THREE.Object3D"));
      assert(Array.isArray(files), new TypeError("describePart needs an array of files"));
      descriptions.set(object, { name, purpose, files });
    },
    update: () => outline?.update(),
  };
};
