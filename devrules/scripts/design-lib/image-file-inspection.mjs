import path from 'node:path';
import zlib from 'node:zlib';

const MAX_METADATA_FIELDS = 64;
const MAX_METADATA_TEXT_BYTES = 1_000_000;
const MAX_DECOMPRESSED_TEXT_BYTES = 1_000_000;

export function inspectImageBuffer(buffer, fileName = '') {
  if (!Buffer.isBuffer(buffer)) throw new Error('image inspection requires a Buffer');
  const parsed = parsePng(buffer) ?? parseJpeg(buffer) ?? parseWebp(buffer);
  if (!parsed) throw new Error(`unsupported or invalid image content: ${path.basename(fileName) || '<buffer>'}`);
  const extension = path.extname(fileName).toLocaleLowerCase('en-US');
  const expected = extension === '.png' ? 'png'
    : ['.jpg', '.jpeg'].includes(extension) ? 'jpeg'
      : extension === '.webp' ? 'webp' : '';
  const warnings = [];
  if (expected && expected !== parsed.format) warnings.push({
    code: 'extension-signature-mismatch',
    message: `extension implies ${expected}, but content signature is ${parsed.format}`,
  });
  validateDimensions(parsed.width, parsed.height);
  return { ...parsed, warnings };
}

function parsePng(buffer) {
  if (buffer.length < 33 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  let offset = 8;
  let transparent = false;
  const metadata = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;
    if (length > buffer.length || chunkEnd > buffer.length) throw new Error('invalid PNG chunk bounds');
    const type = buffer.subarray(offset + 4, dataStart).toString('ascii');
    const data = buffer.subarray(dataStart, dataEnd);
    if (type === 'tRNS') transparent = true;
    if (type === 'tEXt') addPngText(metadata, data, false, false);
    if (type === 'zTXt') addPngText(metadata, data, true, false);
    if (type === 'iTXt') addPngText(metadata, data, false, true);
    offset = chunkEnd;
    if (type === 'IEND') break;
  }
  return {
    format: 'png', width, height,
    hasAlpha: [4, 6].includes(colorType) || transparent,
    metadata,
  };
}

function addPngText(target, data, compressed, international) {
  if (target.length >= MAX_METADATA_FIELDS || data.length > MAX_METADATA_TEXT_BYTES) return;
  try {
    if (international) {
      const keywordEnd = data.indexOf(0);
      if (keywordEnd < 1 || keywordEnd > 79 || keywordEnd + 3 > data.length) return;
      const keyword = data.subarray(0, keywordEnd).toString('latin1');
      const compressionFlag = data[keywordEnd + 1];
      const compressionMethod = data[keywordEnd + 2];
      let cursor = keywordEnd + 3;
      const languageEnd = data.indexOf(0, cursor);
      if (languageEnd < 0) return;
      cursor = languageEnd + 1;
      const translatedEnd = data.indexOf(0, cursor);
      if (translatedEnd < 0) return;
      cursor = translatedEnd + 1;
      let payload = data.subarray(cursor);
      if (compressionFlag === 1) {
        if (compressionMethod !== 0) return;
        payload = inflateBounded(payload);
      }
      addMetadata(target, keyword, payload.toString('utf8'), 'png-iTXt');
      return;
    }

    const keywordEnd = data.indexOf(0);
    if (keywordEnd < 1 || keywordEnd > 79) return;
    const keyword = data.subarray(0, keywordEnd).toString('latin1');
    let payload = data.subarray(keywordEnd + 1);
    if (compressed) {
      if (payload.length < 2 || payload[0] !== 0) return;
      payload = inflateBounded(payload.subarray(1));
    }
    addMetadata(target, keyword, payload.toString('latin1'), compressed ? 'png-zTXt' : 'png-tEXt');
  } catch {
    // Malformed ancillary text is non-authoritative and must not invalidate pixels.
  }
}

function parseJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  const metadata = [];
  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let width = 0;
  let height = 0;
  let offset = 2;
  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) { offset += 1; continue; }
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
    if (offset >= buffer.length) break;
    const marker = buffer[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) throw new Error('invalid JPEG segment header');
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) throw new Error('invalid JPEG segment bounds');
    const data = buffer.subarray(offset + 2, offset + length);
    if (startOfFrame.has(marker) && data.length >= 5) {
      height = data.readUInt16BE(1);
      width = data.readUInt16BE(3);
    } else if (marker === 0xfe) {
      addMetadata(metadata, 'Comment', decodeBoundedText(data), 'jpeg-comment');
    } else if (marker === 0xe1) {
      addJpegApp1Metadata(metadata, data);
    }
    offset += length;
  }
  if (!width || !height) throw new Error('JPEG dimensions are missing');
  return { format: 'jpeg', width, height, hasAlpha: false, metadata };
}

function addJpegApp1Metadata(target, data) {
  const exifHeader = Buffer.from('Exif\0\0', 'binary');
  const xmpHeader = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'binary');
  if (data.subarray(0, exifHeader.length).equals(exifHeader)) {
    for (const field of readExifTextFields(data.subarray(exifHeader.length))) addMetadata(target, field.key, field.value, 'jpeg-exif');
    return;
  }
  if (data.subarray(0, xmpHeader.length).equals(xmpHeader)) {
    addMetadata(target, 'XMP', decodeBoundedText(data.subarray(xmpHeader.length)), 'jpeg-xmp');
  }
}

function parseWebp(buffer) {
  if (buffer.length < 20 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF' || buffer.subarray(8, 12).toString('ascii') !== 'WEBP') return null;
  const metadata = [];
  let width = 0;
  let height = 0;
  let hasAlpha = false;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const type = buffer.subarray(offset, offset + 4).toString('ascii');
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (size > buffer.length || end > buffer.length) throw new Error('invalid WebP chunk bounds');
    const data = buffer.subarray(start, end);
    if (type === 'VP8X' && data.length >= 10) {
      hasAlpha = Boolean(data[0] & 0x10);
      width = readUInt24LE(data, 4) + 1;
      height = readUInt24LE(data, 7) + 1;
    } else if (type === 'VP8 ' && data.length >= 10 && data.subarray(3, 6).toString('hex') === '9d012a') {
      width ||= data.readUInt16LE(6) & 0x3fff;
      height ||= data.readUInt16LE(8) & 0x3fff;
    } else if (type === 'VP8L' && data.length >= 5 && data[0] === 0x2f) {
      width ||= 1 + (((data[2] & 0x3f) << 8) | data[1]);
      height ||= 1 + (((data[4] & 0x0f) << 10) | (data[3] << 2) | ((data[2] & 0xc0) >> 6));
      hasAlpha = true;
    } else if (type === 'EXIF') {
      const payload = data.subarray(0, 6).toString('binary') === 'Exif\0\0' ? data.subarray(6) : data;
      for (const field of readExifTextFields(payload)) addMetadata(metadata, field.key, field.value, 'webp-exif');
    } else if (type === 'XMP ') {
      addMetadata(metadata, 'XMP', decodeBoundedText(data), 'webp-xmp');
    }
    offset = end + (size % 2);
  }
  if (!width || !height) throw new Error('WebP dimensions are missing');
  return { format: 'webp', width, height, hasAlpha, metadata };
}

function readExifTextFields(tiff) {
  if (tiff.length < 8) return [];
  const byteOrder = tiff.subarray(0, 2).toString('ascii');
  if (!['II', 'MM'].includes(byteOrder)) return [];
  const little = byteOrder === 'II';
  const read16 = (offset) => little ? tiff.readUInt16LE(offset) : tiff.readUInt16BE(offset);
  const read32 = (offset) => little ? tiff.readUInt32LE(offset) : tiff.readUInt32BE(offset);
  if (read16(2) !== 42) return [];
  const fields = [];
  const visited = new Set();

  const visitIfd = (ifdOffset, depth) => {
    if (depth > 3 || visited.has(ifdOffset) || ifdOffset + 2 > tiff.length) return;
    visited.add(ifdOffset);
    const count = read16(ifdOffset);
    if (count > 1024 || ifdOffset + 2 + (count * 12) > tiff.length) return;
    for (let index = 0; index < count; index++) {
      const entry = ifdOffset + 2 + (index * 12);
      const tag = read16(entry);
      const type = read16(entry + 2);
      const length = read32(entry + 4);
      const unit = ({ 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 })[type] ?? 0;
      const bytes = unit * length;
      const dataOffset = bytes <= 4 ? entry + 8 : read32(entry + 8);
      if (!unit || bytes > MAX_METADATA_TEXT_BYTES || dataOffset + bytes > tiff.length) continue;
      if (tag === 0x8769 && type === 4 && length === 1) visitIfd(read32(entry + 8), depth + 1);
      if (tag === 0x010e || tag === 0x9286 || tag === 0x9c9c) {
        const raw = tiff.subarray(dataOffset, dataOffset + bytes);
        fields.push({ key: exifTagName(tag), value: decodeExifText(raw, little) });
      }
    }
    const nextOffsetAt = ifdOffset + 2 + (count * 12);
    if (nextOffsetAt + 4 <= tiff.length) {
      const next = read32(nextOffsetAt);
      if (next) visitIfd(next, depth + 1);
    }
  };
  visitIfd(read32(4), 0);
  return fields;
}

function decodeExifText(raw, little) {
  if (raw.subarray(0, 8).toString('ascii').startsWith('ASCII')) return cleanText(raw.subarray(8).toString('utf8'));
  if (raw.subarray(0, 8).toString('ascii').startsWith('UNICODE')) {
    const payload = raw.subarray(8);
    if (little) return cleanText(payload.toString('utf16le'));
    const swapped = Buffer.alloc(payload.length - (payload.length % 2));
    for (let index = 0; index < swapped.length; index += 2) { swapped[index] = payload[index + 1]; swapped[index + 1] = payload[index]; }
    return cleanText(swapped.toString('utf16le'));
  }
  return decodeBoundedText(raw);
}

function exifTagName(tag) {
  return tag === 0x010e ? 'ImageDescription' : tag === 0x9286 ? 'UserComment' : 'XPComment';
}

function inflateBounded(buffer) {
  return zlib.inflateSync(buffer, { maxOutputLength: MAX_DECOMPRESSED_TEXT_BYTES });
}

function addMetadata(target, key, value, container) {
  if (target.length >= MAX_METADATA_FIELDS) return;
  const cleanedKey = cleanText(String(key)).slice(0, 128);
  const cleanedValue = cleanText(String(value)).slice(0, MAX_METADATA_TEXT_BYTES);
  if (!cleanedKey || !cleanedValue) return;
  target.push({ key: cleanedKey, value: cleanedValue, container });
}

function decodeBoundedText(buffer) {
  return cleanText(buffer.subarray(0, MAX_METADATA_TEXT_BYTES).toString('utf8'));
}

function cleanText(value) {
  return String(value).replace(/\0+$/g, '').trim();
}

function readUInt24LE(buffer, offset) {
  return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}

function validateDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 100_000 || height > 100_000) {
    throw new Error(`invalid image dimensions: ${width}x${height}`);
  }
}
