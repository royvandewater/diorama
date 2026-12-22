import * as THREE from "three";

const moveSeconds = 1.2;
const marginAroundFocus = 1.35;
const closestShareOfHomeDistance = 0.25;
const partShareOfHomeDistance = 0.08;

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

  const cornersOf = ({ min, max }) =>
    [min.x, max.x].flatMap((x) =>
      [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new THREE.Vector3(x, y, z))),
    );

  const fittingDistance = (box, center, { right, up, back }, freeShare) => {
    const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const distances = cornersOf(box).map((corner) => {
      const offset = corner.sub(center);
      const across = Math.abs(offset.dot(right)) / (slope * camera.aspect);
      const upward = Math.abs(offset.dot(up)) / (slope * freeShare);
      return Math.max(across, upward) * marginAroundFocus + offset.dot(back);
    });
    return Math.max(...distances);
  };

  const axesFacing = (direction) => {
    const [right, up, back] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    new THREE.Matrix4()
      .lookAt(direction, new THREE.Vector3(), camera.up)
      .extractBasis(right, up, back);
    return { right, up, back };
  };

  controls.addEventListener("start", () => {
    move = undefined;
  });

  const homeDistance = () => home.position.distanceTo(home.target);

  return {
    rememberHome: () => {
      home = { position: camera.position.clone(), target: controls.target.clone() };
    },
    goHome: () => start(home.position, home.target),
    withRoomForParts: (box) =>
      box.isEmpty() ? box : box.clone().expandByScalar(homeDistance() * partShareOfHomeDistance),
    goTo: (box, { from, coveredShare }) => {
      const center = box.getCenter(new THREE.Vector3());
      const axes = axesFacing(
        from === undefined
          ? home.position.clone().sub(home.target)
          : new THREE.Vector3().fromArray(from),
      );
      const distance = THREE.MathUtils.clamp(
        fittingDistance(box, center, axes, 1 - coveredShare),
        homeDistance() * closestShareOfHomeDistance,
        homeDistance(),
      );
      const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const target = center.addScaledVector(axes.up, -halfHeight * coveredShare);
      start(target.clone().addScaledVector(axes.back, distance), target);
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
