// Run in the browser on both documents. Only collect geometry and element
// roles. Never sample a video frame, catalogue strings or image bytes here.
export function measure(reference: boolean) {
  const root = reference ? document.querySelector<HTMLElement>('#fixed')! : document.body;
  const frame = root.getBoundingClientRect();
  const width = reference ? Math.round(frame.width) : innerWidth;
  const height = reference ? Math.round(frame.height) : innerHeight;
  const boxes: { id: string; kind: string; rect: number[] }[] = [];
  function visit(el: Element, clip: number[]) {
    if (!(el instanceof HTMLElement || el instanceof SVGSVGElement)) return;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
      return;
    const { x, y, width: w, height: h } = el.getBoundingClientRect();
    const [left = 0, top = 0, right = width, bottom = height] = clip;
    const x1 = Math.max(x, left),
      y1 = Math.max(y, top),
      x2 = Math.min(x + w, right),
      y2 = Math.min(y + h, bottom);
    const cropX = style.overflowX !== 'visible',
      cropY = style.overflowY !== 'visible';
    if ((cropX && x1 >= x2) || (cropY && y1 >= y2)) return;
    const visible = x2 - x1 >= 2 && y2 - y1 >= 2;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    const key = el.getAttribute('data-focus-key') || el.getAttribute('data-testid') || '';
    const css = Array.from(el.classList)
      .filter((t) => !/^([rc]-|css-)/.test(t))
      .map((t) => t.replace(/^_(.+?)_[a-z0-9]+_\d+$/, '$1'))
      .join('.');
    const id = [key, css, role].filter(Boolean).join('|') || tag;
    if (visible) {
      const media =
        ['img', 'video', 'canvas'].includes(tag) || style.backgroundImage.includes('url(');
      const text = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      const control =
        key || role === 'button' || role === 'tab' || ['input', 'button', 'a'].includes(tag);
      const painted =
        style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        parseFloat(style.borderRadius) > 0 ||
        parseFloat(style.borderTopWidth) > 0;
      const kind = media
        ? 'frame'
        : control
          ? 'control'
          : painted
            ? 'surface'
            : text
              ? 'copy'
              : tag === 'svg'
                ? 'icon'
                : 'group';
      if (tag !== 'img' || getComputedStyle(el.parentElement!).backgroundImage === 'none')
        boxes.push({ id, kind, rect: [x, y, w, h].map(Math.round) });
    }
    const next = [cropX ? x1 : left, cropY ? y1 : top, cropX ? x2 : right, cropY ? y2 : bottom];
    for (const child of Array.from(el.children)) visit(child, next);
  }
  for (const child of Array.from(root.children)) visit(child, [0, 0, width, height]);
  return { width, height, boxes };
}
export type Layout = ReturnType<typeof measure>;
