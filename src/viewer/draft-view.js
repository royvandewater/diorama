import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { createKit } from "./kit.js";
import { createLabel } from "./labels.js";

const startPosition = new THREE.Vector3(0, 10, 30);
const directionToCamera = new THREE.Vector3(0.5, 0.7, 1).normalize();
const farthest = 2000;
const cameraSpeed = 3;

const createCamera = (aspect) => {
  const camera = new THREE.PerspectiveCamera(50, aspect, 0.1, farthest);
  camera.position.copy(startPosition);
  return camera;
};

const viewOfEverything = (scene, camera) => {
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) return undefined;
  const { center, radius } = box.getBoundingSphere(new THREE.Sphere());
  const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * Math.min(1, camera.aspect);
  const distance = radius / Math.sin(Math.atan(slope));
  return {
    position: center.clone().addScaledVector(directionToCamera, distance),
    target: center,
    near: camera.near,
    far: Math.max(camera.far, distance + radius),
    fov: camera.fov,
  };
};

const viewOf = ({ scene, camera, controls }) =>
  camera.position.equals(startPosition)
    ? viewOfEverything(scene, camera)
    : {
        position: camera.position,
        target: controls.target,
        near: camera.near,
        far: camera.far,
        fov: camera.fov,
      };

const dispose = (scene) =>
  scene.traverse((object) => {
    object.geometry?.dispose();
    if (object.isLight || object.isInstancedMesh) object.dispose();
    for (const material of [object.material ?? []].flat()) {
      Object.values(material)
        .filter((value) => value?.isTexture)
        .forEach((texture) => texture.dispose());
      material.dispose();
    }
  });

export const createDraftView = (container) => {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = "labels";
  container.append(renderer.domElement, labelRenderer.domElement);

  const camera = createCamera(1);
  const target = new THREE.Vector3();
  let scene = new THREE.Scene();
  let view;
  let placed = false;

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container;
    if (width === 0 || height === 0) return;
    camera.aspect = width / height;
    renderer.setSize(width, height);
    labelRenderer.setSize(width, height);
  };
  new ResizeObserver(resize).observe(container);

  const moveCamera = (deltaSeconds) => {
    if (view === undefined) return;
    const share = placed ? 1 - Math.exp(-cameraSpeed * deltaSeconds) : 1;
    placed = true;
    camera.position.lerp(view.position, share);
    target.lerp(view.target, share);
    camera.near = view.near;
    camera.far = view.far;
    camera.fov = view.fov;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  };

  const render = () => {
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  };

  const replaceScene = (next) => {
    const previous = scene;
    scene = next;
    labelRenderer.domElement.replaceChildren();
    render();
    dispose(previous);
  };

  const timer = new THREE.Timer();
  renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    moveCamera(timer.getDelta());
    render();
  });

  return {
    show: (buildScene) => {
      resize();
      const draft = { scene: new THREE.Scene(), camera: createCamera(camera.aspect) };
      draft.controls = new OrbitControls(draft.camera);
      const { kit } = createKit(draft.scene, { leaveWalkthrough: () => {} });
      try {
        buildScene({
          THREE,
          ...draft,
          addLabel: createLabel,
          describePart: () => {},
          addWalkthrough: () => {},
          addButton: () => document.createElement("button"),
          kit,
        });
      } catch (error) {
        console.debug("The unfinished scene stopped early.", error);
      }
      view = viewOf(draft) ?? view;
      replaceScene(draft.scene);
    },
    clear: () => {
      view = undefined;
      placed = false;
      replaceScene(new THREE.Scene());
    },
  };
};
