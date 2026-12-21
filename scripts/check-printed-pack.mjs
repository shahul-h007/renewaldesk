// Offline verification of the synthetic print sheet produced by owner-qa.ts.
// No URLs are opened, persisted or logged. Requires Poppler and the local test build.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import sharp from 'sharp';
const pdf = process.argv[2] || '.next/ops-qa/print-check.pdf';
const root = mkdtempSync(join(tmpdir(), 'rd-offline-'));
const pages = execFileSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8' }).split('<page ').slice(1);
const labels = new Set(),
  links = new Set();
try {
  assert.equal(pages.length, 2, 'Expected two A4 test pages');
  for (const [i, page] of pages.entries()) {
    const out = join(root, 'page' + i);
    execFileSync('pdftoppm', ['-png', '-singlefile', '-f', String(i + 1), '-r', '216', pdf, out]);
    const matches = [
      ...page.matchAll(
        /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">(RD-[0-9A-F]{8})<\/word>/g,
      ),
    ];
    for (const [, x1, y, x2, serial] of matches) {
      const { data, info } = await sharp(out + '.png')
        .extract({
          left: Math.round(((+x1 + +x2) / 2 - 48) * 3),
          top: Math.round((+y - 96) * 3),
          width: 288,
          height: 288,
        })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
      assert.ok(qr, 'Unreadable test label on page ' + (i + 1));
      const link = new URL(qr.data);
      assert.ok(
        link.origin === 'https://labels.example.invalid' &&
          /^\/t\/[A-Za-z0-9_-]{32,}$/.test(link.pathname) &&
          !link.search &&
          !link.hash,
      );
      labels.add(serial);
      links.add(link.pathname);
    }
    console.log('Page', i + 1, 'decoded', matches.length);
  }
  assert.equal(labels.size, 50);
  assert.equal(links.size, 50);
  console.log('PASS: 50 different printed serials and 50 unique, readable test links.');
} finally {
  rmSync(root, { recursive: true, force: true });
}
