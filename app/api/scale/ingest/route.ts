import { NextRequest, NextResponse } from 'next/server';
import { verifyIngestSecret } from '../../../../lib/auth';
import { parseScalePayload } from '../../../../lib/ocr-parser';
import {
  DbScaleTelemetryRow,
  getSupabaseAdmin,
  mapTelemetryRow,
} from '../../../../lib/supabase-admin';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  if (!verifyIngestSecret(req)) {
    return NextResponse.json(
      { error: 'Unauthorized scale ingest request.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json(
      { error: 'Failed to read request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const parsed = parseScalePayload(rawBody);
  const supabase = getSupabaseAdmin();

  const { data: prevRowData, error: fetchError } = await supabase
    .from('scale_telemetry')
    .select('id, raw_text, crate_code, weight_kg, stable_since, updated_at')
    .eq('id', 1)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json(
      { error: 'Failed to load existing scale telemetry.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const prevRow = prevRowData as DbScaleTelemetryRow | null;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const prevCrate = prevRow?.crate_code ?? null;
  let prevWeight: number | null = null;
  if (
    prevRow?.weight_kg !== null &&
    prevRow?.weight_kg !== undefined &&
    prevRow.weight_kg !== ''
  ) {
    const num = Number(prevRow.weight_kg);
    prevWeight = Number.isFinite(num) ? num : null;
  }

  const nextCrate = parsed.crateCode;
  const nextWeight = parsed.weightKg;

  const shouldResetStableSince =
    !prevRow ||
    !prevRow.stable_since ||
    nextCrate !== prevCrate ||
    (nextWeight === null) !== (prevWeight === null) ||
    (nextWeight !== null &&
      prevWeight !== null &&
      Math.abs(nextWeight - prevWeight) > 0.05);

  const stableSince = shouldResetStableSince ? nowIso : prevRow.stable_since;

  const { data: savedRowData, error: upsertError } = await supabase
    .from('scale_telemetry')
    .upsert(
      {
        id: 1,
        raw_text: parsed.rawText,
        crate_code: nextCrate,
        weight_kg: nextWeight,
        stable_since: stableSince,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    )
    .select('id, raw_text, crate_code, weight_kg, stable_since, updated_at')
    .single();

  if (upsertError || !savedRowData) {
    return NextResponse.json(
      { error: 'Failed to persist scale telemetry.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const telemetry = mapTelemetryRow(
    savedRowData as DbScaleTelemetryRow,
    nowMs
  );

  return NextResponse.json(
    { telemetry },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}