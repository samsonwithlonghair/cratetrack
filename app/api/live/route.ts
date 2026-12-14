import { NextResponse } from 'next/server';
import { requireRole } from '../../../lib/auth';
import {
  DbCrateRow,
  DbDeliveryRow,
  DbScaleTelemetryRow,
  DbSettingsRow,
  getSupabaseAdmin,
  mapCrateRow,
  mapDeliveryRow,
  mapSettingsRow,
  mapTelemetryRow,
} from '../../../lib/supabase-admin';
import type {
  Delivery,
  LiveStateResponse,
  ScaleTelemetry,
  Settings,
} from '../../../lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const auth = await requireRole(['operator', 'supervisor']);
  if ('errorResponse' in auth) {
    return auth.errorResponse;
  }

  const nowMs = Date.now();
  const serverNow = new Date(nowMs).toISOString();
  const supabase = getSupabaseAdmin();

  const [settingsResult, telemetryResult, deliveryResult] = await Promise.all([
    supabase
      .from('settings')
      .select('id, tare, min_net, max_net, updated_at, updated_by')
      .eq('id', 1)
      .maybeSingle(),
    supabase
      .from('scale_telemetry')
      .select('id, raw_text, crate_code, weight_kg, stable_since, updated_at')
      .eq('id', 1)
      .maybeSingle(),
    supabase
      .from('deliveries')
      .select(
        'id, supplier, plate, expected, tare, min_net, max_net, started_at, started_by, closed_at, closed_by'
      )
      .is('closed_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (settingsResult.error || telemetryResult.error || deliveryResult.error) {
    return NextResponse.json(
      { error: 'Failed to load live system state.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const settingsRow = settingsResult.data as DbSettingsRow | null;
  const telemetryRow = telemetryResult.data as DbScaleTelemetryRow | null;
  const activeDeliveryRow = deliveryResult.data as DbDeliveryRow | null;

  let activeDelivery: Delivery | null = null;

  if (activeDeliveryRow) {
    const { data: crateRowsData, error: cratesError } = await supabase
      .from('crates')
      .select(
        'id, delivery_id, crate_code, gross, net, status, source, void_reason, voided_by, voided_at, recorded_by, created_at'
      )
      .eq('delivery_id', activeDeliveryRow.id)
      .order('created_at', { ascending: false });

    if (cratesError) {
      return NextResponse.json(
        { error: 'Failed to load crates for active delivery.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const crates = ((crateRowsData as DbCrateRow[] | null) ?? []).map(
      mapCrateRow
    );
    activeDelivery = mapDeliveryRow(activeDeliveryRow, crates);
  }

  const settings: Settings = settingsRow
    ? mapSettingsRow(settingsRow)
    : {
        tare: 2.0,
        minNet: 15.0,
        maxNet: 25.0,
        updatedAt: serverNow,
        updatedBy: 'system',
      };

  const telemetry: ScaleTelemetry = telemetryRow
    ? mapTelemetryRow(telemetryRow, nowMs)
    : {
        rawText: '',
        crateCode: null,
        weightKg: null,
        stableSince: serverNow,
        updatedAt: serverNow,
        stableMs: 0,
      };

  const responseBody: LiveStateResponse = {
    serverNow,
    activeDelivery,
    telemetry,
    settings,
  };

  return NextResponse.json(responseBody, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}