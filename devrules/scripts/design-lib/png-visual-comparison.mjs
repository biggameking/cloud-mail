import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function comparePngBuffers(referenceBuffer, candidateBuffer) {
  const reference = decodePng(referenceBuffer, 'reference PNG');
  const candidate = decodePng(candidateBuffer, 'candidate PNG');
  if (reference.width !== candidate.width || reference.height !== candidate.height) {
    throw new Error(`PNG dimensions differ: ${reference.width}x${reference.height} versus ${candidate.width}x${candidate.height}`);
  }

  const pixels = reference.width * reference.height;
  let absoluteError = 0;
  let darkIntersection = 0;
  let darkUnion = 0;
  let referenceLumaSum = 0;
  let candidateLumaSum = 0;
  let referenceLumaSquares = 0;
  let candidateLumaSquares = 0;
  let lumaProducts = 0;

  const referenceLuma = new Float64Array(pixels);
  const candidateLuma = new Float64Array(pixels);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const offset = pixel * 4;
    absoluteError += Math.abs(reference.rgba[offset] - candidate.rgba[offset]);
    absoluteError += Math.abs(reference.rgba[offset + 1] - candidate.rgba[offset + 1]);
    absoluteError += Math.abs(reference.rgba[offset + 2] - candidate.rgba[offset + 2]);
    const left = luminance(reference.rgba, offset);
    const right = luminance(candidate.rgba, offset);
    referenceLuma[pixel] = left;
    candidateLuma[pixel] = right;
    referenceLumaSum += left;
    candidateLumaSum += right;
    referenceLumaSquares += left * left;
    candidateLumaSquares += right * right;
    lumaProducts += left * right;
    const leftDark = left < 105;
    const rightDark = right < 105;
    if (leftDark && rightDark) darkIntersection += 1;
    if (leftDark || rightDark) darkUnion += 1;
  }

  const referenceMean = referenceLumaSum / pixels;
  const candidateMean = candidateLumaSum / pixels;
  const referenceVariance = Math.max(0, (referenceLumaSquares / pixels) - (referenceMean * referenceMean));
  const candidateVariance = Math.max(0, (candidateLumaSquares / pixels) - (candidateMean * candidateMean));
  const covariance = (lumaProducts / pixels) - (referenceMean * candidateMean);
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const globalSsim = ((2 * referenceMean * candidateMean + c1) * (2 * covariance + c2))
    / (((referenceMean ** 2) + (candidateMean ** 2) + c1) * (referenceVariance + candidateVariance + c2));

  const coarseReference = coarseLuma(referenceLuma, reference.width, reference.height, 48, 36);
  const coarseCandidate = coarseLuma(candidateLuma, candidate.width, candidate.height, 48, 36);
  let coarseError = 0;
  for (let index = 0; index < coarseReference.length; index += 1) {
    coarseError += Math.abs(coarseReference[index] - coarseCandidate[index]);
  }
  const referenceEdges = coarseEdges(coarseReference, 48, 36);
  const candidateEdges = coarseEdges(coarseCandidate, 48, 36);

  return {
    algorithm: 'devrules-png-visual-comparison@1',
    width: reference.width,
    height: reference.height,
    normalizedMae: round(absoluteError / (pixels * 3 * 255)),
    globalSsim: round(globalSsim),
    coarseLumaMae: round(coarseError / (coarseReference.length * 255)),
    coarseEdgeCorrelation: round(pearson(referenceEdges, candidateEdges)),
    darkPixelIou: round(darkUnion === 0 ? 1 : darkIntersection / darkUnion),
  };
}

export function decodePng(buffer, label = 'PNG') {
  if (!Buffer.isBuffer(buffer)) throw new Error(`${label} must be a Buffer`);
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error(`${label} has an invalid signature`);
  let offset = 8;
  let header = null;
  const idat = [];
  let ended = false;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) throw new Error(`${label} has a truncated ${type || 'unknown'} chunk`);
    const data = buffer.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      if (header || length !== 13) throw new Error(`${label} has an invalid IHDR chunk`);
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        compression: data[10],
        filter: data[11],
        interlace: data[12],
      };
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') {
      ended = true;
      break;
    }
    offset = dataEnd + 4;
  }
  if (!header || !ended || idat.length === 0) throw new Error(`${label} is missing required PNG chunks`);
  if (header.width < 1 || header.height < 1) throw new Error(`${label} has invalid dimensions`);
  if (header.bitDepth !== 8 || ![2, 6].includes(header.colorType) || header.compression !== 0 || header.filter !== 0 || header.interlace !== 0) {
    throw new Error(`${label} must be an 8-bit non-interlaced RGB or RGBA PNG`);
  }

  const bytesPerPixel = header.colorType === 2 ? 3 : 4;
  const stride = header.width * bytesPerPixel;
  const inflated = zlib.inflateSync(Buffer.concat(idat));
  const expected = (stride + 1) * header.height;
  if (inflated.length !== expected) throw new Error(`${label} decompressed length is ${inflated.length}; expected ${expected}`);
  const scanlines = Buffer.alloc(stride * header.height);
  let source = 0;
  for (let row = 0; row < header.height; row += 1) {
    const filterType = inflated[source++];
    if (filterType > 4) throw new Error(`${label} uses unsupported PNG filter ${filterType}`);
    const rowOffset = row * stride;
    const priorOffset = rowOffset - stride;
    for (let column = 0; column < stride; column += 1) {
      const left = column >= bytesPerPixel ? scanlines[rowOffset + column - bytesPerPixel] : 0;
      const above = row > 0 ? scanlines[priorOffset + column] : 0;
      const upperLeft = row > 0 && column >= bytesPerPixel ? scanlines[priorOffset + column - bytesPerPixel] : 0;
      let predictor = 0;
      if (filterType === 1) predictor = left;
      else if (filterType === 2) predictor = above;
      else if (filterType === 3) predictor = Math.floor((left + above) / 2);
      else if (filterType === 4) predictor = paeth(left, above, upperLeft);
      scanlines[rowOffset + column] = (inflated[source++] + predictor) & 0xff;
    }
  }

  const rgba = new Uint8Array(header.width * header.height * 4);
  for (let pixel = 0; pixel < header.width * header.height; pixel += 1) {
    const sourceOffset = pixel * bytesPerPixel;
    const targetOffset = pixel * 4;
    rgba[targetOffset] = scanlines[sourceOffset];
    rgba[targetOffset + 1] = scanlines[sourceOffset + 1];
    rgba[targetOffset + 2] = scanlines[sourceOffset + 2];
    rgba[targetOffset + 3] = bytesPerPixel === 4 ? scanlines[sourceOffset + 3] : 255;
  }
  return { width: header.width, height: header.height, rgba };
}

function luminance(rgba, offset) {
  return (rgba[offset] * 0.2126) + (rgba[offset + 1] * 0.7152) + (rgba[offset + 2] * 0.0722);
}

function coarseLuma(source, width, height, columns, rows) {
  const sums = new Float64Array(columns * rows);
  const counts = new Uint32Array(columns * rows);
  for (let y = 0; y < height; y += 1) {
    const targetY = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x += 1) {
      const targetX = Math.min(columns - 1, Math.floor((x * columns) / width));
      const target = (targetY * columns) + targetX;
      sums[target] += source[(y * width) + x];
      counts[target] += 1;
    }
  }
  for (let index = 0; index < sums.length; index += 1) sums[index] /= counts[index] || 1;
  return sums;
}

function coarseEdges(source, width, height) {
  const result = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const horizontal = source[(y * width) + x + 1] - source[(y * width) + x - 1];
      const vertical = source[((y + 1) * width) + x] - source[((y - 1) * width) + x];
      result.push(Math.hypot(horizontal, vertical));
    }
  }
  return result;
}

function pearson(left, right) {
  if (left.length !== right.length || left.length === 0) return 0;
  const leftMean = left.reduce((sum, value) => sum + value, 0) / left.length;
  const rightMean = right.reduce((sum, value) => sum + value, 0) / right.length;
  let covariance = 0;
  let leftVariance = 0;
  let rightVariance = 0;
  for (let index = 0; index < left.length; index += 1) {
    const leftDelta = left[index] - leftMean;
    const rightDelta = right[index] - rightMean;
    covariance += leftDelta * rightDelta;
    leftVariance += leftDelta * leftDelta;
    rightVariance += rightDelta * rightDelta;
  }
  const denominator = Math.sqrt(leftVariance * rightVariance);
  return denominator === 0 ? (leftVariance === rightVariance ? 1 : 0) : covariance / denominator;
}

function paeth(left, above, upperLeft) {
  const prediction = left + above - upperLeft;
  const leftDistance = Math.abs(prediction - left);
  const aboveDistance = Math.abs(prediction - above);
  const upperLeftDistance = Math.abs(prediction - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) return left;
  if (aboveDistance <= upperLeftDistance) return above;
  return upperLeft;
}

function round(value) {
  return Number(value.toFixed(6));
}
