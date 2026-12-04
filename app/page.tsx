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
    redirect('/login');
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