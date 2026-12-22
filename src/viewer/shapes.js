import * as THREE from "three";
import { assert } from "./assert.js";
import { assertNumbers, assertParent } from "./kit-arguments.js";

const createCache = (create) => {
  const values = new Map();
  return (...settings) => {
    const key = settings.join();
    if (!values.has(key)) values.set(key, create(...settings));
    return values.get(key);
  };
};

const roundedBoxGeometry = (width, height, depth, round) => {
  const radius = Math.min(round, width / 2, depth / 2);
  const x = width / 2 - radius;
  const y = depth / 2 - radius;
  const outline = new THREE.Shape()
    .absarc(x, y, radius, 0, Math.PI / 2)
    .absarc(-x, y, radius, Math.PI / 2, Math.PI)
    .absarc(-x, -y, radius, Math.PI, Math.PI * 1.5)
    .absarc(x, -y, radius, Math.PI * 1.5, Math.PI * 2);
  return new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .translate(0, -height / 2, 0);
};

export const createShapes = (scene) => {
  const boxGeometry = createCache((width, height, depth, round) =>
    round > 0
      ? roundedBoxGeometry(width, height, depth, round)
      : new THREE.BoxGeometry(width, height, depth),
  );
  const cylinderGeometry = createCache(
    (top, bottom, height, sides) => new THREE.CylinderGeometry(top, bottom, height, sides),
  );
  const sphereGeometry = createCache((radius) => new THREE.SphereGeometry(radius, 24, 16));

  const material = (color, { glow = 0, ...settings } = {}) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.75,
      emissive: glow > 0 ? color : 0x000000,
      emissiveIntensity: glow > 0 ? glow : 1,
      ...settings,
    });
  const sharedMaterial = createCache((hex) => material(hex));

  const toMaterial = (name, value) => {
    assert(value != null, new TypeError(`${name} needs a color or a material`));
    return value.isMaterial ? value : sharedMaterial(new THREE.Color(value).getHex());
  };

  const addMesh = (name, parent, geometry, value, position = [0, 0, 0]) => {
    assertNumbers(name, "its position", position, 3);
    const mesh = new THREE.Mesh(geometry, toMaterial(name, value));
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  return {
    toMaterial,
    shapes: {
      material,
      paint: (target, color, glow = target.emissiveIntensity) => {
        target.color.set(color);
        target.emissive.set(color);
        target.emissiveIntensity = glow;
      },
      group: (parent, position = [0, 0, 0]) => {
        assertParent("kit.group", parent);
        assertNumbers("kit.group", "its position", position, 3);
        const group = new THREE.Group();
        group.position.set(...position);
        parent.add(group);
        return group;
      },
      mesh: (parent, geometry, color, position) => {
        assertParent("kit.mesh", parent);
        assert(geometry?.isBufferGeometry, new TypeError("kit.mesh needs a THREE geometry"));
        return addMesh("kit.mesh", parent, geometry, color, position);
      },
      box: (parent, size, color, position, { round = 0 } = {}) => {
        assertParent("kit.box", parent);
        assertNumbers("kit.box", "its size", size, 3);
        return addMesh("kit.box", parent, boxGeometry(...size, round), color, position);
      },
      cylinder: (parent, size, color, position, { sides = 32 } = {}) => {
        assertParent("kit.cylinder", parent);
        assertNumbers("kit.cylinder", "its size", size, 3);
        return addMesh("kit.cylinder", parent, cylinderGeometry(...size, sides), color, position);
      },
      sphere: (parent, radius, color, position) => {
        assertParent("kit.sphere", parent);
        assert(Number.isFinite(radius), new TypeError("kit.sphere needs its radius as a number"));
        return addMesh("kit.sphere", parent, sphereGeometry(radius), color, position);
      },
      lights: ({
        reach,
        from = [-1, 2, 1.3],
        sun: sunColor = "#fff4e0",
        sunIntensity = 2.3,
        sky: skyColor = "#ffffff",
        ground = "#444c58",
        skyIntensity = 1.6,
      }) => {
        assert(Number.isFinite(reach), new TypeError("kit.lights needs reach as a number"));
        assertNumbers("kit.lights", "from", from, 3);
        const sky = new THREE.HemisphereLight(skyColor, ground, skyIntensity);
        const sun = new THREE.DirectionalLight(sunColor, sunIntensity);
        sun.position.set(...from).setLength(reach * 2);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.0005;
        sun.shadow.normalBias = 0.04;
        Object.assign(sun.shadow.camera, {
          left: -reach,
          right: reach,
          top: reach,
          bottom: -reach,
          near: reach / 2,
          far: reach * 3.5,
        });
        scene.add(sky, sun);
        return { sun, sky };
      },
    },
  };
};
