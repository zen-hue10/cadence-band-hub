'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export type UserRole = 'member' | 'section_leader' | 'exco' | 'alumni';
export type BandSection = 'Woodwinds' | 'Brass' | 'Percussion';
export type SessionFeel =
  | 'Steady Progress'
  | 'Breakthrough'
  | 'Needs Slow Practice'
  | 'Fatigued';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  section: BandSection;
  instrument: string;
  exco_title: string | null;
  streak_count: number;
}

export interface AllowedEmailEntry {
  email: string;
  assigned_role: UserRole;
  assigned_section: BandSection;
  assigned_instrument: string;
  assigned_exco_title: string | null;
}

export interface Piece {
  id: string;
  title: string;
  composer: string;
  status: string;
  target_bpm: number | null;
  weekly_focus_range: string | null;
}

export interface PracticeLog {
  id: string;
  member_id: string;
  piece_id: string | null;
  duration_minutes: number;
  agenda: string;
  feel: SessionFeel;
  reflection: string | null;
  next_focus: string | null;
  practiced_on: string;
  created_at: string;
}

interface CadenceWorkspaceProps {
  profile: Profile;
  pieces: Piece[];
  initialLogs: PracticeLog[];
  initialAllowlist: AllowedEmailEntry[];
}

const ROLE_LABELS: Record<UserRole, string> = {
  member: 'Member',
  section_leader: 'Section Leader',
  exco: 'EXCO',
  alumni: 'Alumni',
};

export default function CadenceWorkspace({
  profile,
  pieces,
  initialLogs,
  initialAllowlist,
}: CadenceWorkspaceProps) {
  const router = useRouter();
  const [logs, setLogs] = useState<PracticeLog[]>(initialLogs);
  const [selectedPieceId, setSelectedPieceId] = useState<string>(
    pieces[0]?.id ?? ''
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [agenda, setAgenda] = useState<string>('');
  const [feel, setFeel] = useState<SessionFeel>('Steady Progress');
  const [reflection, setReflection] = useState<string>('');
  const [nextFocus, setNextFocus] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // EXCO Allowlist Management state
  const [allowlist, setAllowlist] =
    useState<AllowedEmailEntry[]>(initialAllowlist);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('member');
  const [inviteSection, setInviteSection] = useState<BandSection>('Woodwinds');
  const [inviteInstrument, setInviteInstrument] = useState('');
  const [inviteExcoTitle, setInviteExcoTitle] = useState('');
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterMsg, setRosterMsg] = useState<string | null>(null);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  async function handleLogPractice(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const supabase = createClient();
    const { data, error: insertError } = await supabase
      .from('practice_logs')
      .insert({
        member_id: profile.id,
        piece_id: selectedPieceId || null,
        duration_minutes: durationMinutes,
        agenda: agenda.trim(),
        feel,
        reflection: reflection.trim() || null,
        next_focus: nextFocus.trim() || null,
      })
      .select()
      .single();

    if (insertError) {
      setError(insertError.message);
      setSubmitting(false);
      return;
    }

    if (data) {
      setLogs((prev) => [data as PracticeLog, ...prev]);
      setAgenda('');
      setReflection('');
      setNextFocus('');
    }
    setSubmitting(false);
  }

  async function handleInviteMember(e: React.FormEvent) {
    e.preventDefault();
    setRosterBusy(true);
    setRosterMsg(null);

    const supabase = createClient();
    const normalizedEmail = inviteEmail.trim().toLowerCase();

    const { data, error: allowlistError } = await supabase
      .from('allowed_emails')
      .upsert({
        email: normalizedEmail,
        assigned_role: inviteRole,
        assigned_section: inviteSection,
        assigned_instrument: inviteInstrument.trim(),
        assigned_exco_title:
          inviteRole === 'exco' ? inviteExcoTitle.trim() || null : null,
      })
      .select()
      .single();

    if (allowlistError) {
      setRosterMsg(`Error: ${allowlistError.message}`);
      setRosterBusy(false);
      return;
    }

    // Also update active profile if this user has already signed in
    await supabase
      .from('profiles')
      .update({
        role: inviteRole,
        section: inviteSection,
        instrument: inviteInstrument.trim(),
        exco_title:
          inviteRole === 'exco' ? inviteExcoTitle.trim() || null : null,
      })
      .eq('email', normalizedEmail);

    if (data) {
      const entry = data as AllowedEmailEntry;
      setAllowlist((prev) => [
        entry,
        ...prev.filter((item) => item.email !== entry.email),
      ]);
      setInviteEmail('');
      setInviteInstrument('');
      setInviteExcoTitle('');
      setInviteRole('member');
      setRosterMsg(
        `Added ${entry.email} as ${ROLE_LABELS[entry.assigned_role]} (${entry.assigned_section} · ${entry.assigned_instrument}).`
      );
    }
    setRosterBusy(false);
  }

  async function handleChangeRole(email: string, newRole: UserRole) {
    const supabase = createClient();
    await supabase
      .from('allowed_emails')
      .update({ assigned_role: newRole })
      .eq('email', email);
    await supabase
      .from('profiles')
      .update({ role: newRole })
      .eq('email', email);

    setAllowlist((prev) =>
      prev.map((item) =>
        item.email === email ? { ...item, assigned_role: newRole } : item
      )
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1E293B]">
      <header className="border-b border-[#E2E0D8] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#1B365D]">
              Symphonic Band Hub
            </p>
            <h1 className="text-xl font-bold text-[#1B365D]">
              Cadence Practice Room
            </h1>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right text-xs">
              <div className="flex items-center justify-end gap-2">
                <p className="font-semibold text-[#1E293B]">
                  {profile.full_name}
                </p>
                <span className="rounded-full bg-[#1B365D] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  {profile.exco_title
                    ? `${ROLE_LABELS[profile.role]} · ${profile.exco_title}`
                    : ROLE_LABELS[profile.role]}
                </span>
              </div>
              <p className="mt-0.5 text-slate-500">
                {profile.instrument} · {profile.section}
              </p>
            </div>
            <button
              onClick={handleSignOut}
              className="rounded-lg border border-[#E2E0D8] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#1B365D]">
              Log Practice Session
            </h2>
            <form onSubmit={handleLogPractice} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Repertoire Piece
                </label>
                <select
                  value={selectedPieceId}
                  onChange={(e) => setSelectedPieceId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E2E0D8] bg-white px-3 py-2 text-sm"
                >
                  {pieces.length === 0 && (
                    <option value="">General Warmup / Technical Studies</option>
                  )}
                  {pieces.map((piece) => (
                    <option key={piece.id} value={piece.id}>
                      {piece.title} — {piece.composer}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Duration (minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={360}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Session Feel
                  </label>
                  <select
                    value={feel}
                    onChange={(e) => setFeel(e.target.value as SessionFeel)}
                    className="mt-1 w-full rounded-xl border border-[#E2E0D8] bg-white px-3 py-2 text-sm"
                  >
                    <option value="Steady Progress">Steady Progress</option>
                    <option value="Breakthrough">Breakthrough</option>
                    <option value="Needs Slow Practice">
                      Needs Slow Practice
                    </option>
                    <option value="Fatigued">Fatigued</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Practice Agenda &amp; Target Bars
                </label>
                <input
                  type="text"
                  required
                  value={agenda}
                  onChange={(e) => setAgenda(e.target.value)}
                  placeholder="e.g., mm. 48–72 intonation and articulation at 96 BPM"
                  className="mt-1 w-full rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Reflection (Optional)
                </label>
                <textarea
                  rows={2}
                  value={reflection}
                  onChange={(e) => setReflection(e.target.value)}
                  placeholder="What improved and what still needs work?"
                  className="mt-1 w-full rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
                />
              </div>

              {error && (
                <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#1B365D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#142847] disabled:opacity-50"
              >
                {submitting ? 'Saving Session...' : 'Save Practice Log'}
              </button>
            </form>
          </section>

          <section className="space-y-6">
            <div className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-[#1B365D]">
                Active Repertoire
              </h2>
              {pieces.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  No active pieces in the library yet.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {pieces.map((piece) => (
                    <li
                      key={piece.id}
                      className="rounded-xl border border-[#E2E0D8] bg-[#FAF9F6] px-4 py-3"
                    >
                      <p className="text-sm font-semibold text-[#1B365D]">
                        {piece.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {piece.composer}
                        {piece.weekly_focus_range
                          ? ` · Focus: ${piece.weekly_focus_range}`
                          : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-[#1B365D]">
                Recent Practice Logs
              </h2>
              {logs.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  No practice sessions logged yet.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {logs.map((log) => (
                    <li
                      key={log.id}
                      className="rounded-xl border border-[#E2E0D8] p-3 text-sm"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#1B365D]">
                          {log.duration_minutes} mins · {log.feel}
                        </span>
                        <span className="text-xs text-slate-400">
                          {log.practiced_on}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-700">
                        {log.agenda}
                      </p>
                      {log.reflection && (
                        <p className="mt-1 text-xs text-slate-500">
                          {log.reflection}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {profile.role === 'exco' && (
          <section className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-[#1B365D]">
                  EXCO Controls
                </p>
                <h2 className="text-lg font-bold text-[#1B365D]">
                  Invite-Only Band Allowlist &amp; Role Assignment
                </h2>
              </div>
              <span className="rounded-lg border border-[#E2E0D8] bg-[#FAF9F6] px-3 py-1 text-xs font-medium text-slate-600">
                {allowlist.length} Invited
              </span>
            </div>

            <form
              onSubmit={handleInviteMember}
              className="mt-4 grid gap-3 sm:grid-cols-5"
            >
              <input
                type="email"
                required
                placeholder="Member Google Email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <select
                value={inviteSection}
                onChange={(e) =>
                  setInviteSection(e.target.value as BandSection)
                }
                className="rounded-xl border border-[#E2E0D8] bg-white px-3 py-2 text-sm"
              >
                <option value="Woodwinds">Woodwinds</option>
                <option value="Brass">Brass</option>
                <option value="Percussion">Percussion</option>
              </select>
              <input
                type="text"
                required
                placeholder="Instrument (e.g. Bb Clarinet)"
                value={inviteInstrument}
                onChange={(e) => setInviteInstrument(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="EXCO Title (optional)"
                value={inviteExcoTitle}
                onChange={(e) => setInviteExcoTitle(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-[#E2E0D8] bg-white px-2.5 py-2 text-sm"
                >
                  <option value="member">Member</option>
                  <option value="section_leader">Section Leader</option>
                  <option value="exco">EXCO</option>
                  <option value="alumni">Alumni</option>
                </select>
                <button
                  type="submit"
                  disabled={rosterBusy}
                  className="shrink-0 rounded-xl bg-[#1B365D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#142847] disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            </form>

            {rosterMsg && (
              <p className="mt-3 text-xs font-medium text-[#1B365D]">
                {rosterMsg}
              </p>
            )}

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E0D8] text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Section</th>
                    <th className="py-2 pr-4">Instrument</th>
                    <th className="py-2 pr-4">EXCO Title</th>
                    <th className="py-2">Assigned Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E0D8]">
                  {allowlist.map((entry) => (
                    <tr key={entry.email}>
                      <td className="py-2.5 pr-4 font-medium text-[#1E293B]">
                        {entry.email}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">
                        {entry.assigned_section}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">
                        {entry.assigned_instrument}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-500">
                        {entry.assigned_exco_title || '—'}
                      </td>
                      <td className="py-2.5">
                        <select
                          value={entry.assigned_role}
                          onChange={(e) =>
                            handleChangeRole(
                              entry.email,
                              e.target.value as UserRole
                            )
                          }
                          className="rounded-lg border border-[#E2E0D8] bg-[#FAF9F6] px-2.5 py-1 text-xs font-semibold text-[#1B365D]"
                        >
                          <option value="member">Member</option>
                          <option value="section_leader">Section Leader</option>
                          <option value="exco">EXCO</option>
                          <option value="alumni">Alumni</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}