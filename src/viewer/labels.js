import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

export const createLabel = (object, text, offset = [0, 0, 0]) => {
  const element = document.createElement("div");
  element.className = "label";
  element.textContent = text;
  const label = new CSS2DObject(element);
  label.position.set(...offset);
  object.add(label);
  return label;
};
