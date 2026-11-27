import * as THREE from 'three';

// Reference points follow the atlas in model coordinates.
const flowPaths = {
  fill: [
    [[-.038, .017, .004], [-.030, -.002, .008], [-.019, -.015, .013], [-.010, -.030, .021], [.002, -.037, .022]],
    [[.004, .018, -.025], [.012, .004, -.019], [.013, -.012, -.012], [.019, -.028, -.012], [.029, -.039, -.005]],
  ],
  eject: [
    [[-.002, -.033, .023], [-.007, -.013, .024], [.001, .008, .023], [.007, .025, .022], [.007, .041, .022], [.008, .053, .012]],
    [[.029, -.035, -.007], [.020, -.015, -.009], [.009, .003, -.004], [.002, .016, -.001], [-.010, .043, .004], [-.011, .063, .000], [-.008, .070, -.013]],
  ],
};

const valveFrames = {
  'tricuspid-valve': { center: [-.019, -.015, .013], axis: [.5, -.8, .3], radius: .017, inlet: true },
  'mitral-valve': { center: [.013, -.012, -.012], axis: [.3, -.9, .2], radius: .014, inlet: true },
  'aortic-valve': { center: [.002, .016, -.001], axis: [-.25, .95, .18], radius: .011, inlet: false },
  'pulmonary-valve': { center: [.007, .025, .022], axis: [.08, .99, -.12], radius: .01, inlet: false },
};

const flowPeriod = 7;
const fillEnd = .52;
const ejectionStart = .59;
const ejectionEnd = .93;

function contraction(x, y, z) {
  const weight = 1 - THREE.MathUtils.smoothstep(y, -.052, .039);
  return [
    (.013 - x) * weight * .085,
    (.024 - y) * weight * .069,
    (-.003 - z) * weight * .062,
  ];
}

function createStream(points, side) {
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
        float head = smoothstep(along - 0.09, along + 0.03, progress * 1.14 + 0.18);
        float ends = smoothstep(0.0, 0.065, along) * (1.0 - smoothstep(0.93, 1.0, along));
        float facing = max(0.0, dot(normalize(streamNormal), normalize(eyeDirection)));
        float shine = pow(max(0.0, dot(normalize(streamNormal), normalize(vec3(-0.6, 0.6, 1.0)))), 7.0);
        vec3 liquid = color * (0.56 + 0.47 * pulse + 0.25 * facing) + vec3(0.49, 0.20, 0.19) * shine * pulse;
        gl_FragColor = vec4(liquid, ends * head * strength * (0.46 + 0.54 * pulse) * smoothstep(0.01, 0.56, facing));
        #include <colorspace_fragment>
      }
    `,
  });
  const geometry = new THREE.TubeGeometry(curve, 64, .0039, 10, false);
  const position = geometry.getAttribute('position');
  const movement = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    movement.set(contraction(position.getX(i), position.getY(i), position.getZ(i)), i * 3);
  }
  geometry.setAttribute('movement', new THREE.BufferAttribute(movement, 3));
  return new THREE.Mesh(geometry, material);
}

export function addContraction(mesh) {
  const { geometry } = mesh;
  const position = geometry.getAttribute('position');
  const displacement = new Float32Array(position.count * 3);
  const valve = valveFrames[mesh.name];
  const opening = valve && new Float32Array(position.count * 3);
  const center = valve && new THREE.Vector3(...valve.center);
  const axis = valve && new THREE.Vector3(...valve.axis).normalize();
  const radial = new THREE.Vector3();
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    displacement.set(contraction(x, y, z), index * 3);
    if (!valve) continue;
    radial.set(x, y, z).sub(center);
    const axial = radial.dot(axis);
    radial.addScaledVector(axis, -axial);
    const radius = radial.length();
    const flex = (1 - THREE.MathUtils.smoothstep(radius, valve.radius * .38, valve.radius)) *
      (1 - THREE.MathUtils.smoothstep(Math.abs(axial), .003, valve.inlet ? .021 : .010));
    radial.multiplyScalar(flex * .62)
      .addScaledVector(axis, flex * (valve.inlet ? .004 : .006));
    opening.set(radial.toArray(), index * 3);
  }
  geometry.morphAttributes.position = [new THREE.BufferAttribute(displacement, 3)];
  if (opening) geometry.morphAttributes.position.push(new THREE.BufferAttribute(opening, 3));
  geometry.morphTargetsRelative = true;
  mesh.updateMorphTargets();
}

export function createHeartCycle(model, movingMeshes, onPhase) {
  const routes = new Map();
  let elapsed = 0;
  let phase;
  let side = 0;

  for (const [name, paths] of Object.entries(flowPaths)) {
    const group = new THREE.Group();
    group.visible = false;
    const streams = paths.map(createStream);
    group.add(...streams);
    routes.set(name, { group, streams });
    model.add(group);
  }

  return {
    reset() {
      elapsed = .55;
      phase = undefined;
    },
    setSide(nextSide) {
      side = nextSide;
    },
    update(demo, delta) {
      elapsed += delta;
      const flow = demo === 'flow';
      const time = flow ? (elapsed % flowPeriod) / flowPeriod : (elapsed % (60 / 72)) / (60 / 72);
      const nextPhase = flow && (time < fillEnd ? 'fill'
        : time < ejectionStart || time >= ejectionEnd ? 'closed' : 'eject');
      if (nextPhase !== phase) {
        phase = nextPhase;
        if (phase) onPhase(phase);
      }
      const tension = demo ? THREE.MathUtils.smoothstep(time, fillEnd, .73) *
        (1 - THREE.MathUtils.smoothstep(time, .82, 1)) : 0;
      const inlet = (1 - THREE.MathUtils.smoothstep(time, .45, fillEnd)) * THREE.MathUtils.smoothstep(time, 0, .06);
      const outlet = THREE.MathUtils.smoothstep(time, ejectionStart, .65) *
        (1 - THREE.MathUtils.smoothstep(time, .86, ejectionEnd));
      for (const mesh of movingMeshes) {
        mesh.morphTargetInfluences[0] = tension;
        const valve = valveFrames[mesh.name];
        if (valve) mesh.morphTargetInfluences[1] = demo ? (valve.inlet ? inlet : outlet) : 0;
      }
      for (const [name, { group, streams }] of routes) {
        group.visible = name === phase;
        if (!group.visible) continue;
        const travel = phase === 'fill' ? time / fillEnd : (time - ejectionStart) / (ejectionEnd - ejectionStart);
        streams.forEach((stream, index) => { stream.visible = index === side; });
        const { uniforms } = streams[side].material;
        uniforms.progress.value = travel;
        uniforms.tension.value = tension;
        uniforms.strength.value = THREE.MathUtils.smoothstep(travel, 0, .08) *
          (1 - THREE.MathUtils.smoothstep(travel, .88, 1)) * (phase === 'fill' ? inlet : outlet);
      }
    },
  };
}
