import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { createCameraMoves } from "./camera-moves.js";
import { createKit } from "./kit.js";
import { createParts } from "./parts.js";
import { createWalkthroughs } from "./walkthroughs.js";

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = "labels";
document.body.append(labelRenderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
camera.position.set(0, 10, 30);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

const resize = () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
};
window.addEventListener("resize", resize);

const labels = [];
const addLabel = (object, text, offset = [0, 0, 0]) => {
  const element = document.createElement("div");
  element.className = "label";
  element.textContent = text;
  const label = new CSS2DObject(element);
  label.position.set(...offset);
  object.add(label);
  labels.push(label);
  return label;
};

const parts = createParts({ scene, camera, canvas: renderer.domElement, labels });

const toolbar = document.querySelector(".toolbar");
const addButton = (text, onPress) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", () => {
    if (flows.isFlow(onPress)) onPress.play();
    else onPress();
  });
  toolbar.append(button);
  return button;
};

const {
  kit,
  flows,
  update: updateKit,
} = createKit(scene, { leaveWalkthrough: () => walkthroughs.stop() });
const cameraMoves = createCameraMoves({ camera, controls });
const walkthroughs = createWalkthroughs({ addButton, cameraMoves, flows });

const statusElement = document.querySelector(".status");
const sceneVersion = document.querySelector('meta[name="scene-version"]').content;
const standalone = sceneVersion === "standalone";
const version = Number(sceneVersion);

const showStatus = (message, details = []) => {
  const heading = document.createElement("p");
  heading.textContent = message;
  const blocks = details.map((detail) => {
    const block = document.createElement("pre");
    block.textContent = detail;
    return block;
  });
  statusElement.replaceChildren(heading, ...blocks);
  statusElement.hidden = false;
};

const describeError = (error) => {
  const summary = String(error);
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  return stack.includes(summary) ? stack : `${summary}\n${stack}`.trim();
};

const reportError = async (error) => {
  const response = await fetch("/errors", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version, error }),
  });
  if (!response.ok) throw new Error(`diorama answered with status ${response.status}`);
  return response.json();
};

const repair = async (error) => {
  showStatus("This scene hit an error. Claude is fixing it, which can take a few minutes.", [
    error,
  ]);
  let result = await reportError(error);
  while (result.status === "repairing") {
    await new Promise((resolve) => setTimeout(resolve, 500));
    result = await reportError(error);
  }
  if (result.status === "repaired") window.location.reload();
  else showFailure(error, result.reason);
};

const showFailure = (error, reason) =>
  showStatus(
    "This scene hit an error that could not be fixed. Run diorama again to retry, or add --regenerate for a new scene.",
    reason ? [error, reason] : [error],
  );

let failed = false;
const handleError = (thrown) => {
  if (failed) return;
  failed = true;
  renderer.setAnimationLoop(null);
  const error = describeError(thrown);
  if (standalone) {
    showStatus("This scene hit an error.", [error]);
    return;
  }
  repair(error).catch((failure) => showFailure(error, describeError(failure)));
};
window.addEventListener("error", (event) => handleError(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => handleError(event.reason));

const { default: buildScene } = await import("/scene.js");
const animate = buildScene({
  THREE,
  scene,
  camera,
  controls,
  addLabel,
  describePart: parts.describePart,
  addWalkthrough: walkthroughs.addWalkthrough,
  addButton,
  kit,
});
cameraMoves.rememberHome();
resize();

const timer = new THREE.Timer();
renderer.setAnimationLoop((timestamp) => {
  timer.update(timestamp);
  updateKit(timer.getDelta());
  animate?.(timer.getElapsed(), timer.getDelta());
  walkthroughs.update(timer.getDelta());
  cameraMoves.update(timer.getDelta());
  controls.update();
  parts.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
});
