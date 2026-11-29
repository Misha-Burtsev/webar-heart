import * as THREE from 'three';

// Reference points follow the atlas in model coordinates.
const flowPaths = {
  fill: [
    [[-.036, .014, .001], [-.023, -.010, .006], [-.019, -.0166, .0088], [-.0145, -.024, .0115], [.001, -.037, .020]],
    [[.005, .017, -.024], [.010, -.003, -.014], [.013, -.012, -.012], [.016, -.021, -.010], [.028, -.036, -.004]],
  ],
  eject: [
    [[-.002, -.033, .023], [-.007, -.013, .024], [.001, .008, .023], [.007, .025, .022], [.007, .041, .022], [.008, .053, .012]],
    [[.029, -.035, -.007], [.020, -.015, -.009], [.009, .003, -.004], [.002, .016, -.001], [-.010, .043, .004], [-.011, .063, .000], [-.008, .070, -.013]],
  ],
};

const valveFrames = {
  'tricuspid-valve': { center: [-.019, -.015, .013], axis: [.5, -.8, .3], radius: .017, inlet: true },
  'mitral-valve': { center: [.013, -.012, -.012], axis: [.3, -.9, .2], radius: .014, inlet: true },
  'aortic-valve': { center: [0, .018, -.003], axis: [-.33, .91, .25], radius: .0136, cusps: [459, 619, 1081] },
  'pulmonary-valve': { center: [.006, .028, .022], axis: [.15, .96, -.22], radius: .016, cusps: [638, 1138, 1827] },
};

const streamPeriod = 3;
const phasePoses = { fill: .24, eject: .73, closed: .96 };
const { smoothstep } = THREE.MathUtils;
const atrialDelaySeconds = .025;

function ventricularContraction(x, y, z) {
  const apex = 1 - smoothstep(y, -.057, .021);
  const cavity = smoothstep(x + z * .48, -.049, -.014) * smoothstep(z, -.053, -.018);
  const weight = apex * cavity * cavaAttachment(x, y, z);
  return [
    (.012 - x) * weight * .090,
    (.022 - y) * weight * .070,
    (-.006 - z) * weight * .090,
  ];
}

const atria = [
  { center: [-.034, .003, .008], size: [.026, .048, .033], strength: .19 },
  { center: [.006, .016, -.020], size: [.045, .027, .032], strength: .23 },
];

function atrialContraction(x, y, z, { center, size, strength }) {
  const dx = center[0] - x;
  const dy = center[1] - y;
  const dz = center[2] - z;
  const distance = Math.hypot(dx / size[0], dy / size[1], dz / size[2]);
  const weight = (1 - smoothstep(distance, .4, 1.18)) * strength * cavaAttachment(x, y, z);
  return [dx * weight, dy * weight, dz * weight];
}

function cavaAttachment(x, y, z) {
  const across = smoothstep(Math.hypot(x + .0345, z + .0065), .012, .023);
  const between = smoothstep(y, -.040, -.020) * (1 - smoothstep(y, .029, .046));
  return Math.max(across, between);
}

function wave(time, riseStart, riseEnd, fallStart, fallEnd) {
  return smoothstep(time, riseStart, riseEnd) * (1 - smoothstep(time, fallStart, fallEnd));
}

export function sampleCycle(time, heartRate) {
  // The right atrium starts the final part of filling; the left follows about 25 ms later.
  const delay = atrialDelaySeconds * heartRate / 60;
  return {
    rightAtrium: wave(time, .255, .31, .345, .401),
    leftAtrium: wave(time - delay, .255, .31, .345, .401),
    ventricle: wave(time, .52, .73, .79, .995),
    inlet: wave(time, 0, .055, .485, .52),
    outlet: wave(time, .585, .642, .84, .915),
  };
}

function createStream(points, side, phase) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      progress: { value: 0 },
      strength: { value: 0 },
      tension: { value: 0 },
      color: { value: new THREE.Color(side === 0 ? '#f13979' : '#ff6954') },
    },
    vertexShader: `
      varying vec2 streamUV;
      varying vec3 streamNormal;
      varying vec3 eyeDirection;
      attribute vec3 movement;
      uniform float tension;
      void main() {
        streamUV = uv;
        streamNormal = normalize(normalMatrix * normal);
        vec4 viewPosition = modelViewMatrix * vec4(position + movement * tension, 1.0);
        eyeDirection = -viewPosition.xyz;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      varying vec2 streamUV;
      varying vec3 streamNormal;
      varying vec3 eyeDirection;
      uniform float progress;
      uniform float strength;
      uniform vec3 color;
      void main() {
        float along = streamUV.x;
        float bands = fract(along * 3.0 - progress * 3.0 + sin(streamUV.y * 12.566 + along * 9.0) * 0.05);
        float pulse = smoothstep(0.10, 0.32, bands) * (1.0 - smoothstep(0.52, 0.86, bands));
        float ends = smoothstep(0.0, 0.065, along) * (1.0 - smoothstep(0.93, 1.0, along));
        float facing = max(0.0, dot(normalize(streamNormal), normalize(eyeDirection)));
        float shine = pow(max(0.0, dot(normalize(streamNormal), normalize(vec3(-0.6, 0.6, 1.0)))), 7.0);
        vec3 liquid = color * (0.56 + 0.47 * pulse + 0.25 * facing) + vec3(0.49, 0.20, 0.19) * shine * pulse;
        gl_FragColor = vec4(liquid, ends * strength * (0.40 + 0.60 * pulse) * smoothstep(0.01, 0.56, facing));
        #include <colorspace_fragment>
      }
    `,
  });
  const segments = 64;
  const radialSegments = 10;
  const filling = phase === 'fill';
  const radius = filling ? .0019 : .003;
  const geometry = new THREE.TubeGeometry(curve, segments, radius, radialSegments, false);
  const position = geometry.getAttribute('position');
  if (filling) {
    // Keep the stream inside the opening between the atrioventricular leaflets.
    const neck = side === 0 ? .0012 : .00075;
    const center = new THREE.Vector3();
    const vertex = new THREE.Vector3();
    for (let ring = 0; ring <= segments; ring += 1) {
      const along = ring / segments;
      const clearance = wave(along, .27, .34, .53, .63);
      const scale = THREE.MathUtils.lerp(1, neck / radius, clearance);
      curve.getPointAt(along, center);
      for (let spoke = 0; spoke <= radialSegments; spoke += 1) {
        const index = ring * (radialSegments + 1) + spoke;
        vertex.fromBufferAttribute(position, index).lerp(center, 1 - scale);
        position.setXYZ(index, vertex.x, vertex.y, vertex.z);
      }
    }
  }
  const movement = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    movement.set(ventricularContraction(position.getX(i), position.getY(i), position.getZ(i)), i * 3);
  }
  geometry.setAttribute('movement', new THREE.BufferAttribute(movement, 3));
  return new THREE.Mesh(geometry, material);
}

function cuspDirections(position, ends, center, axis) {
  // The three leaflets are consecutive vertex ranges in heart.glb.
  let first = 0;
  const vertex = new THREE.Vector3();
  return ends.map(end => {
    const direction = new THREE.Vector3();
    for (let index = first; index < end; index += 1) {
      direction.add(vertex.fromBufferAttribute(position, index).sub(center));
    }
    first = end;
    return direction.addScaledVector(axis, -direction.dot(axis)).normalize();
  });
}

export function addContraction(mesh) {
  if (mesh.userData.group === 'artery' || mesh.userData.group === 'vein') return false;

  const { geometry } = mesh;
  const position = geometry.getAttribute('position');
  const valve = valveFrames[mesh.name];
  const fields = Array.from({ length: valve ? 4 : 3 }, () => new Float32Array(position.count * 3));
  const center = valve && new THREE.Vector3(...valve.center);
  const axis = valve && new THREE.Vector3(...valve.axis).normalize();
  const radial = new THREE.Vector3();
  const directions = valve?.cusps && cuspDirections(position, valve.cusps, center, axis);
  let cusp = 0;

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const offset = index * 3;
    // Outlet annuli remain seated on the stationary arterial roots.
    if (!directions) {
      fields[0].set(ventricularContraction(x, y, z), offset);
      fields[1].set(atrialContraction(x, y, z, atria[0]), offset);
      fields[2].set(atrialContraction(x, y, z, atria[1]), offset);
    }
    if (!valve) continue;

    radial.set(x, y, z).sub(center);
    const axial = radial.dot(axis);
    radial.addScaledVector(axis, -axial);
    const radius = radial.length();
    const flex = 1 - smoothstep(radius, valve.radius * .45, valve.radius);
    if (valve.inlet) {
      // Keep the more distant chordal attachments fixed relative to the myocardium.
      const leaflet = flex * (1 - smoothstep(Math.abs(axial), .003, .021));
      radial.multiplyScalar(leaflet * .62).addScaledVector(axis, leaflet * .004);
    } else {
      // The free edges retreat toward the arterial wall while the outer hinge stays put.
      if (index >= valve.cusps[cusp]) cusp += 1;
      const direction = directions[cusp];
      const along = radial.dot(direction);
      const acrossSquared = Math.max(0, radial.lengthSq() - along * along);
      const wall = Math.sqrt(Math.max(0, valve.radius ** 2 - acrossSquared));
      const relative = wall ? THREE.MathUtils.clamp(along / wall, -1, 1) : 0;
      const bend = .78;
      // A monotone remap opens the middle without folding the leaflet or shifting its rim.
      const retreat = wall * bend * (1 - relative * relative) / (1 + bend * relative);
      radial.copy(direction).multiplyScalar(retreat).addScaledVector(axis, flex * .0055);
    }
    fields[3].set(radial.toArray(), offset);
  }

  geometry.morphAttributes.position = fields.map(field => new THREE.BufferAttribute(field, 3));
  geometry.morphTargetsRelative = true;
  mesh.updateMorphTargets();
  return true;
}

export function createHeartCycle(model, movingMeshes) {
  const routes = new Map();
  let beatTime = 0;
  let streamTime = 0;
  let phase = 'fill';
  let side = 0;

  for (const [name, paths] of Object.entries(flowPaths)) {
    const group = new THREE.Group();
    group.visible = false;
    const streams = paths.map((points, side) => createStream(points, side, name));
    group.add(...streams);
    routes.set(name, { group, streams });
    model.add(group);
  }

  return {
    reset() {
      beatTime = 0;
      streamTime = 0;
    },
    setPhase(nextPhase) {
      phase = nextPhase;
      streamTime = 0;
    },
    setSide(nextSide) {
      side = nextSide;
    },
    update(demo, { delta = 0, pulse, staticFlow }) {
      const flow = demo === 'flow';
      if (flow) streamTime = (streamTime + delta / streamPeriod) % 1;
      else if (demo === 'beat') beatTime = (beatTime + delta * pulse / 60) % 1;
      const time = flow ? phasePoses[phase] : beatTime;
      const pose = sampleCycle(time, flow ? 72 : pulse);
      for (const mesh of movingMeshes) {
        const weights = mesh.morphTargetInfluences;
        weights[0] = demo ? pose.ventricle : 0;
        weights[1] = demo ? pose.rightAtrium : 0;
        weights[2] = demo ? pose.leftAtrium : 0;
        const valve = valveFrames[mesh.name];
        if (valve) weights[3] = demo ? (valve.inlet ? pose.inlet : pose.outlet) : 0;
      }
      for (const [name, { group, streams }] of routes) {
        group.visible = flow && name === phase;
        if (!group.visible) continue;
        const travel = staticFlow ? .76 : streamTime;
        streams.forEach((stream, index) => { stream.visible = index === side; });
        const { uniforms } = streams[side].material;
        uniforms.progress.value = travel;
        uniforms.tension.value = pose.ventricle;
        uniforms.strength.value = phase === 'fill' ? pose.inlet : pose.outlet;
      }
    },
  };
}
