import * as THREE from 'three';

export function createSectionSurface(walls, section, worldSection, worldTrim, {
  color = '#bc7772', order = -4, offset = 0, geometryFor = wall => wall.geometry,
} = {}) {
  const passes = new THREE.Group();
  const front = new THREE.Vector3(0, 0, 1);
  const outward = new THREE.Vector3();
  const faces = [
    [THREE.BackSide, THREE.IncrementWrapStencilOp],
    [THREE.FrontSide, THREE.DecrementWrapStencilOp],
  ];

  const geometries = walls.map(geometryFor);

  // Count clipped faces in the stencil buffer using the animated wall geometry.
  for (const [side, operation] of faces) {
    const material = new THREE.MeshBasicMaterial({
      side,
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
      clippingPlanes: [worldSection],
      stencilWrite: true,
      stencilZPass: operation,
    });
    for (const [index, wall] of walls.entries()) {
      const mask = new THREE.Mesh(geometries[index], material);
      mask.morphTargetInfluences = wall.morphTargetInfluences;
      mask.renderOrder = order;
      passes.add(mask);
    }
  }

  const cap = new THREE.Mesh(new THREE.PlaneGeometry(.28, .28), new THREE.MeshStandardMaterial({
    color,
    roughness: .95,
    clippingPlanes: [worldTrim],
    stencilWrite: true,
    stencilFunc: THREE.NotEqualStencilFunc,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  }));
  cap.renderOrder = order + 1;
  cap.onAfterRender = renderer => renderer.clearStencil();
  passes.add(cap);
  passes.visible = false;

  return {
    object: passes,
    update(visible) {
      passes.visible = visible;
      if (!visible) return;
      outward.copy(section.normal).negate();
      section.coplanarPoint(cap.position).addScaledVector(outward, offset);
      cap.quaternion.setFromUnitVectors(front, outward);
    },
  };
}
