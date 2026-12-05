'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { BrandLogo } from '@/components/BrandLogo';
import { RotateCw, Building2, Phone, MapPin, Wrench, ArrowRight, AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { BUSINESS_TYPE_OPTIONS, getPresetsForCategory, getInitialTemplatesForCategory } from '@/lib/catalog-presets';

const BUSINESS_TYPES = BUSINESS_TYPE_OPTIONS;

export default function OnboardingPage() {
  const router = useRouter();
  const { user, isConfigured, isLoading: isAuthLoading, business: existingBiz, refreshBusinessContext, authError } = useAuth();

  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<string>(BUSINESS_TYPES[0]);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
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
      setErrorMsg('RenewalDesk could not confirm your current business membership. Retry the workspace lookup before creating a new business to avoid duplicates.');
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

        // Invoke atomic onboarding function (gracefully fallback to 6-arg RPC if 20261205 migration is pending)
        const baseArgs = {
          p_name: trimmedName,
          p_business_type: businessType,
          p_phone: phone.trim(),
          p_city: city.trim(),
          p_timezone: timezone,
          p_currency: currency,
        };

        let { data, error } = await supabase.rpc('create_business_and_owner', {
          ...baseArgs,
          p_email: email.trim() || '',
        });

        if (error && (error.code === 'PGRST202' || error.message?.includes('p_email') || error.message?.includes('create_business_and_owner'))) {
          const fallbackRes = await supabase.rpc('create_business_and_owner', baseArgs);
          data = fallbackRes.data;
          error = fallbackRes.error;
          if (!error && data?.id && email.trim()) {
            await supabase
              .from('businesses')
              .update({ email: email.trim() })
              .eq('id', data.id);
          }
        }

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
        router.push('/dashboard?tour=true');
      } else {
        // LocalStorage / Demo fallback when Supabase is not configured
        const demoBiz = {
          name: trimmedName,
          business_type: businessType,
          phone: phone.trim() || '+91 98460 11223',
          email: email.trim() || '',
          city: city.trim() || 'Kochi',
          currency,
          timezone,
          defaultIntervalMonths: 6,
        };
        localStorage.setItem('rd_business', JSON.stringify(demoBiz));
        localStorage.setItem('rd_catalog', JSON.stringify(getPresetsForCategory(businessType)));
        localStorage.setItem('rd_templates', JSON.stringify(getInitialTemplatesForCategory(businessType)));
        router.push('/dashboard?tour=true');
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

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8 animate-fade-in">
      <div className="sm:mx-auto sm:w-full sm:max-w-lg text-center">
        <div className="mb-3">
          <BrandLogo variant="mark" size="xl" href="/" priority />
        </div>
        <h2 className="text-xl font-bold text-gray-900">Welcome to RenewalDesk!</h2>
        <p className="mt-1 text-xs text-gray-500 max-w-sm mx-auto">
          Let&apos;s set up your business workspace and automatically initialize your service catalog.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-lg">
        <div className="bg-white py-6 px-4 shadow-sm border border-gray-200 rounded-2xl sm:py-8 sm:px-10">
          {authError && (
            <div role="alert" className="mb-5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span className="leading-snug">We could not verify your existing business workspace: {authError}. Please retry the lookup before creating another business.</span>
              </div>
              <button
                type="button"
                onClick={() => { void refreshBusinessContext(); }}
                className="ml-6 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 font-semibold text-amber-900 hover:bg-amber-100"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Retry workspace lookup
              </button>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span className="leading-snug">{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {/* Business Name */}
            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                Business / Agency Name *
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                  <Building2 className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Kochi Chill AC Care"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none font-medium text-gray-900"
                />
              </div>
            </div>

            {/* Business Type */}
            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                Primary Industry / Service Type *
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                  <Wrench className="w-4 h-4" />
                </span>
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white font-medium text-gray-900"
                >
                  {BUSINESS_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Phone */}
              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Business Mobile / WhatsApp
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                    <Phone className="w-4 h-4" />
                  </span>
                  <input
                    type="tel"
                    placeholder="e.g. +91 98460 11223"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* Email */}
              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Business Email
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                    <Mail className="w-4 h-4" />
                  </span>
                  <input
                    type="email"
                    placeholder="e.g. info@yourbusiness.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* City / Locality */}
              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Operating City
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    placeholder="e.g. Kochi, Kerala"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Automated setup highlights */}
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2 mt-2">
              <span className="font-bold text-blue-950 block text-xs">
                What RenewalDesk will configure for you:
              </span>
              <ul className="text-[11px] text-blue-800 space-y-1 list-disc list-inside">
                <li>Isolated multi-tenant PostgreSQL schema secured by RLS</li>
                <li>Standard service catalog with periodic recurrence intervals</li>
                <li>5 pre-configured WhatsApp follow-up templates ready for outreach</li>
                <li>Live conversion & revenue recovery reporting</li>
              </ul>
            </div>

            {/* 14-Day Free Trial Choice */}
            <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2 mt-2">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={startTrialNow}
                  onChange={(e) => setStartTrialNow(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                />
                <div className="space-y-1">
                  <span className="font-bold text-amber-950 block text-xs">
                    Start 14-Day Free Trial (Recommended)
                  </span>
                  <p className="text-[11px] text-amber-800 leading-snug">
                    Free for 14 days • Up to 25 active customers • Full access to core features • No payment details needed • No auto-charge at expiry
                  </p>
                </div>
              </label>
            </div>

            <button
              type="submit"
              disabled={isLoading || Boolean(authError)}
              className="w-full mt-2 py-3 px-4 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-md transition-all flex items-center justify-center gap-2"
            >
              {isLoading ? (
                <span>Setting up workspace...</span>
              ) : (
                <>
                  <span>Complete Setup & Launch Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
