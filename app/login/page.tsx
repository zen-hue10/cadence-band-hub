'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const PRODUCTION_URL = 'https://cadence-band-hub-vjcsb.vercel.app';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(
      window.location.hash.replace(/^#/, '')
    );

    const urlError =
      searchParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error_description') ||
      hashParams.get('error');

    if (urlError) {
      setError(urlError);
    }
  }, []);

  async function handleGoogleLogin() {
    if (window.location.origin !== PRODUCTION_URL) {
      window.location.href = `${PRODUCTION_URL}/login`;
      return;
    }

    setLoading(true);
    setError(null);
    const supabase = createClient();

    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: PRODUCTION_URL,
      },
    });

    if (authError) {
      setError(authError.message);
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#1E293B] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E0D8] bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#1B365D]">
          Symphonic Band Hub
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#1B365D]">
          Cadence
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Sign in with your band-invited Google account to access scores,
          practice logs, and section feedback.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <button
          onClick={handleGoogleLogin}
          disabled={loading}
          className="mt-6 w-full rounded-xl bg-[#1B365D] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#142847] disabled:opacity-50"
        >
          {loading ? 'Connecting to Google...' : 'Continue with Google'}
        </button>

        <p className="mt-4 text-center text-xs text-slate-500">
          Invite-only access. Contact your Band EXCO if your email is not on the roster.
        </p>
      </div>
    </main>
  );
}