import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import AuthSessionBridge from '@/components/AuthSessionBridge';
import CadenceWorkspace, {
  type AllowedEmailEntry,
  type AnnouncementItem,
  type BatchItem,
  type LegacyNoteItem,
  type Piece,
  type PracticeLog,
  type Profile,
  type VideoSubmissionItem,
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
      : `Signed in as ${user.email}, but no matching row was found in allowed_emails or profiles.`;

    return <AuthSessionBridge forceSignOutError={reason} />;
  }

  const typedProfile = profile as Profile;

  const [
    { data: allBatches },
    { data: pieces },
    { data: logs },
    { data: legacyNotes },
    { data: videos },
    { data: announcements },
    { data: rosterProfiles },
    { data: allowlist },
  ] = await Promise.all([
    supabase
      .from('batches')
      .select('id, label, is_active')
      .order('label', { ascending: false }),
    supabase
      .from('pieces')
      .select('*')
      .neq('status', 'archived')
      .order('created_at', { ascending: false }),
    supabase
      .from('practice_logs')
      .select('*')
      .order('practiced_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('legacy_notes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(60),
    supabase
      .from('video_submissions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('profiles')
      .select(
        'id, full_name, email, role, section, instrument, exco_title, streak_count, streak_freezes, batch_id'
      ),
    typedProfile.role === 'exco'
      ? supabase
          .from('allowed_emails')
          .select('*')
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as AllowedEmailEntry[] }),
  ]);

  const typedBatches = (allBatches ?? []) as BatchItem[];
  const activeBatch =
    typedBatches.find((b) => b.is_active) ?? typedBatches[0] ?? null;

  return (
    <CadenceWorkspace
      profile={typedProfile}
      batchLabel={activeBatch?.label ?? 'AY 2026/27'}
      activeBatchId={activeBatch?.id ?? typedProfile.batch_id ?? null}
      batches={typedBatches}
      pieces={(pieces ?? []) as Piece[]}
      initialLogs={(logs ?? []) as PracticeLog[]}
      initialLegacyNotes={(legacyNotes ?? []) as LegacyNoteItem[]}
      initialVideos={(videos ?? []) as VideoSubmissionItem[]}
      initialAnnouncements={(announcements ?? []) as AnnouncementItem[]}
      rosterProfiles={(rosterProfiles ?? []) as Profile[]}
      initialAllowlist={(allowlist ?? []) as AllowedEmailEntry[]}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F7F5] flex items-center justify-center text-sm font-medium text-[#800000]">
          Loading Cadence - VJC Symphonic Band...
        </div>
      }
    >
      <CadenceDataLoader />
    </Suspense>
  );
}