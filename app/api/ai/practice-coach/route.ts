import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const requestSchema = z.object({
  pieceTitle: z.string().trim().min(1).max(120),
  instrument: z.string().trim().min(1).max(60),
  question: z.string().trim().min(3).max(500),
});

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { data: allowed, error: quotaError } = await supabase.rpc(
    'consume_ai_quota',
    { daily_limit: 10 }
  );

  if (quotaError || !allowed) {
    return NextResponse.json(
      { error: 'Daily practice coach limit reached (10/day).' },
      { status: 429 }
    );
  }

  const { pieceTitle, instrument, question } = parsed.data;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: `You are a symphonic band section coach. Give practical, concrete practice drills (breathing, articulation, slow subdivision, intonation) in under 180 words.\n\nPiece: ${pieceTitle}\nInstrument: ${instrument}\nPlayer focus: ${question}`,
    });

    return NextResponse.json({ advice: response.text ?? '' });
  } catch {
    return NextResponse.json(
      { error: 'Practice coach temporarily unavailable.' },
      { status: 502 }
    );
  }
}