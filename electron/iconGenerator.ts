import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.subarray(y * stride, (y + 1) * stride).forEach((val, idx) => {
      raw[y * (stride + 1) + 1 + idx] = val;
    });
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

export function createStatusPngBuffer(status: 'ok' | 'warning' | 'critical' | 'brand', size = 32): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  const bgHex = '#111822';
  const accentHex =
    status === 'critical'
      ? '#ef4444'
      : status === 'warning'
        ? '#f59e0b'
        : status === 'ok'
          ? '#22c55e'
          : '#2dd4bf';

  const [bgR, bgG, bgB] = hexToRgb(bgHex);
  const [acR, acG, acB] = hexToRgb(accentHex);

  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const outerR = size * 0.45;
  const ringR = size * 0.37;

  // Pulse waveform points normalized [0..1]
  const pulseY = (nx: number): number => {
    if (nx < 0.25 || nx > 0.78) return 0.52;
    if (nx < 0.36) return 0.52 - ((nx - 0.25) / 0.11) * 0.14;
    if (nx < 0.48) return 0.38 + ((nx - 0.36) / 0.12) * 0.34;
    if (nx < 0.60) return 0.72 - ((nx - 0.48) / 0.12) * 0.46;
    if (nx < 0.70) return 0.26 + ((nx - 0.60) / 0.10) * 0.32;
    return 0.58 - ((nx - 0.70) / 0.08) * 0.06;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      if (dist > outerR + 0.8) {
        rgba[idx + 3] = 0;
        continue;
      }

      const alphaEdge = dist > outerR - 0.8 ? Math.max(0, Math.min(1, (outerR + 0.8 - dist) / 1.6)) : 1;

      const nx = x / size;
      const ny = y / size;
      const onRing = dist >= ringR && dist <= outerR;
      const targetPy = pulseY(nx);
      const onPulse =
        nx >= 0.18 &&
        nx <= 0.84 &&
        Math.abs(ny - targetPy) <= (size >= 48 ? 0.045 : 0.065);

      if (onRing || onPulse) {
        rgba[idx] = acR;
        rgba[idx + 1] = acG;
        rgba[idx + 2] = acB;
        rgba[idx + 3] = Math.round(255 * alphaEdge);
      } else {
        rgba[idx] = bgR;
        rgba[idx + 1] = bgG;
        rgba[idx + 2] = bgB;
        rgba[idx + 3] = Math.round(255 * alphaEdge);
      }
    }
  }

  return encodePng(size, size, rgba);
}
