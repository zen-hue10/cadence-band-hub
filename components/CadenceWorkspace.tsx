'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export interface Profile {
  id: string;
  full_name: string;
  role: 'member' | 'section_leader' | 'exco' | 'alumni';
  section: 'Woodwinds' | 'Brass' | 'Percussion';
  instrument: string;
  exco_title: string | null;
  streak_count: number;
}

export interface Piece {
  id: string;
  title: string;
  composer: string;
  target_bpm: number | null;
  weekly_focus_range: string | null;
}

export interface PracticeLog {
  id: string;
  agenda: string;
  duration_minutes: number;
  feel: string;
  next_focus: string | null;
  practiced_on: string;
}

export default function CadenceWorkspace({
  profile,
  pieces,
  initialLogs,
}: {
  profile: Profile;
  pieces: Piece[];
  initialLogs: PracticeLog[];
}) {
  const router = useRouter();
  const supabase = createClient();

  // Metronome state
  const [bpm, setBpm] = useState(108);
  const [metroRunning, setMetroRunning] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Practice timer & log state
  const [seconds, setSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [agenda, setAgenda] = useState('');
  const [feel, setFeel] = useState('Steady Progress');
  const [nextFocus, setNextFocus] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  // Gemini AI Practice Coach state
  const [selectedPiece, setSelectedPiece] = useState(
    pieces[0]?.title ?? 'Concert Repertoire'
  );
  const [question, setQuestion] = useState('');
  const [aiAdvice, setAiAdvice] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (!metroRunning) return;
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContextClass();
    }
    const ctx = audioCtxRef.current;

    const click = () => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    };

    click();
    const interval = setInterval(click, (60 / bpm) * 1000);
    return () => clearInterval(interval);
  }, [metroRunning, bpm]);

  async function handleSaveLog(e: React.FormEvent) {
    e.preventDefault();
    if (!agenda.trim()) return;
    setSavingLog(true);
    const minutes = Math.max(1, Math.round(seconds / 60));

    await supabase.from('practice_logs').insert({
      member_id: profile.id,
      duration_minutes: minutes,
      agenda: agenda.trim(),
      feel,
      next_focus: nextFocus.trim() || null,
    });

    setSeconds(0);
    setTimerRunning(false);
    setAgenda('');
    setNextFocus('');
    setSavingLog(false);
    router.refresh();
  }

  async function handleAskCoach(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setAiLoading(true);
    setAiAdvice(null);

    const res = await fetch('/api/ai/practice-coach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pieceTitle: selectedPiece,
        instrument: profile.instrument,
        question,
      }),
    });

    const data = await res.json();
    setAiAdvice(data.advice ?? data.error ?? 'Could not generate plan.');
    setAiLoading(false);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.push('/login');
  }

  const roleBadge =
    profile.role === 'exco'
      ? `EXCO (${profile.exco_title ?? 'Oversight'}) · Viewer`
      : profile.role === 'section_leader'
        ? `${profile.section} SL · Section Editor`
        : `${profile.section} · Member`;

  const formattedTime = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(
    seconds % 60
  ).padStart(2, '0')}`;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1E293B]">
      <header className="border-b border-[#E2E0D8] bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#1B365D]">
              Cadence · Symphonic Band Hub
            </h1>
            <p className="text-xs text-slate-600">
              {profile.full_name} · {profile.instrument}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-[#1B365D]/10 px-3 py-1 text-xs font-semibold text-[#1B365D]">
              {roleBadge}
            </span>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
              Streak: {profile.streak_count}d
            </span>
            <button
              onClick={handleSignOut}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 p-6 md:grid-cols-2">
        {/* Practice Timer & Metronome */}
        <section className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-[#1B365D]">
            Practice Room · Timer & Metronome
          </h2>

          <div className="mt-4 flex items-center justify-between rounded-xl bg-[#FAF9F6] p-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500">
                Session Timer
              </p>
              <p className="font-mono text-3xl font-bold text-[#1B365D]">
                {formattedTime}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="rounded-xl bg-[#1B365D] px-4 py-2 text-sm font-semibold text-white"
            >
              {timerRunning ? 'Pause' : 'Start Timer'}
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-[#FAF9F6] p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#1B365D]">
                Metronome: {bpm} BPM
              </span>
              <button
                type="button"
                onClick={() => setMetroRunning((r) => !r)}
                className="rounded-lg border border-[#1B365D] px-3 py-1 text-xs font-semibold text-[#1B365D]"
              >
                {metroRunning ? 'Stop Click' : 'Start Click'}
              </button>
            </div>
            <input
              type="range"
              min={40}
              max={208}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="mt-2 w-full accent-[#1B365D]"
            />
          </div>

          <form onSubmit={handleSaveLog} className="mt-4 space-y-3">
            <input
              type="text"
              required
              placeholder="What did you practice? (e.g. Holst Suite mm. 32-64)"
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={feel}
                onChange={(e) => setFeel(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option>Steady Progress</option>
                <option>Breakthrough</option>
                <option>Needs Slow Practice</option>
                <option>Fatigued</option>
              </select>
              <input
                type="text"
                placeholder="Next session focus..."
                value={nextFocus}
                onChange={(e) => setNextFocus(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingLog}
              className="w-full rounded-xl bg-[#1B365D] py-2.5 text-sm font-semibold text-white hover:bg-[#142847]"
            >
              {savingLog ? 'Saving...' : 'Log Practice Session'}
            </button>
          </form>
        </section>

        {/* Gemini AI Practice Coach */}
        <section className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-[#1B365D]">
            Gemini Section Practice Coach
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Tailored drills for {profile.instrument} ({profile.section}).
          </p>

          <form onSubmit={handleAskCoach} className="mt-4 space-y-3">
            <input
              type="text"
              value={selectedPiece}
              onChange={(e) => setSelectedPiece(e.target.value)}
              placeholder="Piece title"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              rows={3}
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Describe a tricky passage, rhythm, or high-register transition..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={aiLoading}
              className="w-full rounded-xl bg-[#1B365D] py-2.5 text-sm font-semibold text-white hover:bg-[#142847]"
            >
              {aiLoading ? 'Building drill plan...' : 'Get Practice Plan'}
            </button>
          </form>

          {aiAdvice && (
            <div className="mt-4 whitespace-pre-wrap rounded-xl bg-[#FAF9F6] p-4 text-sm leading-relaxed text-slate-800">
              {aiAdvice}
            </div>
          )}
        </section>

        {/* Recent Practice Logs */}
        <section className="rounded-2xl border border-[#E2E0D8] bg-white p-6 shadow-sm md:col-span-2">
          <h2 className="text-base font-bold text-[#1B365D]">
            Recent Practice Logs
          </h2>
          {initialLogs.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              No sessions logged yet. Start the timer above to record your first session.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {initialLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <div>
                    <span className="font-semibold text-slate-900">
                      {log.agenda}
                    </span>
                    {log.next_focus && (
                      <span className="ml-2 text-xs text-slate-500">
                        → Next: {log.next_focus}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span>{log.duration_minutes} min</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5">
                      {log.feel}
                    </span>
                    <span>{log.practiced_on}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}