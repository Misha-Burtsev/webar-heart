import { LatheGeometry, Vector2, Vector3 } from 'three';

const profiles = {
  'superior-vena-cava': [[.046, .0113], [.056, .0111], [.072, .0102], [.081, .0100]],
  'inferior-vena-cava': [[-.091, .0106], [-.071, .0110], [-.054, .0113], [-.039, .0114]],
};

export function openVenaCava(mesh) {
  const profile = profiles[mesh.name];
  if (!profile) return;
  const exterior = profile.map(([height, radius]) => new Vector2(radius, height));
  const lumen = [...exterior].reverse().map(({ x, y }) => new Vector2(x - .0012, y));
  mesh.geometry.dispose();
  mesh.geometry = new LatheGeometry([...exterior, ...lumen, exterior[0]], 48);
  mesh.geometry.translate(-.0345, 0, mesh.name === 'superior-vena-cava' ? -.0057 : -.0065);
}

const junctions = {
  'right-atrium': [
    { center: [-.0345, .050, -.006], axis: [0, 1, 0], depth: [-.0015, .002], radius: .0129 },
    { center: [-.0345, -.045, -.006], axis: [0, -1, 0], depth: [-.0015, .002], radius: .0129 },
  ],
  'pulmonary-trunk': [
    { center: [.006, .028, .022], axis: [-.15, -.96, .22], depth: [-.0085, .001], radius: .0163 },
  ],
};

export function openVesselJunctions(mesh) {
  const specifications = junctions[mesh.name];
  if (!specifications) return;

  const openings = specifications.map(({ center, axis, ...rest }) => ({
    ...rest, center: new Vector3(...center), axis: new Vector3(...axis).normalize(),
  }));
  const { geometry } = mesh;
  const position = geometry.getAttribute('position');
  const faces = geometry.getIndex();
  const index = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const center = new Vector3();
  const offset = new Vector3();
  const normal = new Vector3();
  for (let face = 0; face < faces.count; face += 3) {
    const i = faces.getX(face);
    const j = faces.getX(face + 1);
    const k = faces.getX(face + 2);
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, j);
    c.fromBufferAttribute(position, k);
    center.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    normal.subVectors(b, a).cross(c.sub(a)).normalize();

    // Remove flat export caps at the roots while retaining the surrounding vessel wall.
    const plug = openings.some(opening => {
      offset.copy(center).sub(opening.center);
      const axial = offset.dot(opening.axis);
      return axial >= opening.depth[0] && axial <= opening.depth[1] &&
        normal.dot(opening.axis) > .8 && offset.addScaledVector(opening.axis, -axial).length() < opening.radius;
    });
    if (!plug) index.push(i, j, k);
  }
  geometry.setIndex(index);
}
