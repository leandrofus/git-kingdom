import type { components } from './schema';

export type Language = components['schemas']['Language'];
export type KingdomResponse = components['schemas']['KingdomResponse'];
export type Settlement = components['schemas']['Settlement'];
export type WarCampaign = components['schemas']['WarCampaign'];
export type ChronicleEvent = components['schemas']['ChronicleEvent'];
export type AuthStatusResponse = components['schemas']['AuthStatusResponse'];
export type ErrorResponse = components['schemas']['ErrorResponse'];

const API_BASE = '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(status: number, body: Partial<ErrorResponse>) {
    super(body.message || `HTTP ${status}`);
    this.status = status;
    this.code = body.code || 'api_error';
    this.retryAfterSeconds = body.retryAfterSeconds;
  }
}

async function requestJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  if (!res.ok) {
    let body: Partial<ErrorResponse> = {};
    try {
      body = (await res.json()) as Partial<ErrorResponse>;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(res.status, body);
  }

  return (await res.json()) as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return requestJSON<AuthStatusResponse>('/auth/status');
}

export async function fetchKingdom(username: string, lang: Language, year?: number): Promise<KingdomResponse> {
  const u = encodeURIComponent(username.trim());
  const yParam = year ? `&year=${year}` : '';
  return requestJSON<KingdomResponse>(`/kingdoms/${u}?lang=${lang}${yParam}`);
}

export async function syncKingdom(
  username: string,
  lang: Language,
  opts?: { includePrivate?: boolean; hidePrivateNames?: boolean }
): Promise<KingdomResponse> {
  const u = encodeURIComponent(username.trim());
  return requestJSON<KingdomResponse>(`/kingdoms/${u}/sync`, {
    method: 'POST',
    body: JSON.stringify({
      lang,
      includePrivate: opts?.includePrivate ?? false,
      hidePrivateNames: opts?.hidePrivateNames ?? true,
    }),
  });
}
