'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { useDeskDestinations } from './DeskNav';

const hints: Record<string, string> = {
  '/dashboard': 'Due today, overdue and WhatsApp follow-ups',
  '/customers': 'Find a customer or add a service record',
  '/results': 'Conversions and recovered revenue',
  '/settings': 'Business profile and preferences',
  '/services': 'Service types and repeat intervals',
  '/templates': 'WhatsApp reminder messages',
  '/smarttags': 'QR stickers, assignments and orders',
  '/import': 'Upload a customer spreadsheet',
  '/billing': 'Plans, subscriptions and payments',
  '/support': 'Requests and help with your account',
  '/admin': 'Administration and system health',
  '/supervisor': 'Switch test workspaces',
};

export function PageFinder({ ref }: { ref: RefObject<HTMLDialogElement | null> }) {
  const { primary, manage } = useDeskDestinations();
  const path = usePathname();
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = [...primary, ...manage].filter(([label, href]) =>
    (label + ' ' + hints[href]).toLowerCase().includes(query.trim().toLowerCase()),
  );
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        !(e.ctrlKey || e.metaKey) ||
        e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== 'k'
      )
        return;
      if (
        document.querySelector('dialog[open], [aria-modal="true"]') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]'))
      )
        return;
      e.preventDefault();
      ref.current?.showModal();
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [ref]);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      className="rd-finder"
      aria-label="Find a page"
      onFocus={() => setOpen(true)}
      onClose={() => {
        setOpen(false);
        setQuery('');
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        const links = Array.from(e.currentTarget.querySelectorAll('a'));
        if (e.key === 'Enter' && e.target === search.current) {
          e.preventDefault();
          links[0]?.click();
          return;
        }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const index = links.findIndex((a) => a === e.target);
        const next =
          index < 0 && e.key === 'ArrowUp' ? links.length - 1 : index + (e.key === 'ArrowDown' ? 1 : -1);
        (links[next] ?? search.current)?.focus();
      }}
    >
      <div>
        <header>
          <Search size={21} />
          <input
            type="text"
            ref={search}
            aria-label="Search pages"
            placeholder="Find a page or task…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="rd-icon" aria-label="Close search" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {open && (
          <nav aria-label="Page results">
            {!results.length && <p role="status">No matching page. Try “customer” or “WhatsApp”.</p>}
            {results.map(([label, href, Icon]) => {
              const content = (
                <>
                  <Icon size={21} />
                  <span>
                    {label}
                    <small>{hints[href]}</small>
                  </span>
                  <ArrowUpRight size={16} />
                </>
              );
              return href === '/admin' ? (
                <a href={href} key={href} onClick={close}>
                  {content}
                </a>
              ) : (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  onClick={close}
                  aria-current={href === path ? 'page' : undefined}
                >
                  {content}
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </dialog>
  );
}
