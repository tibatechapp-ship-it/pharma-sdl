export interface RcsbEntrySummary {
  pdbId: string;
  title: string;
  method: string;
  resolutionA: number | null;
  releaseDate: string;
  polymerEntityCount: number | null;
  sourceUrl: string;
}

export interface ChemblTargetSummary {
  chemblId: string;
  prefName: string;
  organism: string;
  targetType: string;
  sourceUrl: string;
}

export interface BackendProbeResult {
  url: string;
  ok: boolean;
  latencyMs: number;
  statusCode: number | null;
  endpoint: string;
  summary: string;
  rawPreview?: string;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchRcsbEntry(pdbId: string): Promise<RcsbEntrySummary> {
  const clean = pdbId.trim().toUpperCase();
  const sourceUrl = `https://data.rcsb.org/rest/v1/core/entry/${encodeURIComponent(clean)}`;
  const res = await fetchWithTimeout(sourceUrl);
  if (!res.ok) {
    throw new Error(`RCSB returned HTTP ${res.status} for ${clean}`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const struct = (data.struct as Record<string, unknown>) ?? {};
  const info = (data.rcsb_entry_info as Record<string, unknown>) ?? {};
  const accession = (data.rcsb_accession_info as Record<string, unknown>) ?? {};
  const exptl = Array.isArray(data.exptl) ? (data.exptl[0] as Record<string, unknown>) : {};
  const resCombined = Array.isArray(info.resolution_combined) ? info.resolution_combined[0] : null;

  return {
    pdbId: clean,
    title: typeof struct.title === 'string' ? struct.title : clean,
    method: typeof exptl?.method === 'string' ? exptl.method : '—',
    resolutionA: typeof resCombined === 'number' ? Number(resCombined.toFixed(2)) : null,
    releaseDate:
      typeof accession.initial_release_date === 'string'
        ? accession.initial_release_date.slice(0, 10)
        : '—',
    polymerEntityCount:
      typeof info.polymer_entity_count === 'number' ? info.polymer_entity_count : null,
    sourceUrl,
  };
}

export async function fetchRcsbPdbFile(pdbId: string): Promise<string> {
  const clean = pdbId.trim().toUpperCase();
  const url = `https://files.rcsb.org/download/${encodeURIComponent(clean)}.pdb`;
  const res = await fetchWithTimeout(url, {}, 12000);
  if (!res.ok) {
    throw new Error(`RCSB PDB download failed (HTTP ${res.status})`);
  }
  const text = await res.text();
  if (!text.includes('ATOM') && !text.includes('HETATM')) {
    throw new Error('Downloaded PDB payload did not contain atomic coordinates.');
  }
  return text;
}

export async function fetchChemblTarget(chemblId: string): Promise<ChemblTargetSummary> {
  const clean = chemblId.trim().toUpperCase();
  const sourceUrl = `https://www.ebi.ac.uk/chembl/api/data/target/${encodeURIComponent(clean)}.json`;
  const res = await fetchWithTimeout(sourceUrl);
  if (!res.ok) {
    throw new Error(`ChEMBL returned HTTP ${res.status} for ${clean}`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  return {
    chemblId: typeof data.target_chembl_id === 'string' ? data.target_chembl_id : clean,
    prefName: typeof data.pref_name === 'string' ? data.pref_name : clean,
    organism: typeof data.organism === 'string' ? data.organism : '—',
    targetType: typeof data.target_type === 'string' ? data.target_type : '—',
    sourceUrl,
  };
}

export async function probePharmaSdlBackend(
  baseUrl: string,
  endpoint: '/health' | '/targets' | '/ryko/catalog',
  apiKey?: string
): Promise<BackendProbeResult> {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(normalized)) {
    return {
      url: normalized,
      ok: false,
      latencyMs: 0,
      statusCode: null,
      endpoint,
      summary: 'الرابط يجب أن يبدأ بـ http:// أو https://',
    };
  }
  const fullUrl = `${normalized}${endpoint}`;
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) {
    headers['X-API-Key'] = apiKey.trim();
  }
  const t0 = performance.now();
  try {
    const res = await fetchWithTimeout(fullUrl, { headers }, 6000);
    const latencyMs = Math.round(performance.now() - t0);
    const text = await res.text();
    const preview = text.slice(0, 600);
    return {
      url: fullUrl,
      ok: res.ok,
      latencyMs,
      statusCode: res.status,
      endpoint,
      summary: res.ok
        ? `استجابة حية (${res.status}) خلال ${latencyMs} ms`
        : `رفض أو خطأ من الخادم (HTTP ${res.status}) — تحقق من الصلاحيات أو المفتاح.`,
      rawPreview: preview,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - t0);
    return {
      url: fullUrl,
      ok: false,
      latencyMs,
      statusCode: null,
      endpoint,
      summary:
        err instanceof Error
          ? `تعذر الاتصال بالخادم (قد يكون CORS أو الخادم غير مشغّل): ${err.message}`
          : 'تعذر الاتصال بالخادم.',
    };
  }
}
