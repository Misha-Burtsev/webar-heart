import './style.css';
import { createHeartView } from './heart-view.js';
import { placeQuestionPanel } from './ar-panel.js';
import { watchCameraHints } from './camera-hints.js';
import { names, questions } from './questions.js';

const workspace = document.querySelector('#workspace');
const panel = workspace.querySelector('.question');
const stage = document.querySelector('#model');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const status = document.querySelector('#model-status');
const progress = document.querySelector('#progress');
const title = document.querySelector('#question-title');
const answers = document.querySelector('#answers');
const feedback = document.querySelector('#feedback');
const next = document.querySelector('#next');
const sectionButton = document.querySelector('#section-view');
const wholeButton = document.querySelector('#whole-view');
const resetButton = document.querySelector('#reset-view');
const legend = document.querySelector('#highlight-legend');
const threeDButton = document.querySelector('#mode-3d');
const cameraButton = document.querySelector('#mode-ar');
const cameraHint = document.querySelector('#camera-hint');
const displayHint = document.querySelector('#display-hint');
const demoControls = document.querySelector('#demo-controls');
const demoDescription = document.querySelector('#demo-description');
const flowButton = document.querySelector('#flow-mode');
const flowSides = document.querySelector('#flow-sides');
const flowSideButtons = [...flowSides.querySelectorAll('button')];
const pauseButton = document.querySelector('#pause-demo');
const startQuiz = document.querySelector('#start-quiz');
const returnDemo = document.querySelector('#return-demo');
const rotationHint = document.querySelector('#rotation-hint');

let view;
let index = 0;
let score = 0;
let answered = false;
let finished = false;
let demo = 'beat';
let paused = reducedMotion.matches;
let flowPhase;
let flowSide = 0;
let cameraSession = null;
let panelPosition;
let panelPointer;

panel.addEventListener('pointerdown', event => {
  if (cameraSession && event.isPrimary) panelPointer = event.pointerId;
});
for (const eventName of ['pointerup', 'pointercancel']) {
  window.addEventListener(eventName, event => {
    if (panelPointer === event.pointerId) panelPointer = undefined;
  }, { capture: true });
}

function updateModeButtons(mode, highlighted) {
  const section = mode === 'section';
  sectionButton.setAttribute('aria-pressed', String(section));
  wholeButton.setAttribute('aria-pressed', String(!section));
  legend.hidden = !highlighted;
}

function setMode(mode) {
  const question = demo === null && !finished ? questions[index] : null;
  updateModeButtons(mode, question !== null && (mode === 'section' || question.framing.mode === 'whole'));
  view.setMode(mode);
}

function updateDemoCaption(phase) {
  if (demo !== 'flow') return;
  flowPhase = phase;
  const left = flowSide === 1;
  const captions = {
    fill: ['Наполнение желудочков', left
      ? 'Из левого предсердия через митральный клапан в левый желудочек.'
      : 'Из правого предсердия через трёхстворчатый клапан в правый желудочек.'],
    eject: ['Выброс крови', left
      ? 'Из левого желудочка через аортальный клапан в аорту.'
      : 'Из правого желудочка через клапан лёгочного ствола в лёгочный ствол.'],
    closed: ['Клапаны закрыты', 'В эту короткую фазу кровь не проходит через клапаны.'],
  };
  [title.textContent, demoDescription.textContent] = captions[phase];
}

function setDemo(nextDemo, mode) {
  demo = nextDemo;
  demoControls.hidden = false;
  rotationHint.hidden = true;
  flowSides.hidden = demo !== 'flow';
  progress.textContent = demo === 'beat' ? 'Демонстрация' : 'Кровоток · замедленная схема';
  if (demo === 'beat') {
    title.textContent = 'Сердцебиение';
    demoDescription.textContent = 'Рассмотрите, как сокращаются и расслабляются желудочки.';
  }
  flowButton.setAttribute('aria-pressed', String(demo === 'flow'));
  flowButton.textContent = demo === 'beat' ? 'Показать кровоток' : 'Сердцебиение';
  pauseButton.textContent = paused ? 'Продолжить' : 'Пауза';
  setMode(mode);
  view.setDemo(demo, paused);
}

flowButton.addEventListener('click', () => {
  if (demo === 'beat') setDemo('flow', 'section');
  else setDemo('beat', 'whole');
});
flowSideButtons.forEach((button, side) => {
  button.addEventListener('click', () => {
    if (flowSide === side) return;
    flowSide = side;
    flowSideButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(index === side)));
    view.setFlowSide(side);
    updateDemoCaption(flowPhase);
  });
});
pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Продолжить' : 'Пауза';
  view.setDemo(demo, paused);
});
startQuiz.addEventListener('click', () => {
  index = 0;
  score = 0;
  demo = null;
  demoControls.hidden = true;
  view.setDemo(null, true);
  showQuestion(true);
});
returnDemo.addEventListener('click', () => {
  next.hidden = true;
  returnDemo.hidden = true;
  paused = reducedMotion.matches;
  setDemo('beat', 'whole');
  view.resetView();
  title.focus({ preventScroll: true });
});

function showQuestion(focus = false) {
  const question = questions[index];
  answered = false;
  finished = false;
  title.textContent = question.target.endsWith('-valve') ? 'Какой клапан отмечен?'
    : question.target.endsWith('-ventricle') ? 'Какая полость отмечена?' : 'Какая камера сердца отмечена?';
  feedback.replaceChildren();
  next.hidden = true;
  returnDemo.hidden = true;
  const marker = document.createElement('span');
  marker.textContent = `Вопрос ${index + 1} из ${questions.length}`;
  const track = document.createElement('span');
  track.className = 'progress-track';
  track.setAttribute('aria-hidden', 'true');
  questions.forEach((_, step) => {
    const segment = document.createElement('span');
    if (step <= index) segment.classList.add(step === index ? 'current' : 'done');
    track.append(segment);
  });
  progress.replaceChildren(marker, track);

  answers.replaceChildren(...question.choices.map((choice, position) => {
    const button = document.createElement('button');
    button.className = 'answer';
    button.type = 'button';
    const letter = document.createElement('span');
    letter.className = 'letter';
    letter.setAttribute('aria-hidden', 'true');
    letter.textContent = ['А', 'Б', 'В', 'Г'][position];
    button.append(letter, names[choice]);
    button.addEventListener('click', () => selectAnswer(question, choice));
    return button;
  }));

  rotationHint.hidden = false;
  view.setQuestion(question, question.framing.mode);
  updateModeButtons(question.framing.mode, true);
  if (focus && !cameraSession && !reducedMotion.matches) {
    answers.animate([{ opacity: 0.3, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], {
      duration: 240,
      easing: 'ease-out',
    });
  }
  if (focus) {
    title.focus({ preventScroll: true });
    if (!cameraSession && stage.getBoundingClientRect().bottom < 180) {
      stage.closest('.viewer').scrollIntoView({ block: 'start' });
    }
  }
}

function selectAnswer(question, choice) {
  if (answered || finished) return;
  answered = true;
  const correct = choice === question.target;
  score += Number(correct);
  for (const [position, button] of Array.from(answers.children).entries()) {
    button.disabled = true;
    const id = question.choices[position];
    if (id === question.target) button.classList.add('correct');
    else if (id === choice) button.classList.add('incorrect');
  }

  const verdict = document.createElement('strong');
  verdict.textContent = correct ? 'Верно' : `Правильный ответ — ${names[question.target].toLowerCase()}`;
  feedback.replaceChildren(verdict, question.explanation);
  next.textContent = index + 1 === questions.length ? 'Показать результат' : 'Далее';
  next.hidden = false;
  next.focus({ preventScroll: true });
}

function showResult() {
  finished = true;
  progress.textContent = 'Итог практикума';
  title.textContent = `${score} из ${questions.length} правильных ответов`;
  answers.replaceChildren();
  feedback.replaceChildren();
  rotationHint.hidden = true;
  view.setQuestion(null, 'whole');
  updateModeButtons('whole', false);
  next.textContent = 'Пройти ещё раз';
  returnDemo.hidden = false;
  title.focus({ preventScroll: true });
}

next.addEventListener('click', () => {
  if (finished) {
    index = 0;
    score = 0;
    showQuestion(true);
  } else if (index + 1 === questions.length) {
    showResult();
  } else {
    index += 1;
    showQuestion(true);
  }
});
sectionButton.addEventListener('click', () => setMode('section'));
wholeButton.addEventListener('click', () => {
  if (demo === 'flow') setDemo('beat', 'whole');
  else setMode('whole');
});
resetButton.addEventListener('click', () => view.resetView());

function showTrackedPanel(visible) {
  panelPointer = undefined;
  if (!visible && panel.contains(document.activeElement)) threeDButton.focus({ preventScroll: true });
  panel.inert = !visible;
  workspace.classList.toggle('ar-tracked', visible);
}

function stopCamera(message = 'Вращайте модель перетаскиванием') {
  const session = cameraSession;
  cameraSession = null;
  if (session) {
    clearTimeout(session.lossTimer);
    session.hints?.stop();
    session.abort.abort();
    if (session.active) view.leaveAR(session.video);
    else session.video.remove();
  }
  workspace.classList.remove('ar-present', 'ar-tracked', 'ar-search-ready');
  document.body.classList.remove('ar-screen');
  panel.inert = false;
  panel.style.removeProperty('transform');
  delete panel.dataset.arSide;
  panelPosition = null;
  panelPointer = undefined;
  threeDButton.textContent = '3D';
  if (document.fullscreenElement === workspace) document.exitFullscreen().catch(() => {});
  if (session && threeDButton === document.activeElement) cameraButton.focus({ preventScroll: true });
  threeDButton.setAttribute('aria-pressed', 'true');
  cameraButton.setAttribute('aria-pressed', 'false');
  cameraHint.hidden = true;
  resetButton.textContent = 'Исходный ракурс';
  resetButton.removeAttribute('aria-label');
  displayHint.textContent = message;
}

function cameraErrorMessage(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return 'Доступ к камере закрыт. Разрешите его в настройках браузера или продолжите в 3D.';
  }
  if (error.name === 'NotFoundError' || error.name === 'NotReadableError') {
    return 'Камера недоступна. Можно продолжить в 3D.';
  }
  if (error.name === 'TrackingError') return 'Не удалось запустить распознавание карточки. Повторите попытку или откройте практикум в другом браузере.';
  if (error.name === 'TargetError') return 'Не удалось загрузить данные карточки. Обновите страницу и попробуйте снова.';
  return 'Не удалось запустить AR. Обновите страницу и попробуйте снова.';
}

async function startCamera() {
  if (cameraSession) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    displayHint.textContent = 'Для камеры откройте приложение по HTTPS или на localhost.';
    return;
  }

  const abort = new AbortController();
  const video = document.createElement('video');
  video.defaultMuted = true;
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute('aria-hidden', 'true');
  const session = { abort, video, active: false, tracked: false };
  cameraSession = session;
  threeDButton.setAttribute('aria-pressed', 'false');
  cameraButton.setAttribute('aria-pressed', 'true');
  resetButton.textContent = 'Ракурс';
  resetButton.setAttribute('aria-label', 'Исходный ракурс');
  threeDButton.textContent = 'Выйти из AR';
  workspace.classList.add('ar-present');
  stage.prepend(video);
  document.body.classList.add('ar-screen');
  showTrackedPanel(false);
  threeDButton.focus({ preventScroll: true });
  cameraHint.textContent = 'Запускаем камеру…';
  cameraHint.hidden = false;
  workspace.requestFullscreen?.().then(() => {
    if (cameraSession === session) session.fullscreen = true;
    else if (!cameraSession && document.fullscreenElement === workspace) {
      document.exitFullscreen().catch(() => {});
    }
  }).catch(() => {});

  try {
    const { prepareTracker } = await import('./ar-tracker.js');
    abort.signal.throwIfAborted();
    const tracker = await prepareTracker(video, abort.signal, pose => {
      if (cameraSession !== session) return;
      if (pose) {
        clearTimeout(session.lossTimer);
        session.lossTimer = null;
        view.setPose(pose);
        if (session.tracked) return;
        session.tracked = true;
        showTrackedPanel(true);
        cameraHint.hidden = true;
        session.hints.setTracked(true);
        return;
      }
      if (!session.tracked || session.lossTimer != null) return;
      session.lossTimer = setTimeout(() => {
        session.lossTimer = null;
        session.tracked = false;
        view.setPose(null);
        panelPosition = null;
        delete panel.dataset.arSide;
        showTrackedPanel(false);
        cameraHint.hidden = false;
        session.hints.setTracked(false);
      }, 150);
    }, () => {
      if (cameraSession === session) stopCamera('Камера отключилась. Можно продолжить в 3D.');
    });
    abort.signal.throwIfAborted();

    view.enterAR(tracker);
    session.active = true;
    session.hints = watchCameraHints(video, stage, message => {
      if (cameraHint.textContent !== message) cameraHint.textContent = message;
    });
    workspace.classList.add('ar-search-ready');
    session.hints.setTracked(false);
    video.addEventListener('resize', () => {
      if (cameraSession === session && (video.videoWidth !== tracker.width || video.videoHeight !== tracker.height)) {
        stopCamera('Формат камеры изменился. Нажмите «Камера AR», чтобы запустить её снова.');
      }
    });
    tracker.start();
  } catch (error) {
    if (cameraSession !== session) return;
    console.warn('AR startup failed', error);
    stopCamera(cameraErrorMessage(error));
  }
}

threeDButton.addEventListener('click', () => stopCamera());
document.addEventListener('fullscreenchange', () => {
  if (cameraSession?.fullscreen && document.fullscreenElement !== workspace) stopCamera();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && cameraSession) stopCamera();
});
cameraButton.addEventListener('click', startCamera);
window.addEventListener('pagehide', () => {
  if (cameraSession) stopCamera();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && cameraSession) stopCamera('Камера выключена. Нажмите «Камера AR», чтобы запустить её снова.');
});

function modelError() {
  if (cameraSession) stopCamera();
  status.hidden = false;
  status.textContent = 'Не удалось показать 3D-модель. Обновите страницу или откройте её в браузере с поддержкой WebGL.';
  stage.querySelector('canvas')?.remove();
  for (const button of [sectionButton, wholeButton, resetButton, threeDButton, cameraButton, next, flowButton, pauseButton, startQuiz, returnDemo, ...answers.children]) {
    button.disabled = true;
  }
}

try {
  view = await createHeartView(
    stage,
    questions,
    modelError,
    (heart, now) => {
      if (panelPointer !== undefined) return;
      panelPosition = placeQuestionPanel(panel, workspace, heart, now, panelPosition);
    },
    updateDemoCaption,
  );
  status.hidden = true;
  for (const control of [sectionButton, wholeButton, resetButton, threeDButton, cameraButton]) control.disabled = false;
  setDemo('beat', 'whole');
} catch (error) {
  console.error(error);
  modelError();
}
