/* A pen line with loops: thin going up, thick coming down. */

/** Points of one loop that starts and ends at x and y. */
function loop(x, y, up, radius) {
  return Array.from({ length: 41 }, (_, i) => {
    const angle = i / 40 * Math.PI * 2, lift = (1 - Math.cos(angle)) / 2;
    return [x + radius * Math.sin(angle) * (0.6 + 0.5 * lift) + radius * (i / 40 - 0.5) * 0.8, y - (up ? 1 : -1) * radius * 2.6 * lift];
  });
}

/** Outline of a pen stroke along the points. */
function stroke(points, width) {
  const left = [], right = [];
  points.forEach(([x, y], i) => {
    const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i + 1)];
    const dx = after[0] - before[0], dy = after[1] - before[1], length = Math.hypot(dx, dy) || 1;
    const half = width * (0.62 + 1.05 * Math.max(0, dy / length)) / 2;
    left.push(`${(x - dy / length * half).toFixed(1)} ${(y + dx / length * half).toFixed(1)}`);
    right.push(`${(x + dy / length * half).toFixed(1)} ${(y - dx / length * half).toFixed(1)}`);
  });
  return `M${left.join("L")}L${right.reverse().join("L")}Z`;
}
