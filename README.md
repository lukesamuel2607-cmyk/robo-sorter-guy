# Sort Cell

[click link play](https://lukesamuel2607-cmyk.github.io/robo-sorter-guy/)

Sort Cell is a browser simulation of a 3D robot arm that finds, picks up, and sorts three workpieces into a basket. The three-finger gripper has two powered hinges per finger. It holds workpieces by gripping them against gravity, then releases them to fall and settle in the basket.

## Run

Open the standalone `Sort Cell.html` demo in a desktop browser with WebGL 2. The cycle starts automatically. Drag to orbit and scroll to zoom. **C** switches to overhead view, **W** expands the live wrist camera, **Space** pauses, and **R** generates a new layout.

**Mode: Batch** sorts the starting three shapes and stops. Click it to switch to **Infinite** and restart the cycle. Each confirmed drop feeds a new matching workpiece onto the table. The basket clears after every three deposits so the arm can keep running.

Click **Grip: Normal** or press **G** to switch to **Loose**. The first carry of each sphere and block uses lower finger force and a looser hold. The arm detects slips through contact loss, returns to scan, and uses a firmer grip on the retry. The workpiece panel reports drops and recoveries.

To build the standalone page from source, install Node.js and run:

```sh
npm ci
npm test
npm run build
```

Open `dist/sort-cell.html` in the browser. The bundle includes its dependencies and runs offline.

## How it works

- **Find.** An orthographic camera renders an occlusion-aware color mask. The vision module estimates the workpiece centers and basket rim from the pixels. It searches for the basket again after lifting each item. The overhead panel shows the most recent scan. A separate live camera sits on the wrist and looks down past the fingertips.
- **Move.** Analytic inverse kinematics positions the shoulder and elbow in 3D. The wrist holds a fixed downward orientation. Smooth trajectories lift the workpiece above the table before moving laterally.
- **Grasp.** Cannon-es simulates gravity, collisions, friction, and the six finger hinges at 240 Hz. Torque-limited motors curl each finger independently, so contacts can stop one segment while its neighbor keeps curling. No temporary attachment or weld is created between a workpiece and the gripper.
- **Verify.** The controller confirms contact before lifting and recenters the held item over the drop point. A placement counts only when the whole workpiece footprint fits inside the rim and the piece settles below it. The arm rescans and retries slips and missed placements. The block's collision hull matches its beveled mesh.

The camera uses a synthetic, color-coded mask from the renderer. The arm's main links follow a kinematic model while the fingers and workpieces are dynamic. Collision shapes and friction are simplified for tabletop simulation.

`physics.mjs` defines the workcell, `cycle.mjs` handles autonomous sequencing, `vision.mjs` processes pixels, and `scene.mjs` and `app.mjs` render the simulation and display telemetry.
