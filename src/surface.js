// Event-driven native paint/input region. No cursor polling or native resize.
(() => {
  const api = window.nest;
  if (!api?.setSurface) return; // Plain-browser preview has no native surface.
  const card = document.querySelector('#card');
  const menuLayer = document.querySelector('#menuLayer');
  const toast = document.querySelector('#toast');
  let scheduled = false, running = false, dirty = false, failed = false;

  function region(element, isCard = false) {
    const style = getComputedStyle(element), rect = element.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 0 || rect.height <= 0) return null;
    if (!isCard && Number(style.opacity) <= 0) return null;
    const scale = rect.width / element.offsetWidth;
    const reveal = Math.max(0, Math.min(1, parseFloat(style.getPropertyValue('--detail-reveal')) || 0));
    const inset = isCard ? Math.max(0, element.offsetWidth - 380) * (1 - reveal) * scale : 0;
    return { x: rect.x + inset, y: rect.y, width: rect.width - inset, height: rect.height, radius: parseFloat(style.borderTopLeftRadius) * scale || 0 };
  }

  function schedule() {
    if (failed) return;
    dirty = true;
    if (scheduled || running) return;
    scheduled = true;
    requestAnimationFrame(sample);
  }

  async function sample() {
    scheduled = false; running = true; dirty = false;
    const elements = [card, ...menuLayer.querySelectorAll('.menu'), toast];
    try {
      const regions = elements.map(e => region(e, e === card)).filter(Boolean);
      await api.setSurface(regions); // At most one request in flight; never replay stale frames.
    } catch (error) {
      failed = true;
      console.error('Native surface update failed:', error);
    } finally {
      running = false;
    }
    const moving = elements.some(e => e.getAnimations().some(a => a.playState === 'running'));
    if (!failed && (dirty || moving)) schedule();
  }

  const mutations = new MutationObserver(schedule);
  mutations.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  mutations.observe(card, { attributes: true, attributeFilter: ['class', 'style'] });
  mutations.observe(menuLayer, { childList: true, subtree: true, attributes: true, characterData: true });
  mutations.observe(toast, { childList: true, subtree: true, attributes: true, characterData: true });
  const sizes = new ResizeObserver(schedule);
  sizes.observe(card); sizes.observe(toast); sizes.observe(menuLayer);
  for (const event of ['transitionrun', 'transitionend', 'transitioncancel', 'animationstart', 'animationend', 'animationcancel']) {
    document.addEventListener(event, e => { if (e.target.matches('#card, #toast, .menu')) schedule(); });
  }
  window.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.addEventListener('pageshow', schedule);
  schedule();
})();
