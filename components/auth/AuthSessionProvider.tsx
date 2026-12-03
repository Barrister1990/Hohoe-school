'use client';

import { authService } from '@/lib/services/auth-service';
import { useAuthStore } from '@/lib/stores/auth-store';
import { supabase } from '@/lib/supabase/client';
import { useEffect } from 'react';

/**
 * Provider component to initialize and maintain Supabase auth session
 * Wraps the app to handle session persistence across page refreshes
 *
 * Important: Never await supabase.auth.* inside onAuthStateChange.
 * That callback runs while the auth lock is held, so another auth call
 * deadlocks until our timeouts fire (exactly the console errors users see).
 */
export function AuthSessionProvider({ children }: { children: React.ReactNode }) {
  const { setUser, setLoading } = useAuthStore();

  useEffect(() => {
    let mounted = true;
    let safetyTimeout: ReturnType<typeof setTimeout> | null = null;
    const deferredTimers: ReturnType<typeof setTimeout>[] = [];

    const defer = (fn: () => void) => {
      const id = setTimeout(fn, 0);
      deferredTimers.push(id);
    };

    const loadProfile = async (authUserId: string) => {
      return authService.getUserProfileByAuthId(authUserId);
    };

    const initSession = async () => {
      try {
        setLoading(true);

        // getSession reads local storage / cookies — do not call getUser() here
        // unless needed; it makes a network round-trip and races with the listener.
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;

        if (session?.user) {
          const user = await loadProfile(session.user.id);
          if (!mounted) return;
          setUser(user);
        } else {
          setUser(null);
        }
      } catch (error) {
        console.error('Error initializing session:', error);
        if (mounted) {
          setUser(null);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    initSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Defer all async work so the auth lock is released first.
      // Calling getUser()/signOut()/etc. here causes deadlocks.
      defer(async () => {
        if (!mounted) return;

        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
          const storeState = useAuthStore.getState();
          // Skip redundant fetch if login() already populated the same user
          if (event === 'SIGNED_IN' && storeState.user) {
            return;
          }

          try {
            const user = await loadProfile(session.user.id);
            if (user && mounted) {
              setUser(user);
            }
          } catch (error) {
            console.error(`Error fetching user in ${event} event:`, error);
          } finally {
            if (mounted) {
              setLoading(false);
            }
          }
        } else if (event === 'SIGNED_OUT') {
          setUser(null);
          setLoading(false);
        } else if (event === 'INITIAL_SESSION') {
          // Handled by initSession; just ensure loading can clear
          if (!session && mounted) {
            setLoading(false);
          }
        }
      });
    });

    // Safety net if something unexpected hangs
    safetyTimeout = setTimeout(() => {
      if (mounted && useAuthStore.getState().isLoading) {
        console.warn('Auth initialization safety timeout: Forcing loading to false');
        setLoading(false);
      }
    }, 15000);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      deferredTimers.forEach(clearTimeout);
      if (safetyTimeout) clearTimeout(safetyTimeout);
    };
  }, [setUser, setLoading]);

  return <>{children}</>;
}
