'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export type BandRole = 'member' | 'section_leader' | 'exco';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  instrument: string | null;
  section: string | null;
  role: BandRole;
}

export interface RosterEntry {
  email: string;
  full_name: string;
  instrument: string | null;
  section: string | null;
  role: BandRole;
}

export interface Piece {
  id: string;
  title: string;
  composer: string | null;
  status: string;
}

export interface PracticeLog {
  id: string;
  member_id: string;
  piece_id: string | null;
  duration_minutes: number;
  notes: string | null;
  ai_feedback?: string | null;
  created_at: string;
}

interface CadenceWorkspaceProps {
  profile: Profile;
  pieces: Piece[];
  initialLogs: PracticeLog[];
  initialRoster: RosterEntry[];
}

const ROLE_LABELS: Record<BandRole, string> = {
  member: 'Member',
  section_leader: 'Section Leader',
  exco: 'EXCO',
};

export default function CadenceWorkspace({
  profile,
  pieces,
  initialLogs,
  initialRoster,
}: CadenceWorkspaceProps) {
  const router = useRouter();
  const [logs, setLogs] = useState<PracticeLog[]>(initialLogs);
  const [selectedPieceId, setSelectedPieceId] = useState<string>(
    pieces[0]?.id ?? ''
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // EXCO Roster Management state
  const [roster, setRoster] = useState<RosterEntry[]>(initialRoster);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteInstrument, setInviteInstrument] = useState('');
  const [inviteSection, setInviteSection] = useState('');
  const [inviteRole, setInviteRole] = useState<BandRole>('member');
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
        notes: notes.trim() || null,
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
      setNotes('');
    }
    setSubmitting(false);
  }

  async function handleInviteMember(e: React.FormEvent) {
    e.preventDefault();
    setRosterBusy(true);
    setRosterMsg(null);

    const supabase = createClient();
    const normalizedEmail = inviteEmail.trim().toLowerCase();

    const { data, error: rosterError } = await supabase
      .from('band_roster')
      .upsert({
        email: normalizedEmail,
        full_name: inviteName.trim(),
        instrument: inviteInstrument.trim() || null,
        section: inviteSection.trim() || null,
        role: inviteRole,
      })
      .select()
      .single();

    if (rosterError) {
      setRosterMsg(`Error: ${rosterError.message}`);
      setRosterBusy(false);
      return;
    }

    // Also sync role immediately if the user already has an active profile
    await supabase
      .from('profiles')
      .update({
        role: inviteRole,
        instrument: inviteInstrument.trim() || null,
        section: inviteSection.trim() || null,
      })
      .eq('email', normalizedEmail);

    if (data) {
      const entry = data as RosterEntry;
      setRoster((prev) => [
        entry,
        ...prev.filter((r) => r.email !== entry.email),
      ]);
      setInviteEmail('');
      setInviteName('');
      setInviteInstrument('');
      setInviteSection('');
      setInviteRole('member');
      setRosterMsg(`Added ${entry.full_name} (${ROLE_LABELS[entry.role]}) to roster.`);
    }
    setRosterBusy(false);
  }

  async function handleChangeRole(email: string, newRole: BandRole) {
    const supabase = createClient();
    await supabase
      .from('band_roster')
      .update({ role: newRole })
      .eq('email', email);
    await supabase
      .from('profiles')
      .update({ role: newRole })
      .eq('email', email);

    setRoster((prev) =>
      prev.map((item) => (item.email === email ? { ...item, role: newRole } : item))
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
                  {profile.full_name || profile.email}
                </p>
                <span className="rounded-full bg-[#1B365D] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  {ROLE_LABELS[profile.role] ?? 'Member'}
                </span>
              </div>
              <p className="mt-0.5 text-slate-500">
                {[profile.instrument, profile.section].filter(Boolean).join(' · ')}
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
                      {piece.title}
                      {piece.composer ? ` — ${piece.composer}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Duration (minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Focus Bars &amp; Practice Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Worked mm. 48–72 intonation at 96 BPM..."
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
                      {piece.composer && (
                        <p className="text-xs text-slate-500">{piece.composer}</p>
                      )}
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
                          {log.duration_minutes} mins
                        </span>
                        <span className="text-xs text-slate-400">
                          {new Date(log.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      {log.notes && (
                        <p className="mt-1 text-xs text-slate-600">{log.notes}</p>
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
                  Invite-Only Band Roster &amp; Role Assignment
                </h2>
              </div>
              <span className="rounded-lg bg-[#FAF9F6] px-3 py-1 text-xs font-medium text-slate-600 border border-[#E2E0D8]">
                {roster.length} Invited
              </span>
            </div>

            <form
              onSubmit={handleInviteMember}
              className="mt-4 grid gap-3 sm:grid-cols-5"
            >
              <input
                type="email"
                required
                placeholder="Member Gmail"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Full Name"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Instrument (e.g. Clarinet)"
                value={inviteInstrument}
                onChange={(e) => setInviteInstrument(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Section (e.g. Woodwinds)"
                value={inviteSection}
                onChange={(e) => setInviteSection(e.target.value)}
                className="rounded-xl border border-[#E2E0D8] px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as BandRole)}
                  className="w-full rounded-xl border border-[#E2E0D8] bg-white px-2.5 py-2 text-sm"
                >
                  <option value="member">Member</option>
                  <option value="section_leader">Section Leader</option>
                  <option value="exco">EXCO</option>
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
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Instrument / Section</th>
                    <th className="py-2">Assigned Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E0D8]">
                  {roster.map((entry) => (
                    <tr key={entry.email}>
                      <td className="py-2.5 pr-4 font-medium text-[#1E293B]">
                        {entry.full_name}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{entry.email}</td>
                      <td className="py-2.5 pr-4 text-slate-500">
                        {[entry.instrument, entry.section]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </td>
                      <td className="py-2.5">
                        <select
                          value={entry.role}
                          onChange={(e) =>
                            handleChangeRole(entry.email, e.target.value as BandRole)
                          }
                          className="rounded-lg border border-[#E2E0D8] bg-[#FAF9F6] px-2.5 py-1 text-xs font-semibold text-[#1B365D]"
                        >
                          <option value="member">Member</option>
                          <option value="section_leader">Section Leader</option>
                          <option value="exco">EXCO</option>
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