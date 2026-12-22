'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { getSafeInternalRedirect } from '@/lib/auth-utils';
import { AccountPanel, PasswordField } from '@/components/AuthArt';
import { Field } from '@/components/WorkspaceFields';
import { Mail, User, RotateCw } from 'lucide-react';

function SignUpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawRedirect = searchParams.get('redirectTo');
  const safeRedirect = getSafeInternalRedirect(rawRedirect, '/dashboard');

  const { signUpWithEmail, signInWithGoogle, isConfigured } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match. Please verify your entries.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters long.');
      return;
    }

    setIsLoading(true);

    try {
      const { data, error } = await signUpWithEmail(email.trim(), password, fullName.trim());
      if (error) {
        setErrorMsg(error.message);
        setIsLoading(false);
        return;
      }

      // Check whether email confirmation is required by Supabase
      if (data?.user && !data?.session) {
        setSuccessMsg(
          'Check your inbox for the confirmation link. Open it to verify your email, then sign in.',
        );
        setIsLoading(false);
      } else {
        setSuccessMsg('Your account is ready. Opening business setup…');
        setTimeout(() => {
          router.push('/onboarding');
        }, 1200);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'An unexpected error occurred during account creation.');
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
      signup
      success={successMsg}
      configured={isConfigured}
      busy={isLoading}
      googleBusy={isGoogleLoading}
      error={errorMsg}
      onGoogle={handleGoogleSignIn}
      onSubmit={handleSubmit}
      redirect={rawRedirect ? safeRedirect : undefined}
    >
      <Field
        label="Your full name"
        name="fullName"
        icon={<User size={17} />}
        required
        autoComplete="name"
        placeholder="Arun Kumar"
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
      />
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
      <PasswordField label="Password" name="password" value={password} onChange={setPassword} create />
      <PasswordField
        label="Confirm password"
        name="confirmPassword"
        value={confirmPassword}
        onChange={setConfirmPassword}
        create
      />
    </AccountPanel>
  );
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="flex items-center gap-3 text-slate-500 text-xs">
            <RotateCw className="w-4 h-4 animate-spin text-blue-600" />
            <span>Loading sign up...</span>
          </div>
        </div>
      }
    >
      <SignUpForm />
    </Suspense>
  );
}
