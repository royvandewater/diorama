import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";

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

const addLabel = (object, text, offset = [0, 0, 0]) => {
  const element = document.createElement("div");
  element.className = "label";
  element.textContent = text;
  const label = new CSS2DObject(element);
  label.position.set(...offset);
  object.add(label);
  return label;
};

const sceneUrl = "/scene.js";
const { default: buildScene } = await import(sceneUrl);
const animate = buildScene({ THREE, scene, camera, controls, addLabel });
resize();

const timer = new THREE.Timer();
renderer.setAnimationLoop((timestamp) => {
  timer.update(timestamp);
  animate?.(timer.getElapsed(), timer.getDelta());
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
});
