// The visual mesh and contact hull share this 6 mm chamfer.
const half = [.034, .031, .033];
const bevel = .006;
const sides = [-1, 1];
const dot = (u, v) => u.reduce((sum, value, i) => sum + value * v[i], 0);
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

export const blockVertices = [];
const normals = [];
for (const x of sides) {
  for (const y of sides) {
    for (const z of sides) {
      [0, 1, 2].forEach(axis => blockVertices.push([x, y, z].map((sign, i) => sign * (half[i] - (axis === i ? 0 : bevel)))));
    }
  }
}
for (const x of [-1, 0, 1]) {
  for (const y of [-1, 0, 1]) {
    for (const z of [-1, 0, 1]) if (x || y || z) normals.push([x, y, z]);
  }
}

export const blockFaces = normals.map(normal => {
  const support = Math.max(...blockVertices.map(vertex => dot(vertex, normal)));
  const face = blockVertices.map((vertex, index) => Math.abs(dot(vertex, normal) - support) < 1e-8 ? index : -1).filter(index => index >= 0);
  const center = half.map((_, i) => face.reduce((sum, index) => sum + blockVertices[index][i], 0) / face.length);
  const tangent = blockVertices[face[0]].map((value, i) => value - center[i]);
  const bitangent = cross(normal, tangent);
  const angle = index => {
    const relative = blockVertices[index].map((value, i) => value - center[i]);
    return Math.atan2(dot(relative, bitangent), dot(relative, tangent));
  };
  return face.sort((a, b) => angle(a) - angle(b));
});
