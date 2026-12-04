'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

interface AuthSessionBridgeProps {
  forceSignOutError?: string;
}

export default function AuthSessionBridge({
  forceSignOutError,
}: AuthSessionBridgeProps) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();

    if (forceSignOutError) {
      supabase.auth.signOut().finally(() => {
        router.replace(`/login?error=${encodeURIComponent(forceSignOutError)}`);
      });
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(
      window.location.hash.replace(/^#/, '')
    );

    const authError =
      hashParams.get('error_description') ||
      hashParams.get('error') ||
      searchParams.get('error_description') ||
      searchParams.get('error');

    if (authError) {
      router.replace(`/login?error=${encodeURIComponent(authError)}`);
      return;
    }

    const hasHashToken = window.location.hash.includes('access_token');

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        router.refresh();
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        router.refresh();
      } else if (!hasHashToken) {
        router.replace('/login');
      }
    });

    const fallbackTimer = setTimeout(() => {
      router.replace(
        '/login?error=Sign-in+session+did+not+complete.+Please+try+again.'
      );
    }, 4000);

    return () => {
      clearTimeout(fallbackTimer);
      subscription.unsubscribe();
    };
  }, [forceSignOutError, router]);

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm font-medium text-[#1B365D]">
      Verifying band roster access...
    </div>
  );
}