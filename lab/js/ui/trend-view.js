// UrsaLadder Workbench — Live Trend (4 analog pens + 2 digital pens from sim.trend.samples)

const ANALOG = [
  { key: 'hz',   chk: 'trendChkHz',   label: 'VFD_2 Hz',     unit: 'Hz', min: 0, max: 60,  color: '#22c55e', dp: 1 },
  { key: 'amps', chk: 'trendChkAmps', label: 'Output Amps',  unit: 'A',  min: 0, max: 25,  color: '#eab308', dp: 1 },
  { key: 'bus',  chk: 'trendChkBus',  label: 'DC Bus V',     unit: 'V',  min: 0, max: 800, color: '#60a5fa', dp: 0 },
  { key: 'tank', chk: 'trendChkTank', label: 'Tank Level %', unit: '%',  min: 0, max: 100, color: '#38bdf8', dp: 0 },
];

const DIGITAL = [
  { key: 'run',    label: 'Conv_Run_Cmd', color: '#22c55e' },
  { key: 'beacon', label: 'Beacon_Light', color: '#eab308' },
];

const SLOTS = 200;
const FONT = '10px ui-monospace, SFMono-Regular, Consolas, monospace';

export function initTrendView(sim) {
  const $ = id => document.getElementById(id);
  const viewport = $('trendViewport');
  const canvas = $('trendCanvas');
  const ctx = canvas.getContext('2d');

  let cssW = 0;
  let cssH = 0;
  let dpr = 1;

  // Backing store follows the CSS size × devicePixelRatio; a hidden tab measures 0 and is skipped
  function syncCanvasSize() {
    cssW = viewport.clientWidth;
    cssH = viewport.clientHeight;
    if (cssW < 40 || cssH < 40) return false;
    dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return true;
  }

  function hLine(y, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(cssW, Math.round(y) + 0.5);
    ctx.stroke();
  }

  // Newest sample sits on the right edge; history scrolls left
  function drawTrace(samples, yOf, color, square) {
    if (!samples.length) return;
    const step = cssW / (SLOTS - 1);
    const x0 = cssW - (samples.length - 1) * step;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let prevY = yOf(samples[0]);
    ctx.moveTo(x0, prevY);
    for (let i = 1; i < samples.length; i++) {
      const x = x0 + i * step;
      const y = yOf(samples[i]);
      if (square) ctx.lineTo(x, prevY);
      ctx.lineTo(x, y);
      prevY = y;
    }
    ctx.stroke();
  }

  // Right-aligned live values, one row per enabled pen
  function drawLegend(rows) {
    if (!rows.length) return;
    ctx.font = FONT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const w = Math.max(...rows.map(r => ctx.measureText(r.text).width)) + 12;
    ctx.fillStyle = 'rgba(12, 14, 18, 0.82)';
    ctx.fillRect(cssW - w - 4, 4, w, rows.length * 13 + 4);
    rows.forEach((r, i) => {
      ctx.fillStyle = r.color;
      ctx.fillText(r.text, cssW - 10, 12.5 + i * 13);
    });
  }

  function renderTrend() {
    if (!syncCanvasSize()) return;
    const samples = sim.trend.samples.slice(-SLOTS);
    const last = samples[samples.length - 1];

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0c0e12';
    ctx.fillRect(0, 0, cssW, cssH);

    // Analog band: upper 74%
    const aTop = 4;
    const aBot = cssH * 0.74;
    for (let i = 0; i <= 4; i++) {
      hLine(aTop + (aBot - aTop) * i / 4, 'rgba(148, 163, 184, 0.14)');
    }

    const legend = [];
    for (const pen of ANALOG) {
      if (!$(pen.chk).checked) continue;
      const yOf = s => {
        const f = Math.min(1, Math.max(0, ((s[pen.key] || 0) - pen.min) / (pen.max - pen.min)));
        return aBot - f * (aBot - aTop);
      };
      drawTrace(samples, yOf, pen.color, false);
      const val = last ? (last[pen.key] || 0).toFixed(pen.dp) : '--';
      legend.push({ color: pen.color, text: `${pen.label} (${pen.min}–${pen.max}): ${val} ${pen.unit}` });
    }

    // Digital band: bottom 22%, one square-wave lane per bit
    if ($('trendChkDig').checked) {
      const dTop = cssH * 0.78;
      const laneH = (cssH - dTop) / DIGITAL.length;
      hLine(dTop - cssH * 0.02, 'rgba(148, 163, 184, 0.25)');
      DIGITAL.forEach((pen, i) => {
        const hi = dTop + i * laneH + 3;
        const lo = dTop + (i + 1) * laneH - 4;
        drawTrace(samples, s => (s[pen.key] ? hi : lo), pen.color, true);
        ctx.font = FONT;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pen.color;
        ctx.fillText(`${pen.label}: ${last ? (last[pen.key] ? 1 : 0) : '--'}`, 6, (hi + lo) / 2);
      });
    }

    drawLegend(legend);
  }

  for (const id of [...ANALOG.map(p => p.chk), 'trendChkDig']) {
    $(id).addEventListener('change', renderTrend);
  }
  $('btnClearTrend').addEventListener('click', () => {
    sim.trend.samples.length = 0;
    renderTrend();
  });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => renderTrend()).observe(viewport);
  }
  window.addEventListener('resize', renderTrend); // also catches DPR changes (browser zoom)
  renderTrend();

  return { renderTrend };
}
