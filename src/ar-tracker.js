import { Controller } from 'mind-ar/dist/mindar-image.prod.js';
import { Matrix4 } from 'three';

const targetUrl = `${import.meta.env.BASE_URL}heart-target.mind?v=2`;

function stopTracks(stream) {
  for (const track of stream.getTracks()) track.stop();
}

export async function prepareTracker(video, signal, onPose, onCameraEnd) {
  let marker;
  try {
    const target = await fetch(targetUrl, { signal });
    if (!target.ok) throw new Error(`Image target request failed (${target.status})`);
    marker = await target.arrayBuffer();
  } catch (cause) {
    signal.throwIfAborted();
    throw Object.assign(new Error('Image target unavailable', { cause }), { name: 'TargetError' });
  }
  signal.throwIfAborted();

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
  });

  let controller;
  let running = false;
  let finishFrame = null;
  let initializingTracker = false;
  function release() {
    stopTracks(stream);
    video.srcObject = null;
    if (!controller) return;
    if (!running) {
      controller.dispose();
      return;
    }

    // Let the current frame release its tensors before closing MindAR's worker.
    running = false;
    controller.stopProcessVideo();
    const deadline = setTimeout(() => finishFrame?.(), 1200);
    finishFrame = () => {
      clearTimeout(deadline);
      finishFrame = null;
      controller.dispose();
    };
  }

  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', release, { once: true });
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', onCameraEnd, { once: true });
    }

    video.srcObject = stream;
    await video.play();
    signal.throwIfAborted();
    const { videoWidth: width, videoHeight: height } = video;
    if (!width || !height) throw new DOMException('Camera did not return video frames', 'NotReadableError');
    const inputScale = Math.min(1, 640 / Math.max(width, height));
    video.width = Math.round(width * inputScale);
    video.height = Math.round(height * inputScale);

    const pose = new Matrix4();
    let centeredMarkers;
    let activeTarget = null;
    initializingTracker = true;
    controller = new Controller({
      inputWidth: video.width,
      inputHeight: video.height,
      warmupTolerance: 2,
      missTolerance: 3,
      onUpdate(event) {
        if (event.type === 'processDone') finishFrame?.();
        if (signal.aborted || event.type !== 'updateMatrix') return;
        const { targetIndex, worldMatrix } = event;
        if (worldMatrix) {
          activeTarget = targetIndex;
          onPose(pose.fromArray(worldMatrix).multiply(centeredMarkers[targetIndex]));
        } else if (activeTarget === targetIndex) {
          activeTarget = null;
          onPose(null);
        }
      },
    });

    const { dimensions } = controller.addImageTargetsFromBuffer(marker);
    centeredMarkers = dimensions.map(([width, height]) => new Matrix4()
      .makeScale(width, width, width)
      .setPosition(width / 2, height / 2, 0));
    controller.dummyRun(video);
    return {
      width,
      height,
      projection: controller.getProjectionMatrix(),
      start() {
        running = true;
        controller.processVideo(video);
      },
    };
  } catch (error) {
    signal.removeEventListener('abort', release);
    if (!signal.aborted) release();
    else stopTracks(stream);
    if (initializingTracker) {
      throw Object.assign(new Error('Image tracking initialization failed', { cause: error }), { name: 'TrackingError' });
    }
    throw error;
  }
}
