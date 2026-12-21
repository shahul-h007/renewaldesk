'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { User } from '@supabase/supabase-js';
import { createClient } from './supabase/client';
import { isSupabaseConfigured } from './supabase/config';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string;
}

export interface BusinessContext {
  id: string;
  name: string;
  businessType: string;
  phone: string;
  address: string;
  timezone: string;
  currency: string;
  role: 'owner' | 'manager' | 'staff';
}

interface SupervisorStatus {
  businessId: string | null;
  active: boolean;
  started: boolean;
  expires: string | null;
}

interface AuthContextType {
  opsOwner:boolean;
  packPilot:boolean;
  pilotLoading:boolean;
  supervisor: SupervisorStatus | null;
  supervisorLoading: boolean;
  supervisorError: boolean;
  user: User | null;
  profile: UserProfile | null;
  business: BusinessContext | null;
  businesses: BusinessContext[];
  isLoading: boolean;
  isConfigured: boolean;
  authError: string | null;
  signInWithEmail: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUpWithEmail: (email: string, password: string, fullName: string) => Promise<{ data?: any; error: Error | null }>;
  signInWithGoogle: (redirectTo?: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  switchBusiness: (businessId: string) => void;
  refreshBusinessContext: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [business, setBusiness] = useState<BusinessContext | null>(null);
  const [businesses, setBusinesses] = useState<BusinessContext[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const lastResolvedUserIdRef = useRef<string | null>(null);

  const configured = isSupabaseConfigured();
  const [grant, setGrant] = useState<{ user: string; status: SupervisorStatus | null; error: boolean }>();
  const userId = user?.id;
  const [toolAccess, setToolAccess] = useState<{key:string;owner:boolean;pilot:boolean}>();
  const businessId=business?.id;
  const toolKey=userId + '/' + businessId;
  useEffect(()=>{
    if(!configured || !userId) return;
    let current=true;
    const client=createClient();
    const signal=AbortSignal.timeout(12000);
    void Promise.all([
      client.rpc('rd_admin_access').abortSignal(signal),
      businessId ? client.rpc('rd_pack_access',{b:businessId}).abortSignal(signal) : null
    ]).then(([owner,pilot])=>{
      if(current) setToolAccess({key:toolKey,owner:!!owner.data?.state,pilot:pilot?.data===true});
    }).catch(()=>{if(current) setToolAccess({key:toolKey,owner:false,pilot:false});});
    return ()=>{current=false};
  },[configured,userId,businessId,toolKey]);
  const supervisor = grant?.user === userId ? grant?.status ?? null : null;
  useEffect(() => {
    if (!configured || !userId) {
      setGrant(undefined);
      return;
    }
    let disposed = false;
    const check = async () => {
      try {
        const { data, error } = await createClient().rpc('rd_supervisor_status').abortSignal(AbortSignal.timeout(10000));
        if (!disposed) setGrant({ user: userId, status: error ? null : data, error: Boolean(error) });
      } catch {
        if (!disposed) setGrant({ user: userId, status: null, error: true });
      }
    };
    void check();
    return () => { disposed = true; };
  }, [configured, userId]);

  const fetchUserAndBusiness = useCallback(async (currentUser: User | null) => {
    if (!configured || !currentUser) {
      lastResolvedUserIdRef.current = null;
      setUser(null);
      setProfile(null);
      setBusiness(null);
      setBusinesses([]);
      setAuthError(null);
      setIsLoading(false);
      return;
    }

    // Clear the prior tenant immediately when the signed-in account changes.
    // Keep current data in place for same-user token refreshes to avoid UI flicker.
    if (lastResolvedUserIdRef.current !== currentUser.id) {
      lastResolvedUserIdRef.current = currentUser.id;
      setIsLoading(true);
      setProfile(null);
      setBusiness(null);
      setBusinesses([]);
      setAuthError(null);
    }

    try {
      const supabase = createClient();

      // Fetch profile
      const { data: profData } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (profData) {
        setProfile({
          id: profData.id,
          fullName: profData.full_name || currentUser.user_metadata?.full_name || currentUser.email?.split('@')[0] || 'User',
          email: profData.email || currentUser.email || '',
          avatarUrl: profData.avatar_url || currentUser.user_metadata?.avatar_url,
        });
      } else {
        setProfile({
          id: currentUser.id,
          fullName: currentUser.user_metadata?.full_name || currentUser.email?.split('@')[0] || 'User',
          email: currentUser.email || '',
        });
      }

      // Fetch user's business memberships and businesses
      const { data: memberRows, error: memberErr } = await supabase
        .from('business_members')
        .select(`
          role,
          business:businesses (
            id,
            name,
            business_type,
            phone,
            address,
            timezone,
            currency
          )
        `)
        .eq('user_id', currentUser.id);

      if (memberErr) {
        console.error('Error fetching user business memberships:', memberErr);
        setAuthError(memberErr.message || 'Failed to query business memberships from cloud database');
        setBusinesses([]);
        setBusiness(null);
      } else if (memberRows && memberRows.length > 0) {
        const parsedList: BusinessContext[] = memberRows
          .filter((m: any) => m.business)
          .map((m: any) => ({
            id: m.business.id,
            name: m.business.name,
            businessType: m.business.business_type,
            phone: m.business.phone || '',
            address: m.business.address || '',
            timezone: m.business.timezone || 'Asia/Kolkata',
            currency: m.business.currency || '₹',
            role: m.role as 'owner' | 'manager' | 'staff',
          }));

        setBusinesses(parsedList);

        // Keep active business selection from storage or default to first
        const savedBizId = typeof window !== 'undefined' ? localStorage.getItem('rd_active_biz_id') : null;
        const matchingBiz = parsedList.find(b => b.id === savedBizId) || parsedList[0];
        setBusiness(matchingBiz || null);
        if (matchingBiz && typeof window !== 'undefined') {
          localStorage.setItem('rd_active_biz_id', matchingBiz.id);
        }
        setAuthError(null);
      } else {
        setBusinesses([]);
        setBusiness(null);
        setAuthError(null);
      }
    } catch (err: any) {
      console.error('Error fetching user context:', err);
      setProfile(null);
      setBusinesses([]);
      setBusiness(null);
      setAuthError(err.message || 'Unexpected error fetching user context');
    } finally {
      setIsLoading(false);
    }
  }, [configured]);

  useEffect(() => {
    if (!configured) {
      setIsLoading(false);
      return;
    }

    const supabase = createClient();

    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      const activeUser = session?.user ?? null;
      setUser(activeUser);
      fetchUserAndBusiness(activeUser);
    });

    // Listen to auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const activeUser = session?.user ?? null;
      setUser(activeUser);
      fetchUserAndBusiness(activeUser);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [configured, fetchUserAndBusiness]);

  const signInWithEmail = async (email: string, password: string) => {
    if (!configured) {
      return { error: new Error('Supabase is not configured yet. Please configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.') };
    }
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUpWithEmail = async (email: string, password: string, fullName: string) => {
    if (!configured) {
      return { data: null, error: new Error('Supabase is not configured yet. Please configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.') };
    }
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });
    return { data, error: error as Error | null };
  };

  const signInWithGoogle = async (targetRedirect?: string) => {
    if (!configured) {
      return { error: new Error('Supabase is not configured yet. Please configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.') };
    }
    const supabase = createClient();
    const safeTarget = targetRedirect ? encodeURIComponent(targetRedirect) : '';
    const redirectUrl = `${window.location.origin}/auth/callback${safeTarget ? `?next=${safeTarget}` : ''}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
      },
    });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    if (configured) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    setUser(null);
    setProfile(null);
    setBusiness(null);
    setBusinesses([]);
    if (typeof window !== 'undefined') {
      localStorage.removeItem('rd_active_biz_id');
      window.location.href = '/';
    }
  };

  const switchBusiness = (businessId: string) => {
    const selected = businesses.find(b => b.id === businessId);
    if (selected) {
      setBusiness(selected);
      if (typeof window !== 'undefined') {
        localStorage.setItem('rd_active_biz_id', selected.id);
      }
    }
  };

  const refreshBusinessContext = async () => {
    if (user) {
      await fetchUserAndBusiness(user);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        supervisor,
        opsOwner: toolAccess?.key===toolKey && toolAccess.owner,
        packPilot: toolAccess?.key===toolKey && toolAccess.pilot,
        pilotLoading: !!userId && !!businessId && toolAccess?.key!==toolKey,
        supervisorLoading: Boolean(userId && grant?.user !== userId),
        supervisorError: Boolean(grant?.user === userId && grant?.error),
        business,
        businesses,
        isLoading,
        isConfigured: configured,
        authError,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signOut,
        switchBusiness,
        refreshBusinessContext,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
