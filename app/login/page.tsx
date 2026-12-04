import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import CadenceWorkspace, {
  type Piece,
  type PracticeLog,
  type Profile,
} from '@/components/CadenceWorkspace';

async function CadenceDataLoader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: profile }, { data: pieces }, { data: logs }] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).single(),
      supabase.from('pieces').select('*').eq('status', 'active'),
      supabase
        .from('practice_logs')
        .select('*')
        .eq('member_id', user.id)
        .order('created_at', { ascending: false })
        .limit(5),
    ]);

  if (!profile) {
    return (
      <main className="min-h-screen bg-[#FAF9F6] text-[#1E293B] flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-2xl border border-[#E2E0D8] bg-white p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#1B365D]">
            Cadence · Symphonic Band Hub
          </p>
          <h1 className="mt-2 text-2xl font-bold text-[#1B365D]">
            Signed In — Profile Setup Required
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Your Google account (<span className="font-medium">{user.email}</span>) is
            authenticated, but no matching row was found in the{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">profiles</code>{' '}
            table yet.
          </p>
          <div className="mt-4 rounded-xl border border-[#E2E0D8] bg-[#FAF9F6] p-4 text-xs">
            <p className="font-semibold text-[#1B365D]">Your Supabase User ID:</p>
            <p className="mt-1 break-all font-mono text-slate-700">{user.id}</p>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Run the Supabase SQL schema and insert a profile row for this User ID, then
            refresh this page.
          </p>
        </div>
      </main>
    );
  }

  return (
    <CadenceWorkspace
      profile={profile as Profile}
      pieces={(pieces ?? []) as Piece[]}
      initialLogs={(logs ?? []) as PracticeLog[]}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm font-medium text-[#1B365D]">
          Loading Cadence Practice Room...
        </div>
      }
    >
      <CadenceDataLoader />
    </Suspense>
  );
}