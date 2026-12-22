import { useState, useCallback, useEffect } from 'react';
import { Wifi, Sun, Moon } from 'lucide-react';
import TopTelemetryBar from './components/TopTelemetryBar';
import FloorplanCanvas from './components/FloorplanCanvas';
import { getSignalQuality, signalPercentToDbm } from './lib/heatmapMath';

const STORAGE_KEY = 'signalmap_data';
const DEFAULT_ROOMS = [
  { id: 'room-1', x: 50, y: 50, width: 200, height: 150, label: 'Bedroom', color: '#3b82f6' },
  { id: 'room-2', x: 300, y: 50, width: 180, height: 150, label: 'Study Desk', color: '#8b5cf6' },
  { id: 'room-3', x: 50, y: 250, width: 200, height: 150, label: 'Living Room', color: '#10b981' },
  { id: 'room-4', x: 300, y: 250, width: 180, height: 150, label: 'Router', color: '#f59e0b' },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('darkMode') === 'true' ||
        (!localStorage.getItem('darkMode') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    return false;
  });

  const [mockMode, setMockMode] = useState(false);
  const [averagingEnabled, setAveragingEnabled] = useState(false);
  const [heatmapEnabled, setHeatmapEnabled] = useState(true);
  const [heatmapOpacity, setHeatmapOpacity] = useState(0.5);
  const [showPins, setShowPins] = useState(true);
  const [showRooms, setShowRooms] = useState(true);

  const [liveTelemetry, setLiveTelemetry] = useState(null);
  const [points, setPoints] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const data = JSON.parse(stored);
        return data.points || [];
      }
    } catch (e) {}
    return [];
  });
  const [rooms, setRooms] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const data = JSON.parse(stored);
        return data.rooms || DEFAULT_ROOMS;
      }
    } catch (e) {}
    return DEFAULT_ROOMS;
  });
  const [backgroundImage, setBackgroundImage] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const data = JSON.parse(stored);
        return data.backgroundImage || null;
      }
    } catch (e) {}
    return null;
  });
  const [canvasSize, setCanvasSize] = useState({ width: 600, height: 450 });

  // Persist dark mode
  useEffect(() => {
    localStorage.setItem('darkMode', darkMode);
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Save to localStorage when data changes
  const saveToStorage = useCallback((newPoints, newRooms, newBgImage, newSize) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        points: newPoints,
        rooms: newRooms,
        backgroundImage: newBgImage,
        canvasSize: newSize,
        timestamp: Date.now()
      }));
    } catch (e) {
      console.error('Failed to save to localStorage:', e);
    }
  }, []);

  // Handle live telemetry updates
  const handleLiveData = useCallback((data) => {
    setLiveTelemetry(data);
  }, []);

  // Handle sample point from canvas
  const handleSamplePoint = useCallback((point) => {
    setPoints(prev => {
      const newPoints = [...prev, point];
      saveToStorage(newPoints, rooms, backgroundImage, canvasSize);
      return newPoints;
    });
  }, [rooms, backgroundImage, canvasSize, saveToStorage]);

  // Handle room changes
  const handleRoomsChange = useCallback((newRooms) => {
    setRooms(newRooms);
    saveToStorage(points, newRooms, backgroundImage, canvasSize);
  }, [points, backgroundImage, canvasSize, saveToStorage]);

  // Handle background image changes
  const handleBackgroundChange = useCallback((newBgImage) => {
    setBackgroundImage(newBgImage);
    saveToStorage(points, rooms, newBgImage, canvasSize);
  }, [points, rooms, canvasSize, saveToStorage]);

  // Handle canvas size changes
  const handleCanvasSizeChange = useCallback((newSize) => {
    setCanvasSize(newSize);
    saveToStorage(points, rooms, backgroundImage, newSize);
  }, [points, rooms, backgroundImage, saveToStorage]);

  // Clear all data
  const handleClearAll = useCallback(() => {
    if (!confirm('Clear all pins, rooms, and background?')) return;
    setPoints([]);
    setRooms(DEFAULT_ROOMS);
    setBackgroundImage(null);
    localStorage.removeItem(STORAGE_KEY);
  }, []);

  const extremes = points.length > 0 ? (() => {
    let best = points[0];
    let weakest = points[0];
    for (const point of points) {
      if (point.signalPercent > best.signalPercent) best = point;
      if (point.signalPercent < weakest.signalPercent) weakest = point;
    }
    return { best, weakest };
  })() : { best: null, weakest: null };

  return (
    <div className={`min-h-screen transition-colors duration-300 ${darkMode ? 'dark' : ''}`}>
      {/* Header */}
      <header className="glass-panel border-b border-gray-200 dark:border-gray-700 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-signal-excellent/10 rounded-xl">
              <Wifi className="w-6 h-6 text-signal-excellent" strokeWidth={2} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">SignalMap</h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">Wi-Fi Signal Heatmap</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Dark Mode Toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="glass-card p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              aria-label={darkMode ? 'Light mode' : 'Dark mode'}
            >
              {darkMode ? <Sun className="w-5 h-5 text-yellow-500" /> : <Moon className="w-5 h-5 text-gray-600" />}
            </button>
          </div>
        </div>
      </header>

      {/* Top Telemetry Bar - contains Mock, 3s Avg, Pause/Resume controls */}
      <main className="max-w-7xl mx-auto px-4 py-4">
        <TopTelemetryBar
          onLiveData={handleLiveData}
          mockMode={mockMode}
          setMockMode={setMockMode}
          averagingEnabled={averagingEnabled}
          setAveragingEnabled={setAveragingEnabled}
        />

        {/* Floorplan Canvas with explicit height */}
        <div className="mt-4 w-full min-h-[560px] h-[65vh] max-h-[80vh]">
          <FloorplanCanvas
            liveTelemetry={liveTelemetry}
            mockMode={mockMode}
            averagingEnabled={averagingEnabled}
            heatmapEnabled={heatmapEnabled}
            heatmapOpacity={heatmapOpacity}
            setHeatmapOpacity={setHeatmapOpacity}
            showPins={showPins}
            setShowPins={setShowPins}
            showRooms={showRooms}
            setShowRooms={setShowRooms}
            onSamplePoint={handleSamplePoint}
            points={points}
            setPoints={setPoints}
            rooms={rooms}
            setRooms={handleRoomsChange}
            backgroundImage={backgroundImage}
            setBackgroundImage={handleBackgroundChange}
            canvasRef={null}
          />
        </div>

        {/* Bottom Summary Bar */}
        <div className="mt-4 glass-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">Samples:</span>
              <span className="font-mono text-lg font-bold tabular-nums text-gray-900 dark:text-gray-100">{points.length}</span>
            </div>

            {extremes.best && (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg">
                  <div className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-sm font-medium text-emerald-800 dark:text-emerald-300">Best</span>
                </div>
                <div className="text-right">
                  <p className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {extremes.best.signalPercent}% ({extremes.best.estimatedDbm} dBm)
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-xs">
                    {extremes.best.label || `Position (${extremes.best.x}, ${extremes.best.y})`}
                  </p>
                </div>
              </div>
            )}

            {extremes.weakest && extremes.weakest.id !== extremes.best?.id && (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-3 py-1.5 bg-red-50 dark:bg-red-900/20 rounded-lg">
                  <div className="w-2 h-2 rounded-full bg-red-500" />
                  <span className="text-sm font-medium text-red-800 dark:text-red-300">Weakest</span>
                </div>
                <div className="text-right">
                  <p className="font-mono font-semibold text-red-700 dark:text-red-400 tabular-nums">
                    {extremes.weakest.signalPercent}% ({extremes.weakest.estimatedDbm} dBm)
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-xs">
                    {extremes.weakest.label || `Position (${extremes.weakest.x}, ${extremes.weakest.y})`}
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button onClick={handleClearAll} className="btn-ghost text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
                Clear All
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}