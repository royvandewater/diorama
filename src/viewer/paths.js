import * as THREE from "three";
import { assert } from "./assert.js";
import { assertNumbers, assertParent } from "./kit-arguments.js";

const up = new THREE.Vector3(0, 1, 0);
const origin = new THREE.Vector3();
const smallestDistance = 1e-6;

const withoutRepeats = (points) =>
  points.filter(
    (point, index) => index === 0 || point.distanceTo(points[index - 1]) > smallestDistance,
  );

const createBentCurve = (points, corner) => {
  const curve = new THREE.CurvePath();
  let start = points[0];
  const lineTo = (end) => {
    if (start.distanceTo(end) > smallestDistance) curve.add(new THREE.LineCurve3(start, end));
    start = end;
  };
  points.slice(1, -1).forEach((point, index) => {
    const before = points[index];
    const after = points[index + 2];
    const radius = Math.min(corner, point.distanceTo(before) / 2, point.distanceTo(after) / 2);
    const towards = (end) => end.clone().sub(point).setLength(radius).add(point);
    if (radius <= smallestDistance) {
      lineTo(point);
      return;
    }
    lineTo(towards(before));
    const end = towards(after);
    curve.add(new THREE.QuadraticBezierCurve3(start, point, end));
    start = end;
  });
  lineTo(points[points.length - 1]);
  return curve;
};

const createStripGeometry = (curve, segments, width) => {
  const side = new THREE.Vector3();
  const positions = [];
  const indices = [];
  for (let index = 0; index <= segments; index++) {
    const point = curve.getPointAt(index / segments);
    const across = new THREE.Vector3().crossVectors(up, curve.getTangentAt(index / segments));
    if (across.length() > smallestDistance) side.copy(across.setLength(width / 2));
    positions.push(...point.clone().add(side).toArray(), ...point.clone().sub(side).toArray());
    if (index === segments) break;
    const first = index * 2;
    indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
};

export const createPaths = ({ toMaterial }) => {
  const streams = [];

  const path = (points, { corner = 0.4, curved = false } = {}) => {
    assert(Array.isArray(points), new TypeError("kit.path needs an array of points"));
    points.forEach((point) => assertNumbers("kit.path", "each point", point, 3));
    const corners = withoutRepeats(points.map((point) => new THREE.Vector3(...point)));
    assert(corners.length > 1, new TypeError("kit.path needs at least two different points"));
    const curve = curved ? new THREE.CatmullRomCurve3(corners) : createBentCurve(corners, corner);
    const length = curve.getLength();
    const turnMatrix = new THREE.Matrix4();

    const place = (object, fraction, { turn = false } = {}) => {
      const position = THREE.MathUtils.clamp(fraction, 0, 1);
      curve.getPointAt(position, object.position);
      if (!turn) return;
      turnMatrix.lookAt(curve.getTangentAt(position), origin, up);
      object.quaternion.setFromRotationMatrix(turnMatrix);
    };

    return {
      curve,
      length,
      place,
      draw: (parent, color, { width = 0.2, flat = false, arrow = false } = {}) => {
        assertParent("path.draw", parent);
        const material = toMaterial("path.draw", color);
        const segments = THREE.MathUtils.clamp(Math.ceil(length * 6), 24, 600);
        const line = new THREE.Mesh(
          flat
            ? createStripGeometry(curve, segments, width)
            : new THREE.TubeGeometry(curve, segments, width / 2, 8),
          material,
        );
        line.castShadow = !flat;
        line.receiveShadow = true;
        const drawing = new THREE.Group().add(line);
        if (arrow) {
          const head = new THREE.Mesh(new THREE.ConeGeometry(width, width * 2.2, 20), material);
          head.position.copy(curve.getPointAt(1));
          head.quaternion.setFromUnitVectors(up, curve.getTangentAt(1));
          head.castShadow = true;
          drawing.add(head);
        }
        parent.add(drawing);
        return drawing;
      },
      stream: (parent, object, { count = 3, seconds = 4, turn = false } = {}) => {
        assertParent("path.stream", parent);
        assert(object?.isObject3D, new TypeError("path.stream needs a THREE.Object3D to copy"));
        object.removeFromParent();
        const group = new THREE.Group();
        for (let index = 0; index < count; index++) group.add(object.clone());
        parent.add(group);
        let trips = 0;
        const advance = (deltaSeconds) => {
          if (!group.visible) return;
          trips += deltaSeconds / seconds;
          group.children.forEach((item, index) =>
            place(item, (trips + index / count) % 1, { turn }),
          );
        };
        advance(0);
        streams.push(advance);
        return group;
      },
    };
  };

  return {
    path,
    update: (deltaSeconds) => streams.forEach((advance) => advance(deltaSeconds)),
  };
};
