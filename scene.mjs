import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AREA, BASKET, BASKET_MASK } from './physics.mjs';
import { blockFaces, blockVertices } from './block.mjs';
import { measure, SCAN_SIZE } from './vision.mjs';

const V = (x, y, z) => new T.Vector3(x, y, z);
const Y = V(0, 1, 0);
const BG = 0x131f2b;
const WRIST_SIZE = [256, 144];

function material(color, metalness = .25) {
  return new T.MeshStandardMaterial({ color, roughness: .52, metalness });
}

function maskMaterial(mask) {
  return new T.MeshBasicMaterial({ color: new T.Color(mask & 1 ? 1 : 0, mask & 2 ? 1 : 0, mask & 4 ? 1 : 0), toneMapped: false });
}

function chamferedBlock() {
  const positions = [];
  for (const face of blockFaces) {
    for (let i = 1; i < face.length - 1; i++) {
      for (const index of [face[0], face[i], face[i + 1]]) positions.push(...blockVertices[index]);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export class Scene {
  constructor(canvas, sensor, wristFeed) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.sensor = sensor.getContext('2d');
    this.sensorImage = this.sensor.createImageData(SCAN_SIZE, SCAN_SIZE);
    this.camera = new T.PerspectiveCamera(36, 1, .04, 15);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(1.52, 1.21, 1.20);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(.36, .015, .218);
    this.controls.enableDamping = true;
    this.controls.minDistance = .56;
    this.controls.maxDistance = 3.4;
    this.controls.maxPolarAngle = Math.PI * .48;
    this.controls.update();
    this.overhead = new T.OrthographicCamera(-.60, .60, .60, -.60, .01, 5);
    this.overhead.up.set(0, 1, 0);
    this.overhead.position.set((AREA.left + AREA.right) / 2, 0, 2.8);
    this.overhead.lookAt((AREA.left + AREA.right) / 2, 0, 0);
    this.eye = this.overhead.clone();
    this.toolEye = new T.PerspectiveCamera(84, WRIST_SIZE[0] / WRIST_SIZE[1], .006, 2.0);
    this.toolEye.up.set(1, 0, 0);
    this.feed = wristFeed.getContext('2d');
    this.feedImage = this.feed.createImageData(...WRIST_SIZE);
    this.feedPixels = new Uint8Array(WRIST_SIZE[0] * WRIST_SIZE[1] * 4);
    this.feedTarget = new T.WebGLRenderTarget(...WRIST_SIZE, { colorSpace: T.SRGBColorSpace });
    this.target = new T.WebGLRenderTarget(SCAN_SIZE, SCAN_SIZE);
    this.pixels = new Uint8Array(SCAN_SIZE * SCAN_SIZE * 4);
    this.masks = Array.from({ length: 5 }, (_, number) => maskMaterial(number));
    this.palette = [[27, 47, 57], [169, 219, 95], [246, 175, 75], [247, 113, 120], [69, 210, 182]];
    this.top = false;
    this.wristView = false;
    this.white = material(0xe1e7e0);
    this.dark = material(0x26333d);
    this.rubber = material(0x182024, .02);
    this.orange = material(0xf6ad49, .33);
    this.teal = material(0x299f89, .15);
    this.bed = material(0x384c59, .19);
  }

  mesh(geometry, surface, center, mask = 0) {
    const mesh = new T.Mesh(geometry, surface);
    mesh.position.set(...center);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.world.add(mesh);
    this.meshes.push({ mesh, surface, mask });
    return mesh;
  }

  box(size, center, surface, mask = 0) {
    return this.mesh(new T.BoxGeometry(...size), surface, center, mask);
  }

  spindle(radius, height, center, surface) {
    const mesh = this.mesh(new T.CylinderGeometry(radius, radius, height, 32), surface, center);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  }

  reset(cell) {
    if (this.world) {
      const disposable = new Set();
      const geometries = new Set();
      this.world.traverse(node => { if (node.geometry) geometries.add(node.geometry); });
      for (const geometry of geometries) geometry.dispose();
      this.grid.material.dispose();
      for (const mesh of this.itemMeshes) disposable.add(mesh.material);
      for (const surface of disposable) surface.dispose();
      this.sun.shadow.dispose();
    }
    this.cell = cell;
    this.world = new T.Scene();
    this.world.background = new T.Color(BG);
    this.meshes = [];
    this.world.add(new T.HemisphereLight(0xebf7ff, 0x435361, 2.05));
    const sun = this.sun = new T.DirectionalLight(0xfff2de, 2.65);
    sun.position.set(.15, -.58, 1.8);
    sun.target.position.set(.4, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    Object.assign(sun.shadow.camera, { left: -1.02, right: 1.02, top: .94, bottom: -.94, far: 4 });
    sun.shadow.normalBias = .006;
    this.world.add(sun, sun.target);

    this.box([1.32, 1.24, .083], [.40, 0, -.042], this.bed);
    this.box([1.27, 1.19, .07], [.40, 0, -.097], this.dark);
    const grid = new T.GridHelper(1.20, 24, 0x587285, 0x455a6a);
    grid.position.set(.40, 0, .0007);
    grid.rotation.x = Math.PI / 2;
    this.world.add(grid);
    this.grid = grid;
    this.spindle(.145, .065, [0, 0, .033], this.dark);
    this.spindle(.123, .027, [0, 0, .078], this.orange);
    this.spindle(.105, .14, [0, 0, .159], this.white);

    this.upper = this.box([.46, .081, .092], [0, 0, 0], this.white);
    this.lower = this.box([.435, .073, .071], [0, 0, 0], this.white);
    this.motors = [this.spindle(.068, .121, [0, 0, 0], this.dark), this.spindle(.053, .108, [0, 0, 0], this.dark)];
    this.motorCaps = [this.spindle(.040, .127, [0, 0, 0], this.orange), this.spindle(.032, .114, [0, 0, 0], this.orange)];
    this.palm = this.spindle(.074, .042, [0, 0, 0], this.dark);
    this.wrist = this.spindle(.046, .072, [0, 0, 0], this.white);
    this.cameraCase = this.box([.043, .036, .029], [0, 0, 0], this.dark);
    this.cameraBracket = this.box([.082, .019, .018], [0, 0, 0], this.orange);
    this.cameraBracket.rotation.z = -.39;
    this.fingerMeshes = cell.fingers.map(finger => finger.map(link => {
      const distal = link.segment === 1;
      return {
        link,
        hinge: this.mesh(new T.SphereGeometry(distal ? .014 : .016, 12, 8), this.orange, [0, 0, 0]),
        segment: this.box([link.length, distal ? .024 : .020, distal ? .024 : .020], [0, 0, 0], distal ? this.rubber : this.white),
      };
    }));

    const [x, y] = cell.layout.basket;
    this.box([BASKET.x * 2, BASKET.y * 2, BASKET.floor], [x, y, BASKET.floor / 2], this.dark);
    for (const sign of [-1, 1]) {
      const wallX = x + sign * BASKET.x;
      const wallY = y + sign * BASKET.y;
      this.box([BASKET.wall, BASKET.y * 2, BASKET.rim], [wallX, y, BASKET.rim / 2], this.teal, BASKET_MASK);
      this.box([BASKET.x * 2, BASKET.wall, BASKET.rim], [x, wallY, BASKET.rim / 2], this.teal, BASKET_MASK);
      this.box([.019, BASKET.y * 2 + .018, .015], [wallX, y, BASKET.rim], this.teal, BASKET_MASK);
      this.box([BASKET.x * 2 + .018, .019, .015], [x, wallY, BASKET.rim], this.teal, BASKET_MASK);
    }
    const objects = [new T.SphereGeometry(.034, 30, 18), chamferedBlock(), new T.CylinderGeometry(.034, .034, .072, 20)];
    objects[2].rotateX(Math.PI / 2);
    this.itemMeshes = cell.items.map((item, i) => this.mesh(objects[i], material(item.color, .02), [0, 0, 0], item.mask));
    this.depositMeshes = Array.from({ length: 2 }, () => cell.items.map((_, i) => {
      const mesh = this.mesh(objects[i], this.itemMeshes[i].material, [0, 0, 0]);
      mesh.visible = false;
      return mesh;
    }));
    this.lastFeed = -Infinity;
  }

  sync(arm) {
    const [shoulder, elbow, wrist] = arm.points.map(values => V(...values));
    const yawAxis = V(-Math.sin(arm.yaw), Math.cos(arm.yaw), 0);
    for (const [mesh, start, end] of [[this.upper, shoulder, elbow], [this.lower, elbow, wrist]]) {
      mesh.position.copy(start).lerp(end, .5);
      mesh.quaternion.setFromUnitVectors(V(1, 0, 0), end.clone().sub(start).normalize());
    }
    for (const [i, position] of [shoulder, elbow].entries()) {
      for (const mesh of [this.motors[i], this.motorCaps[i]]) {
        mesh.position.copy(position);
        mesh.quaternion.setFromUnitVectors(Y, yawAxis);
      }
    }
    this.palm.position.copy(this.cell.palm.position);
    this.wrist.position.copy(this.palm.position).z += .038;
    this.toolEye.position.copy(this.palm.position).add(V(.115, -.047, .038));
    this.toolEye.lookAt(this.palm.position.clone().add(V(0, 0, -.16)));
    this.cameraCase.position.copy(this.toolEye.position).z += .019;
    this.cameraBracket.position.copy(this.palm.position).add(V(.072, -.029, .054));
    for (const finger of this.fingerMeshes) {
      for (const { link, hinge, segment } of finger) {
        hinge.position.copy(link.body.position);
        segment.quaternion.copy(link.body.quaternion);
        segment.position.copy(hinge.position).add(V(link.length / 2, 0, 0).applyQuaternion(segment.quaternion));
      }
    }
    for (const [i, item] of this.cell.items.entries()) {
      this.itemMeshes[i].position.copy(item.body.position);
      this.itemMeshes[i].quaternion.copy(item.body.quaternion);
    }
    for (const [i, meshes] of this.depositMeshes.entries()) {
      const deposit = this.cell.deposits[i];
      for (const [slot, mesh] of meshes.entries()) {
        mesh.visible = deposit?.id === this.cell.items[slot].id;
        if (!mesh.visible) continue;
        mesh.position.copy(deposit.body.position);
        mesh.quaternion.copy(deposit.body.quaternion);
      }
    }
  }

  scan() {
    for (const { mesh, mask } of this.meshes) mesh.material = this.masks[mask];
    this.grid.visible = false;
    this.world.background.set(0);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.world, this.overhead);
    this.renderer.readRenderTargetPixels(this.target, 0, 0, SCAN_SIZE, SCAN_SIZE, this.pixels);
    this.renderer.setRenderTarget(null);
    this.world.background.set(BG);
    this.grid.visible = true;
    for (const { mesh, surface } of this.meshes) mesh.material = surface;
    for (let y = 0; y < SCAN_SIZE; y++) {
      for (let x = 0; x < SCAN_SIZE; x++) {
        const offset = (y * SCAN_SIZE + x) * 4;
        const value = ((SCAN_SIZE - y - 1) * SCAN_SIZE + x) * 4;
        const id = +(this.pixels[offset] > 127) + 2 * (this.pixels[offset + 1] > 127) + 4 * (this.pixels[offset + 2] > 127);
        const [r, g, b] = this.palette[id] ?? this.palette[0];
        const display = this.sensorImage.data;
        display[value] = r;
        display[value + 1] = g;
        display[value + 2] = b;
        display[value + 3] = 255;
      }
    }
    this.sensor.putImageData(this.sensorImage, 0, 0);
    return measure(this.pixels);
  }

  renderFeed() {
    const [width, height] = WRIST_SIZE;
    this.toolEye.aspect = width / height;
    this.toolEye.updateProjectionMatrix();
    this.renderer.setRenderTarget(this.feedTarget);
    this.renderer.render(this.world, this.toolEye);
    this.renderer.readRenderTargetPixels(this.feedTarget, 0, 0, width, height, this.feedPixels);
    this.renderer.setRenderTarget(null);
    const stride = width * 4;
    for (let row = 0; row < height; row++) {
      const opposite = (height - row - 1) * stride;
      this.feedImage.data.set(this.feedPixels.subarray(opposite, opposite + stride), row * stride);
    }
    this.feed.putImageData(this.feedImage, 0, 0);
  }

  render(now, paused) {
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.eye.left = -.62 * width / height;
      this.eye.right = .62 * width / height;
      this.eye.top = .62;
      this.eye.bottom = -.62;
      this.eye.updateProjectionMatrix();
    }
    if (this.lastFeed === -Infinity || (!paused && now - this.lastFeed > 105)) {
      this.renderFeed();
      this.lastFeed = now;
    }
    this.controls.enabled = !this.top && !this.wristView;
    if (this.controls.enabled) this.controls.update();
    if (this.wristView) {
      this.toolEye.aspect = width / height;
      this.toolEye.updateProjectionMatrix();
    }
    this.renderer.render(this.world, this.wristView ? this.toolEye : this.top ? this.eye : this.camera);
  }
}
