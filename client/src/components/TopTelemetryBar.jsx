import { useState, useEffect, useCallback } from 'react';
import { getSignalQuality, signalPercentToDbm } from '../lib/heatmapMath';

export default function TopTelemetryBar({
  onLiveData,
  mockMode,
  setMockMode,
  averagingEnabled,
  setAveragingEnabled
}) {
  const [telemetry, setTelemetry] = useState(null);
  const [polling, setPolling] = useState(true);
  const [error, setError] = useState(null);
  const [history, setHistory] = useState([]);

  // Fetch live telemetry
  const fetchTelemetry = useCallback(async () => {
    try {
      const url = mockMode ? '/api/wifi/live?mock=true' : '/api/wifi/live';
      const res = await fetch(url);
      const data = await res.json();

      if (data.connected) {
        setTelemetry(data);
        setError(null);
        // Keep last 60 readings for mini sparkline
        setHistory(prev => [...prev.slice(-59), data.signalPercent]);
        if (onLiveData) onLiveData(data);
      } else {
        setTelemetry({ connected: false, error: data.error });
        setError(data.error);
      }
    } catch (err) {
      setError('Failed to fetch telemetry');
      setTelemetry({ connected: false, error: err.message });
    }
  }, [mockMode, onLiveData]);

  // Poll every 1000ms
  useEffect(() => {
    if (!polling) return;
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 1000);
    return () => clearInterval(interval);
  }, [polling, fetchTelemetry]);

  // Initial fetch
  useEffect(() => {
    fetchTelemetry();
  }, [fetchTelemetry, mockMode]);

  if (!telemetry) {
    return (
      <div className="glass-panel p-4 animate-pulse">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="h-8 w-48 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />
            <div className="h-8 w-32 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />
            <div className="h-8 w-24 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-20 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />
            <div className="h-8 w-20 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!telemetry.connected) {
    return (
      <div className="glass-panel p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span className="font-medium">Wi-Fi Disconnected</span>
            {telemetry.error && <span className="text-sm text-gray-500 dark:text-gray-400">{telemetry.error}</span>}
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={mockMode}
                onChange={(e) => setMockMode(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-signal-excellent focus:ring-signal-excellent"
              />
              Mock Mode
            </label>
            <button
              onClick={() => setPolling(!polling)}
              className="btn-secondary text-sm"
            >
              {polling ? 'Pause' : 'Resume'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const quality = getSignalQuality(telemetry.signalPercent);
  const dbm = signalPercentToDbm(telemetry.signalPercent);

  return (
    <div className="glass-panel p-4 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Main telemetry */}
        <div className="flex flex-wrap items-center gap-6 min-w-0 flex-1">
          {/* SSID & Band */}
          <div className="flex items-center gap-3">
            <div className="p-2 bg-signal-excellent/10 rounded-xl">
              <svg className="w-5 h-5 text-signal-excellent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-gray-900 dark:text-gray-100 truncate max-w-xs">{telemetry.ssid}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 font-mono tabular-nums">
                {telemetry.band} • Ch {telemetry.channel} • {telemetry.radioType}
              </p>
            </div>
          </div>

          {/* Signal Strength */}
          <div className="flex items-center gap-3 border-l border-gray-200 dark:border-gray-700 pl-4">
            <div className="text-center">
              <p className="text-2xl font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                {telemetry.signalPercent}%
              </p>
              <p className="text-xs font-mono tabular-nums text-gray-500 dark:text-gray-400">
                {dbm} dBm
              </p>
            </div>
            <span className={`quality-pill ${quality.colorClass}`}>
              {quality.label}
            </span>
          </div>

          {/* Link Speed */}
          <div className="flex items-center gap-3 border-l border-gray-200 dark:border-gray-700 pl-4">
            <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-xl">
              <svg className="w-5 h-5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <div>
              <p className="font-semibold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                {telemetry.receiveRateMbps || telemetry.transmitRateMbps || '—'} Mbps
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">Link Speed</p>
            </div>
          </div>

          {/* BSSID */}
          <div className="hidden sm:block border-l border-gray-200 dark:border-gray-700 pl-4">
            <p className="text-xs text-gray-500 dark:text-gray-400 font-mono tabular-nums">
              {telemetry.bssid}
            </p>
          </div>
        </div>

        {/* Controls - Mock, 3s Avg, Pause/Resume */}
        <div className="flex items-center gap-2">
          {/* Mock Mode Toggle */}
          <button
            onClick={() => setMockMode(!mockMode)}
            className={`glass-card px-3 py-1.5 rounded-full text-sm font-medium transition-all ${
              mockMode
                ? 'bg-signal-excellent/20 text-signal-excellent ring-1 ring-signal-excellent/30'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            aria-pressed={mockMode}
          >
            Mock
          </button>

          {/* 3s Averaging Toggle */}
          <button
            onClick={() => setAveragingEnabled(!averagingEnabled)}
            className={`glass-card px-3 py-1.5 rounded-full text-sm font-medium transition-all ${
              averagingEnabled
                ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 ring-1 ring-blue-300/30'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            aria-pressed={averagingEnabled}
          >
            3s Avg
          </button>

          {/* Pause/Resume Toggle */}
          <button
            onClick={() => setPolling(!polling)}
            className={`glass-card px-3 py-1.5 rounded-full text-sm font-medium transition-all ${
              polling
                ? 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 ring-1 ring-amber-300/30'
            }`}
            aria-pressed={!polling}
          >
            {polling ? (
              <>
                <svg className="w-4 h-4 inline mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Pause
              </>
            ) : (
              <>
                <svg className="w-4 h-4 inline mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Resume
              </>
            )}
          </button>

          <button
            onClick={fetchTelemetry}
            disabled={!polling}
            className="glass-card p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            title="Refresh now"
          >
            <svg className="w-4 h-4 text-gray-600 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      {/* Mini signal history sparkline */}
      {history.length > 1 && (
        <div className="mt-3 h-8 w-full">
          <canvas
            ref={(canvas) => {
              if (canvas) drawSparkline(canvas, history);
            }}
            className="w-full h-full"
            aria-label="Signal history"
          />
        </div>
      )}
    </div>
  );
}

// Draw mini sparkline
function drawSparkline(canvas, data) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, rect.width, rect.height);

  if (data.length < 2) return;

  const width = rect.width;
  const height = rect.height;
  const padding = 2;
  const maxVal = 100;
  const minVal = 0;

  ctx.beginPath();
  ctx.strokeStyle = 'rgb(16 185 129 / 0.6)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  data.forEach((val, i) => {
    const x = padding + (i / (data.length - 1)) * (width - 2 * padding);
    const y = height - padding - ((val - minVal) / (maxVal - minVal)) * (height - 2 * padding);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });

  ctx.stroke();

  // Current value dot
  const lastVal = data[data.length - 1];
  const lastX = width - padding;
  const lastY = height - padding - ((lastVal - minVal) / (maxVal - minVal)) * (height - 2 * padding);
  ctx.beginPath();
  ctx.fillStyle = 'rgb(16 185 129)';
  ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
  ctx.fill();
}