import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '../../../lib/auth';
import {
  DbCrateRow,
  DbDeliveryRow,
  DbScaleTelemetryRow,
  DbSettingsRow,
  getSupabaseAdmin,
  mapCrateRow,
  mapSettingsRow,
} from '../../../lib/supabase-admin';
import type { CrateSource, CrateStatus, Settings } from '../../../lib/types';

export const runtime = 'nodejs';

const CRATE_CODE_REGEX = /^CR-\d{4}$/;

export async function POST(req: NextRequest) {
  const auth = await requireRole(['operator']);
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
  const deliveryIdRaw = record.deliveryId;
  const crateCodeRaw = record.crateCode;
  const sourceRaw = record.source;
  const grossRaw = record.gross;

  if (typeof deliveryIdRaw !== 'string' || deliveryIdRaw.trim().length === 0) {
    return NextResponse.json(
      { error: 'deliveryId is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (typeof crateCodeRaw !== 'string') {
    return NextResponse.json(
      { error: 'crateCode is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const deliveryId = deliveryIdRaw.trim();
  const crateCode = crateCodeRaw.trim().toUpperCase();

  if (!CRATE_CODE_REGEX.test(crateCode)) {
    return NextResponse.json(
      { error: 'crateCode must match format CR-0000.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (sourceRaw !== 'ocr' && sourceRaw !== 'simulator') {
    return NextResponse.json(
      { error: 'source must be "ocr" or "simulator".' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const source: CrateSource = sourceRaw;
  const supabase = getSupabaseAdmin();

  const { data: deliveryRowData, error: deliveryError } = await supabase
    .from('deliveries')
    .select(
      'id, supplier, plate, expected, started_at, started_by, closed_at, closed_by'
    )
    .eq('id', deliveryId)
    .maybeSingle();

  if (deliveryError) {
    return NextResponse.json(
      { error: 'Failed to look up delivery.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const deliveryRow = deliveryRowData as DbDeliveryRow | null;
  if (!deliveryRow) {
    return NextResponse.json(
      { error: 'Delivery not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (deliveryRow.closed_at !== null) {
    return NextResponse.json(
      { error: 'Cannot record crates on a closed delivery.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const nowMs = Date.now();
  let authoritativeGross: number;

  if (source === 'ocr') {
    const { data: telemetryRowData, error: telemetryError } = await supabase
      .from('scale_telemetry')
      .select('id, raw_text, crate_code, weight_kg, stable_since, updated_at')
      .eq('id', 1)
      .maybeSingle();

    if (telemetryError) {
      return NextResponse.json(
        { error: 'Failed to read live scale telemetry.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const telemetryRow = telemetryRowData as DbScaleTelemetryRow | null;
    if (!telemetryRow) {
      return NextResponse.json(
        { error: 'No live scale telemetry is available.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (telemetryRow.crate_code !== crateCode) {
      return NextResponse.json(
        {
          error:
            'Live scale crate ID does not match the crate code being committed.',
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (
      telemetryRow.weight_kg === null ||
      telemetryRow.weight_kg === undefined ||
      telemetryRow.weight_kg === ''
    ) {
      return NextResponse.json(
        { error: 'Live scale weight is unavailable.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const liveWeight = Number(telemetryRow.weight_kg);
    if (!Number.isFinite(liveWeight) || liveWeight < 0.5 || liveWeight > 500) {
      return NextResponse.json(
        { error: 'Live scale weight must be at least 0.50 kg to commit.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const stableSinceMs = Date.parse(telemetryRow.stable_since);
    if (!Number.isFinite(stableSinceMs) || nowMs - stableSinceMs < 1800) {
      return NextResponse.json(
        {
          error:
            'Scale reading has not settled yet (1.8 seconds of stability required).',
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const deliveryStartedMs = Date.parse(deliveryRow.started_at);
    if (Number.isFinite(deliveryStartedMs) && stableSinceMs < deliveryStartedMs) {
      return NextResponse.json(
        {
          error:
            'Scale reading predates the start of this delivery. Re-place the crate on the scale.',
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { data: latestVoidData, error: voidCheckError } = await supabase
      .from('crates')
      .select('id, voided_at')
      .eq('delivery_id', deliveryId)
      .eq('crate_code', crateCode)
      .eq('status', 'void')
      .order('voided_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (voidCheckError) {
      return NextResponse.json(
        { error: 'Failed to verify previous void history for crate.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const latestVoid = latestVoidData as {
      id: string;
      voided_at: string | null;
    } | null;

    if (latestVoid && latestVoid.voided_at) {
      const voidedAtMs = Date.parse(latestVoid.voided_at);
      if (Number.isFinite(voidedAtMs) && stableSinceMs <= voidedAtMs) {
        return NextResponse.json(
          {
            error:
              'Scale reading predates the void of this crate code. Lift and re-weigh the crate.',
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    authoritativeGross = Number(liveWeight.toFixed(2));
  } else {
    if (
      typeof grossRaw !== 'number' ||
      !Number.isFinite(grossRaw) ||
      grossRaw < 0.5 ||
      grossRaw > 500
    ) {
      return NextResponse.json(
        { error: 'Simulator gross weight must be between 0.50 kg and 500.00 kg.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    authoritativeGross = Number(grossRaw.toFixed(2));
  }

  const { data: activeDuplicate, error: dupCheckError } = await supabase
    .from('crates')
    .select('id')
    .eq('delivery_id', deliveryId)
    .eq('crate_code', crateCode)
    .neq('status', 'void')
    .limit(1)
    .maybeSingle();

  if (dupCheckError) {
    return NextResponse.json(
      { error: 'Failed to check duplicate crate code.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (activeDuplicate) {
    return NextResponse.json(
      {
        error: `Crate ${crateCode} is already recorded in delivery ${deliveryId}.`,
      },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: settingsRowData, error: settingsError } = await supabase
    .from('settings')
    .select('id, tare, min_net, max_net, updated_at, updated_by')
    .eq('id', 1)
    .maybeSingle();

  if (settingsError) {
    return NextResponse.json(
      { error: 'Failed to load weighing settings.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const settings: Settings = settingsRowData
    ? mapSettingsRow(settingsRowData as DbSettingsRow)
    : {
        tare: 2.0,
        minNet: 15.0,
        maxNet: 25.0,
        updatedAt: nowIso,
        updatedBy: 'system',
      };

  const rawNet = Number((authoritativeGross - settings.tare).toFixed(2));
  const net = rawNet === 0 ? 0 : rawNet;

  let status: CrateStatus = 'ok';
  if (net < settings.minNet) {
    status = 'underweight';
  } else if (net > settings.maxNet) {
    status = 'overweight';
  }

  const { data: insertedCrateData, error: insertError } = await supabase
    .from('crates')
    .insert({
      delivery_id: deliveryId,
      crate_code: crateCode,
      gross: authoritativeGross,
      net,
      status,
      source,
      void_reason: null,
      voided_by: null,
      voided_at: null,
      recorded_by: auth.user.username,
      created_at: nowIso,
    })
    .select(
      'id, delivery_id, crate_code, gross, net, status, source, void_reason, voided_by, voided_at, recorded_by, created_at'
    )
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      return NextResponse.json(
        {
          error: `Crate ${crateCode} is already recorded in delivery ${deliveryId}.`,
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { error: 'Failed to record crate weight.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!insertedCrateData) {
    return NextResponse.json(
      { error: 'Failed to record crate weight.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const crate = mapCrateRow(insertedCrateData as DbCrateRow);

  return NextResponse.json(
    { crate },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}