import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addContraction, createHeartCycle } from './heart-cycle.js';
import { createSectionSurface } from './section-surface.js';
import { openVenaCava, openVesselJunctions } from './vessel-geometry.js';
import { createQuizMarker } from './quiz-marker.js';

const modelUrl = `${import.meta.env.BASE_URL}heart.glb`;
const highlightColor = new THREE.Color('#45e7ce');
const highlightGlow = new THREE.Color('#27d1bc');
const subduedColor = new THREE.Color('#69525d');
const highlightEmission = 0.27;
const ventricularCavities = new Set(['right-ventricle', 'left-ventricle']);

export async function createHeartView(container, questions, onError, positionPanel) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, stencil: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, 1, 0.01, 5);
  const arCamera = new THREE.PerspectiveCamera();
  const anchor = new THREE.Group();
  anchor.matrixAutoUpdate = false;
  const placement = new THREE.Group();
  placement.position.set(0.08, 0.025, 0.31);
  anchor.add(placement);
  scene.add(anchor);
  const section = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.02);
  const lowerTrim = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.07);
  const worldSection = section.clone();
  const worldTrim = lowerTrim.clone();
  const clipping = [worldSection, worldTrim];
  const trimOnly = [worldTrim];
  const aorticSection = section.clone();
  const aorticClipping = [aorticSection, worldTrim];
  const pulmonarySection = section.clone();
  const pulmonaryClipping = [pulmonarySection, worldTrim];
  const inletSection = section.clone();
  const inletClipping = [inletSection, worldTrim];
  const controls = new OrbitControls(camera, renderer.domElement);
  const canvas = renderer.domElement;
  const quizMarker = createQuizMarker(container);
  const meshes = new Map();
  const movingMeshes = [];
  const targetPosition = new THREE.Vector3();
  const targetRotation = new THREE.Quaternion();
  const targetScale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const turn = new THREE.Euler(0, 0, 0, 'YXZ');
  const targetTurn = new THREE.Quaternion();
  const dragTurn = new THREE.Quaternion();
  const dragAxis = new THREE.Vector3();
  const pivot = new THREE.Vector3(0, 0, -0.014);
  let drag;
  let mode = 'whole';
  let question;
  let frame;
  let ar = null;
  let tracked = false;
  let animation;
  let hasAppearance = false;
  let demo = null;
  let flowSide = 0;
  let flowPhase = 'fill';
  let pulse = 0;
  let previousFrame;
  let lastPanelUpdate = -Infinity;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const bounds = new THREE.Box3();
  const corner = new THREE.Vector3();

  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  controls.enablePan = false;
  controls.enableRotate = false;
  controls.enableDamping = false;
  controls.minDistance = 0.19;
  controls.maxDistance = 0.9;

  scene.add(new THREE.HemisphereLight(0xfff9f2, 0x78667d, 2.0));
  const key = new THREE.DirectionalLight(0xffeddf, 2.25);
  key.position.set(-0.3, 0.48, 0.55);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xcbe5ff, 1.45);
  rim.position.set(0.45, 0.16, -0.42);
  scene.add(rim);

  function updateAnimation(now) {
    if (!animation) return;
    const { start, duration, fromDepth, toDepth, fromTrim, toTrim } = animation;
    const time = duration ? THREE.MathUtils.clamp((now - start) / duration, 0, 1) : 1;
    const eased = time * time * (3 - 2 * time);
    section.constant = THREE.MathUtils.lerp(fromDepth, toDepth, eased);
    lowerTrim.constant = THREE.MathUtils.lerp(fromTrim, toTrim, eased);
    for (const { mesh, fromColor, toColor, fromGlow, toGlow } of meshes.values()) {
      mesh.material.color.copy(fromColor).lerp(toColor, eased);
      mesh.material.emissiveIntensity = THREE.MathUtils.lerp(fromGlow, toGlow, eased);
    }
    if (time === 1) animation = null;
  }

  function updatePanelPosition(now) {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const bottom = Math.max(bounds.min.y, -.092);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let lower = -Infinity;

    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bottom, bounds.max.y]) {
        for (const depth of [bounds.min.z, bounds.max.z]) {
          // Keep the answer buttons steady when the heart turns within the marker's frame.
          corner.set(x, y, depth).applyMatrix4(placement.matrixWorld).project(arCamera);
          if (corner.z < -1 || corner.z > 1) continue;
          const screenX = (corner.x + 1) * width / 2;
          const screenY = (1 - corner.y) * height / 2;
          left = Math.min(left, screenX);
          right = Math.max(right, screenX);
          top = Math.min(top, screenY);
          lower = Math.max(lower, screenY);
        }
      }
    }
    if (Number.isFinite(left)) positionPanel({ left, right, top, bottom: lower }, now);
  }

  function updatePose(delta) {
    const translation = position.distanceTo(targetPosition) / targetScale.x;
    const angle = rotation.angleTo(targetRotation);
    const size = Math.abs(scale.x / targetScale.x - 1);
    const moving = translation > .0015 || angle > .004 || size > .002;
    if (moving) {
      const speed = Math.max(translation / .09, angle / .14, size / .15);
      const lag = THREE.MathUtils.lerp(110, 33, THREE.MathUtils.clamp(speed, 0, 1));
      const blend = 1 - Math.exp(-delta * 1000 / lag);
      position.lerp(targetPosition, blend);
      rotation.slerp(targetRotation, blend);
      scale.lerp(targetScale, blend);
      anchor.matrix.compose(position, rotation, scale);
      anchor.matrixWorldNeedsUpdate = true;
    }
    return moving;
  }

  function turnModel(delta) {
    const moving = model.quaternion.angleTo(targetTurn) > 0.001;
    if (!moving) return false;
    const blend = reducedMotion.matches ? 1 : 1 - Math.exp(-delta / (drag ? .034 : .095));
    model.quaternion.slerp(targetTurn, blend);
    model.position.copy(pivot).sub(corner.copy(pivot).applyQuaternion(model.quaternion));
    return true;
  }

  function updateCycle(delta) {
    cycle.update(demo, { delta, pulse, staticFlow: reducedMotion.matches });
  }

  function render() {
    if (frame != null) return;
    frame = requestAnimationFrame(now => {
      frame = null;
      const delta = previousFrame == null ? 1 / 60 : Math.min((now - previousFrame) / 1000, .12);
      previousFrame = now;
      const poseInMotion = Boolean(ar && tracked && updatePose(delta));
      const modelTurning = turnModel(delta);
      const active = demo === 'beat' ? pulse > 0
        : demo === 'flow' && flowPhase !== 'closed' && !reducedMotion.matches;
      const playing = active && (!ar || tracked) && !document.hidden;
      if (playing) updateCycle(delta);
      updateAnimation(now);
      model.updateWorldMatrix(true, false);
      worldSection.copy(section).applyMatrix4(model.matrixWorld);
      worldTrim.copy(lowerTrim).applyMatrix4(model.matrixWorld);
      aorticSection.copy(section);
      aorticSection.constant += .010;
      aorticSection.applyMatrix4(model.matrixWorld);
      // Recess the wall at the pulmonary outlet so it does not cover the moving cusps.
      pulmonarySection.copy(section);
      pulmonarySection.constant -= .007;
      pulmonarySection.applyMatrix4(model.matrixWorld);
      inletSection.copy(section);
      inletSection.constant = flowSide ? -.010 : .010;
      inletSection.applyMatrix4(model.matrixWorld);
      cutSurface.update(mode === 'section');
      for (const [name, surface] of cavitySurfaces) {
        surface.update(mode === 'section' && question?.target === name);
      }
      const activeCamera = ar ? arCamera : camera;
      renderer.render(scene, activeCamera);
      const target = meshes.get(question?.target);
      if (target?.focused && !modelTurning && !animation && (!ar || tracked)) {
        quizMarker.update(target.mesh, anatomyMeshes, activeCamera);
      } else {
        quizMarker.reset();
      }
      if (ar && tracked && now - lastPanelUpdate >= 28) {
        updatePanelPosition(now);
        lastPanelUpdate = now;
      }
      if (animation || playing || poseInMotion || modelTurning) render();
      else previousFrame = null;
    });
  }

  function frameCamera() {
    controls.target.set(0, 0.003, 0);
    const compact = camera.aspect < 1.45;
    const distance = (compact ? .377 : .352) / Math.min(1, camera.aspect);
    camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(0.035, 0.07, 1).normalize(), distance);
    controls.update();
  }

  function setTurn(yaw, pitch) {
    turn.set(Math.max(-1.38, Math.min(pitch, 1.38)), yaw, 0);
    targetTurn.setFromEuler(turn);
    render();
  }

  function setDefaultAngle() {
    drag = null;
    const framing = question?.framing;
    const usePreset = framing?.mode === mode;
    const flow = demo === 'flow' && mode === 'section';
    const outletView = flow && flowPhase !== 'fill';
    const flowYaw = flowSide ? -22 : outletView ? 22 : -34;
    setTurn(THREE.MathUtils.degToRad(usePreset ? framing.yaw : flow ? flowYaw : 0),
      THREE.MathUtils.degToRad(usePreset ? framing.pitch : outletView ? 28 : flow ? 4 : mode === 'section' ? 7 : 0));
  }

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary) {
      drag = null;
      return;
    }
    if (event.button !== 0 || (ar && !tracked)) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const sensitivity = 4.5 / Math.min(canvas.clientWidth, canvas.clientHeight);
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!dx && !dy) return;
    if (ar) {
      setTurn(turn.y + dx * sensitivity, turn.x + dy * sensitivity);
      return;
    }

    // Turn around the screen plane's axes from the current orientation.
    dragAxis.set(dy, dx, 0).normalize().applyQuaternion(camera.quaternion);
    dragTurn.setFromAxisAngle(dragAxis, Math.hypot(dx, dy) * sensitivity);
    targetTurn.premultiply(dragTurn).normalize();
    render();
  });
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(eventName, event => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    quizMarker.reset();
    renderer.setSize(width, height, false);
    if (ar) {
      // Match the projection to the centered video crop created by object-fit: cover.
      const scale = Math.max(width / ar.width, height / ar.height);
      placement.scale.setScalar(THREE.MathUtils.lerp(2.85, 3.8, Math.min(1, width / height)));
      arCamera.projectionMatrix.fromArray(ar.projection);
      const matrix = arCamera.projectionMatrix.elements;
      matrix[0] *= ar.width * scale / width;
      matrix[5] *= ar.height * scale / height;
      arCamera.projectionMatrixInverse.copy(arCamera.projectionMatrix).invert();
      render();
      return;
    }

    const aspect = width / height;
    if (camera.aspect !== aspect || camera.position.z === 0) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      frameCamera();
    }
    render();
  }

  function applyAppearance() {
    quizMarker.reset();
    const cut = mode === 'section';
    const flow = demo === 'flow' && cut;
    const outletView = flow && flowPhase !== 'fill';
    const beatSection = cut && demo === 'beat';
    const flowDepth = flowSide ? (outletView ? -.014 : -.004) : outletView ? .014 : .013;
    const now = performance.now();
    updateAnimation(now);
    animation = {
      start: now,
      duration: hasAppearance && !reducedMotion.matches ? 460 : 0,
      fromDepth: section.constant,
      toDepth: cut ? question?.framing.depth ?? (flow ? flowDepth : .016) : bounds.max.z + 0.001,
      fromTrim: lowerTrim.constant,
      toTrim: cut ? 0.07 : 0.092,
    };
    for (const [name, entry] of meshes) {
      const { material, userData } = entry.mesh;
      const selected = name === question?.target && (cut || question.framing.mode === 'whole');
      const valve = userData.group === 'valve';
      const contextValve = cut && valve && !selected && question;
      const leftValve = name === 'mitral-valve' || name === 'aortic-valve';
      const oppositeValve = valve && leftValve !== Boolean(flowSide);
      const outletValve = name === 'aortic-valve' || name === 'pulmonary-valve';
      const phaseValve = flow && valve && !oppositeValve &&
        (flowPhase === 'closed' || outletValve === outletView);
      const cava = name === 'superior-vena-cava' || name === 'inferior-vena-cava';
      entry.focused = selected;
      const fillingValve = phaseValve && flowPhase === 'fill';
      const uncutValve = selected && valve || phaseValve && flowPhase !== 'fill' ||
        beatSection && name === 'pulmonary-valve';
      const fullStructure = uncutValve || cava;
      const planes = fillingValve ? inletClipping : fullStructure ? trimOnly
        : beatSection && name === 'pulmonary-trunk' ? pulmonaryClipping
        : flow && flowSide && name === 'aorta' ? aorticClipping : clipping;
      if (material.clippingPlanes !== planes) {
        material.clippingPlanes = planes;
        material.needsUpdate = true;
      }
      entry.fromColor.copy(material.color);
      entry.toColor.copy(entry.baseColor);
      if (selected) entry.toColor.lerp(highlightColor, valve ? .98 : .91);
      else if (!phaseValve && (question || flow)) entry.toColor.lerp(subduedColor, .69).multiplyScalar(.65);
      entry.fromGlow = material.emissiveIntensity;
      entry.toGlow = selected ? highlightEmission : 0;
      const isSurfaceVessel = ['coronary-artery', 'cardiac-vein'].includes(userData.group);
      const muscle = userData.group === 'muscle';
      entry.mesh.visible = ventricularCavities.has(name) ? false
        : !(muscle || !cut && valve || cut && isSurfaceVessel || contextValve ||
          flow && valve && !phaseValve);
    }
    hasAppearance = true;
    render();
  }

  let model;
  try {
    ({ scene: model } = await new GLTFLoader().loadAsync(modelUrl));
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      openVenaCava(mesh);
      if (ventricularCavities.has(mesh.name)) {
        // Inset the illustrative cavity volume to keep it clear of the myocardial surface.
        mesh.geometry.computeBoundingBox();
        const center = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
        const inset = .94;
        mesh.geometry.scale(inset, inset, inset);
        mesh.geometry.translate(center.x * (1 - inset), center.y * (1 - inset), center.z * (1 - inset));
      }
      mesh.material = mesh.material.clone();
      mesh.material.clippingPlanes = clipping;
      mesh.material.emissive.copy(highlightGlow);
      mesh.material.emissiveIntensity = 0;
      if (addContraction(mesh)) movingMeshes.push(mesh);
      const sectionGeometry = mesh.name === 'right-atrium' ? mesh.geometry.clone() : mesh.geometry;
      openVesselJunctions(mesh);
      mesh.geometry.computeBoundingBox();
      const baseColor = mesh.material.color.clone();
      meshes.set(mesh.name, { mesh, sectionGeometry, baseColor, fromColor: baseColor.clone(), toColor: baseColor.clone() });
    });
    if (!questions.every(({ target }) => meshes.has(target))) {
      throw new Error('The heart model is missing required anatomy meshes.');
    }
  } catch (error) {
    controls.dispose();
    renderer.dispose();
    throw error;
  }

  bounds.setFromObject(model);
  const anatomyMeshes = Array.from(meshes.values(), ({ mesh }) => mesh);
  const walls = anatomyMeshes.filter(mesh => mesh.userData.group === 'myocardium' ||
    (mesh.userData.group === 'chamber' && !ventricularCavities.has(mesh.name)));
  const cutSurface = createSectionSurface(walls, section, worldSection, worldTrim, {
    geometryFor: wall => meshes.get(wall.name).sectionGeometry,
  });
  model.add(cutSurface.object);
  const cavitySurfaces = new Map();
  for (const name of ventricularCavities) {
    const cavity = meshes.get(name).mesh;
    const surface = createSectionSurface([cavity], section, worldSection, worldTrim, {
      color: highlightColor, order: -2, offset: .0003,
    });
    cavitySurfaces.set(name, surface);
    model.add(surface.object);
  }
  const cycle = createHeartCycle(model, movingMeshes);
  scene.add(model);
  container.append(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    onError();
  });
  renderer.domElement.addEventListener('webglcontextrestored', render);
  controls.addEventListener('change', render);
  document.addEventListener('visibilitychange', render);
  reducedMotion.addEventListener('change', () => {
    updateCycle();
    render();
  });
  new ResizeObserver(resize).observe(container);
  applyAppearance();
  resize();

  return {
    resetView() {
      if (!ar) frameCamera();
      setDefaultAngle();
    },
    enterAR(tracker) {
      ar = tracker;
      tracked = false;
      anchor.visible = false;
      placement.add(model);
      controls.enabled = false;
      setDefaultAngle();
      container.classList.add('camera-active');
      resize();
    },
    setPose(pose) {
      if (!ar) return;
      if (pose) {
        pose.decompose(targetPosition, targetRotation, targetScale);
        if (!tracked) {
          position.copy(targetPosition);
          rotation.copy(targetRotation);
          scale.copy(targetScale);
          anchor.matrix.copy(pose);
          anchor.matrixWorldNeedsUpdate = true;
          lastPanelUpdate = -Infinity;
        }
        anchor.visible = true;
      }
      tracked = Boolean(pose);
      if (!tracked) drag = null;
      render();
    },
    leaveAR(video) {
      ar = null;
      tracked = false;
      drag = null;
      scene.add(model);
      anchor.visible = false;
      controls.enabled = true;
      video.remove();
      container.classList.remove('camera-active');
      resize();
    },
    setQuestion(nextQuestion, nextMode) {
      question = nextQuestion;
      mode = nextMode;
      if (!ar) frameCamera();
      setDefaultAngle();
      applyAppearance();
    },
    setDemo(nextDemo) {
      const changed = demo !== nextDemo;
      if (changed) cycle.reset();
      demo = nextDemo;
      updateCycle();
      if (changed) {
        applyAppearance();
        setDefaultAngle();
      }
      render();
    },
    setPulse(value) {
      pulse = value;
      render();
    },
    setFlowPhase(phase) {
      flowPhase = phase;
      cycle.setPhase(phase);
      updateCycle();
      setDefaultAngle();
      applyAppearance();
    },
    setFlowSide(side) {
      flowSide = side;
      cycle.setSide(side);
      updateCycle();
      setDefaultAngle();
      applyAppearance();
    },
    setMode(nextMode) {
      if (mode === nextMode) return;
      mode = nextMode;
      setDefaultAngle();
      applyAppearance();
    },
  };
}
