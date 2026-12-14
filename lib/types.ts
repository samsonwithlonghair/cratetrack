export type UserRole = 'operator' | 'supervisor';

export type AuthUser = {
  username: string;
  role: UserRole;
  displayName: string;
};

export type CrateStatus = 'ok' | 'underweight' | 'overweight' | 'void';

export type CrateSource = 'ocr' | 'simulator';

export type Crate = {
  id: string;
  deliveryId: string;
  crateCode: string;
  gross: number;
  net: number;
  status: CrateStatus;
  source: CrateSource;
  voidReason: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  recordedBy: string;
  createdAt: string;
};

export type Delivery = {
  id: string;
  supplier: string;
  plate: string;
  expected: number;
  tare: number;
  minNet: number;
  maxNet: number;
  startedAt: string;
  startedBy: string;
  closedAt: string | null;
  closedBy: string | null;
  crates: Crate[];
};

export type Settings = {
  tare: number;
  minNet: number;
  maxNet: number;
  updatedAt: string;
  updatedBy: string;
};

export type ScaleTelemetry = {
  rawText: string;
  crateCode: string | null;
  weightKg: number | null;
  stableSince: string;
  updatedAt: string;
  stableMs: number;
};

export type LiveStateResponse = {
  serverNow: string;
  activeDelivery: Delivery | null;
  telemetry: ScaleTelemetry;
  settings: Settings;
};