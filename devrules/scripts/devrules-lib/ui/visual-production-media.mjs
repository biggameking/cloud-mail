import path from 'node:path';

// Bounded metadata inspection, not a decoder or an authenticity certificate.
export function rasterDimensions(bytes) {
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF'
    && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8 ' && bytes.subarray(23, 26).equals(Buffer.from([157, 1, 42]))) {
      return { width: bytes.readUInt16LE(26) & 16383, height: bytes.readUInt16LE(28) & 16383 };
    }
    if (kind === 'VP8L' && bytes[20] === 47) {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 16383) + 1, height: ((bits >>> 14) & 16383) + 1 };
    }
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 255) break;
      const marker = bytes[offset + 1];
      if (marker === 217 || marker === 218) break;
      if (marker === 255) { offset += 1; continue; }
      const length = bytes.readUInt16BE(offset + 2);
      if (length < 2 || offset + 2 + length > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 8) {
        return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

export function isVisualAsset(bytes, artifact) {
  if (rasterDimensions(bytes)) return true;
  return path.extname(artifact.path).toLowerCase() === '.svg' && /<svg[\s>]/.test(bytes.toString('utf8'));
}

export function isProductionSource(bytes, artifact) {
  const extension = path.extname(artifact.path).toLowerCase();
  if (artifact.kind === 'runtime-scene') {
    // Source identity is reviewable; evaluating arbitrary scene code is not this validator's job.
    return ['.js', '.mjs', '.ts', '.tsx', '.jsx', '.wgsl', '.glsl'].includes(extension) && bytes.length > 0;
  }
  if (!['model', 'scene'].includes(artifact.kind)) return false;
  if (extension === '.blend') return bytes.length > 12 && bytes.toString('ascii', 0, 7) === 'BLENDER';
  if (extension === '.glb') return bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'glTF'
    && bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) === bytes.length;
  if (extension === '.gltf') {
    let value;
    try { value = JSON.parse(bytes.toString('utf8')); } catch { return false; }
    return value?.asset?.version === '2.0' && Array.isArray(value.scenes) && value.scenes.length > 0
      && Array.isArray(value.nodes) && value.nodes.length > 0;
  }
  if (extension === '.scn') {
    // SceneKit's native scene archive is an Apple binary/XML property list,
    // not one of the interchange formats above. Accept only a non-empty
    // property-list archive that carries a SceneKit class marker, so a
    // generic plist cannot masquerade as an authored 3D source.
    const header = bytes.subarray(0, 8).toString('ascii');
    if (header === 'bplist00') {
      return [Buffer.from('SCNScene'), Buffer.from('SCNNode'), Buffer.from('SCNGeometry')]
        .some((marker) => bytes.includes(marker));
    }
    const prefix = bytes.toString('utf8', 0, Math.min(bytes.length, 8192));
    return /<plist[\s>]/.test(prefix) && /SCN(?:Scene|Node|Geometry)/.test(prefix);
  }
  if (extension === '.obj') return /^v\s+[-\d.]/m.test(bytes.toString('utf8')) && /^f\s+\d/m.test(bytes.toString('utf8'));
  return false;
}
