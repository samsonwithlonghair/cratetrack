import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '../../../../../lib/auth';
import {
  DbCrateRow,
  DbDeliveryRow,
  getSupabaseAdmin,
  mapCrateRow,
  mapDeliveryRow,
} from '../../../../../lib/supabase-admin';

export const runtime = 'nodejs';

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['operator']);
  if ('errorResponse' in auth) {
    return auth.errorResponse;
  }

  const { id } = await context.params;
  const deliveryId = id.trim();

  if (!deliveryId) {
    return NextResponse.json(
      { error: 'Delivery ID is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const supabase = getSupabaseAdmin();

  const { data: existingRowData, error: fetchError } = await supabase
    .from('deliveries')
    .select(
      'id, supplier, plate, expected, tare, min_net, max_net, started_at, started_by, closed_at, closed_by'
    )
    .eq('id', deliveryId)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json(
      { error: 'Failed to look up delivery.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const existingRow = existingRowData as DbDeliveryRow | null;
  if (!existingRow) {
    return NextResponse.json(
      { error: 'Delivery not found.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (existingRow.closed_at !== null) {
    return NextResponse.json(
      { error: 'Delivery is already closed.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const closedAt = new Date().toISOString();

  const { data: updatedRowData, error: updateError } = await supabase
    .from('deliveries')
    .update({
      closed_at: closedAt,
      closed_by: auth.user.username,
    })
    .eq('id', deliveryId)
    .is('closed_at', null)
    .select(
      'id, supplier, plate, expected, tare, min_net, max_net, started_at, started_by, closed_at, closed_by'
    )
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: 'Failed to close delivery.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const updatedRow = updatedRowData as DbDeliveryRow | null;
  if (!updatedRow) {
    return NextResponse.json(
      { error: 'Delivery is already closed.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { data: crateRowsData, error: cratesError } = await supabase
    .from('crates')
    .select(
      'id, delivery_id, crate_code, gross, net, status, source, void_reason, voided_by, voided_at, recorded_by, created_at'
    )
    .eq('delivery_id', deliveryId)
    .order('created_at', { ascending: true });

  if (cratesError) {
    return NextResponse.json(
      { error: 'Delivery closed, but failed to load delivery crates.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const crates = ((crateRowsData as DbCrateRow[] | null) ?? []).map(
    mapCrateRow
  );
  const delivery = mapDeliveryRow(updatedRow, crates);

  return NextResponse.json(
    { delivery },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}