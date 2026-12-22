'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { getSafeInternalRedirect } from '@/lib/auth-utils';
import { AccountPanel, PasswordField } from '@/components/AuthArt';
import { Field } from '@/components/WorkspaceFields';
import { Mail, RotateCw } from 'lucide-react';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawRedirect = searchParams.get('redirectTo');
  const safeRedirect = getSafeInternalRedirect(rawRedirect, '/dashboard');
  const isSetupRequired = searchParams.get('setup') === 'required';

  const { signInWithEmail, signInWithGoogle, isConfigured } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    switch (searchParams.get('error')) {
      case 'auth_callback_failed':
        return 'Sign-in didn’t finish. Please try again or use your email and password.';
      case 'workspace_lookup_failed':
        return 'We couldn’t load your business. Try signing in again before creating a new account.';
      default:
        return null;
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const { error } = await signInWithEmail(email.trim(), password);
      if (error) {
        setErrorMsg(error.message);
        setIsLoading(false);
        return;
      }

      // Check whether user already has an active business membership
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          const { data: memberRows, error: lookupError } = await supabase
            .from('business_members')
            .select('business_id')
            .eq('user_id', user.id)
            .limit(1);

          if (!lookupError && memberRows?.length === 0) {
            router.push('/onboarding');
            return;
          }
        }
      } catch (checkErr) {
        console.warn('Membership check fallback:', checkErr);
      }

      router.push(safeRedirect);
    } catch (err: any) {
      setErrorMsg(err.message || 'An unexpected error occurred during sign in.');
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setIsGoogleLoading(true);
    try {
      const { error } = await signInWithGoogle(safeRedirect);
      if (error) {
        setErrorMsg(error.message);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to initialize Google sign in.');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <AccountPanel
      setupRequired={isSetupRequired}
      configured={isConfigured}
      busy={isLoading}
      googleBusy={isGoogleLoading}
      error={errorMsg}
      onGoogle={handleGoogleSignIn}
      onSubmit={handleSubmit}
      redirect={rawRedirect ? safeRedirect : undefined}
    >
      <Field
        label="Work email"
        name="email"
        icon={<Mail size={17} />}
        type="email"
        required
        autoComplete="email"
        placeholder="you@business.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <PasswordField label="Password" name="password" value={password} onChange={setPassword} />
    </AccountPanel>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="flex items-center gap-3 text-slate-500 text-xs">
            <RotateCw className="w-4 h-4 animate-spin text-blue-600" />
            <span>Loading sign in...</span>
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
