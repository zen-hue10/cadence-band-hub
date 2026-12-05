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

  let { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile) {
    const { data: syncedProfiles, error: syncError } = await supabase.rpc(
      'sync_my_profile'
    );
    if (Array.isArray(syncedProfiles) && syncedProfiles.length > 0) {
      profile = syncedProfiles[0];
      profileError = null;
    } else if (syncError) {
      profileError = syncError;
    }
  }

  if (!profile) {
    const reason = profileError
      ? `Profile lookup error (${profileError.code ?? 'DB'}): ${profileError.message}`
      : `Signed in as ${user.email} (ID: ${user.id}), but no matching row was found in allowed_emails or profiles.`;

    return <AuthSessionBridge forceSignOutError={reason} />;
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
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm font-medium text-[#800000]">
          Loading Cadence Practice Room...
        </div>
      }
    >
      <CadenceDataLoader />
    </Suspense>
  );
}