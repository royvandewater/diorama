import * as THREE from "three";

const moveSeconds = 1.2;
const marginAroundFocus = 1.7;
const closestShareOfHomeDistance = 0.25;

const boxAround = (object) => {
  const box = new THREE.Box3().setFromObject(object);
  return box.isEmpty() ? box.expandByPoint(object.getWorldPosition(new THREE.Vector3())) : box;
};

export const boxAroundAll = (objects) =>
  objects.map(boxAround).reduce((box, other) => box.union(other), new THREE.Box3());

export const createCameraMoves = ({ camera, controls }) => {
  let home;
  let move;

  const start = (position, target) => {
    move = {
      seconds: 0,
      fromPosition: camera.position.clone(),
      fromTarget: controls.target.clone(),
      position,
      target,
    };
  };

  const fittingDistance = (radius) => {
    const vertical = THREE.MathUtils.degToRad(camera.fov) / 2;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return (radius * marginAroundFocus) / Math.sin(Math.min(vertical, horizontal));
  };

  controls.addEventListener("start", () => {
    move = undefined;
  });

  return {
    rememberHome: () => {
      home = { position: camera.position.clone(), target: controls.target.clone() };
    },
    goHome: () => start(home.position, home.target),
    goTo: (box, from) => {
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const homeDistance = home.position.distanceTo(home.target);
      const distance = THREE.MathUtils.clamp(
        fittingDistance(sphere.radius),
        homeDistance * closestShareOfHomeDistance,
        homeDistance,
      );
      const direction =
        from === undefined
          ? home.position.clone().sub(home.target)
          : new THREE.Vector3().fromArray(from);
      start(direction.setLength(distance).add(sphere.center), sphere.center);
    },
    update: (deltaSeconds) => {
      if (move === undefined) return;
      move.seconds += deltaSeconds;
      const progress = THREE.MathUtils.smootherstep(move.seconds, 0, moveSeconds);
      camera.position.lerpVectors(move.fromPosition, move.position, progress);
      controls.target.lerpVectors(move.fromTarget, move.target, progress);
      if (progress === 1) move = undefined;
    },
  };
};
