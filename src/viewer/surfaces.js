import * as THREE from "three";
import { assert } from "./assert.js";
import { assertNumbers, assertParent } from "./kit-arguments.js";

const longestSideInPixels = 1024;
const lineHeight = 1.3;
const smallestScale = 0.05;

const wrap = (context, text, width) => {
  const [first, ...words] = text.split(" ");
  return words.reduce(
    (lines, word) => {
      const longer = `${lines.at(-1)} ${word}`;
      return context.measureText(longer).width > width
        ? [...lines, word]
        : [...lines.slice(0, -1), longer];
    },
    [first],
  );
};

export const surface = (
  parent,
  size,
  {
    position = [0, 0, 0],
    lines,
    background = "#10161f",
    color = "#f2f5f9",
    textSize = size?.[1] / 6,
    font = "system-ui, sans-serif",
    align = "left",
    twoSided = false,
  } = {},
) => {
  assertParent("kit.surface", parent);
  assertNumbers("kit.surface", "its size", size, 2);
  assertNumbers("kit.surface", "its position", position, 3);
  const pixelsPerUnit = longestSideInPixels / Math.max(...size);
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = size.map((side) => Math.max(1, Math.round(side * pixelsPerUnit)));
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const geometry = new THREE.PlaneGeometry(...size);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  if (twoSided) {
    const back = new THREE.Mesh(geometry, material);
    back.rotation.y = Math.PI;
    mesh.add(back);
  }
  parent.add(mesh);
  let written;

  const clear = () => {
    context.reset();
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    texture.needsUpdate = true;
  };

  const layOut = (content, padding, scale) => {
    const rows = content.flatMap((line) => {
      const settings = typeof line === "string" ? { text: line } : line;
      const pixels = (settings.size ?? textSize) * pixelsPerUnit * scale;
      const style = `${settings.bold ? "bold " : ""}${pixels}px ${font}`;
      context.font = style;
      return wrap(context, String(settings.text), width - padding * 2).map((text) => ({
        text,
        style,
        pixels,
        color: settings.color ?? color,
        width: context.measureText(text).width,
      }));
    });
    const total = rows.reduce((sum, { pixels }) => sum + pixels * lineHeight, 0);
    const fits =
      total <= height - padding * 2 && rows.every((row) => row.width <= width - padding * 2);
    return fits || scale < smallestScale ? { rows, total } : layOut(content, padding, scale * 0.93);
  };

  const write = (content) => {
    assert(Array.isArray(content), new TypeError("write needs an array of lines"));
    const key = JSON.stringify(content);
    if (key === written) return;
    written = key;
    clear();
    const padding = Math.min(width, height) * 0.05;
    const { rows, total } = layOut(content, padding, 1);
    const centered = align === "center";
    context.textAlign = centered ? "center" : "left";
    context.textBaseline = "middle";
    let top = centered ? (height - total) / 2 : padding;
    rows.forEach(({ text, style, pixels, color: fill }) => {
      context.font = style;
      context.fillStyle = fill;
      context.fillText(text, centered ? width / 2 : padding, top + (pixels * lineHeight) / 2);
      top += pixels * lineHeight;
    });
  };

  const draw = (paint) => {
    written = undefined;
    clear();
    paint(context, width, height);
  };

  if (lines === undefined) clear();
  else write(lines);
  return Object.assign(mesh, { write, draw });
};
