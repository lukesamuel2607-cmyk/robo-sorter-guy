import { HOME, ITEMS, STEP } from './physics.mjs';

const DEPOSIT = [[-.051, -.035], [.053, -.032], [0, .045]];
const safeHeight = .37;
const CARRYING = new Set(['transfer', 'align', 'lower']);

export class Cycle {
  constructor(cell, scan, infinite = false) {
    this.cell = cell;
    this.scan = scan;
    this.stage = 'scan';
    this.timer = 0;
    this.time = 0;
    this.start = [...HOME];
    this.goal = [...HOME];
    this.command = [...HOME];
    this.closed = 0;
    this.looseGrip = false;
    this.weakCarry = false;
    this.slipping = 0;
    this.drops = 0;
    this.recoveries = 0;
    this.dropped = new Set();
    this.duration = .45;
    this.completed = new Set();
    this.infinite = infinite;
    this.sortedTotal = 0;
    this.sortedByItem = new Map();
    this.cursor = 0;
    this.attempts = new Map();
    this.target = null;
    this.messages = [];
    this.note('Finding workpieces');
  }

  note(message) {
    this.messages.unshift({ time: this.time, message });
    this.messages.length = Math.min(this.messages.length, 15);
  }

  transition(next, duration, goal = this.goal) {
    this.stage = next;
    this.timer = 0;
    this.start = [...this.command];
    this.goal = [...goal];
    this.duration = duration;
  }

  above(point, height) {
    return [point[0], point[1], height];
  }

  recover(message) {
    this.note(message);
    this.closed = 0;
    this.weakCarry = false;
    this.slipping = 0;
    this.transition('retreat', .76, this.above(this.command, safeHeight));
  }

  record(item) {
    this.sortedTotal++;
    this.sortedByItem.set(item.id, (this.sortedByItem.get(item.id) || 0) + 1);
    this.note(`${item.name} settled in basket`);
    if (this.dropped.delete(item.id)) {
      this.recoveries++;
      this.note(`${item.name} recovered after a drop`);
    }
    if (this.infinite) {
      if (this.cell.resupply(item.id, true)) this.note('Basket emptied for the next three pieces');
      this.attempts.delete(item.id);
      this.note(`New ${item.name.toLowerCase()} supplied`);
    } else this.completed.add(item.id);
  }

  dropDetected(phase) {
    this.dropped.add(this.target.id);
    this.drops++;
    this.recover(`Drop detected ${phase}. Rescanning for ${this.target.name.toLowerCase()}.`);
  }

  dropWrist() {
    const [dx, dy] = this.cell.heldOffset(this.target.id);
    return [this.drop[0] - dx, this.drop[1] - dy, safeHeight];
  }

  advance() {
    if (this.stage === 'complete' || this.stage === 'fault') {
      this.cell.step(this.command, this.closed);
      return;
    }
    this.time += STEP;
    this.timer += STEP;
    const u = Math.min(1, this.timer / this.duration);
    const ease = u ** 3 * (10 + u * (-15 + 6 * u));
    this.command = this.start.map((value, index) => value + (this.goal[index] - value) * ease);
    const weak = this.weakCarry && CARRYING.has(this.stage) && (this.stage !== 'transfer' || u >= .19);
    if (weak && !this.weakLogged) {
      this.weakLogged = true;
      this.note('Loose grip: reducing finger pressure');
    }
    this.cell.step(this.command, weak ? .22 : this.closed, weak ? .35 : 1);
    if (CARRYING.has(this.stage)) {
      this.slipping = this.cell.contacts(this.target.id) === 0 ? this.slipping + STEP : 0;
      if (this.slipping > .15) {
        this.dropDetected('during carry');
        return;
      }
    } else this.slipping = 0;
    if (u < 1) return;

    switch (this.stage) {
      case 'scan': {
        this.observation = this.scan();
        const respawned = new Set();
        for (const item of ITEMS) {
          if (!this.completed.has(item.id) && this.cell.delivered(item.id)) {
            this.record(item);
            if (this.infinite) respawned.add(item.id);
          } else if (this.infinite && (this.attempts.get(item.id) || 0) >= 4) {
            this.cell.resupply(item.id, false);
            this.attempts.delete(item.id);
            this.dropped.delete(item.id);
            respawned.add(item.id);
            this.note(`${item.name} replaced after four attempts`);
          }
        }
        if (this.completed.size === ITEMS.length) {
          this.transition('complete', 1);
          return;
        }
        const queue = [...ITEMS.slice(this.cursor), ...ITEMS.slice(0, this.cursor)];
        this.target = queue.find(item => !respawned.has(item.id) && !this.completed.has(item.id)
          && this.observation.items.has(item.id) && (this.attempts.get(item.id) || 0) < 4);
        if (!this.target) {
          if (this.infinite) {
            for (const item of ITEMS) {
              if (respawned.has(item.id)) continue;
              this.cell.resupply(item.id, false);
              this.attempts.delete(item.id);
              this.dropped.delete(item.id);
            }
            this.note('Workpieces replenished after an unsuccessful scan');
            this.transition('scan', .6);
            return;
          }
          this.note('No reachable unsorted parts detected');
          this.transition('fault', 1);
          return;
        }
        const item = this.target;
        if (this.infinite) this.cursor = (ITEMS.indexOf(item) + 1) % ITEMS.length;
        this.attempts.set(item.id, (this.attempts.get(item.id) || 0) + 1);
        this.pick = this.observation.items.get(item.id);
        if (Math.hypot(...this.pick) < .20 || Math.hypot(...this.pick) > .79) {
          this.recover(`${item.name} outside the work envelope`);
          return;
        }
        this.pickHeight = this.cell.graspHeight(item.id);
        this.note(this.pickHeight > .143 ? `${item.name} located on basket rim` : `${item.name} located`);
        this.transition('approach', 1.0, this.above(this.pick, safeHeight));
        break;
      }
      case 'approach': this.transition('descend', .78, this.above(this.pick, this.pickHeight)); break;
      case 'descend':
        this.closed = .70;
        this.transition('grasp', .51);
        break;
      case 'grasp': {
        const fingers = this.cell.contacts(this.target.id);
        if (fingers < 2) this.recover('Grasp missed. Rescanning.');
        else {
          this.note(`Grasp confirmed by ${fingers} fingers`);
          this.transition('lift', .87, this.above(this.pick, safeHeight));
        }
        break;
      }
      case 'lift':
        if (this.cell.contacts(this.target.id) < 2) this.dropDetected('during lift');
        else this.transition('find basket', .27);
        break;
      case 'find basket': {
        if (this.cell.contacts(this.target.id) < 2) {
          this.dropDetected('during basket scan');
          break;
        }
        this.observation = this.scan();
        const basket = this.observation.basket;
        if (!basket || Math.hypot(...basket) > .74) this.recover('Basket outside the camera workspace');
        else {
          const offset = DEPOSIT[this.sortedTotal % DEPOSIT.length];
          this.drop = [basket[0] + offset[0], basket[1] + offset[1]];
          this.weakCarry = this.looseGrip && this.attempts.get(this.target.id) === 1 && this.target.id !== 'cylinder';
          this.weakLogged = false;
          this.note('Basket located from overhead camera');
          this.transition('transfer', 1.85, this.dropWrist());
        }
        break;
      }
      case 'transfer': this.transition('align', .35, this.dropWrist()); break;
      case 'align': this.transition('lower', .61, this.above(this.goal, .251)); break;
      case 'lower':
        this.closed = 0;
        this.transition('release', .66);
        break;
      case 'release':
        this.transition('verify', .76, this.above(this.goal, safeHeight));
        break;
      case 'verify':
        if (this.cell.delivered(this.target.id)) this.record(this.target);
        else this.note('Placement failed. Rescanning.');
        this.transition('return', 1.05, HOME);
        break;
      case 'retreat': this.transition('return', .95, HOME); break;
      case 'return': this.transition('scan', .30); break;
    }
  }
}
