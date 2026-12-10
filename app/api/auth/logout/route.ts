import { NextResponse } from 'next/server';
import { clearSessionCookie } from '../../../../lib/auth';

export const runtime = 'nodejs';

export async function POST() {
  const res = NextResponse.json(
    { ok: true },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
  clearSessionCookie(res);
  return res;
}