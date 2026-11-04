import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function unavailable(error) {
  return ['ENOENT', 'EACCES'].includes(error?.code)
    || /not found|no such file|cannot find/iu.test(String(error?.message || ''));
}

export async function extractPdfText(filePath, options = {}) {
  if (typeof options.extractor === 'function') return options.extractor(filePath);
  const executable = String(options.executable || process.env.DEVRULES_PDFTOTEXT || 'pdftotext');
  try {
    const result = await execFileAsync(executable, ['-layout', '-enc', 'UTF-8', filePath, '-'], {
      encoding: 'utf8',
      timeout: Number(options.timeoutMs || 30_000),
      maxBuffer: Number(options.maxBufferBytes || 64 * 1024 * 1024),
      windowsHide: true,
      env: { PATH: process.env.PATH || '' },
    });
    return { available: true, parserId: 'pdftotext', text: result.stdout, warnings: [] };
  } catch (error) {
    if (!unavailable(error)) {
      return {
        available: true,
        parserId: 'pdftotext',
        text: '',
        warnings: [{ code: 'pdf-parser-failed', message: `Local PDF text extraction failed: ${error.message}` }],
      };
    }
    return {
      available: false,
      parserId: 'none',
      text: '',
      warnings: [{ code: 'pdf-parser-unavailable', message: 'No local PDF text extractor is available; install or configure pdftotext, then retry before visual fallback.' }],
    };
  }
}
