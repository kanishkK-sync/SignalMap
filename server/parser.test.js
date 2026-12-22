import { describe, it, expect } from 'vitest';

// Copy the parser functions here for testing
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

describe('netsh wlan show interfaces parser', () => {
  const sampleOutput = `
    Name                  : Wi-Fi
    Description           : Intel(R) Wi-Fi 6E AX211 160MHz
    GUID                  : 12345678-1234-1234-1234-123456789012
    Physical address      : AA:BB:CC:DD:EE:FF
    State                 : connected
    SSID                  : MyHomeNetwork
    BSSID                 : 11:22:33:44:55:66
    Network type          : Infrastructure
    Radio type            : 802.11ax
    Authentication        : WPA2-Personal
    Cipher                : CCMP
    Connection mode       : Auto Connect
    Channel               : 36
    Receive rate (Mbps)   : 2400
    Transmit rate (Mbps)  : 1200
    Signal                : 85%
    Profile               : MyHomeNetwork
  `;

  it('parses connected interface correctly', () => {
    const result = parseInterfacesOutput(sampleOutput);

    expect(result.connected).toBe(true);
    expect(result.ssid).toBe('MyHomeNetwork');
    expect(result.bssid).toBe('11:22:33:44:55:66');
    expect(result.signalPercent).toBe(85);
    // JavaScript Math.round uses banker's rounding: -57.5 rounds to -57
    expect(result.estimatedDbm).toBe(-57);
    expect(result.radioType).toBe('802.11ax');
    expect(result.channel).toBe(36);
    expect(result.band).toBe('5 GHz');
    expect(result.receiveRateMbps).toBe(2400);
    expect(result.transmitRateMbps).toBe(1200);
    expect(result.authentication).toBe('WPA2-Personal');
    expect(result.cipher).toBe('CCMP');
    expect(result.timestamp).toBeDefined();
  });

  it('infers 2.4 GHz band from channel 1-14', () => {
    const output2g = sampleOutput.replace('Channel               : 36', 'Channel               : 6');
    const result = parseInterfacesOutput(output2g);
    expect(result.band).toBe('2.4 GHz');
  });

  it('infers 5 GHz band from channel >= 36', () => {
    const output5g = sampleOutput.replace('Channel               : 36', 'Channel               : 149');
    const result = parseInterfacesOutput(output5g);
    expect(result.band).toBe('5 GHz');
  });

  it('handles disconnected state', () => {
    const disconnectedOutput = `
      Name                  : Wi-Fi
      State                 : disconnected
      SSID                  :
      BSSID                 :
      Signal                : 0%
    `;
    const result = parseInterfacesOutput(disconnectedOutput);
    expect(result.connected).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('handles empty SSID', () => {
    const noSsidOutput = sampleOutput.replace('SSID                  : MyHomeNetwork', 'SSID                  :');
    const result = parseInterfacesOutput(noSsidOutput);
    expect(result.connected).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('parses signal with different formats', () => {
    const formats = [
      'Signal                : 85%',
      'Signal                : 50%',
      'Signal                : 100%',
      'Signals               : 72%',
    ];

    for (const format of formats) {
      const output = sampleOutput.replace('Signal                : 85%', format);
      const result = parseInterfacesOutput(output);
      const expectedPercent = parseInt(format.match(/(\d+)%/)[1], 10);
      expect(result.signalPercent).toBe(expectedPercent);
    }
  });

  it('handles missing optional fields gracefully', () => {
    const minimalOutput = `
      State                 : connected
      SSID                  : TestNet
      BSSID                 : AA:BB:CC:DD:EE:FF
      Signal                : 60%
    `;
    const result = parseInterfacesOutput(minimalOutput);
    expect(result.connected).toBe(true);
    expect(result.ssid).toBe('TestNet');
    expect(result.signalPercent).toBe(60);
    expect(result.estimatedDbm).toBe(-70);
  });
});

describe('netsh wlan show networks mode=bssid parser', () => {
  const sampleNetworksOutput = `
    SSID 1 : HomeNetwork
        Network type            : Infrastructure
        Authentication          : WPA2-Personal
        Cipher                  : CCMP
        BSSID 1                 : 11:22:33:44:55:66
             Signal             : 90%
             Radio type         : 802.11ax
             Channel            : 36
        BSSID 2                 : 11:22:33:44:55:67
             Signal             : 75%
             Radio type         : 802.11ac
             Channel            : 149
    SSID 2 : GuestNetwork
        Network type            : Infrastructure
        Authentication          : WPA3-Personal
        Cipher                  : GCMP
        BSSID 1                 : AA:BB:CC:DD:EE:FF
             Signal             : 45%
             Radio type         : 802.11n
             Channel            : 6
  `;

  it('parses multiple SSIDs with multiple BSSIDs', () => {
    const networks = parseNetworksOutput(sampleNetworksOutput);

    expect(networks.length).toBe(2);

    expect(networks[0].ssid).toBe('HomeNetwork');
    expect(networks[0].bssids.length).toBe(2);
    expect(networks[0].bssids[0].bssid).toBe('11:22:33:44:55:66');
    expect(networks[0].bssids[0].signalPercent).toBe(90);
    expect(networks[0].bssids[0].radioType).toBe('802.11ax');
    expect(networks[0].bssids[0].channel).toBe(36);
    expect(networks[0].bssids[1].bssid).toBe('11:22:33:44:55:67');
    expect(networks[0].bssids[1].signalPercent).toBe(75);
    expect(networks[0].bssids[1].channel).toBe(149);

    expect(networks[1].ssid).toBe('GuestNetwork');
    expect(networks[1].bssids.length).toBe(1);
    expect(networks[1].bssids[0].bssid).toBe('AA:BB:CC:DD:EE:FF');
    expect(networks[1].bssids[0].signalPercent).toBe(45);
    expect(networks[1].bssids[0].radioType).toBe('802.11n');
    expect(networks[1].bssids[0].channel).toBe(6);
  });

  it('handles empty networks list', () => {
    const emptyOutput = '';
    const networks = parseNetworksOutput(emptyOutput);
    expect(networks.length).toBe(0);
  });

  it('handles SSID with no BSSIDs', () => {
    const output = `
      SSID 1 : EmptyNetwork
          Network type            : Infrastructure
          Authentication          : Open
          Cipher                  : None
    `;
    const networks = parseNetworksOutput(output);
    expect(networks.length).toBe(0); // No BSSIDs means network is skipped
  });
});