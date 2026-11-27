export function watchCameraHints(video, frame, showHint) {
  const sample = document.createElement('canvas');
  sample.width = 40;
  sample.height = 28;
  const context = sample.getContext('2d', { willReadFrequently: true });
  let searchStart = performance.now();
  let found = false;
  let tracked = false;
  let darkSamples = 0;
  let dark = false;

  function update() {
    if (tracked) return;
    if (context && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && frame.clientWidth && frame.clientHeight) {
      const scale = Math.max(frame.clientWidth / video.videoWidth, frame.clientHeight / video.videoHeight);
      const width = frame.clientWidth / scale * 0.65;
      const height = frame.clientHeight / scale * 0.65;
      context.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2,
        width, height, 0, 0, sample.width, sample.height);
      const data = context.getImageData(0, 0, sample.width, sample.height).data;
      let lit = 0;
      for (let pixel = 0; pixel < data.length; pixel += 4) {
        const luminance = data[pixel] * 0.2126 + data[pixel + 1] * 0.7152 + data[pixel + 2] * 0.0722;
        if (luminance > (dark ? 58 : 44)) lit += 1;
      }
      darkSamples = Math.max(0, Math.min(3, darkSamples + (lit < sample.width * sample.height * 0.2 ? 1 : -1)));
      if (darkSamples === 3) dark = true;
      if (darkSamples === 0) dark = false;
    }
    if (dark) showHint('В кадре темно. Добавьте света и наведите камеру на карточку.');
    else if (performance.now() - searchStart > 4200) showHint('Поместите всю карточку в рамку. Если на ней блик, измените угол.');
    else if (found) showHint('Карточка потеряна. Верните её в рамку.');
    else showHint('Наведите камеру на карточку.');
  }

  const timer = setInterval(update, 330);
  return {
    setTracked(value) {
      tracked = value;
      found ||= value;
      darkSamples = 0;
      dark = false;
      searchStart = performance.now();
      update();
    },
    stop() {
      clearInterval(timer);
    },
  };
}
