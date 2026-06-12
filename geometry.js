// Géométrie — conversion polaire → cartésien + calculs de plan

export function polarToXY(distanceM, angleDeg) {
  // Convention : 0° = Nord (haut), sens horaire
  // On convertit en mathématique standard pour canvas
  const rad = (90 - angleDeg) * Math.PI / 180;
  return {
    x: distanceM * Math.cos(rad),
    y: distanceM * Math.sin(rad)
  };
}

export function computeArea(points) {
  // Formule du lacet (Shoelace)
  if (points.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].y;
    area -= points[j].x * points[i].y;
  }
  return Math.abs(area) / 2;
}

export function computePerimeter(points) {
  if (points.length < 2) return 0;
  let perim = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const dx = points[j].x - points[i].x;
    const dy = points[j].y - points[i].y;
    perim += Math.sqrt(dx * dx + dy * dy);
  }
  return perim;
}

export function segmentLength(p1, p2) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function exportSVG(points, projectName = 'Pièce') {
  if (!points.length) return null;
  const pad = 60;
  const xs = points.map(p => p.x).concat([0]);
  const ys = points.map(p => p.y).concat([0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const rangeX = maxX - minX || 1, rangeY = maxY - minY || 1;
  const scale = Math.min(600 / rangeX, 500 / rangeY);
  const W = rangeX * scale + 2 * pad;
  const H = rangeY * scale + 2 * pad;
  const toX = x => ((x - minX) * scale + pad).toFixed(2);
  const toY = y => ((maxY - y) * scale + pad).toFixed(2);
  const area = computeArea(points);
  const perim = computePerimeter(points);

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.x)},${toY(p.y)}`).join(' ') + ' Z';

  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0) + 60}" viewBox="0 0 ${W.toFixed(0)} ${(H + 60).toFixed(0)}">
<style>text{font-family:system-ui,sans-serif}</style>
<rect width="100%" height="100%" fill="white"/>
<!-- Grille -->
`;

  // Grille métrique
  const gridStep = rangeX > 10 ? 2 : rangeX > 5 ? 1 : 0.5;
  const gx0 = Math.floor(minX / gridStep) * gridStep;
  for (let gx = gx0; gx <= maxX + gridStep; gx += gridStep) {
    const sx = toX(gx);
    svg += `<line x1="${sx}" y1="${pad}" x2="${sx}" y2="${H - pad}" stroke="#e0e0e0" stroke-width="0.5"/>
<text x="${sx}" y="${H - pad + 14}" text-anchor="middle" font-size="9" fill="#999">${gx.toFixed(1)}m</text>\n`;
  }
  const gy0 = Math.floor(minY / gridStep) * gridStep;
  for (let gy = gy0; gy <= maxY + gridStep; gy += gridStep) {
    const sy = toY(gy);
    svg += `<line x1="${pad}" y1="${sy}" x2="${W - pad}" y2="${sy}" stroke="#e0e0e0" stroke-width="0.5"/>
<text x="${pad - 4}" y="${sy}" text-anchor="end" dominant-baseline="middle" font-size="9" fill="#999">${gy.toFixed(1)}m</text>\n`;
  }

  // Plan
  svg += `<path d="${pathD}" fill="#EBF4FF" stroke="#185FA5" stroke-width="2" stroke-linejoin="round"/>\n`;

  // Dimensions des segments
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const mx = ((parseFloat(toX(points[i].x)) + parseFloat(toX(points[j].x))) / 2).toFixed(1);
    const my = ((parseFloat(toY(points[i].y)) + parseFloat(toY(points[j].y))) / 2).toFixed(1);
    const len = segmentLength(points[i], points[j]);
    svg += `<rect x="${(parseFloat(mx) - 18).toFixed(1)}" y="${(parseFloat(my) - 8).toFixed(1)}" width="36" height="13" rx="3" fill="white" fill-opacity="0.85"/>
<text x="${mx}" y="${my}" text-anchor="middle" dominant-baseline="middle" font-size="9" font-weight="500" fill="#185FA5">${len.toFixed(2)}m</text>\n`;
  }

  // Points
  const COLORS = ['#185FA5','#1D9E75','#D85A30','#D4537E','#7F77DD','#BA7517'];
  points.forEach((p, i) => {
    const color = COLORS[i % COLORS.length];
    svg += `<circle cx="${toX(p.x)}" cy="${toY(p.y)}" r="5" fill="${color}" stroke="white" stroke-width="1.5"/>
<text x="${(parseFloat(toX(p.x)) + 9).toFixed(1)}" y="${(parseFloat(toY(p.y)) - 4).toFixed(1)}" font-size="11" font-weight="bold" fill="${color}">${p.label}</text>
<text x="${(parseFloat(toX(p.x)) + 9).toFixed(1)}" y="${(parseFloat(toY(p.y)) + 8).toFixed(1)}" font-size="8" fill="#888">${p.distance.toFixed(3)}m @ ${p.angle.toFixed(1)}°</text>\n`;
  });

  // Trépied
  const ox = toX(0), oy = toY(0);
  svg += `<circle cx="${ox}" cy="${oy}" r="7" fill="#D85A30" stroke="white" stroke-width="2"/>
<text x="${(parseFloat(ox) + 11).toFixed(1)}" y="${oy}" dominant-baseline="middle" font-size="10" font-weight="bold" fill="#993C1D">Trépied</text>\n`;

  // Légende bas
  svg += `<rect x="0" y="${H}" width="${W.toFixed(0)}" height="60" fill="#f8f8f8"/>
<text x="${pad}" y="${H + 18}" font-size="13" font-weight="600" fill="#1a1a1a">${projectName}</text>
<text x="${pad}" y="${H + 34}" font-size="10" fill="#555">Superficie : ${area.toFixed(2)} m²   Périmètre : ${perim.toFixed(2)} m   Points : ${points.length}</text>
<text x="${pad}" y="${H + 50}" font-size="9" fill="#999">Généré par LaserMapper PWA — ${new Date().toLocaleDateString('fr-CA')}</text>\n`;

  svg += `</svg>`;
  return svg;
}

export function exportCSV(points) {
  let csv = 'Étiquette,Distance(m),Angle(°),X(m),Y(m)\n';
  csv += 'Trépied,0.000,0.0,0.0000,0.0000\n';
  points.forEach(p => {
    csv += `${p.label},${p.distance.toFixed(4)},${p.angle.toFixed(2)},${p.x.toFixed(4)},${p.y.toFixed(4)}\n`;
  });
  return csv;
}

export function exportDXF(points) {
  // DXF minimal (AutoCAD R12 ASCII) — LWPOLYLINE fermée
  let dxf = `0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n`;
  dxf += `0\nLWPOLYLINE\n8\nPLAN\n70\n1\n90\n${points.length}\n`;
  points.forEach(p => {
    dxf += `10\n${p.x.toFixed(4)}\n20\n${p.y.toFixed(4)}\n`;
  });
  dxf += `0\n`;
  // Trépied comme point
  dxf += `0\nPOINT\n8\nTREPIED\n10\n0.0000\n20\n0.0000\n`;
  // Labels
  points.forEach(p => {
    dxf += `0\nTEXT\n8\nETIQUETTES\n10\n${(p.x + 0.05).toFixed(4)}\n20\n${(p.y + 0.05).toFixed(4)}\n40\n0.1\n1\n${p.label}\n`;
  });
  dxf += `0\nENDSEC\n0\nEOF\n`;
  return dxf;
}
