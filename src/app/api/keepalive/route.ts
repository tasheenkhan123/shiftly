import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

/**
 * GET /api/keepalive
 *
 * Supabase pauses free projects after about a week with no database activity; while paused, sign-in,
 * saved items and history all stop working. A Vercel cron job (vercel.json) calls this once a day so
 * the project always has recent activity.
 *
 * It runs one real database call: consume_search_quota with a fixed keep-alive key, which updates a
 * single row and never touches user data. If CRON_SECRET is set in Vercel, only Vercel's cron
 * (which sends "Authorization: Bearer <CRON_SECRET>") may call it.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return NextResponse.json({ ok: false, error: 'Supabase is not configured' }, { status: 500 });

  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const started = Date.now();
  try {
    // Must pass the function's own input checks (supabase/schema.sql): key >= 16 chars, limit 1..1000
    const { error } = await sb.rpc('consume_search_quota', {
      p_key: 'siftly-keepalive-daily',
      p_limit: 1000,
      p_window_seconds: 86_400,
    });
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
    return NextResponse.json({ ok: true, ms: Date.now() - started });
  } catch (err: any) {
    // Usually "fetch failed": the project is paused (its address stops resolving) and must be restored in the dashboard
    return NextResponse.json({ ok: false, error: err?.message || 'Supabase unreachable' }, { status: 502 });
  }
}
