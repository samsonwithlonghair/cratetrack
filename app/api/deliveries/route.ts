import { randomInt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '../../../lib/auth';
import {
  DbCrateRow,
  DbDeliveryRow,
  DbSettingsRow,
  getSupabaseAdmin,
  mapCrateRow,
  mapDeliveryRow,
  mapSettingsRow,
} from '../../../lib/supabase-admin';
import type { Crate } from '../../../lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const auth = await requireRole(['operator', 'supervisor']);
  if ('errorResponse' in auth) {
    return auth.errorResponse;
  }

  const supabase = getSupabaseAdmin();

  const { data: deliveryRowsData, error: deliveriesError } = await supabase
    .from('deliveries')
    .select(
      'id, supplier, plate, expected, tare, min_net, max_net, started_at, started_by, closed_at, closed_by'
    )
    .order('started_at', { ascending: false });

  if (deliveriesError) {
    return NextResponse.json(
      { error: 'Failed to load deliveries.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const deliveryRows = (deliveryRowsData as DbDeliveryRow[] | null) ?? [];
  if (deliveryRows.length === 0) {
    return NextResponse.json(
      { deliveries: [] },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: crateRowsData, error: cratesError } = await supabase
    .from('crates')
    .select(
      'id, delivery_id, crate_code, gross, net, status, source, void_reason, voided_by, voided_at, recorded_by, created_at'
    )
    .order('created_at', { ascending: true });

  if (cratesError) {
    return NextResponse.json(
      { error: 'Failed to load delivery crates.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const cratesByDelivery = new Map<string, Crate[]>();
  const crateRows = (crateRowsData as DbCrateRow[] | null) ?? [];

  for (let i = 0; i < crateRows.length; i++) {
    const mapped = mapCrateRow(crateRows[i]);
    const list = cratesByDelivery.get(mapped.deliveryId);
    if (list) {
      list.push(mapped);
    } else {
      cratesByDelivery.set(mapped.deliveryId, [mapped]);
    }
  }

  const deliveries = deliveryRows.map((row) =>
    mapDeliveryRow(row, cratesByDelivery.get(row.id) ?? [])
  );

  return NextResponse.json(
    { deliveries },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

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
  const supplierRaw = record.supplier;
  const plateRaw = record.plate;
  const expectedRaw = record.expected;

  if (
    typeof supplierRaw !== 'string' ||
    supplierRaw.trim().length === 0 ||
    supplierRaw.trim().length > 160
  ) {
    return NextResponse.json(
      { error: 'Supplier name is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (
    typeof plateRaw !== 'string' ||
    plateRaw.trim().length === 0 ||
    plateRaw.trim().length > 40
  ) {
    return NextResponse.json(
      { error: 'Vehicle plate number is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (
    typeof expectedRaw !== 'number' ||
    !Number.isInteger(expectedRaw) ||
    expectedRaw < 1 ||
    expectedRaw > 10000
  ) {
    return NextResponse.json(
      { error: 'Expected crate count must be an integer of at least 1.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const supplier = supplierRaw.trim();
  const plate = plateRaw.trim();
  const expected = expectedRaw;

  const supabase = getSupabaseAdmin();

  const { data: openDelivery, error: openCheckError } = await supabase
    .from('deliveries')
    .select('id')
    .is('closed_at', null)
    .limit(1)
    .maybeSingle();

  if (openCheckError) {
    return NextResponse.json(
      { error: 'Failed to check for active delivery.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (openDelivery) {
    return NextResponse.json(
      {
        error:
          'An active unclosed delivery already exists. Close it before starting a new delivery.',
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

  const currentSettings = settingsRowData
    ? mapSettingsRow(settingsRowData as DbSettingsRow)
    : null;

  const snapshotTare =
    currentSettings && Number.isFinite(currentSettings.tare)
      ? currentSettings.tare
      : 2.0;
  const snapshotMinNet =
    currentSettings && Number.isFinite(currentSettings.minNet)
      ? currentSettings.minNet
      : 15.0;
  const snapshotMaxNet =
    currentSettings && Number.isFinite(currentSettings.maxNet)
      ? currentSettings.maxNet
      : 25.0;

  const startedAt = new Date().toISOString();
  const maxAttempts = 5;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const id = `DLV-${randomInt(1000, 10000)}`;

    const { data: insertedRowData, error: insertError } = await supabase
      .from('deliveries')
      .insert({
        id,
        supplier,
        plate,
        expected,
        tare: snapshotTare,
        min_net: snapshotMinNet,
        max_net: snapshotMaxNet,
        started_at: startedAt,
        started_by: auth.user.username,
        closed_at: null,
        closed_by: null,
      })
      .select(
        'id, supplier, plate, expected, tare, min_net, max_net, started_at, started_by, closed_at, closed_by'
      )
      .single();

    if (!insertError && insertedRowData) {
      const delivery = mapDeliveryRow(insertedRowData as DbDeliveryRow, []);
      return NextResponse.json(
        { delivery },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (insertError?.code === '23505') {
      const { data: concurrentOpen } = await supabase
        .from('deliveries')
        .select('id')
        .is('closed_at', null)
        .limit(1)
        .maybeSingle();

      if (concurrentOpen) {
        return NextResponse.json(
          {
            error:
              'An active unclosed delivery already exists. Close it before starting a new delivery.',
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      continue;
    }

    return NextResponse.json(
      { error: 'Failed to create delivery.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    { error: 'Failed to generate a unique delivery ID. Please retry.' },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}