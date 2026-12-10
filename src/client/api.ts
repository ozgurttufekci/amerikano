/** Calls to the server. Every failure becomes an ApiFault with a code the UI can word. */

import type {
  ApiErrorCode,
  ApiFailure,
  Command,
  CommandResponse,
  HealthResponse,
  InfoResponse,
  JoinResponse,
  RoomInfo,
  Snapshot,
} from '../protocol';

export type FaultCode = ApiErrorCode | 'network';

export class ApiFault extends Error {
  readonly code: FaultCode;

  constructor(code: FaultCode) {
    super(code);
    this.name = 'ApiFault';
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiFault('network');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiFault(response.ok ? 'server_error' : 'network');
  }
  const failed = body as Partial<ApiFailure>;
  if (!response.ok || failed.ok === false) throw new ApiFault(failed.error ?? 'server_error');
  return body as T;
}

const post = (body: unknown, token?: string): RequestInit => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

export function createRoom(name: string): Promise<JoinResponse> {
  return request('/api/rooms', post({ name }));
}

export function joinRoom(code: string, name: string): Promise<JoinResponse> {
  return request(`/api/rooms/${code}/join`, post({ name }));
}

export async function roomInfo(code: string): Promise<RoomInfo> {
  return (await request<InfoResponse>(`/api/rooms/${code}`)).room;
}

export async function sendCommand(
  code: string,
  token: string,
  command: Command,
): Promise<Snapshot | null> {
  return (await request<CommandResponse>(`/api/rooms/${code}/actions`, post(command, token)))
    .snapshot;
}

/** With `deep`, the server also checks that updates travel through its storage and back. */
export function health(deep = false): Promise<HealthResponse> {
  return request(deep ? '/api/health?deep=1' : '/api/health');
}
