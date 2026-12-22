'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { BrandLogo } from '@/components/BrandLogo';
import {
  RotateCw,
  Building2,
  Phone,
  MapPin,
  Wrench,
  ArrowRight,
  AlertCircle,
  CalendarClock,
  ChevronDown,
} from 'lucide-react';
import {
  BUSINESS_TYPE_OPTIONS,
  getPresetsForCategory,
  getInitialTemplatesForCategory,
  getCategoryMetadata,
} from '@/lib/catalog-presets';

import { formatIntervalDisplay } from '@/lib/due-date-engine';
import { Choice, Field } from '@/components/WorkspaceFields';
import { Shopfront } from './Shopfront';
import s from './Setup.module.css';

const BUSINESS_TYPES = BUSINESS_TYPE_OPTIONS;

export default function OnboardingPage() {
  const router = useRouter();
  const {
    user,
    isConfigured,
    isLoading: isAuthLoading,
    business: existingBiz,
    refreshBusinessContext,
    authError,
  } = useAuth();

  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<string>(BUSINESS_TYPES[0]);
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Kochi');
  const [timezone] = useState('Asia/Kolkata');
  const [currency] = useState('₹');
  const [startTrialNow, setStartTrialNow] = useState(true);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // If already authenticated and already has a business, redirect straight to dashboard
  React.useEffect(() => {
    if (isConfigured && !isAuthLoading && user && existingBiz) {
      router.push('/dashboard');
    }
  }, [isConfigured, isAuthLoading, user, existingBiz, router]);

  // If Supabase is configured and user is unauthenticated, redirect to login
  React.useEffect(() => {
    if (isConfigured && !isAuthLoading && !user) {
      router.push('/login?redirectTo=/onboarding');
    }
  }, [isConfigured, isAuthLoading, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (authError) {
      setErrorMsg(
        'RenewalDesk could not confirm your current business membership. Retry the workspace lookup before creating a new business to avoid duplicates.',
      );
      return;
    }

    const trimmedName = businessName.trim();
    if (!trimmedName) {
      setErrorMsg('Business name is required.');
      return;
    }

    setIsLoading(true);

    try {
      if (isConfigured) {
        const supabase = createClient();
        let activeUser = user;
        if (!activeUser) {
          const { data: sessionData } = await supabase.auth.getSession();
          activeUser = sessionData?.session?.user ?? null;
        }

        if (!activeUser) {
          setErrorMsg('Authentication required. Please sign in to create your business account.');
          setIsLoading(false);
          router.push('/login?redirectTo=/onboarding');
          return;
        }

        // Invoke atomic onboarding function
        const { data, error } = await supabase.rpc('create_business_and_owner', {
          p_name: trimmedName,
          p_business_type: businessType,
          p_phone: phone.trim(),
          p_city: city.trim(),
          p_timezone: timezone,
          p_currency: currency,
        });

        if (error) {
          throw error;
        }

        if (data && data.id) {
          localStorage.setItem('rd_active_biz_id', data.id);
          if (startTrialNow) {
            try {
              await fetch('/api/billing/trial/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ businessId: data.id }),
              });
            } catch (trialErr) {
              console.warn('Could not auto-start trial on onboarding:', trialErr);
            }
          }
        }

        await refreshBusinessContext();
        router.push('/dashboard');
      } else {
        // LocalStorage / Demo fallback when Supabase is not configured
        const demoBiz = {
          name: trimmedName,
          business_type: businessType,
          phone: phone.trim() || '+91 98460 11223',
          city: city.trim() || 'Kochi',
          currency,
          timezone,
          defaultIntervalMonths: 6,
        };
        localStorage.setItem('rd_business', JSON.stringify(demoBiz));
        localStorage.setItem('rd_catalog', JSON.stringify(getPresetsForCategory(businessType)));
        localStorage.setItem(
          'rd_templates',
          JSON.stringify(getInitialTemplatesForCategory(businessType)),
        );
        router.push('/dashboard');
      }
    } catch (err: any) {
      console.error('Onboarding error:', err);
      setErrorMsg(err.message || 'Failed to create business account. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white mx-auto animate-spin">
            <RotateCw className="w-5 h-5 stroke-[2.5]" />
          </div>
          <p className="text-xs text-gray-500 font-medium">Verifying business workspace...</p>
        </div>
      </div>
    );
  }

  const services = getCategoryMetadata(businessType).services;
  const examples = (
    <ul className={s.services}>
      {services.slice(0, 3).map((item) => (
        <li key={item.name}>
          <span>{item.name}</span>
          <strong>{formatIntervalDisplay(item.intervalValue, item.intervalUnit)}</strong>
        </li>
      ))}
    </ul>
  );

  return (
    <main className={s.page}>
      <div className={s.sheet}>
        <aside className={s.preview}>
          <BrandLogo size="lg" href="/" priority />
          <div className={s.art}>
            <Shopfront name={businessName} />
          </div>
          <section className={s.sample}>
            <h2>
              <CalendarClock size={20} aria-hidden="true" />
              Suggested services
            </h2>
            {examples}
            <p>You can edit these services and how often they repeat.</p>
          </section>
        </aside>
        <section className={s.setup}>
          <header>
            <h1>Set up your business</h1>
            <p>Choose your business type to get matching services and WhatsApp reminders.</p>
          </header>
          {authError && (
            <div role="alert" className={s.error}>
              <p>We couldn’t check for an existing business. Try again before creating a new one.</p>
              <button
                type="button"
                onClick={() => {
                  void refreshBusinessContext();
                }}
              >
                <RotateCw size={15} /> Retry workspace lookup
              </button>
            </div>
          )}
          <form onSubmit={handleSubmit}>
            <Field
              label="Business name"
              icon={<Building2 size={17} />}
              name="businessName"
              autoComplete="organization"
              required
              placeholder="e.g. Kochi Chill AC Care"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
            />
            <div>
              <Choice
                label="Business type"
                name="businessType"
                icon={<Wrench size={17} />}
                required
                value={businessType}
                display={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
              >
                {BUSINESS_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Choice>
              <details className={s.mobileExamples}>
                <summary>
                  Preview suggested services <ChevronDown size={16} />
                </summary>
                {examples}
              </details>
            </div>
            <div className={s.pair}>
              <Field
                label="WhatsApp number"
                name="phone"
                icon={<Phone size={17} />}
                type="tel"
                autoComplete="tel"
                placeholder="+91 98460 11223"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <Field
                label="City"
                name="city"
                icon={<MapPin size={17} />}
                autoComplete="address-level2"
                placeholder="e.g. Kochi"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <label className={s.trial}>
              <input
                type="checkbox"
                checked={startTrialNow}
                onChange={(e) => setStartTrialNow(e.target.checked)}
              />
              <span>
                <strong>Start my 14-day free trial</strong>
                Up to 25 active customers. No card required and no automatic charges.
              </span>
            </label>
            {errorMsg && (
              <div className={s.error} role="alert">
                <AlertCircle size={18} />
                {errorMsg}
              </div>
            )}
            <button className={s.submit} type="submit" disabled={isLoading || Boolean(authError)}>
              {isLoading ? 'Creating workspace…' : 'Create workspace'}
              <ArrowRight size={19} aria-hidden="true" />
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
