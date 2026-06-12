// Moteur de rendu canvas 2D
import { segmentLength } from './geometry.js';

const COLORS = ['#185FA5','#1D9E75','#D85A30','#D4537E','#7F77DD','#BA7517','#639922','#993556'];

export function getColor(index) {
  return COLORS[index % COLORS.length];
}

export function drawPlan(canvas, points, options = {}) {
  const {
    mode = 'walls',       // 'points' | 'walls' | 'filled'
    darkMode = false,
    showDimensions = true,
    showGrid = true,
    pendingAngle = null   // ligne de visée en cours (degrés)
  } = options;

  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  // Thème
  const theme = {
    grid:   darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)',
    gridLbl:darkMode ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.4)',
    axis:   darkMode ? 'rgba(255,255,255,0.2)'  : 'rgba(0,0,0,0.15)',
    wall:   '#185FA5',
    fill:   darkMode ? 'rgba(55,138,221,0.18)'  : 'rgba(24,95,165,0.1)',
    dim:    darkMode ? '#7ab8f5'                 : '#185FA5',
    origin: '#D85A30',
    text:   darkMode ? '#f0f0f0' : '#1a1a1a',
    sight:  'rgba(255,180,0,0.6)'
  };

  const pad = 40 * dpr;
  const allX = points.map(p => p.x).concat([0]);
  const allY = points.map(p => p.y).concat([0]);
  const minX = Math.min(...allX), maxX = Math.max(...allX);
  const minY = Math.min(...allY), maxY = Math.max(...allY);
  const rangeX = maxX - minX || 5;
  const rangeY = maxY - minY || 5;
  const scaleX = (W - 2 * pad) / rangeX;
  const scaleY = (H - 2 * pad) / rangeY;
  const scale  = Math.min(scaleX, scaleY) * 0.82;
  const offX   = W / 2 - ((minX + maxX) / 2) * scale;
  const offY   = H / 2 + ((minY + maxY) / 2) * scale;

  const sx = x  =>  x * scale + offX;
  const sy = y  => -y * scale + offY;

  // Grille
  if (showGrid) {
    const gridStep = scale / dpr > 80 ? 0.5 : scale / dpr > 40 ? 1 : 2;
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 0.5;
    ctx.setLineDash([]);
    const gx0 = Math.floor(minX / gridStep) * gridStep;
    for (let gx = gx0; gx <= maxX + gridStep; gx += gridStep) {
      ctx.beginPath(); ctx.moveTo(sx(gx), 0); ctx.lineTo(sx(gx), H); ctx.stroke();
      ctx.fillStyle = theme.gridLbl;
      ctx.font = `${9 * dpr}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText(gx.toFixed(1) + 'm', sx(gx), H - 6 * dpr);
    }
    const gy0 = Math.floor(minY / gridStep) * gridStep;
    for (let gy = gy0; gy <= maxY + gridStep; gy += gridStep) {
      ctx.beginPath(); ctx.moveTo(0, sy(gy)); ctx.lineTo(W, sy(gy)); ctx.stroke();
      ctx.fillStyle = theme.gridLbl;
      ctx.font = `${9 * dpr}px system-ui`;
      ctx.textAlign = 'right';
      ctx.fillText(gy.toFixed(1), pad - 2, sy(gy) - 2 * dpr);
    }
  }

  // Axes origine
  ctx.strokeStyle = theme.axis;
  ctx.lineWidth = 1;
  ctx.setLineDash([4 * dpr, 4 * dpr]);
  ctx.beginPath(); ctx.moveTo(sx(0) - 12 * dpr, sy(0)); ctx.lineTo(sx(0) + 12 * dpr, sy(0)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx(0), sy(0) - 12 * dpr); ctx.lineTo(sx(0), sy(0) + 12 * dpr); ctx.stroke();
  ctx.setLineDash([]);

  // Ligne de visée (angle en attente)
  if (pendingAngle !== null) {
    const rad = (90 - pendingAngle) * Math.PI / 180;
    const len = Math.max(rangeX, rangeY) * scale * 1.5;
    ctx.strokeStyle = theme.sight;
    ctx.lineWidth = 1.5 * dpr;
    ctx.setLineDash([6 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(sx(0), sy(0));
    ctx.lineTo(sx(0) + Math.cos(rad) * len, sy(0) - Math.sin(rad) * len);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Contour
  if (points.length > 1) {
    if (mode === 'filled' && points.length > 2) {
      ctx.beginPath();
      ctx.moveTo(sx(points[0].x), sy(points[0].y));
      for (let i = 1; i < points.length; i++) ctx.lineTo(sx(points[i].x), sy(points[i].y));
      ctx.closePath();
      ctx.fillStyle = theme.fill;
      ctx.fill();
    }
    if (mode !== 'points') {
      ctx.strokeStyle = theme.wall;
      ctx.lineWidth = 2 * dpr;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(sx(points[0].x), sy(points[0].y));
      for (let i = 1; i < points.length; i++) ctx.lineTo(sx(points[i].x), sy(points[i].y));
      if (mode === 'filled') ctx.closePath();
      ctx.stroke();
    }

    // Dimensions segments
    if (showDimensions && mode !== 'points') {
      const n = mode === 'walls' ? points.length - 1 : points.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % points.length;
        const ax = sx(points[i].x), ay = sy(points[i].y);
        const bx = sx(points[j].x), by = sy(points[j].y);
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        const len = segmentLength(points[i], points[j]);
        const fs = 10 * dpr;
        ctx.font = `${fs}px system-ui`;
        const tw = ctx.measureText(len.toFixed(2) + 'm').width;
        ctx.fillStyle = darkMode ? 'rgba(20,20,30,0.75)' : 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.roundRect(mx - tw / 2 - 4, my - fs / 2 - 3, tw + 8, fs + 6, 3);
        ctx.fill();
        ctx.fillStyle = theme.dim;
        ctx.textAlign = 'center';
        ctx.fillText(len.toFixed(2) + 'm', mx, my + fs / 2 - 1);
      }
    }
  }

  // Points relevés
  points.forEach((p, i) => {
    const px = sx(p.x), py = sy(p.y);
    const color = getColor(i);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(px, py, 5 * dpr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = darkMode ? '#1a1a2e' : '#ffffff';
    ctx.lineWidth = 1.5 * dpr; ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `bold ${12 * dpr}px system-ui`;
    ctx.textAlign = 'left';
    ctx.fillText(p.label, px + 8 * dpr, py - 5 * dpr);
  });

  // Trépied (origine)
  const ox = sx(0), oy = sy(0);
  ctx.fillStyle = theme.origin;
  ctx.beginPath(); ctx.arc(ox, oy, 7 * dpr, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = darkMode ? '#1a1a2e' : '#ffffff';
  ctx.lineWidth = 2 * dpr; ctx.stroke();

  // Nord (flèche)
  ctx.strokeStyle = theme.axis;
  ctx.lineWidth = 1.5 * dpr;
  ctx.fillStyle = theme.gridLbl;
  ctx.font = `bold ${10 * dpr}px system-ui`;
  ctx.textAlign = 'center';
  const nx = W - 20 * dpr, ny = 28 * dpr;
  ctx.beginPath();
  ctx.moveTo(nx, ny + 8 * dpr); ctx.lineTo(nx, ny - 8 * dpr);
  ctx.moveTo(nx - 4 * dpr, ny - 4 * dpr); ctx.lineTo(nx, ny - 10 * dpr); ctx.lineTo(nx + 4 * dpr, ny - 4 * dpr);
  ctx.stroke();
  ctx.fillText('N', nx, ny + 20 * dpr);
}
