import net from 'node:net';

const MQTT_HOST = process.env.MQTT_HOST || '127.0.0.1';
const MQTT_PORT = Number.parseInt(process.env.MQTT_PORT || '1883', 10);
const MQTT_TOPIC = process.env.MQTT_TOPIC || 'canmv/ocr';
const MQTT_CLIENT_ID =
  process.env.MQTT_CLIENT_ID || `cratetrack-bridge-${process.pid}`;
const MQTT_KEEPALIVE_SEC = Number.parseInt(
  process.env.MQTT_KEEPALIVE_SEC || '60',
  10
);
const INGEST_URL = (process.env.CRATETRACK_INGEST_URL || '').trim();
const INGEST_SECRET = (process.env.SCALE_INGEST_SECRET || '').trim();
const HTTP_TIMEOUT_MS = Number.parseInt(
  process.env.HTTP_TIMEOUT_MS || '8000',
  10
);

if (!INGEST_URL) {
  console.error(
    '[bridge] Missing CRATETRACK_INGEST_URL env var (e.g. https://<YOUR_VERCEL_DOMAIN>/api/scale/ingest).'
  );
  process.exit(1);
}

try {
  new URL(INGEST_URL);
} catch {
  console.error(`[bridge] Invalid CRATETRACK_INGEST_URL: ${INGEST_URL}`);
  process.exit(1);
}

if (!INGEST_SECRET) {
  console.error('[bridge] Missing SCALE_INGEST_SECRET env var.');
  process.exit(1);
}

if (!Number.isInteger(MQTT_PORT) || MQTT_PORT < 1 || MQTT_PORT > 65535) {
  console.error(`[bridge] Invalid MQTT_PORT: ${process.env.MQTT_PORT}`);
  process.exit(1);
}

function encodeRemainingLength(length) {
  const bytes = [];
  let remaining = length;
  do {
    let encodedByte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) {
      encodedByte |= 0x80;
    }
    bytes.push(encodedByte);
  } while (remaining > 0);
  return Buffer.from(bytes);
}

function encodeUtf8Field(str) {
  const utf8 = Buffer.from(str, 'utf8');
  const len = Buffer.allocUnsafe(2);
  len.writeUInt16BE(utf8.length, 0);
  return Buffer.concat([len, utf8]);
}

function buildConnectPacket(clientId, keepAliveSec) {
  const protocolName = encodeUtf8Field('MQTT');
  const protocolLevel = Buffer.from([0x04]); // MQTT 3.1.1
  const connectFlags = Buffer.from([0x02]); // Clean Session
  const keepAliveBuf = Buffer.allocUnsafe(2);
  keepAliveBuf.writeUInt16BE(keepAliveSec, 0);

  const variableHeader = Buffer.concat([
    protocolName,
    protocolLevel,
    connectFlags,
    keepAliveBuf,
  ]);
  const payload = encodeUtf8Field(clientId);
  const body = Buffer.concat([variableHeader, payload]);

  return Buffer.concat([
    Buffer.from([0x10]),
    encodeRemainingLength(body.length),
    body,
  ]);
}

function buildSubscribePacket(packetId, topic) {
  const idBuf = Buffer.allocUnsafe(2);
  idBuf.writeUInt16BE(packetId, 0);
  const payload = Buffer.concat([encodeUtf8Field(topic), Buffer.from([0x00])]);
  const body = Buffer.concat([idBuf, payload]);

  return Buffer.concat([
    Buffer.from([0x82]),
    encodeRemainingLength(body.length),
    body,
  ]);
}

function buildPubackPacket(packetId) {
  const pkt = Buffer.allocUnsafe(4);
  pkt[0] = 0x40;
  pkt[1] = 0x02;
  pkt.writeUInt16BE(packetId, 2);
  return pkt;
}

function tryDecodePacket(buffer) {
  if (buffer.length < 2) {
    return null;
  }

  let multiplier = 1;
  let remainingLength = 0;
  let offset = 1;
  let encodedByte = 0;

  do {
    if (offset >= buffer.length) {
      return null;
    }
    if (offset > 4) {
      throw new Error('Malformed MQTT remaining length');
    }
    encodedByte = buffer[offset];
    remainingLength += (encodedByte & 0x7f) * multiplier;
    multiplier *= 128;
    offset += 1;
  } while ((encodedByte & 0x80) !== 0);

  const totalLength = offset + remainingLength;
  if (buffer.length < totalLength) {
    return null;
  }

  return {
    type: buffer[0] >> 4,
    flags: buffer[0] & 0x0f,
    body: buffer.subarray(offset, totalLength),
    totalLength,
  };
}

let forwardChain = Promise.resolve();

function enqueueForward(topic, payload) {
  forwardChain = forwardChain
    .then(() => forwardToIngest(topic, payload))
    .catch((err) => {
      console.error('[bridge] Forward queue error:', err);
    });
}

async function forwardToIngest(topic, payload) {
  const trimmed = payload.trim();
  const contentType =
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
      ? 'application/json'
      : 'text/plain; charset=utf-8';

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);

  try {
    const res = await fetch(INGEST_URL, {
      method: 'POST',
      headers: {
        'content-type': contentType,
        'x-ingest-secret': INGEST_SECRET,
      },
      body: payload,
      signal: controller.signal,
    });

    const respText = await res.text();
    if (!res.ok) {
      console.error(
        `[bridge] HTTP ${res.status} for [${topic}] ${payload} -> ${respText}`
      );
      return;
    }

    console.log(`[bridge] Forwarded [${topic}] ${payload} -> HTTP ${res.status}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[bridge] POST failed for [${topic}]: ${message}`);
  } finally {
    clearTimeout(timeoutId);
  }
}

let socket = null;
let keepAliveTimer = null;
let reconnectTimer = null;
let reconnectDelayMs = 2000;
let shuttingDown = false;
let packetSeq = 1;

function clearTimers() {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect() {
  if (shuttingDown || reconnectTimer) {
    return;
  }
  const waitMs = reconnectDelayMs;
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, 10000);
  console.log(`[bridge] Reconnecting to MQTT in ${waitMs} ms...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectMqtt();
  }, waitMs);
}

function connectMqtt() {
  if (shuttingDown) {
    return;
  }

  clearTimers();
  let rxBuffer = Buffer.alloc(0);
  let awaitingPingResp = false;

  const client = net.createConnection({ host: MQTT_HOST, port: MQTT_PORT });
  socket = client;

  client.on('connect', () => {
    console.log(`[bridge] TCP connected to ${MQTT_HOST}:${MQTT_PORT}`);
    client.write(buildConnectPacket(MQTT_CLIENT_ID, MQTT_KEEPALIVE_SEC));
  });

  client.on('data', (chunk) => {
    rxBuffer = Buffer.concat([rxBuffer, chunk]);

    while (true) {
      let pkt;
      try {
        pkt = tryDecodePacket(rxBuffer);
      } catch (err) {
        console.error('[bridge] Protocol error:', err);
        client.destroy();
        return;
      }

      if (!pkt) {
        break;
      }

      rxBuffer = rxBuffer.subarray(pkt.totalLength);
      awaitingPingResp = false;

      if (pkt.type === 2) {
        // CONNACK
        const returnCode = pkt.body.length >= 2 ? pkt.body[1] : 255;
        if (returnCode !== 0) {
          console.error(`[bridge] MQTT CONNACK refused (code ${returnCode})`);
          client.destroy();
          return;
        }
        reconnectDelayMs = 2000;
        const subId = packetSeq;
        packetSeq = (packetSeq % 65535) + 1;
        client.write(buildSubscribePacket(subId, MQTT_TOPIC));

        const pingIntervalMs = Math.max(5000, (MQTT_KEEPALIVE_SEC * 1000) / 2);
        keepAliveTimer = setInterval(() => {
          if (client.destroyed) {
            return;
          }
          if (awaitingPingResp) {
            console.warn('[bridge] MQTT PINGRESP timeout, resetting connection');
            client.destroy();
            return;
          }
          awaitingPingResp = true;
          client.write(Buffer.from([0xc0, 0x00]));
        }, pingIntervalMs);
      } else if (pkt.type === 9) {
        // SUBACK
        const grant = pkt.body.length >= 3 ? pkt.body[2] : 0x80;
        if (grant === 0x80) {
          console.error(`[bridge] Subscription rejected for ${MQTT_TOPIC}`);
          client.destroy();
          return;
        }
        console.log(
          `[bridge] Subscribed to "${MQTT_TOPIC}" -> forwarding to ${INGEST_URL}`
        );
      } else if (pkt.type === 3) {
        // PUBLISH
        if (pkt.body.length < 2) {
          continue;
        }
        const topicLen = pkt.body.readUInt16BE(0);
        if (pkt.body.length < 2 + topicLen) {
          continue;
        }
        const topic = pkt.body.toString('utf8', 2, 2 + topicLen);
        let pos = 2 + topicLen;
        const qos = (pkt.flags >> 1) & 0x03;

        if (qos > 0) {
          if (pkt.body.length < pos + 2) {
            continue;
          }
          const pubPacketId = pkt.body.readUInt16BE(pos);
          pos += 2;
          if (qos === 1) {
            client.write(buildPubackPacket(pubPacketId));
          }
        }

        const payload = pkt.body.toString('utf8', pos);
        enqueueForward(topic, payload);
      }
    }
  });

  client.on('error', (err) => {
    console.error(`[bridge] MQTT socket error: ${err.message}`);
  });

  client.on('close', () => {
    clearTimers();
    if (socket === client) {
      socket = null;
    }
    scheduleReconnect();
  });
}

function shutdown() {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  clearTimers();
  if (socket && !socket.destroyed) {
    try {
      socket.end(Buffer.from([0xe0, 0x00]));
    } catch {
      socket.destroy();
    }
  }
  setTimeout(() => process.exit(0), 200);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

connectMqtt();