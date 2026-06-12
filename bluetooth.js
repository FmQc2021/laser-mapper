// Bosch GLM Bluetooth LE protocol handler
// GLM-165C / GLM-50C — BLE GATT service

const BOSCH_SERVICE_UUID      = '00005301-0000-0041-4c50-574953450000';
const BOSCH_MEASURE_CHAR_UUID = '00005302-0000-0041-4c50-574953450000';
const BOSCH_CMD_CHAR_UUID     = '00005303-0000-0041-4c50-574953450000';

// Fallback UUIDs tentés sur certains firmware GLM-50C
const FALLBACK_SERVICE        = '0000ffe0-0000-1000-8000-00805f9b34fb';
const FALLBACK_CHAR           = '0000ffe1-0000-1000-8000-00805f9b34fb';

export class BoschGLM {
  constructor(onMeasure, onStatus) {
    this.onMeasure = onMeasure;   // callback({distance, unit})
    this.onStatus  = onStatus;    // callback(string)
    this.device    = null;
    this.server    = null;
    this.measureChar = null;
    this.cmdChar   = null;
    this.connected = false;
    this.model     = null;
  }

  async connect() {
    if (!navigator.bluetooth) {
      throw new Error('Web Bluetooth non supporté — utilisez Chrome sur Android');
    }
    this.onStatus('Recherche du télémètre…');

    try {
      this.device = await navigator.bluetooth.requestDevice({
        filters: [
          { namePrefix: 'GLM' },
          { namePrefix: 'Bosch' },
          { services: [BOSCH_SERVICE_UUID] }
        ],
        optionalServices: [BOSCH_SERVICE_UUID, FALLBACK_SERVICE]
      });
    } catch (e) {
      // Essai sans filtre de service si refusé
      this.device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [BOSCH_SERVICE_UUID, FALLBACK_SERVICE]
      });
    }

    this.model = this.device.name || 'GLM';
    this.onStatus(`${this.model} trouvé — connexion…`);
    this.device.addEventListener('gattserverdisconnected', () => this._onDisconnect());

    this.server = await this.device.gatt.connect();
    this.onStatus('GATT connecté — découverte des services…');

    // Essai service Bosch propriétaire d'abord
    let service = null;
    let useFallback = false;
    try {
      service = await this.server.getPrimaryService(BOSCH_SERVICE_UUID);
    } catch {
      try {
        service = await this.server.getPrimaryService(FALLBACK_SERVICE);
        useFallback = true;
      } catch {
        throw new Error('Service Bosch GLM introuvable. Vérifiez que le télémètre est en mode Bluetooth actif.');
      }
    }

    const measureUUID = useFallback ? FALLBACK_CHAR : BOSCH_MEASURE_CHAR_UUID;
    this.measureChar = await service.getCharacteristic(measureUUID);

    if (!useFallback) {
      try {
        this.cmdChar = await service.getCharacteristic(BOSCH_CMD_CHAR_UUID);
      } catch { /* optionnel */ }
    }

    await this.measureChar.startNotifications();
    this.measureChar.addEventListener('characteristicvaluechanged', (e) => {
      this._parsePacket(e.target.value);
    });

    this.connected = true;
    this.onStatus(`✓ ${this.model} connecté${useFallback ? ' (mode compat.)' : ''}`);
    return this.model;
  }

  _parsePacket(dataView) {
    // Protocole Bosch GLM BLE :
    // Paquet typique : [0x03, 0x04, LSB, byte2, MSB, unit_byte, ...]
    // Distance en millimètres, signé 32-bit little-endian à partir de l'octet 2
    // Unit byte : 0x00 = mm, 0x02 = inch
    try {
      const bytes = new Uint8Array(dataView.buffer);

      if (bytes.length < 5) return;

      // Header check — paquet mesure commence par 0x03 ou 0x04
      let offset = 0;
      if (bytes[0] === 0x03 || bytes[0] === 0x04) offset = 2;

      const raw = dataView.getInt32(offset, true); // little-endian
      if (raw === 0 || raw < -1000 || raw > 200000) return; // sanity check (0–200 m)

      const distanceM = raw / 1000.0;
      const unitByte  = bytes.length > offset + 4 ? bytes[offset + 4] : 0;
      const unit      = unitByte === 0x02 ? 'in' : 'm';

      this.onMeasure({ distance: distanceM, unit, raw: bytes });
    } catch (e) {
      // Paquet malformé — ignore
    }
  }

  async triggerMeasure() {
    // Commande de déclenchement à distance (optionnel selon firmware)
    if (!this.cmdChar) return false;
    try {
      const cmd = new Uint8Array([0x01, 0x00]);
      await this.cmdChar.writeValue(cmd);
      return true;
    } catch { return false; }
  }

  async disconnect() {
    if (this.measureChar) {
      try { await this.measureChar.stopNotifications(); } catch {}
    }
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    }
    this.connected = false;
    this.onStatus('Déconnecté');
  }

  _onDisconnect() {
    this.connected = false;
    this.onStatus('⚠ Connexion perdue — reconnexion…');
    // Auto-reconnect après 2s
    setTimeout(() => {
      if (!this.connected && this.device) {
        this.device.gatt.connect()
          .then(s => { this.server = s; this.connected = true; this.onStatus(`✓ ${this.model} reconnecté`); })
          .catch(() => this.onStatus('Reconnexion échouée — retappez Connecter'));
      }
    }, 2000);
  }
}
