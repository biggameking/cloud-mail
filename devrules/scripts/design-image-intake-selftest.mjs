#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, 'design-style-library.mjs');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-image-intake-'));

try {
  const source = path.join(tempRoot, 'reference-set');
  fs.mkdirSync(source, { recursive: true });

  const a1111 = [
    'quiet editorial product photograph, ruled paper texture',
    'Negative prompt: glossy plastic, neon glow',
    'Steps: 28, Sampler: DPM++ 2M, CFG scale: 6.5, Seed: 4242, Size: 800x600, Model: fixture-xl, Schedule type: Karras',
  ].join('\n');
  writeBinary(path.join(source, 'a1111.jpg'), jpegWithComment(800, 600, a1111));
  writeBinary(path.join(source, 'a1111-exif.jpg'), jpegWithExif(320, 200, a1111));

  const comfyGraph = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'fixture-comfy.safetensors' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: 'paper cut geometry, warm ink, sparse grid' } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: 'photorealistic, chrome' } },
    4: { class_type: 'KSampler', inputs: { positive: ['2', 0], negative: ['3', 0], seed: 99, steps: 24, cfg: 5.5, sampler_name: 'euler', scheduler: 'normal', denoise: 0.9 } },
  };
  writeBinary(path.join(source, 'nested', 'comfy.png'), pngWithText(640, 960, { prompt: JSON.stringify(comfyGraph), workflow: '{"nodes":[]}' }));

  const fooocus = JSON.stringify({
    prompt: 'soft clay shapes, muted coral and teal, friendly spacing',
    negative_prompt: 'hard chrome, black glass',
    base_model: 'fixture-fooocus.safetensors', sampler: 'dpmpp_2m_sde_gpu', seed: 73, steps: 30, cfg: 4,
    width: 1024, height: 768, styles: ['fixture-style'],
  });
  writeBinary(path.join(source, 'fooocus.webp'), webpWithXmp(1024, 768, fooocus));

  writeBinary(path.join(source, 'mismatch.jpg'), pngWithText(16, 9, { Description: 'generic image prompt' }));
  fs.writeFileSync(path.join(source, 'ignored.txt'), 'not an image\n', 'utf8');
  try { fs.symlinkSync(path.join(source, 'a1111.jpg'), path.join(source, 'ignored-link.jpg')); } catch {}

  const before = snapshot(source);
  const review = path.join(tempRoot, 'review');
  const args = [
    cli, 'absorb-image', '--source', source, '--source-url', 'https://community.example/styles/item?token=private#fragment',
    '--id', 'fixture-image-style', '--out', review, '--json',
  ];
  const dryRun = jsonRun(args, 0);
  assert(dryRun.status === 'planned', 'dry-run status is not planned');
  assert(!fs.existsSync(review), 'dry-run created the review directory');
  assert(snapshot(source) === before, 'dry-run mutated image sources');
  assert(dryRun.report.summary.imageCount === 5, 'image directory enumeration is incorrect');
  assert(dryRun.report.summary.formats.jpeg === 2 && dryRun.report.summary.formats.png === 2 && dryRun.report.summary.formats.webp === 1, 'format signature counts are incorrect');
  assert(dryRun.report.summary.generationTools.automatic1111 === 2, 'A1111 metadata was not detected in JPEG comment and EXIF');
  assert(dryRun.report.summary.generationTools.comfyui === 1, 'ComfyUI metadata was not detected');
  assert(dryRun.report.summary.generationTools.fooocus === 1, 'Fooocus metadata was not detected');
  assert(dryRun.report.safety.symlinksFollowed === false, 'symlink safety contract is false');
  assert(dryRun.report.safety.symlinksIgnored >= 0, 'symlink accounting is missing');
  assert(!JSON.stringify(dryRun.report).includes(tempRoot), 'report leaked an absolute local path');
  assert(!JSON.stringify(dryRun.report).includes('token=private'), 'report leaked URL query parameters');

  const automatic = dryRun.report.images.find((image) => image.name === 'a1111.jpg');
  assert(automatic.width === 800 && automatic.height === 600 && automatic.aspectRatio === '4:3', 'JPEG dimensions are incorrect');
  assert(automatic.embeddedGeneration.positivePrompt.startsWith('quiet editorial'), 'A1111 positive prompt is incorrect');
  assert(automatic.embeddedGeneration.negativePrompt.startsWith('glossy plastic'), 'A1111 negative prompt is incorrect');
  assert(automatic.embeddedGeneration.parameters.steps === 28 && automatic.embeddedGeneration.parameters.width === 800, 'A1111 parameters are incorrect');
  const exif = dryRun.report.images.find((image) => image.name === 'a1111-exif.jpg');
  assert(exif.embeddedGeneration.tool === 'automatic1111' && exif.width === 320 && exif.height === 200, 'A1111 EXIF metadata is incorrect');

  const comfy = dryRun.report.images.find((image) => image.embeddedGeneration.tool === 'comfyui');
  assert(comfy.embeddedGeneration.positivePrompt.includes('paper cut geometry'), 'ComfyUI positive prompt is incorrect');
  assert(comfy.embeddedGeneration.negativePrompt.includes('photorealistic'), 'ComfyUI negative prompt is incorrect');
  assert(comfy.embeddedGeneration.parameters.model === 'fixture-comfy.safetensors', 'ComfyUI model is incorrect');

  const fooocusImage = dryRun.report.images.find((image) => image.embeddedGeneration.tool === 'fooocus');
  assert(fooocusImage.width === 1024 && fooocusImage.height === 768, 'WebP dimensions are incorrect');
  assert(fooocusImage.embeddedGeneration.parameters.seed === 73, 'Fooocus settings are incorrect');
  assert(dryRun.report.images.some((image) => image.warnings.some((warning) => warning.code === 'extension-signature-mismatch')), 'signature mismatch warning is missing');
  assert(dryRun.report.images.every((image) => image.embeddedGeneration.publicationPolicy), 'embedded metadata publication boundary is missing');

  jsonRun([...args, '--apply'], 0);
  assert(fs.readdirSync(review).sort().join(',') === 'ANALYSIS.md,image-source-manifest.json', 'apply wrote undeclared review files');
  assert(fs.readFileSync(path.join(review, 'ANALYSIS.md'), 'utf8').includes('content-to-style separation'), 'analysis checklist omitted content/style separation');
  assert(snapshot(source) === before, 'apply mutated image sources');
  jsonRun([...args, '--apply'], 1);

  const bad = path.join(tempRoot, 'bad.png');
  fs.writeFileSync(bad, 'not a PNG', 'utf8');
  jsonRun([cli, 'absorb-image', '--source', bad, '--id', 'bad-image', '--json'], 1);

  const styleDna = spawnSync(process.execPath, [path.join(here, 'design-style-dna-selftest.mjs')], { encoding: 'utf8', windowsHide: true });
  if (styleDna.status !== 0) throw new Error(`Style DNA selftest failed\n${styleDna.stdout}\n${styleDna.stderr}`);

  process.stdout.write('[design-image-intake-selftest] OK — safe intake plus Style DNA consensus and triple-target prompt compilation passed\n');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

function pngWithText(width, height, fields) {
  const signature = Buffer.from('89504e470d0a1a0a', 'hex');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Buffer.alloc(height * ((width * 4) + 1));
  const chunks = [pngChunk('IHDR', ihdr)];
  for (const [key, value] of Object.entries(fields)) chunks.push(pngChunk('tEXt', Buffer.concat([Buffer.from(key, 'latin1'), Buffer.from([0]), Buffer.from(value, 'latin1')])));
  chunks.push(pngChunk('IDAT', zlib.deflateSync(rows)), pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat([signature, ...chunks]);
}

function pngChunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  name.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(Buffer.concat([name, data])), 8 + data.length);
  return result;
}

function jpegWithComment(width, height, comment) {
  const text = Buffer.from(comment, 'utf8');
  const com = Buffer.alloc(4 + text.length);
  com[0] = 0xff; com[1] = 0xfe; com.writeUInt16BE(text.length + 2, 2); text.copy(com, 4);
  const sofData = Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const sof = Buffer.alloc(4 + sofData.length);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(sofData.length + 2, 2); sofData.copy(sof, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), com, sof, Buffer.from([0xff, 0xd9])]);
}

function jpegWithExif(width, height, comment) {
  const payload = Buffer.concat([Buffer.from('ASCII\0\0\0', 'binary'), Buffer.from(comment, 'utf8')]);
  const tiff = Buffer.alloc(44 + payload.length);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x8769, 10);
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(26, 18);
  tiff.writeUInt32LE(0, 22);
  tiff.writeUInt16LE(1, 26);
  tiff.writeUInt16LE(0x9286, 28);
  tiff.writeUInt16LE(7, 30);
  tiff.writeUInt32LE(payload.length, 32);
  tiff.writeUInt32LE(44, 36);
  tiff.writeUInt32LE(0, 40);
  payload.copy(tiff, 44);
  const exifData = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const app1 = Buffer.alloc(4 + exifData.length);
  app1[0] = 0xff; app1[1] = 0xe1; app1.writeUInt16BE(exifData.length + 2, 2); exifData.copy(app1, 4);
  const sofData = Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const sof = Buffer.alloc(4 + sofData.length);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(sofData.length + 2, 2); sofData.copy(sof, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof, Buffer.from([0xff, 0xd9])]);
}

function webpWithXmp(width, height, xmp) {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x04;
  writeUInt24LE(vp8x, width - 1, 4);
  writeUInt24LE(vp8x, height - 1, 7);
  const body = Buffer.concat([riffChunk('VP8X', vp8x), riffChunk('XMP ', Buffer.from(xmp, 'utf8'))]);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

function riffChunk(type, data) {
  const padding = data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0);
  const header = Buffer.alloc(8);
  header.write(type, 0, 'ascii');
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, padding]);
}

function writeUInt24LE(buffer, value, offset) {
  buffer[offset] = value & 0xff;
  buffer[offset + 1] = (value >> 8) & 0xff;
  buffer[offset + 2] = (value >> 16) & 0xff;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function jsonRun(args, expectedStatus) {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== expectedStatus) throw new Error(`command exited ${result.status}, expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  if (!result.stdout.trim()) return null;
  try { return JSON.parse(result.stdout); } catch (error) { throw new Error(`invalid JSON output: ${error.message}\n${result.stdout}`); }
}

function writeBinary(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function snapshot(root) {
  const rows = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) { rows.push(`${path.relative(root, file)}:symlink`); continue; }
      if (entry.isDirectory()) visit(file);
      else rows.push(`${path.relative(root, file)}:${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`);
    }
  };
  visit(root);
  return rows.join('\n');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
