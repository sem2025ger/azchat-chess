import { ClubUnreadProvider, moderationEnabled } from '../components/schachTreff/unread';
import { clearRoomSnapshots } from '../components/schachTreff/roomSnapshot';
import {clearPositionSearchState} from '../utils/positionSearchState';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase, type UserProfile } from '../services/supabase';
import { type Session, type User } from '@supabase/supabase-js';
import { mapProfileRow } from '../utils/profileContract';
import { enterAsGuest, guestEntryOpen } from '../utils/guestEntry';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  isLoading: boolean;
  signOut: () => Promise<void>;
  /** Reads the own profile again after the player changed it. */
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  profile: null,
  isLoading: true,
  signOut: async () => {},
  refreshProfile: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let guestPending = guestEntryOpen(import.meta.env.VITE_GUEST_ENTRY_UNTIL, import.meta.env.VITE_SUPABASE_URL);
    // 1. Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      } else if (guestPending) {
        // On success the auth listener below receives the guest session.
        void enterAsGuest(supabase).then(entered => {
          guestPending = false;
          if (!entered) setIsLoading(false);
        });
      } else {
        setIsLoading(false);
      }
    });

    // 2. Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        clearRoomSnapshots(session?.user.id ?? null);
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          fetchProfile(session.user.id);
        } else {
          if (_event === 'SIGNED_OUT') clearPositionSearchState();
          setProfile(null);
          if (!guestPending) setIsLoading(false);
        }
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const fetchProfile = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
      
      if (!error && data) {
        setProfile(mapProfileRow(data));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const refreshProfile = async () => {
    if (user) await fetchProfile(user.id);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ session, user, profile, isLoading, signOut, refreshProfile }}>
      {moderationEnabled ? <ClubUnreadProvider userId={user?.id}>{children}</ClubUnreadProvider> : children}
    </AuthContext.Provider>
  );
};
