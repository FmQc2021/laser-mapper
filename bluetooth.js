// Bosch GLM MT-Protocol BLE handler
// Testé sur GLM-165C / GLM-165-27C / GLM-50C
// Basé sur le MT-Protocol officiel Bosch (App Kit)
//
// ARCHITECTURE :
//   Service UUID  : xxxx-c0d0-xxxx  (varie selon firmware — on découvre dynamiquement)
//   Char TX (écriture vers GLM) : UUID contenant "c0d1"
//   Char RX (notifications du GLM) : UUID contenant "c0d2"
//
// FLOW OBLIGATOIRE :
//   1. Connecter GATT
//   2. Activer notifications sur RX (c0d2)
//   3. Envoyer commande AutoSync ON sur TX (c0d1)  ← sans ça, rien ne sort
//   4. Presser le bouton MESURE sur le GLM physique → reçoit paquet MT

export class BoschGLM {
  constructor(onMeasure, onStatus) {
    this.onMeasure = onMeasure;   // callback({distance, unit, measurementId})
    this.onStatus  = onStatus;    // callback(string)
    this.device    = null;
    this.server    = null;
    this.txChar    = null;        // écriture vers GLM
    this.rxChar    = null;        // notifications depuis GLM
    this.connected = false;
    this.model     = null;
    this._reconTimer = null;
  }

  // ─── Connexion principale ──────────────────────────────────────────────────
  async connect() {
    if (!navigator.bluetooth) {
      throw new Error('Web Bluetooth non supporté — utilisez Chrome sur Android');
    }
    this.onStatus('Recherche du télémètre Bosch…');

    // On accepte tous les appareils BLE et on demande accès à tous les services
    // (nécessaire car l'UUID complet du service varie selon firmware GLM)
    this.device = await navigator.bluetooth.requestDevice({
      filters: [
        { namePrefix: 'GLM' },
        { namePrefix: 'Bosch' },
        { namePrefix: 'PLR' }
      ],
      optionalServices: ['00005301-0000-0041-4c50-574953450000'] // hint service Bosch
    }).catch(() =>
      // Fallback : acceptAllDevices si les filtres échouent
      navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['00005301-0000-0041-4c50-574953450000']
      })
    );

    this.model = this.device.name || 'Bosch GLM';
    this.onStatus(`${this.model} trouvé — connexion GATT…`);
    this.device.addEventListener('gattserverdisconnected', () => this._onDisconnect());

    this.server = await this.device.gatt.connect();
    this.onStatus('Découverte des services…');

    // Découverte dynamique : cherche le service contenant des chars c0d1/c0d2
    await this._discoverMTService();

    // Activer notifications RX
    await this.rxChar.startNotifications();
    this.rxChar.addEventListener('characteristicvaluechanged', e => this._onRX(e.target.value));

    // Envoyer AutoSync ON (OBLIGATOIRE pour GLM-165C)
    await this._sendAutoSyncOn();

    this.connected = true;
    this.onStatus(`✓ ${this.model} prêt — appuyez sur le bouton MESURE du GLM`);
    return this.model;
  }

  // ─── Découverte dynamique du service MT ────────────────────────────────────
  async _discoverMTService() {
    // Essai 1 : service UUID Bosch officiel connu
    const knownServices = [
      '00005301-0000-0041-4c50-574953450000',
      '0000ffe0-0000-1000-8000-00805f9b34fb', // fallback générique UART
    ];

    for (const svcUUID of knownServices) {
      try {
        const svc = await this.server.getPrimaryService(svcUUID);
        const found = await this._findMTChars(svc);
        if (found) { this.onStatus('Service MT trouvé ✓'); return; }
      } catch { /* essai suivant */ }
    }

    // Essai 2 : énumération de tous les services primaires
    // (Chrome permet getPrimaryServices() sans argument sur certaines versions)
    try {
      const services = await this.server.getPrimaryServices();
      for (const svc of services) {
        const found = await this._findMTChars(svc);
        if (found) { this.onStatus(`Service MT: ${svc.uuid} ✓`); return; }
      }
    } catch { /* non supporté */ }

    throw new Error(
      'Service MT introuvable. Vérifiez que le GLM est en mode BLE actif (LED bleue clignotante).'
    );
  }

  async _findMTChars(service) {
    try {
      const chars = await service.getCharacteristics();
      let tx = null, rx = null;
      for (const c of chars) {
        const uuid = c.uuid.toLowerCase();
        // Le MT-Protocol Bosch utilise des UUIDs dont les segments contiennent c0d1 (TX) et c0d2 (RX)
        if (uuid.includes('c0d1') || uuid.includes('5302')) {
          tx = c; // écriture commandes → GLM
        }
        if (uuid.includes('c0d2') || uuid.includes('5303')) {
          rx = c; // notifications ← GLM
        }
      }
      // Sur certains firmware : TX=notify aussi, RX=write also — on vérifie les propriétés
      if (!tx || !rx) {
        for (const c of chars) {
          if (!tx && (c.properties.write || c.properties.writeWithoutResponse)) tx = c;
          if (!rx && c.properties.notify) rx = c;
        }
      }
      if (tx && rx) { this.txChar = tx; this.rxChar = rx; return true; }
    } catch { }
    return false;
  }

  // ─── Commande AutoSync ON ──────────────────────────────────────────────────
  // Format MT-Protocol : [0xC0][cmdId][len][...payload][CRC]
  // cmdId AutoSync = 0x72, payload = [0x01] (ON) ou [0x00] (OFF)
  async _sendAutoSyncOn() {
    try {
      const frame = this._buildMTFrame(0x72, new Uint8Array([0x01]));
      await this._writeChar(this.txChar, frame);
      this.onStatus('AutoSync ON envoyé ✓');
    } catch (e) {
      this.onStatus('⚠ AutoSync échoué — les mesures manuelles fonctionnent quand même');
    }
  }

  // ─── Construction d'un frame MT ───────────────────────────────────────────
  _buildMTFrame(cmdId, payload) {
    // Structure : 0xC0 | cmdId | payloadLen | ...payload | CRC8
    const len = payload.length;
    const frame = new Uint8Array(3 + len + 1);
    frame[0] = 0xC0;
    frame[1] = cmdId;
    frame[2] = len;
    frame.set(payload, 3);
    frame[3 + len] = this._crc8(frame.subarray(0, 3 + len));
    return frame;
  }

  _crc8(data) {
    let crc = 0x00;
    for (const b of data) {
      crc ^= b;
      for (let i = 0; i < 8; i++) {
        crc = (crc & 0x80) ? ((crc << 1) ^ 0x07) & 0xFF : (crc << 1) & 0xFF;
      }
    }
    return crc;
  }

  // ─── Réception d'un paquet RX ─────────────────────────────────────────────
  _onRX(dataView) {
    try {
      const bytes = new Uint8Array(dataView.buffer);
      if (bytes.length < 4) return;

      // Header MT : [0xC0][cmdId][len][...data][CRC]
      if (bytes[0] !== 0xC0) return;

      const cmdId  = bytes[1];
      const payLen = bytes[2];

      // cmdId 0x03 ou 0x04 = ExchangeData (mesure)
      // La distance se trouve en float32 little-endian à l'offset 4 du payload
      if ((cmdId === 0x03 || cmdId === 0x04) && payLen >= 8) {
        const mode     = bytes[3];  // 0=idle, 1=mesure déclenchée
        const errorSt  = bytes[4];
        if (errorSt !== 0) { this.onStatus('⚠ Erreur GLM: ' + errorSt); return; }

        // Distance : float32 LE à partir de l'octet 7 (après mode, errorStatus, flags, measurementId)
        // Structure payload : mode(1) | distRef(1) | errorStatus(1) | laserOn(1) | tempWarn(1) | batWarn(1) | measId(1) | dist_float32(4)
        if (payLen < 11) return;
        const distView = new DataView(dataView.buffer, 3 + 7, 4);
        const distance = distView.getFloat32(0, true); // little-endian

        if (distance > 0 && distance < 200 && mode === 1) {
          this.onMeasure({ distance, unit: 'm', measurementId: bytes[9] });
        }
      }

      // Fallback : si le paquet ne correspond pas, tenter extraction brute d'un float32 valide
      if (cmdId !== 0x03 && cmdId !== 0x04) {
        this._tryExtractDistance(bytes);
      }
    } catch { /* paquet malformé, ignore */ }
  }

  // Extraction brute de secours — scanne tous les float32 plausibles
  _tryExtractDistance(bytes) {
    for (let i = 0; i <= bytes.length - 4; i++) {
      const dv = new DataView(bytes.buffer, i, 4);
      const val = dv.getFloat32(0, true);
      if (val > 0.05 && val < 165) {
        this.onMeasure({ distance: parseFloat(val.toFixed(4)), unit: 'm', raw: true });
        return;
      }
    }
  }

  // ─── Écriture robuste (write ou writeWithoutResponse) ─────────────────────
  async _writeChar(char, data) {
    if (char.properties.writeWithoutResponse) {
      await char.writeValueWithoutResponse(data);
    } else {
      await char.writeValue(data);
    }
  }

  // ─── Déclenchement mesure à distance (optionnel) ──────────────────────────
  async triggerMeasure() {
    if (!this.txChar) return false;
    try {
      // cmdId 0x01 = déclencher mesure laser (bouton virtuel)
      const frame = this._buildMTFrame(0x01, new Uint8Array([0x00]));
      await this._writeChar(this.txChar, frame);
      return true;
    } catch { return false; }
  }

  // ─── Déconnexion ──────────────────────────────────────────────────────────
  async disconnect() {
    clearTimeout(this._reconTimer);
    if (this.rxChar) { try { await this.rxChar.stopNotifications(); } catch {} }
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    this.connected = false;
    this.txChar = null; this.rxChar = null;
    this.onStatus('Déconnecté');
  }

  _onDisconnect() {
    this.connected = false;
    this.onStatus('⚠ Connexion perdue — tentative de reconnexion…');
    this._reconTimer = setTimeout(async () => {
      if (this.connected || !this.device) return;
      try {
        this.server = await this.device.gatt.connect();
        await this._discoverMTService();
        await this.rxChar.startNotifications();
        this.rxChar.addEventListener('characteristicvaluechanged', e => this._onRX(e.target.value));
        await this._sendAutoSyncOn();
        this.connected = true;
        this.onStatus(`✓ ${this.model} reconnecté`);
      } catch {
        this.onStatus('Reconnexion échouée — retappez Connecter');
      }
    }, 2500);
  }
}
