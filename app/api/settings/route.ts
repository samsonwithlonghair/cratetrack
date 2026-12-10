import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '../../../lib/auth';
import {
  DbSettingsRow,
  getSupabaseAdmin,
  mapSettingsRow,
} from '../../../lib/supabase-admin';

export const runtime = 'nodejs';

export async function PUT(req: NextRequest) {
  const auth = await requireRole(['supervisor']);
  if ('errorResponse' in auth) {
    return auth.errorResponse;
  }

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
  const tareRaw = record.tare;
  const minNetRaw = record.minNet;
  const maxNetRaw = record.maxNet;

  if (
    typeof tareRaw !== 'number' ||
    !Number.isFinite(tareRaw) ||
    typeof minNetRaw !== 'number' ||
    !Number.isFinite(minNetRaw) ||
    typeof maxNetRaw !== 'number' ||
    !Number.isFinite(maxNetRaw)
  ) {
    return NextResponse.json(
      { error: 'tare, minNet, and maxNet must be finite numbers.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const tare = Number(tareRaw.toFixed(2));
  const minNet = Number(minNetRaw.toFixed(2));
  const maxNet = Number(maxNetRaw.toFixed(2));

  if (tare < 0 || tare > 9999.99) {
    return NextResponse.json(
      { error: 'tare must be >= 0.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (minNet < 0 || maxNet > 500 || minNet >= maxNet) {
    return NextResponse.json(
      {
        error:
          'Thresholds must satisfy 0 <= minNet < maxNet <= 500.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const supabase = getSupabaseAdmin();
  const updatedAt = new Date().toISOString();

  const { data: savedRowData, error: upsertError } = await supabase
    .from('settings')
    .upsert(
      {
        id: 1,
        tare,
        min_net: minNet,
        max_net: maxNet,
        updated_at: updatedAt,
        updated_by: auth.user.username,
      },
      { onConflict: 'id' }
    )
    .select('id, tare, min_net, max_net, updated_at, updated_by')
    .single();

  if (upsertError || !savedRowData) {
    return NextResponse.json(
      { error: 'Failed to update settings.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const settings = mapSettingsRow(savedRowData as DbSettingsRow);

  return NextResponse.json(
    { settings },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}