import express from 'express';
import cors from 'cors';
import { execFile } from 'child_process';
import { promisify } from 'util';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const execFileAsync = promisify(execFile);

// Mock data generator for testing without Wi-Fi
function generateMockData() {
  const baseSignal = 40 + Math.random() * 50; // 40-90%
  const signalPercent = Math.round(baseSignal);
  const estimatedDbm = Math.round((signalPercent / 2) - 100);

  const bands = ['2.4 GHz', '5 GHz'];
  const radioTypes = ['802.11ax', '802.11ac', '802.11n'];
  const channels2g = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const channels5g = [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 132, 136, 140, 144, 149, 153, 157, 161, 165];

  const band = bands[Math.floor(Math.random() * bands.length)];
  const channel = band === '2.4 GHz'
    ? channels2g[Math.floor(Math.random() * channels2g.length)]
    : channels5g[Math.floor(Math.random() * channels5g.length)];

  return {
    connected: true,
    ssid: 'MockNetwork',
    bssid: 'AA:BB:CC:DD:EE:FF',
    signalPercent,
    estimatedDbm,
    radioType: radioTypes[Math.floor(Math.random() * radioTypes.length)],
    band,
    channel,
    receiveRateMbps: Math.round(50 + Math.random() * 400),
    transmitRateMbps: Math.round(50 + Math.random() * 400),
    timestamp: new Date().toISOString()
  };
}

// Parse netsh wlan show interfaces output
function parseInterfacesOutput(output) {
  const lines = output.split('\n').map(l => l.trim());
  const result = { connected: false };

  for (const line of lines) {
    // Check for connected state FIRST before skipping
    if (line.toLowerCase().includes('connected')) {
      result.connected = true;
    }

    // Skip header lines
    if (line.startsWith('Name') || line.startsWith('Description') || line.startsWith('GUID') ||
        line.startsWith('Physical address')) {
      continue;
    }

    if (line.includes(':')) {
      const [key, ...valueParts] = line.split(':');
      const value = valueParts.join(':').trim();
      const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '');

      switch (cleanKey) {
        case 'ssid':
          result.ssid = value;
          break;
        case 'bssid':
          result.bssid = value;
          break;
        case 'signals':
        case 'signal':
          // Extract percentage from "XX%"
          const signalMatch = value.match(/(\d+)%/);
          if (signalMatch) {
            result.signalPercent = parseInt(signalMatch[1], 10);
            result.estimatedDbm = Math.round((result.signalPercent / 2) - 100);
          }
          break;
        case 'radiotype':
          result.radioType = value;
          break;
        case 'channelfrequency':
        case 'channel':
          const channelMatch = value.match(/(\d+)/);
          if (channelMatch) {
            result.channel = parseInt(channelMatch[1], 10);
          }
          break;
        case 'receiverate(mbps)':
        case 'receiverate':
          const rxMatch = value.match(/([\d.]+)/);
          if (rxMatch) {
            result.receiveRateMbps = parseFloat(rxMatch[1]);
          }
          break;
        case 'transmitrate(mbps)':
        case 'transmitrate':
          const txMatch = value.match(/([\d.]+)/);
          if (txMatch) {
            result.transmitRateMbps = parseFloat(txMatch[1]);
          }
          break;
        case 'authentication':
          result.authentication = value;
          break;
        case 'cipher':
          result.cipher = value;
          break;
      }
    }
  }

  // Infer band from channel
  if (result.channel && !result.band) {
    if (result.channel >= 1 && result.channel <= 14) {
      result.band = '2.4 GHz';
    } else if (result.channel >= 36) {
      result.band = '5 GHz';
    }
  }

  result.timestamp = new Date().toISOString();

  if (!result.connected || !result.ssid) {
    return { connected: false, error: 'Wi-Fi not connected or no active interface found' };
  }

  return result;
}

// Parse netsh wlan show networks mode=bssid output
function parseNetworksOutput(output) {
  const networks = [];
  const lines = output.split('\n').map(l => l.trim());

  let currentNetwork = null;
  let currentBssid = null;

  for (const line of lines) {
    if (line.startsWith('SSID') && line.includes(':')) {
      // Push the previous BSSID to the previous network before switching
      if (currentBssid && currentNetwork) {
        currentNetwork.bssids.push(currentBssid);
        currentBssid = null;
      }
      // Push the previous network if it has BSSIDs
      if (currentNetwork && currentNetwork.bssids.length > 0) {
        networks.push(currentNetwork);
      }
      const ssid = line.split(':')[1].trim();
      currentNetwork = { ssid, bssids: [] };
    } else if (line.startsWith('BSSID') && line.includes(':')) {
      // Push the previous BSSID to the current network
      if (currentBssid && currentNetwork) {
        currentNetwork.bssids.push(currentBssid);
      }
      const bssid = line.split(':').slice(1).join(':').trim();
      currentBssid = { bssid };
    } else if (currentBssid && line.includes(':')) {
      const [key, ...valueParts] = line.split(':');
      const value = valueParts.join(':').trim();
      const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '');

      switch (cleanKey) {
        case 'signals':
        case 'signal':
          const signalMatch = value.match(/(\d+)%/);
          if (signalMatch) {
            currentBssid.signalPercent = parseInt(signalMatch[1], 10);
          }
          break;
        case 'radiotype':
          currentBssid.radioType = value;
          break;
        case 'channel':
          const channelMatch = value.match(/(\d+)/);
          if (channelMatch) {
            currentBssid.channel = parseInt(channelMatch[1], 10);
          }
          break;
        case 'authentication':
          currentBssid.authentication = value;
          break;
        case 'cipher':
          currentBssid.cipher = value;
          break;
      }
    }
  }

  // Push the last BSSID to the last network
  if (currentBssid && currentNetwork) {
    currentNetwork.bssids.push(currentBssid);
  }

  // Push the last network if it has BSSIDs
  if (currentNetwork && currentNetwork.bssids.length > 0) {
    networks.push(currentNetwork);
  }

  return networks;
}

// GET /api/wifi/live
app.get('/api/wifi/live', async (req, res) => {
  const mock = req.query.mock === 'true';

  if (mock) {
    return res.json(generateMockData());
  }

  try {
    const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces'], {
      timeout: 5000,
      windowsHide: true
    });
    const parsed = parseInterfacesOutput(stdout);
    res.json(parsed);
  } catch (error) {
    console.error('netsh error:', error.message);
    res.status(500).json({
      connected: false,
      error: 'Failed to execute netsh command. Ensure you are on Windows with Wi-Fi enabled.'
    });
  }
});

// GET /api/wifi/networks
app.get('/api/wifi/networks', async (req, res) => {
  const mock = req.query.mock === 'true';

  if (mock) {
    // Generate mock nearby networks
    const mockNetworks = [];
    for (let i = 0; i < 5; i++) {
      const bssids = [];
      for (let j = 0; j < 2; j++) {
        bssids.push({
          bssid: `AA:BB:CC:DD:EE:${String(i * 2 + j).padStart(2, '0')}`,
          signalPercent: Math.round(20 + Math.random() * 70),
          radioType: ['802.11ax', '802.11ac', '802.11n'][Math.floor(Math.random() * 3)],
          channel: Math.floor(Math.random() * 11) + 1,
          authentication: 'WPA2-Personal',
          cipher: 'CCMP'
        });
      }
      mockNetworks.push({
        ssid: `Network_${i + 1}`,
        bssids
      });
    }
    return res.json(mockNetworks);
  }

  try {
    const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'networks', 'mode=bssid'], {
      timeout: 10000,
      windowsHide: true
    });
    const networks = parseNetworksOutput(stdout);
    res.json(networks);
  } catch (error) {
    console.error('netsh networks error:', error.message);
    res.status(500).json({ error: 'Failed to scan networks' });
  }
});

app.listen(PORT, () => {
  console.log(`SignalMap Wi-Fi Bridge running on http://localhost:${PORT}`);
  console.log(`  Live telemetry:  GET /api/wifi/live${process.env.NODE_ENV !== 'production' ? '?mock=true' : ''}`);
  console.log(`  Network scan:    GET /api/wifi/networks${process.env.NODE_ENV !== 'production' ? '?mock=true' : ''}`);
});

export default app;