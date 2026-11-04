import { deflateSync } from 'node:zlib';

export function simpleControlVisualPlan(surfaceIds) {
  return {
    schemaVersion: 1, stage: 'integration', intent: 'delivery',
    brief: 'This fixture is an ordinary task form with text and native controls; it has no illustrative subject or spatial scene.',
    regions: surfaceIds.map((surfaceId, index) => ({
      id: `controls-${index}`, surfaceId, role: 'interface', visualDemand: 'simple',
      appearance: 'Readable text and platform-native control geometry.',
      behavior: 'static', route: 'native-geometry',
      reason: 'The form consists of ordinary controls, so no image or model production is required.',
      tool: 'fixture native controls', capability: 'available',
      provenance: 'Locally authored form fixture.', placeholder: false,
      acceptance: ['Control hierarchy and labels remain visible in the actual target render.'],
    })),
  };
}

// Valid flat raster fixture for metadata tests, never a visual-quality sample.
export function rasterFixture(width, height) {
  const chunk = (name, data) => {
    const payload = Buffer.concat([Buffer.from(name), data]);
    let crc = 0xffffffff;
    for (const byte of payload) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, payload, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((width * 3 + 1) * height))), chunk('IEND', Buffer.alloc(0))]);
}
