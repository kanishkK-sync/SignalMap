import { useState, useRef, useEffect, useCallback } from 'react';
import { Upload, Plus, RotateCcw, Trash2, Download, Eye, EyeOff, Square } from 'lucide-react';
import {
  generateHeatmapGrid,
  findExtremeSpots,
  averageReadings,
  getSignalQuality,
  signalPercentToDbm
} from '../lib/heatmapMath';

const DEFAULT_ROOMS = [
  { id: 'room-1', x: 50, y: 50, width: 200, height: 150, label: 'Bedroom', color: '#3b82f6' },
  { id: 'room-2', x: 300, y: 50, width: 180, height: 150, label: 'Study Desk', color: '#8b5cf6' },
  { id: 'room-3', x: 50, y: 250, width: 200, height: 150, label: 'Living Room', color: '#10b981' },
  { id: 'room-4', x: 300, y: 250, width: 180, height: 150, label: 'Router', color: '#f59e0b' },
];

const STORAGE_KEY = 'signalmap_data';

export default function FloorplanCanvas({
  liveTelemetry,
  mockMode,
  averagingEnabled,
  heatmapEnabled,
  heatmapOpacity,
  setHeatmapOpacity,
  showPins,
  setShowPins,
  showRooms,
  setShowRooms,
  onSamplePoint,
  points,
  setPoints,
  rooms,
  setRooms,
  backgroundImage,
  setBackgroundImage,
  canvasRef: externalCanvasRef
}) {
  const canvasRef = useRef(null);
  const heatmapCanvasRef = useRef(null);
  const containerRef = useRef(null);
  const fileInputRef = useRef(null);
  const [draggingRoom, setDraggingRoom] = useState(null);
  const [resizingRoom, setResizingRoom] = useState(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [selectedPin, setSelectedPin] = useState(null);
  const [showPinDialog, setShowPinDialog] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [averaging, setAveraging] = useState(false);
  const [averagingReadings, setAveragingReadings] = useState([]);
  const [averagingStartTime, setAveragingStartTime] = useState(0);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 560 });

  // Use external ref or internal
  const activeCanvasRef = externalCanvasRef || canvasRef;

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const data = JSON.parse(stored);
        if (data.points) setPoints(data.points);
        if (data.rooms) setRooms(data.rooms);
        if (data.backgroundImage) setBackgroundImage(data.backgroundImage);
        if (data.canvasSize) setCanvasSize(data.canvasSize);
      }
    } catch (e) {
      console.error('Failed to load from localStorage:', e);
    }
  }, [setPoints, setRooms, setBackgroundImage]);

  // Save to localStorage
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

  // Handle canvas resize with ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const newSize = {
        width: Math.max(400, Math.floor(rect.width)),
        height: Math.max(300, Math.floor(rect.height))
      };
      setCanvasSize(newSize);
    };

    updateSize();

    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    window.addEventListener('resize', updateSize);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // Draw heatmap on separate canvas
  useEffect(() => {
    if (!heatmapEnabled || points.length < 2) return;
    const canvas = heatmapCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const { width, height } = canvasSize;
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);

    const imageData = generateHeatmapGrid(points, width, height, 4, 2);
    ctx.putImageData(imageData, 0, 0);
    ctx.globalAlpha = heatmapOpacity;
  }, [heatmapEnabled, heatmapOpacity, points, canvasSize]);

  // Handle averaging
  useEffect(() => {
    if (!averaging || !liveTelemetry?.connected) return;

    const now = Date.now();
    if (now - averagingStartTime >= 1500) {
      // Done averaging
      const avgSignal = averageReadings(averagingReadings);
      const finalPoint = {
        ...averagingReadings[0],
        signalPercent: avgSignal,
        estimatedDbm: signalPercentToDbm(avgSignal),
        timestamp: new Date().toISOString()
      };
      setPoints(prev => [...prev, finalPoint]);
      saveToStorage([...points, finalPoint], rooms, backgroundImage, canvasSize);
      onSamplePoint?.(finalPoint);
      setAveraging(false);
      setAveragingReadings([]);
      return;
    }

    // Collect reading
    if (liveTelemetry.signalPercent !== undefined) {
      setAveragingReadings(prev => [...prev, liveTelemetry.signalPercent]);
    }
  }, [averaging, liveTelemetry, averagingReadings, averagingStartTime, points, rooms, backgroundImage, canvasSize, onSamplePoint, saveToStorage]);

  // Start sampling (click on canvas)
  const handleCanvasClick = useCallback((e) => {
    if (!liveTelemetry?.connected) return;
    if (draggingRoom || resizingRoom) return;
    if (e.target !== canvasRef.current && e.target !== heatmapCanvasRef.current) return;

    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (averagingEnabled && !averaging) {
      // Start 3-second averaging
      setAveraging(true);
      setAveragingStartTime(Date.now());
      setAveragingReadings([liveTelemetry.signalPercent]);
      return;
    }

    // Single sample
    const point = {
      id: `pin-${Date.now()}`,
      x,
      y,
      signalPercent: liveTelemetry.signalPercent,
      estimatedDbm: liveTelemetry.estimatedDbm,
      band: liveTelemetry.band,
      speed: liveTelemetry.receiveRateMbps || liveTelemetry.transmitRateMbps,
      label: '',
      timestamp: new Date().toISOString()
    };

    setPoints(prev => {
      const newPoints = [...prev, point];
      saveToStorage(newPoints, rooms, backgroundImage, canvasSize);
      return newPoints;
    });
    onSamplePoint?.(point);
  }, [liveTelemetry, averagingEnabled, averaging, rooms, backgroundImage, canvasSize, onSamplePoint, saveToStorage, draggingRoom, resizingRoom]);

  // Room dragging
  const handleRoomMouseDown = (e, room) => {
    e.stopPropagation();
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    setDraggingRoom(room.id);
    setDragOffset({
      x: e.clientX - rect.left - room.x,
      y: e.clientY - rect.top - room.y
    });
  };

  const handleMouseMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (draggingRoom) {
      setRooms(prev => prev.map(r => {
        if (r.id !== draggingRoom) return r;
        return {
          ...r,
          x: Math.max(0, Math.min(canvasSize.width - r.width, e.clientX - rect.left - dragOffset.x)),
          y: Math.max(0, Math.min(canvasSize.height - r.height, e.clientY - rect.top - dragOffset.y))
        };
      }));
    } else if (resizingRoom) {
      setRooms(prev => prev.map(r => {
        if (r.id !== resizingRoom) return r;
        const newWidth = Math.max(50, Math.min(canvasSize.width - r.x, e.clientX - rect.left - r.x));
        const newHeight = Math.max(50, Math.min(canvasSize.height - r.y, e.clientY - rect.top - r.y));
        return { ...r, width: newWidth, height: newHeight };
      }));
    }
  };

  const handleMouseUp = () => {
    if (draggingRoom || resizingRoom) {
      saveToStorage(points, rooms, backgroundImage, canvasSize);
    }
    setDraggingRoom(null);
    setResizingRoom(null);
  };

  // Pin click
  const handlePinClick = (e, pin) => {
    e.stopPropagation();
    setSelectedPin(pin);
    setPinLabel(pin.label || '');
    setShowPinDialog(true);
  };

  // Add room
  const addRoom = () => {
    const newRoom = {
      id: `room-${Date.now()}`,
      x: 50 + Math.random() * 200,
      y: 50 + Math.random() * 150,
      width: 150,
      height: 100,
      label: 'New Room',
      color: '#6366f1'
    };
    setRooms(prev => [...prev, newRoom]);
  };

  // Export as PNG
  const exportPNG = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvasSize.width;
    exportCanvas.height = canvasSize.height;
    const ctx = exportCanvas.getContext('2d');

    // Draw background
    if (backgroundImage) {
      const img = new Image();
      img.src = backgroundImage;
      if (img.complete) {
        ctx.drawImage(img, 0, 0, canvasSize.width, canvasSize.height);
        drawRest(ctx);
      } else {
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvasSize.width, canvasSize.height);
          drawRest(ctx);
        };
        return;
      }
    } else {
      drawGrid(ctx);
    }

    drawRest(ctx);

    function drawRest(ctx) {
      // Draw rooms
      if (showRooms) {
        rooms.forEach(room => {
          ctx.fillStyle = `${room.color}33`;
          ctx.fillRect(room.x, room.y, room.width, room.height);
          ctx.strokeStyle = room.color;
          ctx.lineWidth = 2;
          ctx.strokeRect(room.x, room.y, room.width, room.height);
          ctx.fillStyle = room.color;
          ctx.font = '12px Inter';
          ctx.fillText(room.label, room.x + 8, room.y + 20);
        });
      }

      // Draw heatmap
      if (heatmapEnabled && points.length >= 2) {
        const imageData = generateHeatmapGrid(points, canvasSize.width, canvasSize.height, 4, 2);
        ctx.putImageData(imageData, 0, 0);
        ctx.globalAlpha = heatmapOpacity;
      }

      // Draw pins
      if (showPins) {
        points.forEach(pin => {
          const quality = getSignalQuality(pin.signalPercent);
          ctx.fillStyle = quality.color;
          ctx.beginPath();
          ctx.arc(pin.x, pin.y, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px Inter';
          ctx.textAlign = 'center';
          ctx.fillText(`${pin.signalPercent}%`, pin.x, pin.y + 3);
        });
      }
    }

    // Download
    const link = document.createElement('a');
    link.download = `signalmap-${Date.now()}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  };

  // Draw grid on main canvas
  function drawGrid(ctx) {
    const { width, height } = canvasSize;
    const isDark = document.documentElement.classList.contains('dark');
    ctx.fillStyle = isDark ? '#111827' : '#f9fafb';
    ctx.fillRect(0, 0, width, height);

    // Grid lines
    ctx.strokeStyle = isDark ? '#374151' : '#e5e7eb';
    ctx.lineWidth = 1;
    const gridSize = 50;
    for (let x = 0; x <= width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Axes labels
    ctx.fillStyle = '#9ca3af';
    ctx.font = '10px Inter';
    for (let x = 0; x <= width; x += 100) {
      ctx.fillText(`${x}`, x + 2, 12);
    }
    for (let y = 0; y <= height; y += 100) {
      ctx.fillText(`${y}`, 2, y + 12);
    }
  }

  // Clear all
  const clearAll = () => {
    if (!confirm('Clear all pins, rooms, and background?')) return;
    setPoints([]);
    setRooms(DEFAULT_ROOMS);
    setBackgroundImage(null);
    localStorage.removeItem(STORAGE_KEY);
  };

  // Undo last pin
  const undoLastPin = () => {
    setPoints(prev => {
      const newPoints = prev.slice(0, -1);
      saveToStorage(newPoints, rooms, backgroundImage, canvasSize);
      return newPoints;
    });
  };

  // Handle image upload
  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.match(/image\/(png|jpeg|webp)/)) {
      alert('Please select a PNG, JPG, or WebP image');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setBackgroundImage(event.target.result);
      saveToStorage(points, rooms, event.target.result, canvasSize);
    };
    reader.readAsDataURL(file);
  };

  // Trigger file input
  const triggerFileUpload = () => {
    fileInputRef.current?.click();
  };

  const extremes = findExtremeSpots(points);
  const isDark = document.documentElement.classList.contains('dark');

  return (
    <div className="relative w-full h-full" ref={containerRef}>
      {/* Canvas Container */}
      <div className="relative w-full h-full bg-gray-100 dark:bg-gray-900 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700">
        {/* Background Image or Grid */}
        <canvas
          ref={canvasRef}
          width={canvasSize.width}
          height={canvasSize.height}
          className="absolute top-0 left-0 w-full h-full"
          onClick={handleCanvasClick}
          onMouseDown={(e) => {
            // Check if clicking on room
            const canvas = canvasRef.current;
            const rect = canvas.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;

            for (const room of rooms) {
              // Check resize handle (bottom-right 15px)
              if (x >= room.x + room.width - 15 && x <= room.x + room.width &&
                  y >= room.y + room.height - 15 && y <= room.y + room.height) {
                setResizingRoom(room.id);
                return;
              }
              // Check drag
              if (x >= room.x && x <= room.x + room.width &&
                  y >= room.y && y <= room.y + room.height) {
                handleRoomMouseDown(e, room);
                return;
              }
            }
          }}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          style={{ cursor: draggingRoom || resizingRoom ? 'grabbing' : 'crosshair' }}
        />

        {/* Heatmap Overlay Canvas */}
        <canvas
          ref={heatmapCanvasRef}
          width={canvasSize.width}
          height={canvasSize.height}
          className="absolute top-0 left-0 w-full h-full pointer-events-none"
        />

        {/* Pins Overlay */}
        {showPins && points.map(pin => (
          <div
            key={pin.id}
            className="absolute pointer-events-auto transform -translate-x-1/2 -translate-y-1/2 transition-all duration-200 hover:scale-125"
            style={{
              left: `${pin.x}px`,
              top: `${pin.y}px`,
              zIndex: selectedPin?.id === pin.id ? 20 : 10
            }}
            onClick={(e) => handlePinClick(e, pin)}
          >
            <div className="relative">
              <div
                className="w-5 h-5 rounded-full border-2 border-white shadow-lg flex items-center justify-center font-mono text-xs font-bold text-white"
                style={{ backgroundColor: getSignalQuality(pin.signalPercent).color }}
              >
                {pin.signalPercent >= 100 ? '99' : pin.signalPercent}
              </div>
              {selectedPin?.id === pin.id && (
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs rounded whitespace-nowrap shadow-lg">
                  {pin.label || 'Unlabeled'}
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Averaging Indicator */}
        {averaging && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 glass-panel px-4 py-2 flex items-center gap-2 animate-slide-up">
            <div className="w-4 h-4 border-2 border-signal-excellent border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-medium">Averaging 3s... {averagingReadings.length} samples</span>
          </div>
        )}

        {/* Background Image Upload Overlay - shown when no background image */}
        {!backgroundImage && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 pointer-events-none">
            <input
              type="file"
              ref={fileInputRef}
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              onClick={triggerFileUpload}
              className="btn-primary pointer-events-auto flex items-center gap-2"
            >
              <Upload className="w-5 h-5" />
              Upload Floorplan Image
            </button>
            <p className="text-gray-500 dark:text-gray-400 text-sm">or use the default grid with starter rooms</p>
          </div>
        )}
      </div>

      {/* Controls Toolbar - bottom */}
      <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-3 glass-panel p-3 pointer-events-auto">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={addRoom} className="glass-card px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors" title="Add Room">
            <Plus className="w-4 h-4" />
            Add Room
          </button>
          <button onClick={undoLastPin} disabled={points.length === 0} className="glass-card px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed" title="Undo Last Pin">
            <RotateCcw className="w-4 h-4" />
            Undo
          </button>
          <button onClick={exportPNG} className="btn-primary px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5" title="Export PNG">
            <Download className="w-4 h-4" />
            Export
          </button>
          <button onClick={clearAll} className="glass-card px-3 py-1.5 rounded-full text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors" title="Clear All">
            <Trash2 className="w-4 h-4 inline mr-1" />
            Clear
          </button>
          <button onClick={triggerFileUpload} className="glass-card px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors" title="Upload Floorplan">
            <Upload className="w-4 h-4" />
            Upload
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* Heatmap Opacity */}
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            <input
              type="range"
              min="0"
              max="1"
              step="0.1"
              value={heatmapOpacity}
              onChange={(e) => setHeatmapOpacity(parseFloat(e.target.value))}
              className="w-24 accent-signal-excellent"
            />
            <span className="w-10 text-right font-mono tabular-nums">{Math.round(heatmapOpacity * 100)}%</span>
          </label>

          {/* Toggles - frosted glass pills */}
          <button
            onClick={() => setHeatmapEnabled(!heatmapEnabled)}
            className={`glass-card px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 transition-all ${
              heatmapEnabled
                ? 'bg-signal-excellent/20 text-signal-excellent ring-1 ring-signal-excellent/30'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            aria-pressed={heatmapEnabled}
            title="Toggle Heatmap"
          >
            <Square className="w-4 h-4" />
            Heatmap
          </button>
          <button
            onClick={() => setShowPins(!showPins)}
            className={`glass-card px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 transition-all ${
              showPins
                ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 ring-1 ring-blue-300/30'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            aria-pressed={showPins}
            title="Toggle Pins"
          >
            <Eye className="w-4 h-4" />
            Pins
          </button>
          <button
            onClick={() => setShowRooms(!showRooms)}
            className={`glass-card px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 transition-all ${
              showRooms
                ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 ring-1 ring-purple-300/30'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            aria-pressed={showRooms}
            title="Toggle Rooms"
          >
            <Square className="w-4 h-4" />
            Rooms
          </button>
        </div>
      </div>

      {/* Extreme Spots Summary - top right */}
      {(extremes.best || extremes.weakest) && (
        <div className="absolute top-4 right-4 glass-panel p-3 min-w-[280px] max-w-xs animate-slide-up">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Signal Summary</p>
          {extremes.best && (
            <div className="flex items-center gap-2 mb-1 p-2 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg">
              <div className="w-2 h-2 rounded-full bg-emerald-500" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300 truncate">
                  {extremes.best.label || `(${extremes.best.x}, ${extremes.best.y})`}
                </p>
                <p className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {extremes.best.signalPercent}% ({extremes.best.estimatedDbm} dBm)
                </p>
              </div>
            </div>
          )}
          {extremes.weakest && extremes.weakest.id !== extremes.best?.id && (
            <div className="flex items-center gap-2 p-2 bg-red-50 dark:bg-red-900/20 rounded-lg">
              <div className="w-2 h-2 rounded-full bg-red-500" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-red-800 dark:text-red-300 truncate">
                  {extremes.weakest.label || `(${extremes.weakest.x}, ${extremes.weakest.y})`}
                </p>
                <p className="text-xs font-mono tabular-nums text-red-600 dark:text-red-400">
                  {extremes.weakest.signalPercent}% ({extremes.weakest.estimatedDbm} dBm)
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pin Edit Dialog */}
      {showPinDialog && selectedPin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="glass-panel p-6 rounded-2xl w-full max-w-md animate-slide-up">
            <h3 className="text-lg font-semibold mb-4">Edit Pin</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Label</label>
                <input
                  type="text"
                  value={pinLabel}
                  onChange={(e) => setPinLabel(e.target.value)}
                  placeholder="e.g., Study Table, Bed Corner"
                  className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-signal-excellent focus:border-transparent"
                  maxLength={30}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="p-2 bg-gray-50 dark:bg-gray-800 rounded-lg">
                  <p className="text-gray-500 dark:text-gray-400">Signal</p>
                  <p className="font-mono font-semibold tabular-nums">{selectedPin.signalPercent}% / {selectedPin.estimatedDbm} dBm</p>
                </div>
                <div className="p-2 bg-gray-50 dark:bg-gray-800 rounded-lg">
                  <p className="text-gray-500 dark:text-gray-400">Position</p>
                  <p className="font-mono font-semibold tabular-nums">({selectedPin.x}, {selectedPin.y})</p>
                </div>
                <div className="p-2 bg-gray-50 dark:bg-gray-800 rounded-lg">
                  <p className="text-gray-500 dark:text-gray-400">Band</p>
                  <p className="font-mono font-semibold">{selectedPin.band}</p>
                </div>
                <div className="p-2 bg-gray-50 dark:bg-gray-800 rounded-lg">
                  <p className="text-gray-500 dark:text-gray-400">Speed</p>
                  <p className="font-mono font-semibold tabular-nums">{selectedPin.speed} Mbps</p>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button onClick={() => setShowPinDialog(false)} className="btn-secondary">Cancel</button>
                <button
                  onClick={() => {
                    setPoints(prev => prev.map(p =>
                      p.id === selectedPin.id ? { ...p, label: pinLabel } : p
                    ));
                    saveToStorage(
                      points.map(p => p.id === selectedPin.id ? { ...p, label: pinLabel } : p),
                      rooms, backgroundImage, canvasSize
                    );
                    setShowPinDialog(false);
                  }}
                  className="btn-primary"
                >
                  Save
                </button>
                <button
                  onClick={() => {
                    setPoints(prev => prev.filter(p => p.id !== selectedPin.id));
                    saveToStorage(
                      points.filter(p => p.id !== selectedPin.id),
                      rooms, backgroundImage, canvasSize
                    );
                    setShowPinDialog(false);
                  }}
                  className="btn-ghost text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Click outside to close dialog */}
      {showPinDialog && (
        <div className="fixed inset-0 z-40" onClick={() => setShowPinDialog(false)} />
      )}
    </div>
  );
}