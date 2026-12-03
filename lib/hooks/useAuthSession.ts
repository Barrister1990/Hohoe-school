'use client';

import { useEffect } from 'react';
import { useAuthStore } from '@/lib/stores/auth-store';
import { authService } from '@/lib/services/auth-service';
import { supabase } from '@/lib/supabase/client';

/**
 * Hook to initialize and maintain Supabase auth session
 * Prefer AuthSessionProvider in the root layout instead of this hook
 * if both would run — they must not both subscribe.
 *
 * Important: never await supabase.auth.* inside onAuthStateChange
 * (auth lock deadlock). Defer and load profile by session.user.id.
 */
export function useAuthSession() {
  const { setUser } = useAuthStore();

  useEffect(() => {
    let mounted = true;
    const deferredTimers: ReturnType<typeof setTimeout>[] = [];

    const defer = (fn: () => void) => {
      const id = setTimeout(fn, 0);
      deferredTimers.push(id);
    };

    const initSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session?.user && mounted) {
          const user = await authService.getUserProfileByAuthId(session.user.id);
          if (user && mounted) {
            setUser(user);
          }
        }
      } catch (error) {
        console.error('Error initializing session:', error);
      }
    };

    initSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      defer(async () => {
        if (!mounted) return;

        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
          const user = await authService.getUserProfileByAuthId(session.user.id);
          if (user) {
            setUser(user);
          }
        } else if (event === 'SIGNED_OUT') {
          setUser(null);
        }
      });
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
      deferredTimers.forEach(clearTimeout);
    };
  }, [setUser]);
}
