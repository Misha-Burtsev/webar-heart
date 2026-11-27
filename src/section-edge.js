import * as THREE from 'three';

export function createSectionEdge(meshes, depth, trim) {
  const points = [];
  const intersection = new THREE.Vector3();
  const corners = Array.from({ length: 3 }, () => new THREE.Vector3());
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position');
    const faces = mesh.geometry.getIndex();
    const count = faces?.count ?? position.count;
    for (let triangle = 0; triangle < count; triangle += 3) {
      for (let index = 0; index < 3; index += 1) {
        corners[index].fromBufferAttribute(position, faces ? faces.getX(triangle + index) : triangle + index);
      }
      for (let index = 0; index < 3; index += 1) {
        const a = corners[index];
        const b = corners[(index + 1) % 3];
        if ((a.z >= depth) === (b.z >= depth)) continue;
        intersection.lerpVectors(a, b, (depth - a.z) / (b.z - a.z));
        points.push(intersection.x, intersection.y, depth + 0.00013);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const material = new THREE.LineBasicMaterial({
    color: '#e8b3a7', opacity: 0.55, transparent: true, clippingPlanes: [trim], depthWrite: false,
  });
  return new THREE.LineSegments(geometry, material);
}
