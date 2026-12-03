const assert = require('node:assert/strict');

// Decode computed inset(), including linear calc(% +/- px); rounded corners
// are a separate part of the shape, never one of its four clipping edges.
function insetEdges(value, width, height) {
  const match = /^inset\((.*)\)$/.exec(value);
  assert.ok(match, 'Expected an explicit inset clipping shape: ' + value);
  const sides = match[1].split(/\s+round\s+/)[0].trim();
  const tokens = sides.match(/calc\([^()]+\)|[^\s]+/g) || [];
  assert.ok(tokens.length >= 1 && tokens.length <= 4, 'One to four inset edges');
  const [a, b = a, c = a, d = b] = tokens;
  function pixels(token, basis) {
    const expression = token.replace(/^calc\((.*)\)$/, '$1').replace(/\s/g, '');
    if (expression === '0') return 0;
    const terms = expression.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:px|%)/gi) || [];
    assert.equal(terms.join(''), expression, 'Unsupported computed inset length: ' + token);
    assert.ok(terms.length, 'Nonempty inset length');
    return terms.reduce((sum, term) => sum + parseFloat(term) * (term.endsWith('%') ? basis / 100 : 1), 0);
  }
  return {top: pixels(a, height), right: pixels(b, width), bottom: pixels(c, height), left: pixels(d, width)};
}

function validateMotion(samples, direction) {
  assert.ok(direction === 'open' || direction === 'close');
  const wide = samples.filter(frame => frame.w === 780).map(frame => ({...frame, edges: insetEdges(frame.clipPath, frame.cardWidth, frame.cardHeight || 680)}));
  assert.ok(wide.length >= 3, 'Start, intermediate and final wide-window samples required');
  const near = (a, b, label) => assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1, label + ': ' + a + ' vs ' + b);
  const start = wide[0], end = wide.at(-1), opening = direction === 'open';
  near(start.edges.left, opening ? 380 : 0, 'Initial left clip');
  near(end.edges.left, opening ? 0 : 380, 'Final left clip');
  near(start.detailX, start.cardX + 1 + (opening ? 380 : 0), 'Initial detail position');
  near(end.detailX, end.cardX + 1 + (opening ? 0 : 380), 'Final detail position');
  const moving = wide.filter(frame => frame.edges.left > 1 && frame.edges.left < 379);
  assert.ok(moving.length > 0, 'Actual intermediate left-edge movement required');
  for (let i = 0; i < wide.length; i++) {
    const frame = wide[i];
    near(frame.edges.top, 0, 'Top clipping must stay zero');
    near(frame.edges.right, 0, 'Right clipping must stay zero');
    near(frame.edges.bottom, 0, 'Bottom clipping must stay zero');
    near(frame.detailX - frame.cardX - 1, frame.edges.left, 'Detail follows the actual left clipping edge');
    if (i) {
      const previous = wide[i - 1], sign = opening ? 1 : -1;
      assert.ok(sign * (frame.edges.left - previous.edges.left) <= 1, 'Left clipping direction: ' + direction);
      assert.ok(sign * (frame.detailX - previous.detailX) <= 1, 'Actual detail movement direction: ' + direction);
    }
  }
  // screenX and innerWidth are not atomically updated at native resize. Check
  // on-screen stability during the CSS motion, not stale post-resize JS values.
  for (const frame of moving) {
    near(frame.tabsX, moving[0].tabsX, 'Categories remain fixed during motion');
    near(frame.tabsW, 378, 'Fixed category width');
    assert.equal(frame.scroll, moving[0].scroll, 'Category scroll is unchanged');
  }
  return wide;
}

module.exports = {insetEdges, validateMotion};
