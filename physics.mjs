import { Body, Box, ContactMaterial, ConvexPolyhedron, Cylinder, HingeConstraint, Material, Quaternion, Sphere, Vec3, World } from 'cannon-es';
import { blockFaces, blockVertices } from './block.mjs';

export const STEP = 1 / 240;
export const AREA = { left: -.20, right: 1.00, bottom: -.60, top: .60 };
export const BASKET = { x: .141, y: .122, rim: .112, floor: .016, wall: .013 };
export const ITEMS = [
  { id: 'sphere', name: 'Lime sphere', color: 0xa3cf4a, mask: 1, half: .034, origin: [.35, -.26] },
  { id: 'block', name: 'Amber block', color: 0xf5ae49, mask: 2, half: .033, origin: [.59, -.185] },
  { id: 'cylinder', name: 'Coral cylinder', color: 0xf57177, mask: 3, half: .036, origin: [.68, .080] },
];
export const BASKET_MASK = 4;
export const HOME = [.23, .02, .42];
const LINKS = [.46, .435];
const BASE = .28;
const FINGER_LINKS = [.059, .046];
const OPEN = [-.31, -.12];
const CLOSED = [.84, .79];
const X = new Vec3(1, 0, 0);
const Y = new Vec3(0, 1, 0);
const Z = new Vec3(0, 0, 1);
const PART = 1, FINGER = 2, FIXTURE = 4;
const MOTOR_LIMITS = [.25, .11];

function rotate(axis, angle) {
  const value = new Quaternion();
  value.setFromAxisAngle(axis, angle);
  return value;
}

function box(x, y, z) {
  return new Box(new Vec3(x, y, z));
}

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function layout(seed) {
  const rng = random(seed);
  const jitter = amount => (rng() - .5) * amount;
  const basket = [.48 + jitter(.20), .367 + jitter(.14)];
  const items = ITEMS.map(item => ({
    ...item, x: item.origin[0] + jitter(.100), y: item.origin[1] + jitter(.10), angle: rng() * Math.PI,
  }));
  return { basket, items };
}

export function armGeometry(target) {
  const [x, y, z] = target;
  const radius = Math.hypot(x, y);
  const height = BASE - z;
  const [upper, lower] = LINKS;
  const cosine = (radius ** 2 + height ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower);
  if (cosine < -1 || cosine > 1) throw new RangeError('Wrist target is outside the arm workspace');
  const yaw = Math.atan2(y, x);
  const elbow = Math.acos(cosine);
  const shoulder = Math.atan2(height, radius) - Math.atan2(lower * Math.sin(elbow), upper + lower * Math.cos(elbow));
  const bend = [upper * Math.cos(shoulder) * Math.cos(yaw), upper * Math.cos(shoulder) * Math.sin(yaw), BASE - upper * Math.sin(shoulder)];
  return { yaw, shoulder, elbow, wrist: Math.PI / 2 - shoulder - elbow, points: [[0, 0, BASE], bend, target] };
}

export class Cell {
  constructor(seed) {
    this.layout = layout(seed);
    this.supplyRandom = random(seed ^ 0x9a51b3c5);
    this.deposits = [];
    this.world = new World({ gravity: new Vec3(0, 0, -9.81), allowSleep: false });
    this.world.solver.iterations = 40;
    this.world.solver.tolerance = 1e-8;
    const rubber = new Material('finger pad');
    const stock = this.stock = new Material('workpiece');
    const fixture = new Material('fixture');
    this.world.addContactMaterial(new ContactMaterial(rubber, stock, { friction: 2.5, restitution: 0, contactEquationStiffness: 2e6 }));
    this.world.addContactMaterial(new ContactMaterial(stock, fixture, { friction: .52, restitution: .03 }));
    this.world.defaultContactMaterial.friction = .60;

    const fixed = (x, y, z, hx, hy, hz) => {
      const body = new Body({ shape: box(hx, hy, hz), position: new Vec3(x, y, z), material: fixture,
        collisionFilterGroup: FIXTURE, collisionFilterMask: PART | FINGER });
      this.world.addBody(body);
      return body;
    };
    fixed(.4, 0, -.038, .66, .62, .038);
    const [bx, by] = this.layout.basket;
    fixed(bx, by, BASKET.floor / 2, BASKET.x, BASKET.y, BASKET.floor / 2);
    this.rim = [-1, 1].flatMap(sign => [
      fixed(bx + sign * BASKET.x, by, BASKET.rim / 2, BASKET.wall / 2, BASKET.y, BASKET.rim / 2),
      fixed(bx, by + sign * BASKET.y, BASKET.rim / 2, BASKET.x, BASKET.wall / 2, BASKET.rim / 2),
    ]);

    this.items = this.layout.items.map(item => ({ ...item,
      body: this.workpiece(item, new Vec3(item.x, item.y, item.half + .002), item.angle),
    }));

    this.wrist = [...HOME];
    this.palm = new Body({ type: Body.KINEMATIC, position: new Vec3(...HOME),
      quaternion: rotate(Y, Math.PI / 2), shape: box(.014, .069, .069), collisionFilterGroup: FINGER, collisionFilterMask: PART });
    this.world.addBody(this.palm);
    this.fingers = Array.from({ length: 3 }, (_, index) => {
      const theta = index * 2 * Math.PI / 3;
      const radial = new Vec3(0, Math.cos(theta), Math.sin(theta));
      const axis = new Vec3(0, Math.sin(theta), -Math.cos(theta));
      const base = new Vec3(.012, 0, 0).vadd(radial.scale(.067));
      let parent = this.palm;
      let pivot = base;
      return FINGER_LINKS.map((length, segment) => {
        const body = new Body({ mass: segment === 0 ? .16 : .12, material: rubber,
          linearDamping: .12, angularDamping: .50, collisionFilterGroup: FINGER, collisionFilterMask: PART | FIXTURE });
        body.position.copy(parent.pointToWorldFrame(pivot));
        body.quaternion.copy(parent.quaternion.mult(rotate(axis, OPEN[segment])));
        const half = segment === 0 ? .010 : .012;
        body.addShape(box(length / 2, half, half), new Vec3(length / 2, 0, 0));
        this.world.addBody(body);
        const hinge = new HingeConstraint(parent, body, { pivotA: pivot, pivotB: new Vec3(), axisA: axis, axisB: axis,
          collideConnected: false, maxForce: 400 });
        hinge.enableMotor();
        hinge.setMotorMaxForce(MOTOR_LIMITS[segment]);
        this.world.addConstraint(hinge);
        const link = { parent, body, hinge, length, axis, radial, segment };
        parent = body;
        pivot = new Vec3(length, 0, 0);
        return link;
      });
    });
    this.closure = 0;
  }

  workpiece(item, position, angle) {
    const shape = item.id === 'sphere' ? new Sphere(item.half) : item.id === 'block'
      ? new ConvexPolyhedron({ vertices: blockVertices.map(point => new Vec3(...point)), faces: blockFaces })
      : new Cylinder(.034, .034, item.half * 2, 20);
    const body = new Body({ mass: .12, position, quaternion: rotate(Z, angle), material: this.stock,
      linearDamping: .21, angularDamping: item.id === 'sphere' ? .72 : .20,
      collisionFilterGroup: PART, collisionFilterMask: PART | FINGER | FIXTURE });
    body.addShape(shape, new Vec3(), item.id === 'cylinder' ? rotate(X, Math.PI / 2) : new Quaternion());
    this.world.addBody(body);
    return body;
  }

  resupply(id, keepDeposit) {
    const item = this.items.find(part => part.id === id);
    if (keepDeposit) this.deposits.push({ id, body: item.body });
    else this.world.removeBody(item.body);
    const jitter = () => (this.supplyRandom() - .5) * .060;
    const [x, y] = item.origin;
    for (let trial = 0; trial < 8; trial++) {
      const position = new Vec3(x + jitter(), y + jitter(), item.half + .065);
      const occupied = this.items.some(other => other !== item &&
        Math.hypot(other.body.position.x - position.x, other.body.position.y - position.y) < .083);
      if (!occupied || trial === 7) {
        item.body = this.workpiece(item, position, this.supplyRandom() * Math.PI);
        break;
      }
    }
    if (this.deposits.length < 3) return false;
    for (const deposit of this.deposits) this.world.removeBody(deposit.body);
    this.deposits.length = 0;
    return true;
  }

  step(request, closed, strength = 1) {
    const goal = new Vec3(...request);
    // The palm is driven at finite velocity; the fingers and stock are dynamic bodies.
    goal.vsub(this.palm.position, this.palm.velocity);
    this.palm.velocity.scale(1 / STEP, this.palm.velocity);
    this.wrist = [...request];
    const error = closed - this.closure;
    this.closure += Math.sign(error) * Math.min(Math.abs(error), STEP * 1.8);
    for (const finger of this.fingers) {
      for (const link of finger) {
        const direction = link.parent.quaternion.conjugate().vmult(link.body.quaternion.vmult(X));
        const angle = Math.atan2(-direction.dot(link.radial), direction.x);
        const target = OPEN[link.segment] + (CLOSED[link.segment] - OPEN[link.segment]) * this.closure;
        // Cannon's motor measures the parent rate minus the child rate.
        link.hinge.setMotorMaxForce(MOTOR_LIMITS[link.segment] * strength);
        link.hinge.setMotorSpeed(Math.max(-6, Math.min(6, (angle - target) * 13)));
      }
    }
    this.world.step(STEP);
  }

  contacts(id) {
    const body = this.items.find(item => item.id === id)?.body;
    if (!body) return 0;
    return this.fingers.filter(finger => finger.some(link => this.world.contacts.some(contact =>
      (contact.bi === body && contact.bj === link.body) || (contact.bj === body && contact.bi === link.body)))).length;
  }

  delivered(id) {
    const item = this.items.find(part => part.id === id);
    const [x, y] = this.layout.basket;
    const body = item.body;
    body.updateAABB();
    const { lowerBound: low, upperBound: high } = body.aabb;
    const innerX = BASKET.x - BASKET.wall / 2 + .002;
    const innerY = BASKET.y - BASKET.wall / 2 + .002;
    return low.x >= x - innerX && high.x <= x + innerX && low.y >= y - innerY && high.y <= y + innerY
      && low.z >= BASKET.floor - .004 && low.z < BASKET.rim - .012
      && body.velocity.length() < .075 && body.angularVelocity.length() < 1.35;
  }

  heldOffset(id) {
    const { position } = this.items.find(item => item.id === id).body;
    return [position.x - this.palm.position.x, position.y - this.palm.position.y];
  }

  graspHeight(id) {
    const { body, half } = this.items.find(item => item.id === id);
    const onRim = this.world.contacts.some(({ bi, bj }) =>
      (bi === body && this.rim.includes(bj)) || (bj === body && this.rim.includes(bi)));
    return onRim ? Math.max(.127, body.position.z - half + .127) : .127;
  }
}
