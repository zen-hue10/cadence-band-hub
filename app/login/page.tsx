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
    <main className="min-h-screen bg-[#F7F7F5] text-[#1F2937] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#800000] text-white flex items-center justify-center font-semibold text-xl select-none">
            𝄞
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#800020]">
              Victoria Junior College · Symphonic Band
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[#800000]">
              Cadence
            </h1>
          </div>
        </div>

        <p className="mt-4 text-sm text-[#6B7280]">
          Sign in with your band-invited Google account to access scores,
          practice logs, and section feedback.
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <button
          onClick={handleGoogleLogin}
          disabled={loading}
          className="mt-6 w-full rounded-xl bg-[#800000] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#550000] disabled:opacity-50 cursor-pointer"
        >
          {loading ? 'Connecting to Google...' : 'Continue with Google'}
        </button>

        <p className="mt-4 text-center text-xs text-[#6B7280]">
          Invite-only access. Contact your Band EXCO if your email is not on the roster.
        </p>
      </div>
    </main>
  );
}