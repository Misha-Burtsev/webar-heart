const gap = 14;

export function placeQuestionPanel(panel, workspace, heart, now, previous) {
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const viewportWidth = workspace.clientWidth;
  const viewportHeight = workspace.clientHeight;
  const toolbar = workspace.querySelector('.viewer-toolbar').getBoundingClientRect();
  const minX = gap;
  const maxX = Math.max(minX, viewportWidth - width - gap);
  const minY = toolbar.bottom - workspace.getBoundingClientRect().top + gap;
  const maxY = Math.max(minY, viewportHeight - height - gap * 1.5);
  const limit = (value, min, max) => Math.max(min, Math.min(value, max));
  const centerX = limit((heart.left + heart.right - width) / 2, minX, maxX);
  const centerY = limit((heart.top + heart.bottom - height) / 2, minY, maxY);
  const fitsBeside = heart.left - gap - width >= minX || heart.right + gap <= maxX;
  const dockBelow = viewportWidth < viewportHeight && !fitsBeside;

  const candidates = [
    { x: heart.right + gap, y: centerY },
    { x: heart.left - gap - width, y: centerY },
    dockBelow ? { x: (minX + maxX) / 2, y: maxY } : { x: centerX, y: heart.bottom + gap },
    { x: centerX, y: heart.top - gap - height },
  ];
  const previousSide = panel.dataset.arSide;
  let best;
  let leastOverlap = Infinity;
  for (const [side, candidate] of candidates.entries()) {
    if (dockBelow && side !== 2) continue;
    const x = limit(candidate.x, minX, maxX);
    const y = limit(candidate.y, minY, maxY);
    const overlapWidth = Math.max(0, Math.min(x + width, heart.right) - Math.max(x, heart.left));
    const overlapHeight = Math.max(0, Math.min(y + height, heart.bottom) - Math.max(y, heart.top));
    const sideChange = previousSide !== undefined && Number(previousSide) !== side;
    const score = overlapWidth * overlapHeight * 10 + Math.hypot(x - candidate.x, y - candidate.y) + (sideChange ? 95 : 0);
    if (score < leastOverlap) {
      best = { x, y, side };
      leastOverlap = score;
    }
  }
  if (previous && previous.side === best.side) {
    const distance = Math.hypot(best.x - previous.x, best.y - previous.y);
    const blend = 1 - Math.exp(-Math.min(now - previous.now, 80) / (distance > 45 ? 47 : 125));
    best.x = limit(previous.x + (best.x - previous.x) * blend, minX, maxX);
    best.y = limit(previous.y + (best.y - previous.y) * blend, minY, maxY);
  }
  const transform = `translate3d(${Math.round(best.x)}px, ${Math.round(best.y)}px, 0)`;
  if (panel.style.transform !== transform) panel.style.transform = transform;
  if (Number(previousSide) !== best.side) panel.dataset.arSide = best.side;
  return { ...best, now };
}
