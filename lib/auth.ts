import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import type { AuthUser, UserRole } from './types';

export const SESSION_COOKIE_NAME = 'ct_session';
export const SESSION_TTL_SECONDS = 86400;

type SessionTokenPayload = AuthUser & {
  iat: number;
  exp: number;
};

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

function getSessionSecretOrThrow(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error('Missing SESSION_SECRET environment variable.');
  }
  return secret;
}

function signSessionPayload(payload: SessionTokenPayload): string {
  const secret = getSessionSecretOrThrow();
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const signature = createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');

  return `${encodedPayload}.${signature}`;
}

function verifySessionToken(token: string): AuthUser | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }

  const [encodedPayload, signaturePart] = parts;
  const expectedSig = createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest();

  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(signaturePart, 'base64url');
  } catch {
    return null;
  }

  if (
    actualSig.length !== expectedSig.length ||
    !timingSafeEqual(actualSig, expectedSig)
  ) {
    return null;
  }

  try {
    const rawJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(rawJson);

    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const record = parsed as Record<string, unknown>;
    const username = record.username;
    const role = record.role;
    const displayName = record.displayName;
    const exp = record.exp;

    if (
      typeof username !== 'string' ||
      username.length === 0 ||
      (role !== 'operator' && role !== 'supervisor') ||
      typeof displayName !== 'string' ||
      typeof exp !== 'number' ||
      !Number.isFinite(exp)
    ) {
      return null;
    }

    if (Math.floor(Date.now() / 1000) >= exp) {
      return null;
    }

    return {
      username,
      role,
      displayName,
    };
  } catch {
    return null;
  }
}

export function verifyCredentials(
  username: string,
  password: string
): AuthUser | null {
  const opUser = process.env.OPERATOR_USERNAME?.trim();
  const opPass = process.env.OPERATOR_PASSWORD;
  const supUser = process.env.SUPERVISOR_USERNAME?.trim();
  const supPass = process.env.SUPERVISOR_PASSWORD;

  const hasOperatorConfig = Boolean(opUser && opPass);
  const hasSupervisorConfig = Boolean(supUser && supPass);

  if (!hasOperatorConfig && !hasSupervisorConfig) {
    throw new Error(
      'Server authentication credentials are not configured in environment variables.'
    );
  }

  const trimmedUsername = username.trim();

  const opMatch =
    hasOperatorConfig && opUser && opPass
      ? (timingSafeStringEqual(trimmedUsername, opUser) ? 1 : 0) &
        (timingSafeStringEqual(password, opPass) ? 1 : 0)
      : 0;

  const supMatch =
    hasSupervisorConfig && supUser && supPass
      ? (timingSafeStringEqual(trimmedUsername, supUser) ? 1 : 0) &
        (timingSafeStringEqual(password, supPass) ? 1 : 0)
      : 0;

  if (opMatch === 1 && opUser) {
    return {
      username: opUser,
      role: 'operator',
      displayName: 'Line Operator',
    };
  }

  if (supMatch === 1 && supUser) {
    return {
      username: supUser,
      role: 'supervisor',
      displayName: 'Shift Supervisor',
    };
  }

  return null;
}

export function setSessionCookie(res: NextResponse, user: AuthUser): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const token = signSessionPayload({
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  });

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 0,
  });
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  return verifySessionToken(token);
}

export async function requireRole(
  roles: UserRole[]
): Promise<{ user: AuthUser } | { errorResponse: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  if (!roles.includes(user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Forbidden: insufficient role permissions.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  return { user };
}

export function verifyIngestSecret(req: NextRequest): boolean {
  const expected = process.env.SCALE_INGEST_SECRET;
  if (!expected) {
    return false;
  }

  const headerSecret = req.headers.get('x-ingest-secret')?.trim();
  if (headerSecret) {
    return timingSafeStringEqual(headerSecret, expected);
  }

  const authHeader = req.headers.get('authorization')?.trim();
  if (authHeader && authHeader.slice(0, 7).toLowerCase() === 'bearer ') {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken.length > 0) {
      return timingSafeStringEqual(bearerToken, expected);
    }
  }

  return false;
}