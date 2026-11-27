import { Raycaster, Vector2, Vector3 } from 'three';

export function createQuizMarker(container) {
  const ring = document.createElement('span');
  ring.className = 'quiz-marker';
  ring.setAttribute('aria-hidden', 'true');
  ring.hidden = true;
  container.append(ring);
  const ray = new Raycaster();
  const cursor = new Vector2();
  const projected = new Vector3();
  const center = new Vector3();
  const previousDirection = new Vector3();
  const observerDirection = new Vector3();
  let point = null;
  let sampled = false;

  function reset() {
    point = null;
    sampled = false;
    ring.hidden = true;
  }

  function projectedSurface(target, meshes, camera) {
    const box = target.geometry.boundingBox;
    box.getCenter(center).applyMatrix4(target.matrixWorld).project(camera);
    let halfWidth = 0;
    let halfHeight = 0;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          projected.set(x, y, z).applyMatrix4(target.matrixWorld).project(camera);
          halfWidth = Math.max(halfWidth, Math.abs(projected.x - center.x));
          halfHeight = Math.max(halfHeight, Math.abs(projected.y - center.y));
        }
      }
    }
    const visible = hit => hit.object.material.clippingPlanes.every(plane => plane.distanceToPoint(hit.point) >= -1e-5);
    const context = meshes.filter(mesh => mesh.visible && mesh !== target);
    // Try the middle before looking closer to the edge of the visible structure.
    for (const offset of [0, .27, .54, .77]) {
      const samples = offset === 0 ? 1 : 8;
      for (let index = 0; index < samples; index += 1) {
        const angle = index * Math.PI * 2 / samples;
        cursor.set(center.x + Math.cos(angle) * offset * halfWidth,
          center.y + Math.sin(angle) * offset * halfHeight);
        ray.setFromCamera(cursor, camera);
        ray.far = Infinity;
        const hit = ray.intersectObject(target, false).find(visible);
        if (!hit) continue;
        ray.far = hit.distance - 1e-5;
        if (!ray.intersectObjects(context, false).some(visible)) return target.worldToLocal(hit.point);
      }
    }
    return null;
  }

  return {
    reset,
    update(target, meshes, camera) {
      target.worldToLocal(observerDirection.setFromMatrixPosition(camera.matrixWorld));
      observerDirection.sub(target.geometry.boundingBox.getCenter(center)).normalize();
      if (!sampled || observerDirection.dot(previousDirection) < .991) {
        point = projectedSurface(target, meshes, camera);
        sampled = true;
        previousDirection.copy(observerDirection);
      }
      if (!point) {
        ring.hidden = true;
        return;
      }
      projected.copy(point).applyMatrix4(target.matrixWorld).project(camera);
      ring.hidden = Math.abs(projected.x) > .94 || Math.abs(projected.y) > .92 || Math.abs(projected.z) > 1;
      if (!ring.hidden) {
        const x = (1 + projected.x) * container.clientWidth / 2;
        const y = (1 - projected.y) * container.clientHeight / 2;
        ring.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }
    },
  };
}
