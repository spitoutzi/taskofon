// Native window coordinates are DIP, not renderer CSS pixels or physical pixels.
function windowShape(regions, viewport, zoom = 1) {
  const valid = n => Number.isFinite(n) && Math.abs(n) <= 32768;
  if (!viewport || !valid(viewport.width) || !valid(viewport.height) || viewport.width <= 0 || viewport.height <= 0 || !valid(zoom) || zoom <= 0 || zoom > 5 || !Array.isArray(regions) || !regions.length || regions.length > 32) {
    throw new TypeError('Invalid surface geometry');
  }
  const result = [];
  for (const region of regions) {
    if (!region || !['x', 'y', 'width', 'height', 'radius'].every(k => valid(region[k])) || region.width <= 0 || region.height <= 0 || region.radius < 0) throw new TypeError('Invalid surface region');
    const x = region.x * zoom, y = region.y * zoom;
    const width = region.width * zoom, height = region.height * zoom;
    const radius = Math.min(region.radius * zoom, width / 2, height / 2);
    let previous;
    // One-DIP scanlines around the curves; merge the straight center into one band.
    for (let row = Math.max(0, Math.floor(y)); row < Math.min(viewport.height, Math.ceil(y + height)); row++) {
      const dy = Math.max(0, radius - (row + .5 - y), radius - (y + height - row - .5));
      const inset = radius ? radius - Math.sqrt(Math.max(0, radius * radius - dy * dy)) : 0;
      const left = Math.max(0, Math.floor(x + inset));
      const right = Math.min(viewport.width, Math.ceil(x + width - inset));
      if (right <= left) continue;
      if (previous && previous.x === left && previous.width === right - left && previous.y + previous.height === row) previous.height++;
      else { previous = { x: left, y: row, width: right - left, height: 1 }; result.push(previous); }
    }
  }
  // Electron setShape([]) RESTORES full-window input, so never publish an empty shape.
  if (!result.length) throw new RangeError('Surface has no visible region');
  return result;
}
module.exports = { windowShape };
