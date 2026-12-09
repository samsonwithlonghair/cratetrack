import { NextRequest, NextResponse } from 'next/server';
import { setSessionCookie, verifyCredentials } from '../../../../lib/auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const record = body as Record<string, unknown>;
  const username = record.username;
  const password = record.password;

  if (
    typeof username !== 'string' ||
    typeof password !== 'string' ||
    username.trim().length === 0 ||
    password.length === 0
  ) {
    return NextResponse.json(
      { error: 'Username and password are required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const user = verifyCredentials(username, password);
    if (!user) {
      return NextResponse.json(
        { error: 'Invalid username or password.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const res = NextResponse.json(
      { user },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
    setSessionCookie(res, user);
    return res;
  } catch {
    return NextResponse.json(
      { error: 'Server authentication is not properly configured.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}