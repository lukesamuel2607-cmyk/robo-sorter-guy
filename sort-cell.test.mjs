import test from 'node:test';
import assert from 'node:assert/strict';
import { armGeometry, BASKET, Cell, HOME, STEP } from './physics.mjs';
import { Cycle } from './cycle.mjs';
import { measure, SCAN_SIZE } from './vision.mjs';

test('inverse kinematics reaches the wrist using fixed-length links', () => {
  const points = armGeometry(HOME).points;
  const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));
  assert.ok(Math.abs(distance(points[0], points[1]) - .46) < 1e-8);
  assert.ok(Math.abs(distance(points[1], points[2]) - .435) < 1e-8);
  assert.throws(() => armGeometry([1.1, 0, 0]), RangeError);
});

test('the overhead scan reports camera-relative coordinates from pixels', () => {
  const pixels = new Uint8Array(SCAN_SIZE ** 2 * 4);
  const fill = (x0, y0, x1, y1, channel) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) pixels[(y * SCAN_SIZE + x) * 4 + channel] = 255;
    }
  };
  fill(70, 90, 90, 110, 0);
  fill(132, 172, 192, 177, 2);
  fill(132, 218, 192, 223, 2);
  const scan = measure(pixels);
  assert.ok(Math.abs(scan.items.get('sphere')[0] - .2) < 1e-10);
  assert.ok(Math.abs(scan.items.get('sphere')[1] + .1) < 1e-10);
  assert.ok(Math.abs(scan.basket[0] - .61) < 1e-10);
});

test('a full cycle grips and releases all workpieces using only physical contacts', () => {
  const cell = new Cell(42);
  // Synthetic detections isolate physics and motion control from the WebGL camera.
  const cycle = new Cycle(cell, () => ({ basket: cell.layout.basket, items: new Map(cell.items.map(({ id, body }) =>
    [id, [body.position.x, body.position.y]])) }));
  let lifted = false;
  for (let i = 0; i < 52 / STEP && !['complete', 'fault'].includes(cycle.stage); i++) {
    cycle.advance();
    if (cycle.stage === 'find basket' && cell.items[0].body.position.z > .20 && cell.contacts('sphere') >= 2) lifted = true;
  }
  assert.ok(lifted, 'sphere should be off the table with finger contacts');
  assert.equal(cycle.stage, 'complete');
  assert.equal(cycle.completed.size, 3);
  for (const item of cell.items) assert.ok(cell.delivered(item.id), item.name);
});

test('infinite mode keeps replenishing after a full basket without accumulating bodies', () => {
  const cell = new Cell(42);
  const initialBodies = cell.world.bodies.length;
  const originalIDs = cell.items.map(item => item.body.id);
  const cycle = new Cycle(cell, () => ({ basket: cell.layout.basket, items: new Map(cell.items.map(({ id, body }) =>
    [id, [body.position.x, body.position.y]])) }), true);
  for (let i = 0; i < 110 / STEP && cycle.sortedTotal < 5; i++) {
    cycle.advance();
    assert.ok(cell.world.bodies.length <= initialBodies + 2);
  }
  assert.equal(cycle.sortedTotal, 5);
  assert.notEqual(cycle.stage, 'complete');
  assert.ok(cell.items.every(item => !originalIDs.includes(item.body.id)));
  assert.equal(cell.deposits.length, 2);
});

test('a block straddling the rim is rejected while a block inside the basket is accepted', () => {
  const cell = new Cell(42);
  const block = cell.items.find(item => item.id === 'block');
  const [x, y] = cell.layout.basket;
  block.body.position.set(x + BASKET.x - .015, y, BASKET.rim + block.half - .001);
  assert.equal(cell.delivered('block'), false);
  block.body.position.set(x, y, BASKET.floor + block.half);
  assert.equal(cell.delivered('block'), true);
});

test('loose grip produces a physical drop followed by a successful recovery', () => {
  const cell = new Cell(42);
  const cycle = new Cycle(cell, () => ({ basket: cell.layout.basket, items: new Map(cell.items.map(({ id, body }) =>
    [id, [body.position.x, body.position.y]])) }));
  cycle.looseGrip = true;
  let pressureReduced = false;
  for (let i = 0; i < 65 / STEP && !['complete', 'fault'].includes(cycle.stage); i++) {
    cycle.advance();
    pressureReduced ||= cycle.messages[0].message === 'Loose grip: reducing finger pressure';
  }
  assert.ok(pressureReduced);
  assert.ok(cycle.drops > 0);
  assert.ok(cycle.recoveries > 0);
  assert.equal(cycle.sortedTotal, 3);
});
