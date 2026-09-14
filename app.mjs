import { armGeometry, Cell, ITEMS, STEP } from './physics.mjs';
import { Cycle } from './cycle.mjs';
import { Scene } from './scene.mjs';

const element = id => document.getElementById(id);
const names = {
  scan: 'Finding workpieces', approach: 'Approaching workpiece', descend: 'Lowering gripper',
  grasp: 'Closing fingers', lift: 'Lifting workpiece', 'find basket': 'Searching for basket',
  transfer: 'Moving to basket', align: 'Centering over basket', lower: 'Lowering over basket', release: 'Releasing workpiece',
  verify: 'Checking placement', return: 'Returning to scan', retreat: 'Recovering',
  complete: 'Sorting complete', fault: 'Sorting stopped',
};

try {
  const scene = new Scene(element('cell'), element('sensor'), element('wrist-feed'));
  let cycle, cell, lastFrame, seenLog;
  let seed = 42;
  let paused = false;
  let infinite = false;
  let looseGrip = false;
  let accumulator = 0;

  function scan() {
    scene.sync(armGeometry(cell.wrist));
    const found = scene.scan();
    element('sensor-readout').textContent = `${found.items.size} visible · ${found.basket ? 'Basket seen' : 'Searching for basket'}`;
    return found;
  }

  function reset() {
    cell = new Cell(seed);
    scene.reset(cell);
    cycle = new Cycle(cell, scan, infinite);
    cycle.looseGrip = looseGrip;
    seenLog = null;
    accumulator = 0;
    paused = false;
    element('seed').textContent = `Layout ${seed}`;
    scan();
    update();
  }

  function togglePause() { paused = !paused; update(); }
  function newLayout() { seed++; reset(); }
  function toggleView() {
    if (scene.wristView) { scene.wristView = false; scene.top = false; }
    else scene.top = !scene.top;
    update();
  }

  function toggleWrist() { scene.wristView = !scene.wristView; update(); }
  function toggleMode() { infinite = !infinite; reset(); }
  function toggleGrip() {
    looseGrip = !looseGrip;
    cycle.looseGrip = looseGrip;
    if (!looseGrip) cycle.weakCarry = false;
    update();
  }
  element('pause').onclick = togglePause;
  element('reset').onclick = newLayout;
  element('view').onclick = toggleView;
  element('mode').onclick = toggleMode;
  element('wrist-toggle').onclick = toggleWrist;
  element('grip').onclick = toggleGrip;
  document.addEventListener('keydown', event => {
    if (event.repeat) return;
    if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); togglePause(); }
    if (event.code === 'KeyR') newLayout();
    if (event.code === 'KeyC') toggleView();
    if (event.code === 'KeyW') toggleWrist();
    if (event.code === 'KeyG') toggleGrip();
  });

  function update() {
    const state = paused ? 'Paused' : names[cycle.stage];
    element('phase').textContent = state;
    element('phase').dataset.stage = cycle.stage;
    element('clock').textContent = `${cycle.time.toFixed(1)} s`;
    element('count').textContent = infinite ? `${cycle.sortedTotal} sorted` : `${cycle.sortedTotal} / ${ITEMS.length} sorted`;
    element('mode').textContent = infinite ? 'Mode: Infinite' : 'Mode: Batch';
    element('mode').setAttribute('aria-pressed', String(infinite));
    element('grip').textContent = looseGrip ? 'Grip: Loose' : 'Grip: Normal';
    element('grip').setAttribute('aria-pressed', String(looseGrip));
    element('grip-results').textContent = `${cycle.drops} dropped · ${cycle.recoveries} recovered`;
    element('pause').textContent = paused ? 'Resume' : 'Pause';
    element('view').textContent = scene.top || scene.wristView ? 'Orbit view' : 'Overhead view';
    element('wrist-toggle').textContent = scene.wristView ? 'Restore' : 'Expand';
    element('wrist-toggle').setAttribute('aria-pressed', String(scene.wristView));
    element('view-help').textContent = scene.wristView ? 'Wrist camera' : scene.top ? 'Overhead view' : 'Drag to orbit · scroll to zoom';
    element('status-dot').dataset.status = paused ? 'paused' : cycle.stage;
    const contact = cycle.target ? cell.contacts(cycle.target.id) : 0;
    element('contact').textContent = `${contact} / 3 fingers in contact`;
    for (const key of ITEMS) {
      const row = element(`item-${key.id}`);
      const done = cycle.completed.has(key.id);
      row.dataset.state = done ? 'sorted' : cycle.target?.id === key.id && !['complete', 'fault'].includes(cycle.stage) ? 'active' : '';
      row.lastElementChild.textContent = infinite ? `${cycle.sortedByItem.get(key.id) || 0} sorted`
        : done ? 'Sorted' : row.dataset.state === 'active' ? 'In progress' : 'Waiting';
    }
    if (seenLog !== cycle.messages[0]) {
      seenLog = cycle.messages[0];
      element('events').replaceChildren(...cycle.messages.slice(0, 3).map(({ time, message }) => {
        const row = document.createElement('li');
        const timestamp = document.createElement('time');
        timestamp.textContent = `${time.toFixed(1)}s`;
        row.append(timestamp, document.createTextNode(message));
        return row;
      }));
    }
  }

  function frame(now) {
    if (!paused && lastFrame !== undefined) {
      accumulator += Math.min(.1, (now - lastFrame) / 1000);
      while (accumulator >= STEP) {
        cycle.advance();
        accumulator -= STEP;
      }
    }
    lastFrame = now;
    scene.sync(armGeometry(cell.wrist));
    scene.render(now, paused);
    update();
    requestAnimationFrame(frame);
  }

  reset();
  requestAnimationFrame(frame);
} catch (error) {
  element('error').hidden = false;
  element('error').textContent = 'The 3D view could not start. Open this file in a browser with WebGL 2 enabled.';
  console.error(error);
}
