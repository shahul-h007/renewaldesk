'use client';
import { useId, useState, type ReactNode, type FormEventHandler } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  CircleCheck,
  MailCheck,
  AlertCircle,
  ArrowUpRight,
  CalendarCheck,
  MessageCircle,
  UsersRound,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { Shopfront } from '@/app/onboarding/Shopfront';
import { FREE_TRIAL_DURATION_DAYS, FREE_TRIAL_MAX_CUSTOMERS } from '@/lib/billing/plans';
import s from './Account.module.css';

export function PasswordField({
  label,
  name,
  value,
  onChange,
  create = false,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (val: string) => void;
  create?: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className={s.password}>
      <div>
        <label htmlFor={id}>
          {label} <b aria-hidden="true">*</b>
        </label>
        {!create && <Link href="/forgot-password">Forgot password?</Link>}
      </div>
      <div>
        <LockKeyhole size={17} aria-hidden="true" />
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          required
          value={value}
          autoComplete={create ? 'new-password' : 'current-password'}
          placeholder={
            create
              ? name === 'password'
                ? '6+ characters'
                : 'Repeat password'
              : 'Enter your password'
          }
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          aria-controls={id}
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}

function Artwork({ signup }: { signup: boolean }) {
  return (
    <aside className={s.art}>
      <BrandLogo href="/" size="lg" priority />
      {signup ? (
        <div className={s.shop}>
          <Shopfront name="Your business" />
        </div>
      ) : (
        <div className={s.calendar} aria-hidden="true">
          <Image priority unoptimized src="/desk/desk0.webp" alt="" width={480} height={394} />
          <Image unoptimized src="/desk/chat0.webp" alt="" width={145} height={145} />
          <Image unoptimized src="/desk/bell0.webp" alt="" width={112} height={112} />
        </div>
      )}
      <div className={s.story}>
        {signup ? (
          <>
            <h2>Start with your first customer.</h2>
            <p>Set up a free trial for {FREE_TRIAL_DURATION_DAYS} days. No card required.</p>
            <ul>
              <li>
                <UsersRound />
                Up to {FREE_TRIAL_MAX_CUSTOMERS} active customers
              </li>
              <li>
                <CalendarCheck />
                Service dates and repeat visits
              </li>
              <li>
                <MessageCircle />
                WhatsApp reminders you can edit
              </li>
            </ul>
          </>
        ) : (
          <>
            <h2>Who’s due for service?</h2>
            <p>See upcoming visits, prepare a WhatsApp reminder and track the next booking.</p>
          </>
        )}
        <Link href="/demo">
          Explore the demo <ArrowUpRight size={16} />
        </Link>
      </div>
    </aside>
  );
}

type AccountProps = {
  signup?: boolean;
  setupRequired?: boolean;
  configured: boolean;
  busy: boolean;
  googleBusy: boolean;
  error: string | null;
  success?: string | null;
  onGoogle: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  children: ReactNode;
  redirect?: string;
};

export function AccountPanel({
  signup = false,
  setupRequired,
  configured,
  busy,
  googleBusy,
  error,
  success,
  onGoogle,
  onSubmit,
  children,
  redirect,
}: AccountProps) {
  const disabled = busy || googleBusy || !configured;
  const switchPath =
    (signup ? '/login' : '/signup') + (redirect ? '?redirectTo=' + encodeURIComponent(redirect) : '');
  return (
    <main className={s.page}>
      <div className={s.card}>
        <Artwork signup={signup} />
        <section className={s.content}>
          {success ? (
            <div className={s.success} role="status">
              <MailCheck size={38} />
              <h1>{busy ? 'Account created' : 'Confirm your email'}</h1>
              <p>{success}</p>
              {!busy && (
                <Link href={switchPath} className={s.primary}>
                  Back to sign in <ArrowRight size={18} />
                </Link>
              )}
            </div>
          ) : (
            <>
              <header>
                <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
                <p>
                  {signup
                    ? 'Use Google or email to get started. You’ll set up your business next.'
                    : 'Sign in to manage your customers and service visits.'}
                </p>
              </header>
              {!configured ? (
                <p className={s.alert} role="status">
                  Sign-in is unavailable right now. <Link href="/demo">Try the demo</Link>
                </p>
              ) : (
                setupRequired && (
                  <p className={s.alert} role="status">
                    Sign in to access your workspace.
                  </p>
                )
              )}
              <button className={s.google} type="button" onClick={onGoogle} disabled={disabled}>
                <svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>{' '}
                {googleBusy
                  ? 'Connecting to Google…'
                  : signup
                    ? 'Sign up with Google'
                    : 'Continue with Google'}
              </button>
              <div className={s.or}>or use email</div>
              <form className={s.form} onSubmit={onSubmit}>
                {children}
                {error && (
                  <div role="alert" className={s.error}>
                    <AlertCircle size={17} />
                    <span>{error}</span>
                  </div>
                )}
                <button className={s.primary} type="submit" disabled={disabled}>
                  {busy
                    ? signup
                      ? 'Creating account…'
                      : 'Signing in…'
                    : signup
                      ? 'Create account'
                      : 'Sign in'}{' '}
                  <ArrowRight size={18} />
                </button>
              </form>
              {signup && (
                <p className={s.promise}>
                  <CircleCheck size={15} />
                  {FREE_TRIAL_DURATION_DAYS} days free · No card required
                </p>
              )}
              <p className={s.switch}>
                {signup ? 'Already have an account?' : 'New to RenewalDesk?'}{' '}
                <Link href={switchPath}>{signup ? 'Sign in' : 'Create an account'}</Link>
              </p>
            </>
          )}
          <footer>
            {signup ? (
              <>
                By signing up, you agree to our <Link href="/terms">Terms</Link> and{' '}
                <Link href="/privacy">Privacy Policy</Link>.
              </>
            ) : (
              <>
                <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link>
              </>
            )}
            <Link className={s.mobileDemo} href="/demo">
              Try the demo <ArrowUpRight size={14} />
            </Link>
          </footer>
        </section>
      </div>
    </main>
  );
}
