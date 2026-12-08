import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { DeliveryZone, UserProfile } from '@nairobi-fruits/shared';
import { supabase } from '../lib/supabase';

interface SignUpParams {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  deliveryZone: DeliveryZone;
  addressNotes?: string;
}

interface AuthContextValue {
  session: Session | null;
  profile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (params: SignUpParams) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: {
    full_name?: string;
    phone?: string;
    delivery_zone?: DeliveryZone;
    address_notes?: string;
    sms_opt_in?: boolean;
  }) => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data) {
      setProfile(data as UserProfile);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      }
      if (mounted) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  };

  const signUp = async (params: SignUpParams) => {
    const { data, error } = await supabase.auth.signUp({
      email: params.email.trim(),
      password: params.password,
      options: {
        data: {
          full_name: params.fullName.trim(),
          phone: params.phone.trim(),
          delivery_zone: params.deliveryZone,
        },
      },
    });
    if (error) throw error;

    if (data.user && data.session) {
      const { error: profileError } = await supabase.rpc('complete_customer_signup', {
        p_full_name: params.fullName.trim(),
        p_phone: params.phone.trim(),
        p_default_zone: params.deliveryZone,
      });
      if (profileError) throw profileError;

      if (params.addressNotes?.trim()) {
        const { error: addressError } = await supabase
          .from('users')
          .update({ address_notes: params.addressNotes.trim() })
          .eq('id', data.user.id);
        if (addressError) throw addressError;
      }

      await loadProfile(data.user.id);
    }
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setProfile(null);
  };

  const refreshProfile = async () => {
    if (session?.user) {
      await loadProfile(session.user.id);
    }
  };

  const updateProfile = async (patch: {
    full_name?: string;
    phone?: string;
    delivery_zone?: DeliveryZone;
    address_notes?: string;
    sms_opt_in?: boolean;
  }) => {
    if (!session?.user) throw new Error('Not signed in');
    const { error } = await supabase
      .from('users')
      .update(patch)
      .eq('id', session.user.id);
    if (error) throw error;
    await loadProfile(session.user.id);
  };

  const deleteAccount = async () => {
    const { error } = await supabase.rpc('delete_my_account');
    if (error) throw error;
    await supabase.auth.signOut();
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        signIn,
        signUp,
        signOut,
        refreshProfile,
        updateProfile,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
