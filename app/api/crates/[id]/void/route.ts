import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '../../../../../lib/auth';
import {
  DbCrateRow,
  DbDeliveryRow,
  getSupabaseAdmin,
  mapCrateRow,
} from '../../../../../lib/supabase-admin';

export const runtime = 'nodejs';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['operator']);
  if ('errorResponse' in auth) {
    return auth.errorResponse;
  }

  const { id } = await context.params;
  const crateId = id.trim();

  if (!UUID_REGEX.test(crateId)) {
    return NextResponse.json(
      { error: 'Invalid crate ID format.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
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
  const voidReasonRaw = record.voidReason;

  if (
    typeof voidReasonRaw !== 'string' ||
    voidReasonRaw.trim().length === 0 ||
    voidReasonRaw.trim().length > 500
  ) {
    return NextResponse.json(
      { error: 'A non-empty voidReason (max 500 characters) is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const voidReason = voidReasonRaw.trim();
  const supabase = getSupabaseAdmin();

  const { data: crateRowData, error: crateLookupError } = await supabase
    .from('crates')
    .select(
      'id, delivery_id, crate_code, gross, net, status, source, void_reason, voided_by, voided_at, recorded_by, created_at'
    )
    .eq('id', crateId)
    .maybeSingle();

  if (crateLookupError) {
    return NextResponse.json(
      { error: 'Failed to look up crate record.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const crateRow = crateRowData as DbCrateRow | null;
  if (!crateRow) {
    return NextResponse.json(
      { error: 'Crate record not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (crateRow.status === 'void') {
    return NextResponse.json(
      { error: 'Crate is already voided.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: deliveryRowData, error: deliveryError } = await supabase
    .from('deliveries')
    .select(
      'id, supplier, plate, expected, started_at, started_by, closed_at, closed_by'
    )
    .eq('id', crateRow.delivery_id)
    .maybeSingle();

  if (deliveryError) {
    return NextResponse.json(
      { error: 'Failed to look up parent delivery.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const deliveryRow = deliveryRowData as DbDeliveryRow | null;
  if (!deliveryRow) {
    return NextResponse.json(
      { error: 'Parent delivery not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (deliveryRow.closed_at !== null) {
    return NextResponse.json(
      { error: 'Cannot void a crate in a closed delivery.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const voidedAt = new Date().toISOString();

  const { data: updatedRowData, error: updateError } = await supabase
    .from('crates')
    .update({
      status: 'void',
      void_reason: voidReason,
      voided_by: auth.user.username,
      voided_at: voidedAt,
    })
    .eq('id', crateId)
    .neq('status', 'void')
    .select(
      'id, delivery_id, crate_code, gross, net, status, source, void_reason, voided_by, voided_at, recorded_by, created_at'
    )
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: 'Failed to void crate record.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const updatedRow = updatedRowData as DbCrateRow | null;
  if (!updatedRow) {
    return NextResponse.json(
      { error: 'Crate is already voided.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const crate = mapCrateRow(updatedRow);

  return NextResponse.json(
    { crate },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}