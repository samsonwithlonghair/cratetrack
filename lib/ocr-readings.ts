import { createClient } from '@supabase/supabase-js'

export type OcrReading = {
  id: string
  crate_code: string
  weight: number
  created_at: string
}

const MAX_PLAUSIBLE_CRATE_WEIGHT_KG = 100

const supabase = createClient(
  process.env.NEXT_PUBLIC_CRATETRACK_SUPABASE_URL ?? 'https://aogxmcgxuwocjcbrywmf.supabase.co',
  process.env.NEXT_PUBLIC_CRATETRACK_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_JZAH-_CbpUfTmfaPUwOTxQ_yDV2EeRb',
  { auth: { persistSession: false, autoRefreshToken: false } },
)

export async function fetchRecentOcrReadings(): Promise<OcrReading[]> {
  const { data, error } = await supabase
    .from('ocr_readings')
    .select('id, crate_code, weight, created_at')
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) {
    throw new Error(`OCR feed unavailable (${error.code || 'Supabase error'})`)
  }

  return (data ?? []).filter((row) =>
    typeof row.id === 'string' &&
    typeof row.crate_code === 'string' &&
    row.crate_code.trim().length > 0 &&
    row.crate_code.length <= 64 &&
    Number.isFinite(Number(row.weight)) &&
    Number(row.weight) > 0 &&
    Number(row.weight) <= MAX_PLAUSIBLE_CRATE_WEIGHT_KG &&
    typeof row.created_at === 'string' &&
    Number.isFinite(Date.parse(row.created_at)),
  ).map((row) => ({
    id: row.id,
    crate_code: row.crate_code,
    weight: Number(row.weight),
    created_at: row.created_at,
  }))
}
