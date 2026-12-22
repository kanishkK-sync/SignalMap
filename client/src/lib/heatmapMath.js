/**
 * SignalMap Heatmap Mathematics Library
 * Inverse Distance Weighting (IDW) interpolation for Wi-Fi signal heatmaps
 */

// Convert signal percentage to dBm
export function signalPercentToDbm(signalPercent) {
  return Math.round((signalPercent / 2) - 100);
}

// Convert dBm to signal percentage
export function dbmToSignalPercent(dbm) {
  return Math.round(Math.max(0, Math.min(100, (dbm + 100) * 2)));
}

// Get quality label and color class from signal percentage
export function getSignalQuality(signalPercent) {
  if (signalPercent >= 80) return { label: 'Excellent', colorClass: 'quality-excellent', color: '#10b981' };
  if (signalPercent >= 60) return { label: 'Good', colorClass: 'quality-good', color: '#84cc16' };
  if (signalPercent >= 40) return { label: 'Fair', colorClass: 'quality-fair', color: '#f59e0b' };
  return { label: 'Weak', colorClass: 'quality-weak', color: '#ef4444' };
}

// Interpolate color between two hex colors
function lerpColor(color1, color2, t) {
  const c1 = hexToRgb(color1);
  const c2 = hexToRgb(color2);
  if (!c1 || !c2) return color1;
  const r = Math.round(c1.r + (c2.r - c1.r) * t);
  const g = Math.round(c1.g + (c2.g - c1.g) * t);
  const b = Math.round(c1.b + (c2.b - c1.b) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

// Color stops for heatmap gradient (Weak -> Fair -> Good -> Excellent)
const HEATMAP_COLOR_STOPS = [
  { value: 0, color: '#ef4444' },    // Red - Weak
  { value: 40, color: '#f59e0b' },   // Amber - Fair
  { value: 60, color: '#84cc16' },   // Lime - Good
  { value: 80, color: '#10b981' },   // Emerald - Excellent
  { value: 100, color: '#059669' },  // Dark Emerald
];

// Get color for a signal percentage from gradient
export function getHeatmapColor(signalPercent) {
  // Clamp value
  const clamped = Math.max(0, Math.min(100, signalPercent));

  // Find the two stops to interpolate between
  for (let i = 0; i < HEATMAP_COLOR_STOPS.length - 1; i++) {
    const stop1 = HEATMAP_COLOR_STOPS[i];
    const stop2 = HEATMAP_COLOR_STOPS[i + 1];
    if (clamped >= stop1.value && clamped <= stop2.value) {
      const t = (clamped - stop1.value) / (stop2.value - stop1.value);
      return lerpColor(stop1.color, stop2.color, t);
    }
  }

  // Fallback
  return clamped >= 80 ? HEATMAP_COLOR_STOPS[4].color : HEATMAP_COLOR_STOPS[0].color;
}

// Calculate Euclidean distance between two points
function distance(p1, p2) {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Inverse Distance Weighting (IDW) interpolation
 * @param {Array} points - Array of {x, y, signalPercent} sample points
 * @param {number} targetX - Target X coordinate
 * @param {number} targetY - Target Y coordinate
 * @param {number} power - IDW power parameter (default 2)
 * @param {number} maxDistance - Maximum distance to consider (default Infinity)
 * @returns {number} Interpolated signal percentage (0-100)
 */
export function idwInterpolate(points, targetX, targetY, power = 2, maxDistance = Infinity) {
  if (points.length === 0) return 0;
  if (points.length === 1) return points[0].signalPercent;

  let weightedSum = 0;
  let weightSum = 0;

  for (const point of points) {
    const d = distance({ x: targetX, y: targetY }, point);
    if (d > maxDistance) continue;

    // If we're exactly at a sample point, return its value directly
    if (d === 0) return point.signalPercent;

    const weight = 1 / Math.pow(d, power);
    weightedSum += point.signalPercent * weight;
    weightSum += weight;
  }

  if (weightSum === 0) return 0;
  return Math.round(weightedSum / weightSum);
}

/**
 * Generate heatmap grid data for canvas rendering
 * @param {Array} points - Sample points with {x, y, signalPercent}
 * @param {number} width - Canvas width
 * @param {number} height - Canvas height
 * @param {number} cellSize - Grid cell size in pixels (smaller = higher quality, slower)
 * @param {number} power - IDW power parameter
 * @returns {ImageData} ImageData object for canvas putImageData
 */
export function generateHeatmapGrid(points, width, height, cellSize = 4, power = 2) {
  if (points.length < 2) {
    // Return transparent ImageData
    const imageData = new ImageData(width, height);
    return imageData;
  }

  const imageData = new ImageData(width, height);
  const data = imageData.data;

  // Calculate bounding box of points for optimization
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  // Add padding
  const padding = Math.max(width, height) * 0.1;
  minX = Math.max(0, minX - padding);
  maxX = Math.min(width, maxX + padding);
  minY = Math.max(0, minY - padding);
  maxY = Math.min(height, maxY + padding);

  // Pre-calculate max distance for optimization
  const maxDist = Math.sqrt(
    Math.pow(maxX - minX, 2) + Math.pow(maxY - minY, 2)
  ) * 1.5;

  for (let y = 0; y < height; y += cellSize) {
    for (let x = 0; x < width; x += cellSize) {
      // Skip areas far from any sample point
      const signalPercent = idwInterpolate(points, x, y, power, maxDist);
      const color = getHeatmapColor(signalPercent);
      const rgb = hexToRgb(color);

      if (rgb) {
        // Calculate opacity based on distance to nearest point
        let minDist = Infinity;
        for (const p of points) {
          const d = distance({ x, y }, p);
          minDist = Math.min(minDist, d);
        }
        // Fade out far from points
        const opacity = Math.max(0, Math.min(1, 1 - (minDist / maxDist) * 0.8));

        const idx = (y * width + x) * 4;
        for (let dy = 0; dy < cellSize && y + dy < height; dy++) {
          for (let dx = 0; dx < cellSize && x + dx < width; dx++) {
            const pixelIdx = ((y + dy) * width + (x + dx)) * 4;
            data[pixelIdx] = rgb.r;
            data[pixelIdx + 1] = rgb.g;
            data[pixelIdx + 2] = rgb.b;
            data[pixelIdx + 3] = Math.round(opacity * 180); // Max ~70% opacity
          }
        }
      }
    }
  }

  return imageData;
}

/**
 * Find best and weakest spots from sample points
 * @param {Array} points - Sample points with {x, y, signalPercent, label}
 * @returns {Object} {best, weakest} with point data
 */
export function findExtremeSpots(points) {
  if (points.length === 0) return { best: null, weakest: null };

  let best = points[0];
  let weakest = points[0];

  for (const point of points) {
    if (point.signalPercent > best.signalPercent) best = point;
    if (point.signalPercent < weakest.signalPercent) weakest = point;
  }

  return { best, weakest };
}

/**
 * Average multiple signal readings for stability
 * @param {Array} readings - Array of signalPercent values
 * @returns {number} Averaged signal percentage
 */
export function averageReadings(readings) {
  if (readings.length === 0) return 0;
  const sum = readings.reduce((a, b) => a + b, 0);
  return Math.round(sum / readings.length);
}

export default {
  signalPercentToDbm,
  dbmToSignalPercent,
  getSignalQuality,
  getHeatmapColor,
  idwInterpolate,
  generateHeatmapGrid,
  findExtremeSpots,
  averageReadings,
};