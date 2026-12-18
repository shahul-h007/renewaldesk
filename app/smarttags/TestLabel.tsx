'use client';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ExternalLink, QrCode } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { tagToken } from '@/lib/smarttags';
import s from '@/components/Tags.module.css';

export function TestLabel({ token, code, ready }: { token: string; code: string; ready: boolean }) {
  const [open, setOpen] = useState(false);
  if (!tagToken.test(token)) return null;
  // Test labels always open the same installation. Never derive the host from a query parameter.
  const url = typeof window !== 'undefined' ? window.location.origin + '/t/' + token : '';
  return (
    <>
      <button
        type="button"
        className={s.link}
        onClick={() => setOpen(true)}
        aria-label={'Show QR for ' + code}
      >
        <QrCode size={17} /> Show QR
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={'Test sticker · ' + code} size="sm">
        <div className="flex flex-col items-center text-center gap-4">
          {open && (
            <QRCodeSVG
              value={url}
              size={232}
              level="M"
              marginSize={4}
              className="h-auto max-w-full"
              title={'Test QR ' + code}
            />
          )}
          <p className="text-sm leading-relaxed text-slate-600">
            {ready
              ? 'Scan with another phone, or open the customer page here. Submissions go to your test shop.'
              : 'Assign this sticker to an appliance or invite a customer to register it first. Publish a shop contact to enable scans.'}
          </p>
          <a className="rd-cta" href={url} target="_blank" rel="noopener noreferrer">
            {ready ? 'Open customer page' : 'Check inactive page'}
            <ExternalLink size={16} />
          </a>
        </div>
      </Modal>
    </>
  );
}
