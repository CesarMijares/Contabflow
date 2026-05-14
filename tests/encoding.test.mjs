import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const SCAN_DIRS = ['src', 'tests', 'Scripts'];
const SCAN_FILES = ['firestore.rules', 'storage.rules'];
const TEXT_EXTENSIONS = new Set([
  '.css',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.mjs',
  '.rules',
  '.ts',
  '.tsx',
]);

const MOJIBAKE_PATTERNS = [
  /\u00c3[\u00a1-\u00bf]/,
  /\u00c2[\u00a1-\u00bf]/,
  /\u00e2[\u0080-\u00bf]/,
  /\u00ef\u00b8/,
  /\ufffd/,
  /contrase\u00c3/i,
  /declaraci\u00c3/i,
  /configuraci\u00c3/i,
  /transacci\u00c3/i,
  /producci\u00c3/i,
  /anulaci\u00c3/i,
];

function listTextFiles(target) {
  const absolute = path.join(ROOT, target);
  if (!fs.existsSync(absolute)) return [];

  const stat = fs.statSync(absolute);
  if (stat.isFile()) {
    return TEXT_EXTENSIONS.has(path.extname(absolute)) ? [absolute] : [];
  }

  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') {
      return [];
    }
    const child = path.join(target, entry.name);
    return listTextFiles(child);
  });
}

describe('source encoding', () => {
  it('keeps user-facing source files free of mojibake markers', () => {
    const files = [...SCAN_DIRS.flatMap(listTextFiles), ...SCAN_FILES.flatMap(listTextFiles)];
    const offenders = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (MOJIBAKE_PATTERNS.some((pattern) => pattern.test(content))) {
        offenders.push(path.relative(ROOT, file));
      }
    }

    assert.deepEqual(offenders, []);
  });
});
