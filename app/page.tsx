import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import AuthSessionBridge from '@/components/AuthSessionBridge';
import CadenceWorkspace, {
  type AllowedEmailEntry,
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
    return <AuthSessionBridge />;
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (!profile) {
    return (
      <AuthSessionBridge
        forceSignOutError={`Signed in as ${user.email}, but no profile exists yet. Add ${user.email} to allowed_emails and profiles.`}
      />
    );
  }

  const typedProfile = profile as Profile;

  const [{ data: pieces }, { data: logs }, { data: allowlist }] =
    await Promise.all([
      supabase.from('pieces').select('*').eq('status', 'active'),
      supabase
        .from('practice_logs')
        .select('*')
        .eq('member_id', user.id)
        .order('created_at', { ascending: false })
        .limit(5),
      typedProfile.role === 'exco'
        ? supabase
            .from('allowed_emails')
            .select('*')
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] as AllowedEmailEntry[] }),
    ]);

  return (
    <CadenceWorkspace
      profile={typedProfile}
      pieces={(pieces ?? []) as Piece[]}
      initialLogs={(logs ?? []) as PracticeLog[]}
      initialAllowlist={(allowlist ?? []) as AllowedEmailEntry[]}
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