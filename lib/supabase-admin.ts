import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type {
  Crate,
  CrateSource,
  CrateStatus,
  Delivery,
  ScaleTelemetry,
  Settings,
} from './types';

export type DbSettingsRow = {
  id: number;
  tare: number | string;
  min_net: number | string;
  max_net: number | string;
  updated_at: string;
  updated_by: string;
};

export type DbScaleTelemetryRow = {
  id: number;
  raw_text: string | null;
  crate_code: string | null;
  weight_kg: number | string | null;
  stable_since: string;
  updated_at: string;
};

export type DbDeliveryRow = {
  id: string;
  supplier: string;
  plate: string;
  expected: number | string;
  tare: number | string | null;
  min_net: number | string | null;
  max_net: number | string | null;
  started_at: string;
  started_by: string;
  closed_at: string | null;
  closed_by: string | null;
};

export type DbCrateRow = {
  id: string;
  delivery_id: string;
  crate_code: string;
  gross: number | string;
  net: number | string;
  status: CrateStatus;
  source: CrateSource;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  recorded_by: string;
  created_at: string;
};

let cachedAdminClient: SupabaseClient | null = null;

function parseFiniteNumber(
  value: number | string | null | undefined,
  fallback: number
): number {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return fallback;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.'
    );
  }

  cachedAdminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedAdminClient;
}

export function mapSettingsRow(row: DbSettingsRow): Settings {
  return {
    tare: Number(row.tare),
    minNet: Number(row.min_net),
    maxNet: Number(row.max_net),
    updatedAt: String(row.updated_at),
    updatedBy: String(row.updated_by),
  };
}

export function mapCrateRow(row: DbCrateRow): Crate {
  return {
    id: String(row.id),
    deliveryId: String(row.delivery_id),
    crateCode: String(row.crate_code),
    gross: Number(row.gross),
    net: Number(row.net),
    status: row.status,
    source: row.source,
    voidReason: row.void_reason ?? null,
    voidedBy: row.voided_by ?? null,
    voidedAt: row.voided_at ?? null,
    recordedBy: String(row.recorded_by),
    createdAt: String(row.created_at),
  };
}

export function mapDeliveryRow(
  row: DbDeliveryRow,
  crates: Crate[] = []
): Delivery {
  return {
    id: String(row.id),
    supplier: String(row.supplier),
    plate: String(row.plate),
    expected: Number(row.expected),
    tare: parseFiniteNumber(row.tare, 2.0),
    minNet: parseFiniteNumber(row.min_net, 15.0),
    maxNet: parseFiniteNumber(row.max_net, 25.0),
    startedAt: String(row.started_at),
    startedBy: String(row.started_by),
    closedAt: row.closed_at ? String(row.closed_at) : null,
    closedBy: row.closed_by ? String(row.closed_by) : null,
    crates,
  };
}

export function mapTelemetryRow(
  row: DbScaleTelemetryRow,
  nowMs: number = Date.now()
): ScaleTelemetry {
  let weightKg: number | null = null;
  if (
    row.weight_kg !== null &&
    row.weight_kg !== undefined &&
    row.weight_kg !== ''
  ) {
    const numeric = Number(row.weight_kg);
    weightKg = Number.isFinite(numeric) ? numeric : null;
  }

  const stableSinceMs = Date.parse(row.stable_since);
  const stableMs = Number.isFinite(stableSinceMs)
    ? Math.max(0, nowMs - stableSinceMs)
    : 0;

  return {
    rawText: row.raw_text ?? '',
    crateCode: row.crate_code ?? null,
    weightKg,
    stableSince: String(row.stable_since),
    updatedAt: String(row.updated_at),
    stableMs,
  };
}