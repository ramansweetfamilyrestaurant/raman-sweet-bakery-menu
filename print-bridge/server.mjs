import http from 'node:http';
import net from 'node:net';

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = Number(process.env.PRINT_BRIDGE_PORT) || 9101;
const TCP_TIMEOUT_MS = 3500;

/**
 * Converts RawBT-style markup text from TouchQR into raw ESC/POS binary bytes
 * compatible with standard 58mm/80mm LAN thermal printers on TCP port 9100.
 */
export function encodeEscPosFromRawText(rawText = '') {
  const chunks = [];
  // ESC @ (Initialize printer)
  chunks.push(Buffer.from([0x1b, 0x40]));

  const pushText = (txt) => {
    if (!txt) return;
    // Replace ₹ with "Rs." for thermal printers lacking UTF-8/CP437 rupee glyph
    const sanitized = String(txt).replace(/₹/g, 'Rs.');
    chunks.push(Buffer.from(sanitized, 'latin1'));
  };

  // Native ESC/POS QR Code (Model 2, module size 6, EC level M)
  const pushQrCode = (data) => {
    const qrBuf = Buffer.from(String(data || '').trim(), 'utf8');
    if (!qrBuf.length) return;
    const len = qrBuf.length + 3;
    const pL = len & 0xff;
    const pH = (len >> 8) & 0xff;
    chunks.push(Buffer.from([0x1b, 0x61, 0x01])); // Center
    chunks.push(Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00])); // Model 2
    chunks.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06])); // Size 6
    chunks.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31])); // EC level M
    chunks.push(Buffer.from([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30])); // Store data
    chunks.push(qrBuf);
    chunks.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30])); // Print QR
    chunks.push(Buffer.from([0x0a, 0x1b, 0x61, 0x00])); // LF + Left align
  };

  const tokenRegex = /(<\/?(?:big|bold|center|left|cut|qrcode)>|<qrcode>[\s\S]*?<\/qrcode>)/gi;
  const parts = String(rawText || '').split(tokenRegex);

  let didCut = false;
  for (const part of parts) {
    if (!part) continue;
    const lower = part.toLowerCase();
    if (lower.startsWith('<qrcode>') && lower.endsWith('</qrcode>')) {
      pushQrCode(part.slice(8, -9));
    } else if (lower === '<center>') {
      chunks.push(Buffer.from([0x1b, 0x61, 0x01]));
    } else if (lower === '<left>') {
      chunks.push(Buffer.from([0x1b, 0x61, 0x00]));
    } else if (lower === '<bold>') {
      chunks.push(Buffer.from([0x1b, 0x45, 0x01]));
    } else if (lower === '</bold>') {
      chunks.push(Buffer.from([0x1b, 0x45, 0x00]));
    } else if (lower === '<big>') {
      chunks.push(Buffer.from([0x1d, 0x21, 0x11]));
    } else if (lower === '</big>') {
      chunks.push(Buffer.from([0x1d, 0x21, 0x00]));
    } else if (lower === '<cut>') {
      chunks.push(Buffer.from([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]));
      didCut = true;
    } else {
      pushText(part);
    }
  }

  if (!didCut) {
    chunks.push(Buffer.from([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]));
  }
  return Buffer.concat(chunks);
}

/**
 * Parses a printer target like "192.168.1.200" or "192.168.1.200:9100".
 */
export function parsePrinterTarget(target) {
  const clean = String(target || '').trim();
  if (!clean) return null;
  const match = clean.match(/^([a-zA-Z0-9.-]+)(?::(\d{1,5}))?$/);
  if (!match) return null;
  const host = match[1];
  const port = match[2] ? Number(match[2]) : 9100;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

function sendTcpEscPos(host, port, buffer) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(TCP_TIMEOUT_MS);
    socket.on('timeout', () => finish(new Error(`Timed out connecting to printer ${host}:${port}`)));
    socket.on('error', (err) => finish(err));
    socket.on('connect', () => {
      socket.write(buffer, (writeErr) => {
        if (writeErr) return finish(writeErr);
        socket.end(() => finish(null));
      });
    });
  });
}

function writeCorsHeaders(res, req) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

export function createPrintBridgeServer() {
  return http.createServer(async (req, res) => {
    writeCorsHeaders(res, req);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'touchqr-print-bridge', version: '1.0.0' }));
      return;
    }

    if (req.method === 'POST' && req.url === '/print') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 512 * 1024) req.destroy();
      });
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const target = parsePrinterTarget(parsed.target);
          if (!target) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Invalid printer IP/target' }));
            return;
          }
          const escposBuffer = encodeEscPosFromRawText(parsed.rawText || '');
          await sendTcpEscPos(target.host, target.port, escposBuffer);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, host: target.host, port: target.port, bytes: escposBuffer.length }));
        } catch (err) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Print failed' }));
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });
}

// Start server when run directly
const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isDirectRun) {
  const server = createPrintBridgeServer();
  server.listen(BRIDGE_PORT, BRIDGE_HOST, () => {
    console.log(`[TouchQR Print Bridge] Listening on http://${BRIDGE_HOST}:${BRIDGE_PORT}`);
    console.log('Keep this window open on your Counter PC for 1-click Dual LAN Printer routing.');
  });
}
