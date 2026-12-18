import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import { randomBytes, createHash } from 'node:crypto';

export function makePack(origin: string) {
  const url = new URL(origin);
  if (url.origin !== origin || url.protocol !== 'https:')
    throw new Error('Use the exact HTTPS origin without a trailing slash');
  const rows = Array.from({ length: 50 }, () => {
    const code = 'RD-' + randomBytes(4).toString('hex').toUpperCase();
    const token = randomBytes(24).toString('base64url');
    return { code, url: origin + '/t/' + token, digest: createHash('sha256').update(token).digest('hex') };
  });
  const labels = rows.map(({ code, digest }) => ({ code, digest }));
  const sheets = Array.from({ length: 3 }, (_, i) => (
    <div key={i} className="sheet">
      {rows.slice(i * 18, i * 18 + 18).map((row) => (
        <section key={row.code}>
          <QRCodeSVG value={row.url} size={110} level="M" marginSize={4} />
          <div>
            <b>Scan for service</b>
            <span>{row.code}</span>
            <small>RenewalDesk</small>
          </div>
        </section>
      ))}
    </div>
  ));
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"/><title>SmartTags · 50 labels</title><style>@page{size:A4;margin:7mm}*{box-sizing:border-box}body{margin:0;font:10pt Arial,sans-serif}.sheet{display:grid;grid-template-columns:repeat(3,60mm);grid-auto-rows:43mm;gap:3mm;justify-content:center;break-after:page}.sheet:last-of-type{break-after:auto}section{border:0.2mm solid #ddd;display:flex;align-items:center;padding:1mm}svg{width:29mm;height:29mm;flex:none}b{font-size:12pt;color:#143b91}span,small{display:block;margin-top:2mm;font-size:8pt}small{color:#555}</style><body>' +
    renderToStaticMarkup(<>{sheets}</>) +
    '</body></html>';
  return { labels, html };
}
