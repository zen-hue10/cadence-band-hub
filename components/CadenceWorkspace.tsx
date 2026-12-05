'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export type UserRole = 'member' | 'section_leader' | 'exco' | 'alumni';
export type BandSection = 'Woodwinds' | 'Brass' | 'Percussion';
export type SessionFeel =
  | 'Steady Progress'
  | 'Breakthrough'
  | 'Needs Slow Practice'
  | 'Fatigued';
export type EvalStatus = 'pending' | 'approved' | 'needs_work';
export type TabId = 'studio' | 'scores' | 'hub' | 'ai' | 'exco';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  section: BandSection;
  instrument: string;
  exco_title: string | null;
  batch_id: string | null;
  streak_count: number;
  streak_freezes: number;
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
  grade: string | null;
  status: string;
  target_bpm: number | null;
  weekly_focus_range: string | null;
  errata: string | null;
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

export interface LegacyNoteItem {
  id: string;
  piece_id: string;
  author_id: string;
  batch_id: string;
  section: BandSection;
  instrument: string | null;
  bar_range: string;
  note_body: string;
  created_at: string;
}

export interface VideoSubmissionItem {
  id: string;
  member_id: string;
  piece_id: string;
  section: BandSection;
  bar_range: string;
  member_question: string | null;
  video_url: string;
  status: EvalStatus;
  evaluator_id: string | null;
  eval_feedback: string | null;
  evaluated_at: string | null;
  created_at: string;
}

export interface AnnouncementItem {
  id: string;
  author_id: string;
  target_section: BandSection | null;
  title: string;
  body: string;
  created_at: string;
}

interface ToastMessage {
  id: number;
  title: string;
  detail?: string;
  tone?: 'maroon' | 'sage' | 'ochre' | 'crimson';
}

interface CadenceWorkspaceProps {
  profile: Profile;
  batchLabel: string;
  activeBatchId: string | null;
  pieces: Piece[];
  initialLogs: PracticeLog[];
  initialLegacyNotes: LegacyNoteItem[];
  initialVideos: VideoSubmissionItem[];
  initialAnnouncements: AnnouncementItem[];
  rosterProfiles: Profile[];
  initialAllowlist: AllowedEmailEntry[];
}

const ROLE_LABELS: Record<UserRole, string> = {
  member: 'Member',
  section_leader: 'Section Leader',
  exco: 'EXCO',
  alumni: 'Alumni',
};

const TAB_SUBTITLES: Record<TabId, string> = {
  studio:
    'Practice Studio · Focused daily sessions, tempo discipline, and pitch calibration',
  scores:
    'Scores & Legacy · Annotated conductor errata and senior section notes',
  hub: 'Section Hub · Section announcements and 60-90s passage feedback',
  ai: 'AI Practice Planner · Structured tempo ladders and micro-goal routines',
  exco: 'EXCO Oversight · Band-wide readiness viewer and invite-only roster control',
};

// Concert pitch reference calibrated to A4 = 442 Hz
const A4_REFERENCE_HZ = 442;

const CONCERT_DRONES = [
  { note: 'B♭', freq: 234.14 },
  { note: 'F', freq: 175.41 },
  { note: 'C', freq: 262.81 },
  { note: 'E♭', freq: 312.54 },
  { note: 'A', freq: 221.0 },
];

const NOTE_STRINGS = [
  'C',
  'C♯',
  'D',
  'E♭',
  'E',
  'F',
  'F♯',
  'G',
  'A♭',
  'A',
  'B♭',
  'B',
];

function getTempoMarking(bpm: number): string {
  if (bpm < 60) return 'Largo';
  if (bpm < 76) return 'Adagio';
  if (bpm < 108) return 'Andante';
  if (bpm < 120) return 'Moderato';
  if (bpm < 156) return 'Allegro';
  if (bpm < 176) return 'Vivace';
  return 'Presto';
}

function formatClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function autoCorrelate(buf: Float32Array, sampleRate: number): number {
  let size = buf.length;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    const val = buf[i];
    rms += val * val;
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return -1;

  let r1 = 0;
  let r2 = size - 1;
  const thres = 0.2;
  for (let i = 0; i < size / 2; i++) {
    if (Math.abs(buf[i]) < thres) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < size / 2; i++) {
    if (Math.abs(buf[size - i]) < thres) {
      r2 = size - i;
      break;
    }
  }

  const trimmed = buf.slice(r1, r2);
  size = trimmed.length;
  const c = new Array<number>(size).fill(0);
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size - i; j++) {
      c[i] += trimmed[j] * trimmed[j + i];
    }
  }

  let d = 0;
  while (d < size - 1 && c[d] > c[d + 1]) d++;
  let maxval = -1;
  let maxpos = -1;
  for (let i = d; i < size; i++) {
    if (c[i] > maxval) {
      maxval = c[i];
      maxpos = i;
    }
  }
  let T0 = maxpos;
  if (T0 <= 0) return -1;

  if (T0 > 0 && T0 < size - 1) {
    const x1 = c[T0 - 1];
    const x2 = c[T0];
    const x3 = c[T0 + 1];
    const a = (x1 + x3 - 2 * x2) / 2;
    const b = (x3 - x1) / 2;
    if (a) T0 = T0 - b / (2 * a);
  }
  return sampleRate / T0;
}

export default function CadenceWorkspace({
  profile,
  batchLabel,
  activeBatchId,
  pieces: initialPieces,
  initialLogs,
  initialLegacyNotes,
  initialVideos,
  initialAnnouncements,
  rosterProfiles,
  initialAllowlist,
}: CadenceWorkspaceProps) {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<TabId>('studio');
  const [viewRole, setViewRole] = useState<UserRole>(profile.role);

  const effectiveRole: UserRole =
    profile.role === 'exco' ? viewRole : profile.role;

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback(
    (
      title: string,
      detail?: string,
      tone: ToastMessage['tone'] = 'maroon'
    ) => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { id, title, detail, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  function handleRolePreviewChange(nextRole: UserRole) {
    setViewRole(nextRole);
    if (nextRole !== 'exco' && activeTab === 'exco') {
      setActiveTab('studio');
    }
    pushToast(
      `Viewing as ${ROLE_LABELS[nextRole]}`,
      nextRole === 'exco'
        ? 'Full EXCO controls restored.'
        : 'Previewing workspace permissions for this role.'
    );
  }

  const [pieces, setPieces] = useState<Piece[]>(initialPieces);
  const [logs, setLogs] = useState<PracticeLog[]>(initialLogs);
  const [legacyNotes, setLegacyNotes] =
    useState<LegacyNoteItem[]>(initialLegacyNotes);
  const [videos, setVideos] = useState<VideoSubmissionItem[]>(initialVideos);
  const [announcements, setAnnouncements] =
    useState<AnnouncementItem[]>(initialAnnouncements);
  const [allowlist, setAllowlist] =
    useState<AllowedEmailEntry[]>(initialAllowlist);

  const [streakCount] = useState<number>(profile.streak_count || 1);
  const [streakFreezes, setStreakFreezes] = useState<number>(
    profile.streak_freezes ?? 2
  );
  const [freezeActive, setFreezeActive] = useState<boolean>(false);

  // ==================== PRACTICE TIMER & LOCKED REFLECTION MODAL ====================
  const [selectedPieceId, setSelectedPieceId] = useState<string>(
    initialPieces[0]?.id ?? ''
  );
  const [agendaInput, setAgendaInput] = useState<string>(
    initialPieces[0]?.weekly_focus_range
      ? `${initialPieces[0].weekly_focus_range} slow practice @ ${
          initialPieces[0].target_bpm ?? 84
        } BPM`
      : 'Long tones, scale intonation & repertoire focus bars'
  );
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [modalPieceId, setModalPieceId] = useState<string>(
    initialPieces[0]?.id ?? ''
  );
  const [modalAgenda, setModalAgenda] = useState<string>('');
  const [modalFeel, setModalFeel] = useState<SessionFeel>('Steady Progress');
  const [modalReflection, setModalReflection] = useState<string>('');
  const [modalNextFocus, setModalNextFocus] = useState<string>('');
  const [savingLog, setSavingLog] = useState<boolean>(false);

  const verifiedMinutes = Math.floor(elapsedSeconds / 60);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  function openSavePracticeModal() {
    if (elapsedSeconds < 60) {
      pushToast(
        'Minimum 1 minute required',
        'Run the practice timer for at least 1 minute before logging a session.',
        'ochre'
      );
      return;
    }
    setTimerRunning(false);
    setModalPieceId(selectedPieceId);
    setModalAgenda(agendaInput);
    setModalFeel('Steady Progress');
    setModalReflection('');
    setModalNextFocus('');
    setSaveModalOpen(true);
  }

  async function handleConfirmSaveSession(e: React.FormEvent) {
    e.preventDefault();
    const lockedDuration = Math.floor(elapsedSeconds / 60);
    if (lockedDuration < 1) {
      pushToast(
        'Invalid duration',
        'Practice timer must reach at least 1 minute.',
        'crimson'
      );
      return;
    }

    setSavingLog(true);
    const supabase = createClient();

    const { data, error } = await supabase
      .from('practice_logs')
      .insert({
        member_id: profile.id,
        piece_id: modalPieceId || null,
        duration_minutes: lockedDuration,
        agenda: modalAgenda.trim() || 'Focused practice session',
        feel: modalFeel,
        reflection: modalReflection.trim() || null,
        next_focus: modalNextFocus.trim() || null,
      })
      .select()
      .single();

    if (error) {
      pushToast('Could not save session', error.message, 'crimson');
      setSavingLog(false);
      return;
    }

    if (data) {
      setLogs((prev) => [data as PracticeLog, ...prev]);
      setElapsedSeconds(0);
      setSaveModalOpen(false);
      if (modalNextFocus.trim()) {
        setAgendaInput(modalNextFocus.trim());
      }
      pushToast(
        `Saved ${lockedDuration}-minute verified session`,
        'Your practice log and 7-day chart have been updated.',
        'sage'
      );
    }
    setSavingLog(false);
  }

  async function handleActivateRestFreeze() {
    if (freezeActive) {
      setFreezeActive(false);
      pushToast('Rest Freeze deactivated', 'Normal streak tracking resumed.');
      return;
    }
    if (streakFreezes <= 0) {
      pushToast(
        'No streak freezes remaining',
        'Complete a practice session to maintain your streak.',
        'ochre'
      );
      return;
    }
    const nextFreezes = streakFreezes - 1;
    setStreakFreezes(nextFreezes);
    setFreezeActive(true);
    const supabase = createClient();
    await supabase
      .from('profiles')
      .update({ streak_freezes: nextFreezes })
      .eq('id', profile.id);
    pushToast(
      'Rest Freeze activated',
      `${streakCount}-day streak protected (${nextFreezes} freezes left).`,
      'sage'
    );
  }

  // ==================== WEB AUDIO METRONOME WITH VOLUME ====================
  const [bpm, setBpm] = useState<number>(108);
  const [beatsPerBar, setBeatsPerBar] = useState<number>(4);
  const [metroVolume, setMetroVolume] = useState<number>(0.7);
  const [metroRunning, setMetroRunning] = useState<boolean>(false);
  const [currentBeat, setCurrentBeat] = useState<number>(-1);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const metroTimerRef = useRef<number | null>(null);
  const nextNoteTimeRef = useRef<number>(0);
  const beatIndexRef = useRef<number>(0);
  const tapTimesRef = useRef<number[]>([]);
  const metroVolumeRef = useRef<number>(0.7);

  useEffect(() => {
    metroVolumeRef.current = metroVolume;
  }, [metroVolume]);

  const ensureAudioContext = useCallback(() => {
    if (!audioCtxRef.current && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  useEffect(() => {
    if (!metroRunning) {
      if (metroTimerRef.current) window.clearInterval(metroTimerRef.current);
      setCurrentBeat(-1);
      return;
    }

    const ctx = ensureAudioContext();
    if (!ctx) return;

    beatIndexRef.current = 0;
    nextNoteTimeRef.current = ctx.currentTime + 0.04;

    const scheduler = () => {
      while (nextNoteTimeRef.current < ctx.currentTime + 0.1) {
        const beat = beatIndexRef.current % beatsPerBar;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const vol = metroVolumeRef.current;
        const peakGain =
          vol <= 0.01 ? 0.0001 : beat === 0 ? vol * 0.42 : vol * 0.24;

        osc.frequency.value = beat === 0 ? 1046.5 : 784.0;
        gain.gain.setValueAtTime(peakGain, nextNoteTimeRef.current);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          nextNoteTimeRef.current + 0.045
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(nextNoteTimeRef.current);
        osc.stop(nextNoteTimeRef.current + 0.05);

        const visualBeat = beat;
        const delayMs = Math.max(
          0,
          (nextNoteTimeRef.current - ctx.currentTime) * 1000
        );
        window.setTimeout(() => setCurrentBeat(visualBeat), delayMs);

        const secondsPerBeat = 60.0 / bpm;
        nextNoteTimeRef.current += secondsPerBeat;
        beatIndexRef.current += 1;
      }
    };

    scheduler();
    metroTimerRef.current = window.setInterval(scheduler, 25);

    return () => {
      if (metroTimerRef.current) window.clearInterval(metroTimerRef.current);
    };
  }, [metroRunning, bpm, beatsPerBar, ensureAudioContext]);

  function handleTapTempo() {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length >= 2) {
      const intervals = [];
      for (let i = 1; i < recent.length; i++) {
        intervals.push(recent[i] - recent[i - 1]);
      }
      const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const detected = Math.min(220, Math.max(40, Math.round(60000 / avgMs)));
      setBpm(detected);
    }
  }

  // ==================== CHROMATIC TUNER & PITCH DRONES (A4 = 442 HZ) ====================
  const [micActive, setMicActive] = useState<boolean>(false);
  const [tunerNote, setTunerNote] = useState<string>('--');
  const [tunerHz, setTunerHz] = useState<string>('0.0 Hz');
  const [tunerCents, setTunerCents] = useState<number>(0);
  const [tunerMsg, setTunerMsg] = useState<string>(
    'Enable microphone for live pitch detection or toggle a 442 Hz Concert Drone below.'
  );
  const micStreamRef = useRef<MediaStream | null>(null);
  const tunerRafRef = useRef<number | null>(null);

  const [activeDroneNote, setActiveDroneNote] = useState<string | null>(null);
  const [droneVolume, setDroneVolume] = useState<number>(0.35);
  const droneOscRef = useRef<OscillatorNode | null>(null);
  const droneGainRef = useRef<GainNode | null>(null);

  async function toggleMicrophone() {
    if (micActive) {
      if (tunerRafRef.current) cancelAnimationFrame(tunerRafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      setMicActive(false);
      setTunerNote('--');
      setTunerHz('0.0 Hz');
      setTunerCents(0);
      setTunerMsg('Microphone stopped.');
      return;
    }

    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const buffer = new Float32Array(analyser.fftSize);
      setMicActive(true);
      setTunerMsg('Listening · Play a sustained tone (A4 = 442 Hz)');

      const updatePitch = () => {
        analyser.getFloatTimeDomainData(buffer);
        const freq = autoCorrelate(buffer, ctx.sampleRate);
        if (freq > 55 && freq < 1400) {
          const noteNum =
            12 * (Math.log(freq / A4_REFERENCE_HZ) / Math.log(2)) + 69;
          const rounded = Math.round(noteNum);
          const cents = Math.max(
            -50,
            Math.min(50, Math.round((noteNum - rounded) * 100))
          );
          const name = NOTE_STRINGS[((rounded % 12) + 12) % 12];
          const octave = Math.floor(rounded / 12) - 1;
          setTunerNote(`${name}${octave}`);
          setTunerHz(`${freq.toFixed(1)} Hz`);
          setTunerCents(cents);
        }
        tunerRafRef.current = requestAnimationFrame(updatePitch);
      };
      updatePitch();
    } catch {
      pushToast(
        'Microphone access blocked',
        'Allow microphone permissions in your browser to use the tuner.',
        'ochre'
      );
    }
  }

  function toggleDrone(note: string, freq: number) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    if (droneOscRef.current) {
      try {
        droneOscRef.current.stop();
        droneOscRef.current.disconnect();
      } catch {
        // ignore
      }
      droneOscRef.current = null;
      droneGainRef.current = null;
    }

    if (activeDroneNote === note) {
      setActiveDroneNote(null);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.01, droneVolume * 0.25),
      ctx.currentTime + 0.08
    );
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();

    droneOscRef.current = osc;
    droneGainRef.current = gain;
    setActiveDroneNote(note);
  }

  useEffect(() => {
    if (droneGainRef.current && audioCtxRef.current) {
      droneGainRef.current.gain.setTargetAtTime(
        Math.max(0.001, droneVolume * 0.25),
        audioCtxRef.current.currentTime,
        0.04
      );
    }
  }, [droneVolume]);

  useEffect(() => {
    return () => {
      if (tunerRafRef.current) cancelAnimationFrame(tunerRafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      try {
        droneOscRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  // ==================== 7-DAY CHART & MY LOGS ====================
  const myLogs = useMemo(
    () => logs.filter((l) => l.member_id === profile.id),
    [logs, profile.id]
  );

  const sevenDayBars = useMemo(() => {
    const days: { label: string; dateStr: string; minutes: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      const minutes = myLogs
        .filter((l) => l.practiced_on === dateStr)
        .reduce((sum, l) => sum + l.duration_minutes, 0);
      days.push({ label, dateStr, minutes });
    }
    return days;
  }, [myLogs]);

  const weeklyTotalMins = useMemo(
    () => sevenDayBars.reduce((sum, d) => sum + d.minutes, 0),
    [sevenDayBars]
  );

  const maxDayMins = useMemo(
    () => Math.max(45, ...sevenDayBars.map((d) => d.minutes)),
    [sevenDayBars]
  );

  // ==================== TAB 2: SCORES & LEGACY ====================
  const [scorePreviewPiece, setScorePreviewPiece] = useState<Piece | null>(null);
  const [legacySectionFilter, setLegacySectionFilter] = useState<string>('ALL');
  const [newPieceTitle, setNewPieceTitle] = useState('');
  const [newPieceComposer, setNewPieceComposer] = useState('');
  const [newPieceFocus, setNewPieceFocus] = useState('');
  const [newPieceBpm, setNewPieceBpm] = useState('112');

  const [legacyPieceId, setLegacyPieceId] = useState(
    initialPieces[0]?.id ?? ''
  );
  const [legacyBarRange, setLegacyBarRange] = useState('');
  const [legacyInstrument, setLegacyInstrument] = useState(profile.instrument);
  const [legacyBody, setLegacyBody] = useState('');

  async function handleAddPiece(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createClient();
    const { data, error } = await supabase
      .from('pieces')
      .insert({
        title: newPieceTitle.trim(),
        composer: newPieceComposer.trim(),
        status: 'active',
        target_bpm: Number(newPieceBpm) || null,
        weekly_focus_range: newPieceFocus.trim() || null,
      })
      .select()
      .single();

    if (error) {
      pushToast('Failed to add piece', error.message, 'crimson');
      return;
    }
    if (data) {
      const created = data as Piece;
      setPieces((prev) => [created, ...prev]);
      if (!selectedPieceId) setSelectedPieceId(created.id);
      if (!legacyPieceId) setLegacyPieceId(created.id);
      setNewPieceTitle('');
      setNewPieceComposer('');
      setNewPieceFocus('');
      pushToast('Repertoire added', `${created.title} is now active.`, 'sage');
    }
  }

  async function handleAddLegacyNote(e: React.FormEvent) {
    e.preventDefault();
    if (!legacyPieceId || !activeBatchId) {
      pushToast(
        'Select an active piece first',
        'Ensure at least one piece and active batch exist.',
        'ochre'
      );
      return;
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('legacy_notes')
      .insert({
        piece_id: legacyPieceId,
        author_id: profile.id,
        batch_id: activeBatchId,
        section: profile.section,
        instrument: legacyInstrument.trim() || null,
        bar_range: legacyBarRange.trim(),
        note_body: legacyBody.trim(),
      })
      .select()
      .single();

    if (error) {
      pushToast('Could not post legacy note', error.message, 'crimson');
      return;
    }
    if (data) {
      setLegacyNotes((prev) => [data as LegacyNoteItem, ...prev]);
      setLegacyBarRange('');
      setLegacyBody('');
      pushToast(
        'Legacy note archived',
        'Saved for future batches in your section.',
        'sage'
      );
    }
  }

  // ==================== TAB 3: SECTION HUB & VIDEO SUBMISSIONS ====================
  const [videoModalItem, setVideoModalItem] =
    useState<VideoSubmissionItem | null>(null);
  const [evalFeedbackInput, setEvalFeedbackInput] = useState('');
  const [evalStatusInput, setEvalStatusInput] =
    useState<EvalStatus>('approved');

  const [subPieceId, setSubPieceId] = useState(initialPieces[0]?.id ?? '');
  const [subBarRange, setSubBarRange] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subQuestion, setSubQuestion] = useState('');

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  async function handleSubmitVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!subPieceId) {
      pushToast('Select a repertoire piece first', undefined, 'ochre');
      return;
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('video_submissions')
      .insert({
        member_id: profile.id,
        piece_id: subPieceId,
        section: profile.section,
        bar_range: subBarRange.trim(),
        member_question: subQuestion.trim() || null,
        video_url: subUrl.trim(),
      })
      .select()
      .single();

    if (error) {
      pushToast(
        'Submission rejected',
        'Use a valid https://youtube.com, youtu.be, or drive.google.com link.',
        'crimson'
      );
      return;
    }
    if (data) {
      setVideos((prev) => [data as VideoSubmissionItem, ...prev]);
      setSubBarRange('');
      setSubUrl('');
      setSubQuestion('');
      pushToast(
        'Passage clip submitted',
        `Sent to ${profile.section} Section Leader for review.`,
        'sage'
      );
    }
  }

  async function handleEvaluateVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!videoModalItem) return;
    const supabase = createClient();
    const { data, error } = await supabase
      .from('video_submissions')
      .update({
        status: evalStatusInput,
        evaluator_id: profile.id,
        eval_feedback: evalFeedbackInput.trim() || null,
        evaluated_at: new Date().toISOString(),
      })
      .eq('id', videoModalItem.id)
      .select()
      .single();

    if (error) {
      pushToast('Evaluation blocked', error.message, 'crimson');
      return;
    }
    if (data) {
      const updated = data as VideoSubmissionItem;
      setVideos((prev) =>
        prev.map((v) => (v.id === updated.id ? updated : v))
      );
      setVideoModalItem(null);
      pushToast('Evaluation saved', 'Member feedback updated.', 'sage');
    }
  }

  async function handlePostAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createClient();
    const { data, error } = await supabase
      .from('announcements')
      .insert({
        author_id: profile.id,
        target_section: effectiveRole === 'exco' ? null : profile.section,
        title: annTitle.trim(),
        body: annBody.trim(),
      })
      .select()
      .single();

    if (error) {
      pushToast('Could not post notice', error.message, 'crimson');
      return;
    }
    if (data) {
      setAnnouncements((prev) => [data as AnnouncementItem, ...prev]);
      setAnnTitle('');
      setAnnBody('');
      pushToast('Announcement posted', undefined, 'sage');
    }
  }

  // ==================== TAB 4: AI PRACTICE PLANNER ====================
  const [aiMinutes, setAiMinutes] = useState<number>(30);
  const [aiBars, setAiBars] = useState<string>('mm. 42-58');
  const [aiChallenge, setAiChallenge] = useState<string>(
    'Clean 16th-note articulation and pitch center across register shifts'
  );
  const [aiPlan, setAiPlan] = useState<
    { block: string; mins: number; detail: string }[]
  >([
    {
      block: '1. Tone & Pitch Centering (A4 = 442 Hz)',
      mins: 6,
      detail: `Sustained concert B♭ & F drones on ${profile.instrument}; match 442 Hz intonation before playing written passages.`,
    },
    {
      block: '2. Slow Articulation Isolation (65% Tempo)',
      mins: 10,
      detail: `Loop mm. 42-58 at 72 BPM with subdivisions on; keep fingers close and airstream steady.`,
    },
    {
      block: '3. Incremental Tempo Ladder',
      mins: 9,
      detail: `Step up +4 BPM every two clean repetitions (72 → 80 → 88 → 96 BPM). Reset if tension builds.`,
    },
    {
      block: '4. Musical Context Run-Through',
      mins: 5,
      detail: `Play 4 bars before through 4 bars after mm. 42-58 at performance dynamic contour.`,
    },
  ]);

  function handleGeneratePlan(e: React.FormEvent) {
    e.preventDefault();
    const selectedPiece = pieces.find((p) => p.id === selectedPieceId);
    const targetBpm = selectedPiece?.target_bpm ?? 112;
    const slowBpm = Math.round(targetBpm * 0.65);
    const midBpm = Math.round(targetBpm * 0.82);

    const w = Math.max(4, Math.round(aiMinutes * 0.2));
    const t = Math.max(6, Math.round(aiMinutes * 0.35));
    const l = Math.max(5, Math.round(aiMinutes * 0.3));
    const r = Math.max(3, aiMinutes - w - t - l);

    setAiPlan([
      {
        block: '1. Warm-Up & 442 Hz Drone Calibration',
        mins: w,
        detail: `Concert B♭ & E♭ drones on ${profile.instrument}; focus on even tone onset and dynamic taper.`,
      },
      {
        block: `2. Rhythmic & Finger Precision (${slowBpm} BPM)`,
        mins: t,
        detail: `Isolate ${aiBars} (${aiChallenge}). Group notes in 4-note bursts with crisp articulation.`,
      },
      {
        block: `3. Tempo Ladder (${slowBpm} → ${midBpm} → ${targetBpm} BPM)`,
        mins: l,
        detail: `Two consecutive error-free passes at each notch before advancing tempo.`,
      },
      {
        block: '4. Cold Run & Recording Check',
        mins: r,
        detail: `Perform ${aiBars} in phrase context${
          selectedPiece ? ` (${selectedPiece.title})` : ''
        } and record a 60s check.`,
      },
    ]);
    pushToast(
      'Practice routine generated',
      `${aiMinutes}-minute plan tailored for ${aiBars}.`,
      'maroon'
    );
  }

  // ==================== TAB 5: EXCO ALLOWLIST MANAGEMENT ====================
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('member');
  const [inviteSection, setInviteSection] = useState<BandSection>('Woodwinds');
  const [inviteInstrument, setInviteInstrument] = useState('');
  const [inviteExcoTitle, setInviteExcoTitle] = useState('');
  const [rosterBusy, setRosterBusy] = useState(false);

  async function handleInviteMember(e: React.FormEvent) {
    e.preventDefault();
    setRosterBusy(true);
    const supabase = createClient();
    const normalizedEmail = inviteEmail.trim().toLowerCase();

    const { data, error } = await supabase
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

    if (error) {
      pushToast('Roster update failed', error.message, 'crimson');
      setRosterBusy(false);
      return;
    }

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
      pushToast(
        'Invited to band roster',
        `${entry.email} assigned as ${ROLE_LABELS[entry.assigned_role]}.`,
        'sage'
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
    pushToast('Role updated', `${email} → ${ROLE_LABELS[newRole]}`, 'sage');
  }

  async function handleRemoveAllowlistMember(email: string) {
    if (email.toLowerCase() === profile.email.toLowerCase()) {
      pushToast(
        'Cannot remove your own EXCO account',
        'Ask another EXCO member if you need to transfer ownership.',
        'ochre'
      );
      return;
    }

    setRosterBusy(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('allowed_emails')
      .delete()
      .eq('email', email);

    if (error) {
      pushToast('Could not remove member', error.message, 'crimson');
      setRosterBusy(false);
      return;
    }

    setAllowlist((prev) => prev.filter((item) => item.email !== email));
    pushToast(
      'Removed from allowlist',
      `${email} can no longer sign in unless re-invited.`,
      'sage'
    );
    setRosterBusy(false);
  }

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  const pieceTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    pieces.forEach((p) => map.set(p.id, p.title));
    return map;
  }, [pieces]);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, Profile>();
    rosterProfiles.forEach((p) => map.set(p.id, p));
    map.set(profile.id, profile);
    return map;
  }, [rosterProfiles, profile]);

  const filteredLegacyNotes = useMemo(() => {
    if (legacySectionFilter === 'ALL') return legacyNotes;
    return legacyNotes.filter((n) => n.section === legacySectionFilter);
  }, [legacyNotes, legacySectionFilter]);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F7F7F5] text-[#1F2937]">
      {/* ==================== TOAST CONTAINER ==================== */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-lg flex items-start justify-between gap-3"
          >
            <div>
              <p className="text-xs font-semibold text-[#1F2937]">{t.title}</p>
              {t.detail && (
                <p className="text-[11px] text-[#6B7280] mt-0.5">{t.detail}</p>
              )}
            </div>
            <span
              className={`mt-1 h-2 w-2 rounded-full shrink-0 ${
                t.tone === 'sage'
                  ? 'bg-[#2E6F5E]'
                  : t.tone === 'ochre'
                  ? 'bg-[#B45309]'
                  : t.tone === 'crimson'
                  ? 'bg-[#991B1B]'
                  : 'bg-[#800000]'
              }`}
            />
          </div>
        ))}
      </div>

      {/* ==================== SAVE PRACTICE & REFLECTION MODAL ==================== */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_20px_40px_-15px_rgba(15,23,42,0.16)] w-full max-w-lg my-auto overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-[#F0EFEA]/60">
              <div>
                <h3 className="text-base font-semibold text-[#1F2937]">
                  Log &amp; Reflect on Practice
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Session duration is locked directly from your active timer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] hover:bg-gray-200/70 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmSaveSession} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5 flex flex-col justify-center">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#2E6F5E]">
                      Verified Time
                    </span>
                    <svg
                      className="w-3.5 h-3.5 text-[#2E6F5E]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <rect x="3" y="11" width="18" height="11" rx="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </div>
                  <div className="font-mono tabular-nums text-lg font-bold text-[#1F2937] mt-0.5">
                    {verifiedMinutes} {verifiedMinutes === 1 ? 'min' : 'mins'}
                  </div>
                  <p className="text-[10px] font-mono tabular-nums text-[#2E6F5E]">
                    Timer: {formatClock(elapsedSeconds)}
                  </p>
                </div>

                <div className="sm:col-span-2 flex flex-col justify-center">
                  <label className="block text-xs font-medium text-[#1F2937] mb-1">
                    Repertoire Piece
                  </label>
                  <select
                    value={modalPieceId}
                    onChange={(e) => setModalPieceId(e.target.value)}
                    className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-[#1F2937] focus:outline-none focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]"
                  >
                    <option value="">General Warmup / Technical Studies</option>
                    {pieces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.composer})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1F2937] mb-1">
                  Session Agenda &amp; Micro-Goals
                </label>
                <input
                  type="text"
                  required
                  value={modalAgenda}
                  onChange={(e) => setModalAgenda(e.target.value)}
                  className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-[#1F2937] focus:outline-none focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[#1F2937] mb-1.5">
                  Session Feel
                </span>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      'Steady Progress',
                      'Breakthrough',
                      'Needs Slow Practice',
                      'Fatigued',
                    ] as SessionFeel[]
                  ).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setModalFeel(tag)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        modalFeel === tag
                          ? 'bg-[#F9ECEC] text-[#800000] border-[#E2BDBD]'
                          : 'bg-white text-[#6B7280] border-gray-200 hover:bg-[#F0EFEA]'
                      }`}
                    >
                      {tag === 'Fatigued' ? 'Embouchure Fatigued' : tag}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1F2937] mb-1">
                  Practice Reflection: What went well, and what felt challenging?
                </label>
                <textarea
                  rows={3}
                  value={modalReflection}
                  onChange={(e) => setModalReflection(e.target.value)}
                  placeholder="e.g., Tone felt centered in the lower register, though 16th-note transitions tightened above 96 BPM."
                  className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-[#1F2937] placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1F2937] mb-1">
                  Next Session Focus: What should you work on next?
                </label>
                <textarea
                  rows={2}
                  value={modalNextFocus}
                  onChange={(e) => setModalNextFocus(e.target.value)}
                  placeholder="e.g., Bars 42-58 at 80 BPM with metronome on 8th notes."
                  className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-[#1F2937] placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]"
                />
              </div>

              <div className="pt-3 border-t border-gray-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium text-[#6B7280] hover:text-[#1F2937] bg-white border border-gray-300 hover:bg-[#F0EFEA] transition-colors cursor-pointer"
                >
                  Resume Timer
                </button>
                <button
                  type="submit"
                  disabled={savingLog}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#800000] hover:bg-[#550000] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {savingLog
                    ? 'Saving...'
                    : `Save ${verifiedMinutes}-Min Session`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== ANNOTATED SCORE PREVIEW MODAL ==================== */}
      {scorePreviewPiece && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_20px_40px_-15px_rgba(15,23,42,0.16)] w-full max-w-2xl my-auto overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-[#F0EFEA]/60">
              <div>
                <h3 className="text-base font-semibold text-[#1F2937]">
                  {scorePreviewPiece.title}: Annotated Excerpt
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {scorePreviewPiece.composer} · Conductor &amp; Section Leader
                  Markings
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScorePreviewPiece(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] hover:bg-gray-200/70 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-gray-200 bg-[#F7F7F5] p-4">
                <div className="flex items-center justify-between text-xs font-mono text-[#6B7280] mb-3">
                  <span>
                    Focus: {scorePreviewPiece.weekly_focus_range || 'Full Score'}
                  </span>
                  <span>
                    Target Tempo: ♩ = {scorePreviewPiece.target_bpm ?? 112} BPM
                  </span>
                </div>
                <svg viewBox="0 0 600 110" className="w-full h-24 text-[#1F2937]">
                  {[25, 37, 49, 61, 73].map((y) => (
                    <line
                      key={y}
                      x1="16"
                      y1={y}
                      x2="584"
                      y2={y}
                      stroke="#9CA3AF"
                      strokeWidth="1"
                    />
                  ))}
                  <line
                    x1="16"
                    y1="25"
                    x2="16"
                    y2="73"
                    stroke="#1F2937"
                    strokeWidth="2"
                  />
                  <line
                    x1="300"
                    y1="25"
                    x2="300"
                    y2="73"
                    stroke="#1F2937"
                    strokeWidth="1.5"
                  />
                  <line
                    x1="584"
                    y1="25"
                    x2="584"
                    y2="73"
                    stroke="#1F2937"
                    strokeWidth="2.5"
                  />
                  <rect
                    x="32"
                    y="6"
                    width="24"
                    height="16"
                    rx="3"
                    fill="#800000"
                  />
                  <text
                    x="44"
                    y="17"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="10"
                    fontWeight="bold"
                  >
                    C
                  </text>
                  <text x="90" y="96" fill="#2E6F5E" fontSize="11" fontWeight="600">
                    p sub. → cresc. poco a poco (stagger breath before m. 46)
                  </text>
                  <text x="330" y="18" fill="#800020" fontSize="11" fontWeight="600">
                    ! Watch 5th partial tuning on sustained D5 (A4 = 442 Hz)
                  </text>
                </svg>
              </div>
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#1F2937]">
                <p className="font-semibold text-[#B45309]">
                  Conductor &amp; Errata Notes
                </p>
                <p className="mt-1 text-[#6B7280]">
                  {scorePreviewPiece.errata ||
                    'Observe staccato dots strictly in woodwind accompaniment; brass enter mp below melody.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== VIDEO PASSAGE PREVIEW & EVAL MODAL ==================== */}
      {videoModalItem && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_20px_40px_-15px_rgba(15,23,42,0.16)] w-full max-w-xl my-auto overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-[#F0EFEA]/60">
              <div>
                <h3 className="text-base font-semibold text-[#1F2937]">
                  Practice Clip · {videoModalItem.bar_range}
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  {memberNameMap.get(videoModalItem.member_id)?.full_name ??
                    'Band Member'}{' '}
                  · {videoModalItem.section}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVideoModalItem(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] hover:bg-gray-200/70 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-gray-200 bg-[#F7F7F5] p-4 text-xs space-y-2">
                <p className="font-semibold text-[#1F2937]">Submission Link:</p>
                <a
                  href={videoModalItem.video_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#800000] underline break-all font-mono"
                >
                  {videoModalItem.video_url}
                </a>
                {videoModalItem.member_question && (
                  <p className="text-[#6B7280] pt-1">
                    <strong>Member Question:</strong>{' '}
                    {videoModalItem.member_question}
                  </p>
                )}
              </div>

              {videoModalItem.eval_feedback && (
                <div className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] p-3.5 text-xs">
                  <p className="font-semibold text-[#2E6F5E]">
                    Section Leader Evaluation ({videoModalItem.status})
                  </p>
                  <p className="mt-1 text-[#1F2937]">
                    {videoModalItem.eval_feedback}
                  </p>
                </div>
              )}

              {effectiveRole === 'section_leader' &&
                profile.section === videoModalItem.section && (
                  <form
                    onSubmit={handleEvaluateVideo}
                    className="space-y-3 pt-2 border-t border-gray-200"
                  >
                    <label className="block text-xs font-semibold text-[#1F2937]">
                      Section Leader Evaluation
                    </label>
                    <select
                      value={evalStatusInput}
                      onChange={(e) =>
                        setEvalStatusInput(e.target.value as EvalStatus)
                      }
                      className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-medium"
                    >
                      <option value="approved">
                        Approved: Ready for Rehearsal
                      </option>
                      <option value="needs_work">
                        Needs Work: Resubmit Passage
                      </option>
                    </select>
                    <textarea
                      rows={3}
                      required
                      value={evalFeedbackInput}
                      onChange={(e) => setEvalFeedbackInput(e.target.value)}
                      placeholder="Provide specific intonation, rhythm, and phrasing notes..."
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-xl bg-[#800000] hover:bg-[#550000] text-white py-2.5 text-xs font-semibold cursor-pointer"
                    >
                      Save Evaluation
                    </button>
                  </form>
                )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== DESKTOP SIDEBAR ==================== */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-gray-200 z-30">
        <div className="px-6 py-5 border-b border-gray-200">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#800000] text-white flex items-center justify-center font-semibold text-lg select-none">
              𝄞
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-[#800000] leading-tight">
                Cadence
              </h1>
              <p className="text-[11px] text-[#6B7280] font-medium">
                VJC Symphonic Band
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <button
            onClick={() => setActiveTab('studio')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'studio'
                ? 'bg-[#F9ECEC] text-[#800000] font-semibold'
                : 'text-[#6B7280] hover:bg-[#F0EFEA] hover:text-[#1F2937]'
            }`}
          >
            <svg
              className="w-4 h-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span>Practice Studio</span>
          </button>

          <button
            onClick={() => setActiveTab('scores')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'scores'
                ? 'bg-[#F9ECEC] text-[#800000] font-semibold'
                : 'text-[#6B7280] hover:bg-[#F0EFEA] hover:text-[#1F2937]'
            }`}
          >
            <svg
              className="w-4 h-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
            <span>Scores &amp; Legacy</span>
          </button>

          <button
            onClick={() => setActiveTab('hub')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'hub'
                ? 'bg-[#F9ECEC] text-[#800000] font-semibold'
                : 'text-[#6B7280] hover:bg-[#F0EFEA] hover:text-[#1F2937]'
            }`}
          >
            <svg
              className="w-4 h-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <span>Section Hub</span>
          </button>

          <button
            onClick={() => setActiveTab('ai')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'ai'
                ? 'bg-[#F9ECEC] text-[#800000] font-semibold'
                : 'text-[#6B7280] hover:bg-[#F0EFEA] hover:text-[#1F2937]'
            }`}
          >
            <svg
              className="w-4 h-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              <rect x="9" y="3" width="6" height="4" rx="1" />
              <path d="M9 12h6M9 16h4" />
            </svg>
            <span>AI Practice Planner</span>
          </button>

          {effectiveRole === 'exco' && (
            <button
              onClick={() => setActiveTab('exco')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'exco'
                  ? 'bg-[#F9ECEC] text-[#800000] font-semibold'
                  : 'text-[#6B7280] hover:bg-[#F0EFEA] hover:text-[#1F2937]'
              }`}
            >
              <svg
                className="w-4 h-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <span>EXCO Oversight</span>
              <span className="ml-auto text-[10px] px-2 py-0.5 rounded-md bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] font-semibold">
                Viewer
              </span>
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-gray-200 space-y-3 bg-[#F0EFEA]/50">
          <div className="rounded-xl bg-white p-3 border border-gray-200">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280] mb-1">
              <span>Active Academic Year</span>
              <span className="font-semibold text-[#800000]">{batchLabel}</span>
            </div>
            <div className="text-xs font-medium text-[#1F2937]">
              Symphonic Gala &amp; Archive
            </div>
            <div className="mt-2 h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
              <div className="h-full bg-[#800000] w-3/4 rounded-full" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#F9ECEC] border border-[#E2BDBD] flex items-center justify-center text-[#800000] font-semibold text-xs shrink-0">
                {getInitials(profile.full_name)}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#1F2937] truncate">
                  {profile.full_name}
                </div>
                <div className="text-xs text-[#6B7280] truncate">
                  {profile.instrument} · {ROLE_LABELS[effectiveRole]}
                </div>
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-gray-300 bg-white text-[#6B7280] hover:text-[#1F2937] hover:bg-[#F0EFEA] cursor-pointer shrink-0"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* ==================== MOBILE BOTTOM NAVIGATION ==================== */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 px-2 py-1.5 flex items-center justify-around">
        {(
          [
            { id: 'studio', label: 'Studio' },
            { id: 'scores', label: 'Scores' },
            { id: 'hub', label: 'Section' },
            { id: 'ai', label: 'AI Plan' },
            ...(effectiveRole === 'exco'
              ? [{ id: 'exco' as TabId, label: 'EXCO' }]
              : []),
          ] as { id: TabId; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === item.id
                ? 'bg-[#F9ECEC] text-[#800000]'
                : 'text-[#6B7280]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* ==================== MAIN SHELL ==================== */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-24 lg:pb-10">
        {/* PERSISTENT TOP HEADER */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-gray-200 px-4 sm:px-6 lg:px-8 py-3">
          <div className="max-w-6xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-center justify-between md:justify-start gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#800000] text-white flex items-center justify-center font-semibold text-base lg:hidden">
                  𝄞
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-bold text-[#1F2937] tracking-tight">
                      Cadence · VJC Symphonic Band
                    </h2>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#F9ECEC] text-[#800000] border border-[#E2BDBD]">
                      {batchLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B7280] hidden sm:block">
                    {TAB_SUBTITLES[activeTab]}
                  </p>
                </div>
              </div>

              <div className="flex sm:hidden items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#2E6F5E] text-xs font-mono font-semibold tabular-nums">
                <span>{streakCount}</span>
                <span>d</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between md:justify-end gap-2.5">
              {profile.role === 'exco' && (
                <div
                  className="flex items-center bg-[#F0EFEA] p-1 rounded-xl border border-gray-200 w-full sm:w-auto"
                  role="group"
                  aria-label="Preview role perspective"
                >
                  {(
                    [
                      { id: 'member', label: 'Member' },
                      { id: 'section_leader', label: 'Section Leader' },
                      { id: 'exco', label: 'EXCO' },
                    ] as { id: UserRole; label: string }[]
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      onClick={() => handleRolePreviewChange(pill.id)}
                      className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        viewRole === pill.id
                          ? 'bg-white text-[#800000] font-semibold shadow-xs'
                          : 'text-[#6B7280] hover:text-[#1F2937]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between sm:justify-end gap-2">
                <span className="text-xs font-medium text-[#6B7280] truncate">
                  {profile.full_name} · {profile.instrument}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F9ECEC] text-[#800000] border border-[#E2BDBD] shrink-0">
                  {profile.role === 'exco' && effectiveRole !== 'exco'
                    ? `Preview: ${ROLE_LABELS[effectiveRole]}`
                    : profile.exco_title
                    ? `${ROLE_LABELS[effectiveRole]} · ${profile.exco_title}`
                    : ROLE_LABELS[effectiveRole]}
                </span>
                <button
                  onClick={handleSignOut}
                  className="lg:hidden px-2.5 py-1 rounded-lg text-[11px] font-medium border border-gray-300 bg-white text-[#6B7280]"
                >
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* ==================== MAIN CONTENT ==================== */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* ================================================================= */}
          {/* TAB 1: PRACTICE STUDIO                                            */}
          {/* ================================================================= */}
          {activeTab === 'studio' && (
            <section className="tab-fade space-y-6">
              {/* Streak & Rest Day Banner */}
              <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-11 h-11 rounded-xl bg-[#ECFDF5] border border-[#BBF7D0] flex items-center justify-center text-[#2E6F5E] font-mono font-bold text-lg tabular-nums shrink-0">
                    {streakCount}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm sm:text-base font-semibold text-[#1F2937]">
                        <span className="font-mono tabular-nums">
                          {streakCount}
                        </span>
                        -Day Practice Streak
                      </span>
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#2E6F5E] border border-[#BBF7D0] font-medium">
                        {streakFreezes} Streak Freezes Left
                      </span>
                    </div>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      Focus on quality reps and protect your embouchure, or use
                      a Streak Freeze on rest or exam days.
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleActivateRestFreeze}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                    freezeActive
                      ? 'bg-[#ECFDF5] text-[#2E6F5E] border-[#BBF7D0]'
                      : 'bg-white hover:bg-[#F0EFEA] text-[#1F2937] border-gray-300'
                  }`}
                >
                  {freezeActive ? 'Rest Freeze Active' : 'Activate Rest Freeze'}
                </button>
              </div>

              {/* Primary Studio Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* LEFT COLUMN (7 cols) */}
                <div className="lg:col-span-7 space-y-6">
                  {/* Practice Timer Card */}
                  <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#1F2937]">
                          Practice Timer
                        </h3>
                        <p className="text-xs text-[#6B7280]">
                          Set a micro-goal before starting, then save &amp;
                          reflect after 1 minute
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                          timerRunning
                            ? 'bg-[#ECFDF5] text-[#2E6F5E] border-[#BBF7D0]'
                            : 'bg-[#F0EFEA] text-[#6B7280] border-gray-200'
                        }`}
                      >
                        {timerRunning
                          ? 'In Session'
                          : elapsedSeconds > 0
                          ? 'Paused'
                          : 'Ready'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                      <div>
                        <label className="block text-xs font-medium text-[#6B7280] mb-1">
                          Target Piece
                        </label>
                        <select
                          value={selectedPieceId}
                          onChange={(e) => setSelectedPieceId(e.target.value)}
                          className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-[#1F2937] focus:outline-none focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]"
                        >
                          {pieces.length === 0 && (
                            <option value="">
                              General Warmup / Technical Studies
                            </option>
                          )}
                          {pieces.map((piece) => (
                            <option key={piece.id} value={piece.id}>
                              {piece.title} ({piece.composer})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#6B7280] mb-1">
                          Agenda / Micro-Goal
                        </label>
                        <input
                          type="text"
                          value={agendaInput}
                          onChange={(e) => setAgendaInput(e.target.value)}
                          placeholder="What are you focusing on today?"
                          className="w-full bg-white border border-gray-300 rounded-xl px-3 py-2 text-sm text-[#1F2937] placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]"
                        />
                      </div>
                    </div>

                    <div className="bg-[#F0EFEA]/70 border border-gray-200 rounded-2xl py-7 px-4 text-center mb-5">
                      <div className="font-mono tabular-nums text-5xl sm:text-6xl font-bold tracking-tight text-[#1F2937]">
                        {formatClock(elapsedSeconds)}
                      </div>
                      <p className="text-xs text-[#6B7280] mt-2 truncate max-w-md mx-auto">
                        Agenda: {agendaInput || 'Focused individual practice'}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <button
                        onClick={() => setTimerRunning((r) => !r)}
                        className="px-4 py-2.5 rounded-xl font-semibold text-sm bg-[#800000] hover:bg-[#550000] text-white transition-colors cursor-pointer"
                      >
                        {timerRunning ? 'Pause' : 'Start'}
                      </button>
                      <button
                        onClick={() => {
                          setTimerRunning(false);
                          setElapsedSeconds(0);
                        }}
                        className="px-4 py-2.5 rounded-xl font-medium text-sm bg-white hover:bg-[#F0EFEA] text-[#1F2937] border border-gray-300 transition-colors cursor-pointer"
                      >
                        Reset
                      </button>
                      <button
                        onClick={openSavePracticeModal}
                        className={`px-4 py-2.5 rounded-xl font-semibold text-sm border transition-colors cursor-pointer ${
                          elapsedSeconds >= 60
                            ? 'bg-[#ECFDF5] hover:bg-emerald-100/80 text-[#2E6F5E] border-[#BBF7D0]'
                            : 'bg-gray-50 text-gray-400 border-gray-200'
                        }`}
                      >
                        Save Practice
                      </button>
                    </div>
                    <p className="text-[11px] text-[#6B7280] mt-3 text-center">
                      Tracked duration is locked automatically into your
                      reflection log (minimum 1 minute).
                    </p>
                  </div>

                  {/* 7-Day Activity Bar Chart */}
                  <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#1F2937]">
                          7-Day Practice Minutes
                        </h3>
                        <p className="text-xs text-[#6B7280]">
                          Consistent daily effort over marathon cramming
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="font-mono tabular-nums text-base font-bold text-[#800000]">
                          {weeklyTotalMins} min
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          This week
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-32 pt-3 pb-1">
                      {sevenDayBars.map((bar) => {
                        const heightPct = Math.max(
                          8,
                          Math.round((bar.minutes / maxDayMins) * 100)
                        );
                        return (
                          <div
                            key={bar.dateStr}
                            className="flex flex-col items-center justify-end h-full gap-1.5"
                          >
                            <span className="font-mono tabular-nums text-[10px] text-[#6B7280]">
                              {bar.minutes > 0 ? `${bar.minutes}m` : ''}
                            </span>
                            <div
                              style={{ height: `${heightPct}%` }}
                              className={`w-full max-w-8 rounded-t-lg transition-all ${
                                bar.minutes > 0
                                  ? 'bg-[#800000]'
                                  : 'bg-[#F0EFEA]'
                              }`}
                            />
                            <span className="text-[11px] font-medium text-[#6B7280]">
                              {bar.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Recent Practice Log & Reflections */}
                  <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#1F2937]">
                          Recent Practice Log &amp; Reflections
                        </h3>
                        <p className="text-xs text-[#6B7280]">
                          Carry your &ldquo;Next Up&rdquo; focus directly into
                          your next session
                        </p>
                      </div>
                      <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#F0EFEA] text-[#6B7280] border border-gray-200">
                        {myLogs.length} entries
                      </span>
                    </div>

                    {myLogs.length === 0 ? (
                      <p className="text-xs text-[#6B7280] py-4 text-center bg-[#F7F7F5] rounded-xl border border-gray-200">
                        No sessions logged yet. Start the timer above and click{' '}
                        <strong>Save Practice</strong> to log your first entry.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {myLogs.slice(0, 6).map((log) => (
                          <div
                            key={log.id}
                            className="rounded-xl border border-gray-200 bg-[#F7F7F5]/60 p-4 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="font-mono tabular-nums text-xs font-bold text-[#800000] bg-[#F9ECEC] border border-[#E2BDBD] px-2 py-0.5 rounded-md">
                                  {log.duration_minutes} min
                                </span>
                                <span className="text-xs font-semibold text-[#1F2937]">
                                  {(log.piece_id &&
                                    pieceTitleMap.get(log.piece_id)) ||
                                    'General Practice'}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] px-2 py-0.5 rounded-md bg-white border border-gray-200 text-[#6B7280]">
                                  {log.feel}
                                </span>
                                <span className="text-[11px] font-mono text-[#9CA3AF]">
                                  {log.practiced_on}
                                </span>
                              </div>
                            </div>
                            <p className="text-xs text-[#1F2937] font-medium">
                              {log.agenda}
                            </p>
                            {log.reflection && (
                              <p className="text-xs text-[#6B7280]">
                                {log.reflection}
                              </p>
                            )}
                            {log.next_focus && (
                              <div className="pt-1 flex items-center justify-between gap-2">
                                <span className="text-[11px] text-[#2E6F5E] font-medium">
                                  Next Up: {log.next_focus}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAgendaInput(log.next_focus!);
                                    pushToast(
                                      'Loaded Next Focus into Timer',
                                      log.next_focus!
                                    );
                                  }}
                                  className="text-[11px] font-semibold text-[#800000] hover:underline cursor-pointer shrink-0"
                                >
                                  Load into Timer →
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* RIGHT COLUMN (5 cols): Precision Metronome + Tuner & Pitch Drones */}
                <div className="lg:col-span-5 space-y-6">
                  {/* PRECISION METRONOME */}
                  <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#1F2937]">
                          Metronome
                        </h3>
                        <p className="text-xs text-[#6B7280]">
                          Web Audio API lookahead scheduler
                        </p>
                      </div>
                      <select
                        value={beatsPerBar}
                        onChange={(e) => setBeatsPerBar(Number(e.target.value))}
                        aria-label="Time Signature"
                        className="bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-semibold tabular-nums text-[#1F2937] focus:outline-none focus:border-[#800000]"
                      >
                        <option value={4}>4 / 4</option>
                        <option value={3}>3 / 4</option>
                        <option value={2}>2 / 4</option>
                        <option value={6}>6 / 8</option>
                      </select>
                    </div>

                    {/* Visual Beat Indicators */}
                    <div className="flex items-center justify-center gap-3 my-4 h-7">
                      {Array.from({ length: beatsPerBar }).map((_, idx) => {
                        const isActive = currentBeat === idx;
                        return (
                          <span
                            key={idx}
                            className={`beat-dot w-3.5 h-3.5 rounded-full ${
                              isActive
                                ? idx === 0
                                  ? 'beat-dot-active bg-[#800000]'
                                  : 'beat-dot-active bg-[#2E6F5E]'
                                : 'bg-gray-200'
                            }`}
                          />
                        );
                      })}
                    </div>

                    {/* BPM Display & Stepper */}
                    <div className="flex items-center justify-between gap-3 mb-4">
                      <button
                        type="button"
                        onClick={() => setBpm((b) => Math.max(40, b - 1))}
                        aria-label="Decrease BPM"
                        className="w-10 h-10 rounded-xl bg-white hover:bg-[#F0EFEA] border border-gray-300 text-lg font-medium text-[#1F2937] cursor-pointer"
                      >
                        -
                      </button>
                      <div className="text-center">
                        <div className="font-mono tabular-nums text-4xl font-bold text-[#1F2937] leading-none">
                          {bpm}
                        </div>
                        <div className="text-[11px] uppercase tracking-wider text-[#6B7280] font-medium mt-1">
                          {getTempoMarking(bpm)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBpm((b) => Math.min(220, b + 1))}
                        aria-label="Increase BPM"
                        className="w-10 h-10 rounded-xl bg-white hover:bg-[#F0EFEA] border border-gray-300 text-lg font-medium text-[#1F2937] cursor-pointer"
                      >
                        +
                      </button>
                    </div>

                    <input
                      type="range"
                      min={40}
                      max={220}
                      value={bpm}
                      onChange={(e) => setBpm(Number(e.target.value))}
                      aria-label="Tempo BPM"
                      className="w-full mb-4"
                    />

                    {/* Metronome Volume Control */}
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs font-medium text-[#6B7280]">
                        Click Volume
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                          {Math.round(metroVolume * 100)}%
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={metroVolume}
                          onChange={(e) =>
                            setMetroVolume(Number(e.target.value))
                          }
                          aria-label="Metronome Volume"
                          className="w-24"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setMetroRunning((r) => !r)}
                        className={`py-2.5 rounded-xl font-semibold text-sm transition-colors cursor-pointer ${
                          metroRunning
                            ? 'bg-[#1F2937] text-white'
                            : 'bg-[#800000] hover:bg-[#550000] text-white'
                        }`}
                      >
                        {metroRunning ? 'Stop Click' : 'Start Click'}
                      </button>
                      <button
                        type="button"
                        onClick={handleTapTempo}
                        className="py-2.5 rounded-xl font-medium text-sm bg-white hover:bg-[#F0EFEA] text-[#1F2937] border border-gray-300 transition-colors cursor-pointer"
                      >
                        Tap Tempo
                      </button>
                    </div>
                  </div>

                  {/* CHROMATIC TUNER & CONCERT PITCH DRONES (442 HZ) */}
                  <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#1F2937]">
                          Tuner &amp; Pitch Drones
                        </h3>
                        <p className="text-xs text-[#6B7280]">
                          A4 = 442 Hz Concert Reference
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={toggleMicrophone}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          micActive
                            ? 'bg-[#ECFDF5] text-[#2E6F5E] border-[#BBF7D0]'
                            : 'bg-[#F9ECEC] hover:bg-[#F3DADA] text-[#800000] border-[#E2BDBD]'
                        }`}
                      >
                        {micActive ? 'Stop Mic' : 'Enable Mic'}
                      </button>
                    </div>

                    <div className="bg-[#F0EFEA]/70 border border-gray-200 rounded-2xl p-4 mb-4 text-center">
                      <div className="flex items-baseline justify-center gap-2">
                        <span className="font-mono tabular-nums text-4xl font-bold text-[#1F2937]">
                          {tunerNote}
                        </span>
                        <span className="font-mono tabular-nums text-xs text-[#6B7280]">
                          {tunerHz}
                        </span>
                      </div>

                      <div className="mt-4 relative h-3 bg-gray-200 rounded-full overflow-hidden">
                        <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-5 bg-[#ECFDF5] border-x border-[#BBF7D0]" />
                        <div
                          className="absolute top-0 bottom-0 w-1.5 bg-[#800000] rounded-full transition-all duration-75"
                          style={{
                            left: `calc(${50 + tunerCents}% - 3px)`,
                          }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono tabular-nums text-[#6B7280] mt-1.5">
                        <span>-50¢ Flat</span>
                        <span className="font-semibold text-[#1F2937]">
                          {tunerCents > 0 ? `+${tunerCents}¢` : `${tunerCents}¢`}
                        </span>
                        <span>+50¢ Sharp</span>
                      </div>
                      <p className="text-[11px] text-[#6B7280] mt-2">
                        {tunerMsg}
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[#6B7280]">
                          Concert Pitch Drones (442 Hz)
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-[#6B7280]">
                            Volume
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={droneVolume}
                            onChange={(e) =>
                              setDroneVolume(Number(e.target.value))
                            }
                            aria-label="Drone Volume"
                            className="w-20"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        {CONCERT_DRONES.map((drone) => {
                          const isPlaying = activeDroneNote === drone.note;
                          return (
                            <button
                              key={drone.note}
                              type="button"
                              onClick={() =>
                                toggleDrone(drone.note, drone.freq)
                              }
                              className={`py-2.5 rounded-xl font-mono text-xs font-semibold border transition-colors cursor-pointer ${
                                isPlaying
                                  ? 'bg-[#800000] text-white border-[#800000]'
                                  : 'bg-white hover:bg-[#F0EFEA] text-[#1F2937] border-gray-300'
                              }`}
                            >
                              {drone.note}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ================================================================= */}
          {/* TAB 2: SCORES & LEGACY                                            */}
          {/* ================================================================= */}
          {activeTab === 'scores' && (
            <section className="tab-fade space-y-6">
              <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#1F2937]">
                      Active Repertoire &amp; Annotated Scores
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      Weekly focus bars, target tempi, and conductor errata
                    </p>
                  </div>
                  <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[#F0EFEA] text-[#6B7280] border border-gray-200">
                    {pieces.length} Pieces
                  </span>
                </div>

                {pieces.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-6 text-center bg-[#F7F7F5] rounded-xl border border-gray-200">
                    No active repertoire pieces added yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {pieces.map((piece) => (
                      <div
                        key={piece.id}
                        className="rounded-xl border border-gray-200 bg-[#F7F7F5]/60 p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-[#1F2937]">
                              {piece.title}
                            </h4>
                            {piece.target_bpm && (
                              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-[#F9ECEC] text-[#800000] border border-[#E2BDBD]">
                                ♩ = {piece.target_bpm}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#6B7280] mt-0.5">
                            {piece.composer}
                            {piece.grade ? ` · Grade ${piece.grade}` : ''}
                          </p>
                          {piece.weekly_focus_range && (
                            <p className="text-xs text-[#2E6F5E] font-medium mt-2">
                              Weekly Focus: {piece.weekly_focus_range}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 pt-2 border-t border-gray-200">
                          <button
                            type="button"
                            onClick={() => setScorePreviewPiece(piece)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#800000] hover:bg-[#550000] text-white cursor-pointer"
                          >
                            View Annotated Excerpt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPieceId(piece.id);
                              setActiveTab('studio');
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F0EFEA] border border-gray-300 text-[#1F2937] cursor-pointer"
                          >
                            Practice Piece
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {effectiveRole === 'exco' && (
                  <form
                    onSubmit={handleAddPiece}
                    className="mt-6 pt-5 border-t border-gray-200 grid grid-cols-1 sm:grid-cols-5 gap-3"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Piece Title"
                      value={newPieceTitle}
                      onChange={(e) => setNewPieceTitle(e.target.value)}
                      className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Composer"
                      value={newPieceComposer}
                      onChange={(e) => setNewPieceComposer(e.target.value)}
                      className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Weekly Focus (e.g. mm. 42-58)"
                      value={newPieceFocus}
                      onChange={(e) => setNewPieceFocus(e.target.value)}
                      className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      placeholder="Target BPM"
                      value={newPieceBpm}
                      onChange={(e) => setNewPieceBpm(e.target.value)}
                      className="rounded-xl border border-gray-300 px-3 py-2 text-xs font-mono"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-[#800000] hover:bg-[#550000] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      + Add Repertoire
                    </button>
                  </form>
                )}
              </div>

              {/* Legacy Notes Archive */}
              <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#1F2937]">
                      Section Legacy Notes Archive
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      Fingerings, breath marks, and rehearsal tips passed across
                      batches
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {['ALL', 'Woodwinds', 'Brass', 'Percussion'].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setLegacySectionFilter(sec)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                          legacySectionFilter === sec
                            ? 'bg-[#F9ECEC] text-[#800000] border-[#E2BDBD] font-semibold'
                            : 'bg-white text-[#6B7280] border-gray-200'
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredLegacyNotes.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-6 text-center bg-[#F7F7F5] rounded-xl border border-gray-200">
                    No legacy notes recorded for this section yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredLegacyNotes.map((note) => (
                      <div
                        key={note.id}
                        className="rounded-xl border border-gray-200 bg-[#F7F7F5]/60 p-4"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#800000] bg-[#F9ECEC] px-2 py-0.5 rounded-md">
                              {note.bar_range}
                            </span>
                            <span className="text-xs font-semibold text-[#1F2937]">
                              {pieceTitleMap.get(note.piece_id) ?? 'Repertoire'}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#6B7280]">
                            {note.section}
                            {note.instrument ? ` · ${note.instrument}` : ''}
                          </span>
                        </div>
                        <p className="text-xs text-[#1F2937] mt-2">
                          {note.note_body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {(effectiveRole === 'section_leader' ||
                  effectiveRole === 'exco') && (
                  <form
                    onSubmit={handleAddLegacyNote}
                    className="pt-4 border-t border-gray-200 grid grid-cols-1 sm:grid-cols-4 gap-3"
                  >
                    <select
                      value={legacyPieceId}
                      onChange={(e) => setLegacyPieceId(e.target.value)}
                      className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs"
                    >
                      {pieces.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      placeholder="Bar Range (e.g. mm. 42-58)"
                      value={legacyBarRange}
                      onChange={(e) => setLegacyBarRange(e.target.value)}
                      className="rounded-xl border border-gray-300 px-3 py-2 text-xs font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Instrument"
                      value={legacyInstrument}
                      onChange={(e) => setLegacyInstrument(e.target.value)}
                      className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Fingering / breath note..."
                        value={legacyBody}
                        onChange={(e) => setLegacyBody(e.target.value)}
                        className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        className="shrink-0 rounded-xl bg-[#800000] hover:bg-[#550000] text-white px-3.5 py-2 text-xs font-semibold cursor-pointer"
                      >
                        Post
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </section>
          )}

          {/* ================================================================= */}
          {/* TAB 3: SECTION HUB                                                */}
          {/* ================================================================= */}
          {activeTab === 'hub' && (
            <section className="tab-fade grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Announcements (5 cols) */}
              <div className="lg:col-span-5 bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6 space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-[#1F2937]">
                    Band &amp; Section Notices
                  </h3>
                  <p className="text-xs text-[#6B7280]">
                    Rehearsal call times and sectional targets
                  </p>
                </div>

                {announcements.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-6 text-center bg-[#F7F7F5] rounded-xl border border-gray-200">
                    No announcements posted yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {announcements.map((ann) => (
                      <div
                        key={ann.id}
                        className="rounded-xl border border-gray-200 bg-[#F7F7F5]/60 p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-[#1F2937]">
                            {ann.title}
                          </h4>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F9ECEC] text-[#800000]">
                            {ann.target_section || 'Band-Wide'}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B7280] mt-1.5">
                          {ann.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {(effectiveRole === 'exco' ||
                  effectiveRole === 'section_leader') && (
                  <form
                    onSubmit={handlePostAnnouncement}
                    className="pt-4 border-t border-gray-200 space-y-2.5"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Announcement title"
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <textarea
                      rows={2}
                      required
                      placeholder="Notice details..."
                      value={annBody}
                      onChange={(e) => setAnnBody(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="w-full rounded-xl bg-[#800000] hover:bg-[#550000] text-white py-2 text-xs font-semibold cursor-pointer"
                    >
                      Post{' '}
                      {effectiveRole === 'exco'
                        ? 'Band-Wide Notice'
                        : `${profile.section} Notice`}
                    </button>
                  </form>
                )}
              </div>

              {/* 60-90s Practice Video Submissions (7 cols) */}
              <div className="lg:col-span-7 bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6 space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-[#1F2937]">
                    60-90s Passage Check-Ins
                  </h3>
                  <p className="text-xs text-[#6B7280]">
                    Submit a YouTube or Google Drive clip for Section Leader
                    feedback
                  </p>
                </div>

                <form
                  onSubmit={handleSubmitVideo}
                  className="rounded-xl border border-gray-200 bg-[#F7F7F5] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  <select
                    value={subPieceId}
                    onChange={(e) => setSubPieceId(e.target.value)}
                    className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs"
                  >
                    {pieces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Bar Range (e.g. mm. 42-58)"
                    value={subBarRange}
                    onChange={(e) => setSubBarRange(e.target.value)}
                    className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-mono"
                  />
                  <input
                    type="url"
                    required
                    placeholder="https://youtube.com/... or https://drive.google.com/..."
                    value={subUrl}
                    onChange={(e) => setSubUrl(e.target.value)}
                    className="sm:col-span-2 rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Specific question for your Section Leader (optional)"
                    value={subQuestion}
                    onChange={(e) => setSubQuestion(e.target.value)}
                    className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#800000] hover:bg-[#550000] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Submit Passage Clip
                  </button>
                </form>

                {videos.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-6 text-center bg-[#F7F7F5] rounded-xl border border-gray-200">
                    No passage clips submitted yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {videos.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-xl border border-gray-200 p-4 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[#1F2937]">
                              {memberNameMap.get(v.member_id)?.full_name ??
                                'Member'}
                            </span>
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#F0EFEA] text-[#1F2937]">
                              {v.bar_range}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                v.status === 'approved'
                                  ? 'bg-[#ECFDF5] text-[#2E6F5E] border-[#BBF7D0]'
                                  : v.status === 'needs_work'
                                  ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                                  : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                              }`}
                            >
                              {v.status === 'approved'
                                ? 'Approved'
                                : v.status === 'needs_work'
                                ? 'Needs Work'
                                : 'Pending Review'}
                            </span>
                          </div>
                          <p className="text-xs text-[#6B7280] mt-1">
                            {pieceTitleMap.get(v.piece_id) ?? 'Repertoire'} ·{' '}
                            {v.section}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setVideoModalItem(v);
                            setEvalFeedbackInput(v.eval_feedback ?? '');
                            setEvalStatusInput(
                              v.status === 'pending' ? 'approved' : v.status
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F9ECEC] text-[#800000] border border-[#E2BDBD] cursor-pointer shrink-0"
                        >
                          Open Clip
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ================================================================= */}
          {/* TAB 4: AI PRACTICE PLANNER                                        */}
          {/* ================================================================= */}
          {activeTab === 'ai' && (
            <section className="tab-fade grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6">
                <h3 className="text-base font-semibold text-[#1F2937]">
                  Build Structured Routine
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Break your session into disciplined tempo blocks
                </p>

                <form onSubmit={handleGeneratePlan} className="mt-4 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#1F2937] mb-1">
                      Target Piece
                    </label>
                    <select
                      value={selectedPieceId}
                      onChange={(e) => setSelectedPieceId(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="">General Technical Routine</option>
                      {pieces.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1F2937] mb-1">
                      Available Session Time
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {[20, 30, 45, 60].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setAiMinutes(mins)}
                          className={`py-2 rounded-xl font-mono text-xs font-semibold border cursor-pointer ${
                            aiMinutes === mins
                              ? 'bg-[#800000] text-white border-[#800000]'
                              : 'bg-white text-[#1F2937] border-gray-300'
                          }`}
                        >
                          {mins}m
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1F2937] mb-1">
                      Focus Bar Range
                    </label>
                    <input
                      type="text"
                      value={aiBars}
                      onChange={(e) => setAiBars(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1F2937] mb-1">
                      Technical Challenge
                    </label>
                    <textarea
                      rows={3}
                      value={aiChallenge}
                      onChange={(e) => setAiChallenge(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#800000] hover:bg-[#550000] text-white py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    Generate Practice Plan
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7 bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-[#1F2937]">
                      Recommended {aiMinutes}-Minute Routine
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      Tailored for {profile.instrument} ({profile.section})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAgendaInput(
                        `${aiBars}: ${aiChallenge} (${aiMinutes}m ladder)`
                      );
                      setActiveTab('studio');
                      pushToast(
                        'Plan loaded into Practice Studio',
                        'Press Start on the Practice Timer when ready.'
                      );
                    }}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#ECFDF5] text-[#2E6F5E] border border-[#BBF7D0] cursor-pointer"
                  >
                    Send to Practice Timer →
                  </button>
                </div>

                <div className="space-y-3">
                  {aiPlan.map((step) => (
                    <div
                      key={step.block}
                      className="rounded-xl border border-gray-200 bg-[#F7F7F5]/70 p-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#1F2937]">
                          {step.block}
                        </span>
                        <span className="font-mono text-xs font-semibold text-[#800000] bg-[#F9ECEC] px-2.5 py-0.5 rounded-md">
                          {step.mins} min
                        </span>
                      </div>
                      <p className="text-xs text-[#6B7280] mt-1.5">
                        {step.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* ================================================================= */}
          {/* TAB 5: EXCO OVERSIGHT & INVITE-ONLY ALLOWLIST                     */}
          {/* ================================================================= */}
          {activeTab === 'exco' && effectiveRole === 'exco' && (
            <section className="tab-fade space-y-6">
              {/* Section Readiness Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {(['Woodwinds', 'Brass', 'Percussion'] as BandSection[]).map(
                  (sec) => {
                    const secMembers = rosterProfiles.filter(
                      (p) => p.section === sec
                    );
                    const secMins = logs
                      .filter((l) =>
                        secMembers.some((m) => m.id === l.member_id)
                      )
                      .reduce((sum, l) => sum + l.duration_minutes, 0);
                    return (
                      <div
                        key={sec}
                        className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#6B7280]">
                            {sec}
                          </span>
                          <span className="text-[11px] font-mono text-[#800000] bg-[#F9ECEC] px-2 py-0.5 rounded">
                            {secMembers.length} active
                          </span>
                        </div>
                        <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-[#1F2937]">
                          {secMins} min
                        </div>
                        <p className="text-[11px] text-[#6B7280] mt-1">
                          Logged section practice
                        </p>
                      </div>
                    );
                  }
                )}
              </div>

              {/* Invite-Only Allowlist & Role Assignment */}
              <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#1F2937]">
                      Invite-Only Band Allowlist &amp; Role Assignment
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      Pre-register Google accounts and assign Member, Section
                      Leader, or EXCO permissions
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-[#F9ECEC] text-[#800000] border border-[#E2BDBD]">
                    {allowlist.length} Invited
                  </span>
                </div>

                <form
                  onSubmit={handleInviteMember}
                  className="grid grid-cols-1 sm:grid-cols-5 gap-3 mb-5"
                >
                  <input
                    type="email"
                    required
                    placeholder="Member Google Email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                  />
                  <select
                    value={inviteSection}
                    onChange={(e) =>
                      setInviteSection(e.target.value as BandSection)
                    }
                    className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="Woodwinds">Woodwinds</option>
                    <option value="Brass">Brass</option>
                    <option value="Percussion">Percussion</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Instrument (e.g. Flute)"
                    value={inviteInstrument}
                    onChange={(e) => setInviteInstrument(e.target.value)}
                    className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="EXCO Title (optional)"
                    value={inviteExcoTitle}
                    onChange={(e) => setInviteExcoTitle(e.target.value)}
                    className="rounded-xl border border-gray-300 px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <select
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(e.target.value as UserRole)
                      }
                      className="w-full rounded-xl border border-gray-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="member">Member</option>
                      <option value="section_leader">Section Leader</option>
                      <option value="exco">EXCO</option>
                      <option value="alumni">Alumni</option>
                    </select>
                    <button
                      type="submit"
                      disabled={rosterBusy}
                      className="shrink-0 rounded-xl bg-[#800000] hover:bg-[#550000] text-white px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 text-[#6B7280] uppercase">
                        <th className="py-2.5 pr-4">Email</th>
                        <th className="py-2.5 pr-4">Section</th>
                        <th className="py-2.5 pr-4">Instrument</th>
                        <th className="py-2.5 pr-4">EXCO Title</th>
                        <th className="py-2.5 pr-4">Assigned Role</th>
                        <th className="py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {allowlist.map((entry) => {
                        const isSelf =
                          entry.email.toLowerCase() ===
                          profile.email.toLowerCase();
                        return (
                          <tr key={entry.email}>
                            <td className="py-2.5 pr-4 font-mono font-medium text-[#1F2937]">
                              {entry.email}
                            </td>
                            <td className="py-2.5 pr-4 text-[#6B7280]">
                              {entry.assigned_section}
                            </td>
                            <td className="py-2.5 pr-4 text-[#6B7280]">
                              {entry.assigned_instrument}
                            </td>
                            <td className="py-2.5 pr-4 text-[#6B7280]">
                              {entry.assigned_exco_title || '-'}
                            </td>
                            <td className="py-2.5 pr-4">
                              <select
                                value={entry.assigned_role}
                                onChange={(e) =>
                                  handleChangeRole(
                                    entry.email,
                                    e.target.value as UserRole
                                  )
                                }
                                className="rounded-lg border border-gray-300 bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold text-[#800000]"
                              >
                                <option value="member">Member</option>
                                <option value="section_leader">
                                  Section Leader
                                </option>
                                <option value="exco">EXCO</option>
                                <option value="alumni">Alumni</option>
                              </select>
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                disabled={isSelf || rosterBusy}
                                onClick={() =>
                                  handleRemoveAllowlistMember(entry.email)
                                }
                                title={
                                  isSelf
                                    ? 'You cannot remove your own EXCO account'
                                    : `Remove ${entry.email} from allowlist`
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                  isSelf
                                    ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] hover:bg-red-100 cursor-pointer'
                                }`}
                              >
                                {isSelf ? 'Current EXCO' : 'Remove'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}