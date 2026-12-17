const AUTH_TOKEN_KEY = 'madrasati_auth_token';

function readStoredToken(): string | null {
  try {
    return (
      localStorage.getItem(AUTH_TOKEN_KEY) ||
      sessionStorage.getItem(AUTH_TOKEN_KEY) ||
      null
    );
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
      sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

let inMemoryToken: string | null = readStoredToken();
let onUnauthorizedHandler: (() => void) | null = null;
let postMutationSyncHook:
  | ((path: string, method: string) => Promise<void>)
  | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
  writeStoredToken(token);
}

export function getAuthToken(): string | null {
  if (!inMemoryToken) {
    inMemoryToken = readStoredToken();
  }
  return inMemoryToken;
}

export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorizedHandler = fn;
}

export function setPostMutationSyncHook(
  fn: ((path: string, method: string) => Promise<void>) | null,
): void {
  postMutationSyncHook = fn;
}

export class ApiError extends Error {
  public status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_SYNC_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/sync-from-cloud',
  '/api/auth/firebase-resume',
  '/api/auth/platform-setup',
  '/api/admin/vault/restore',
  '/api/uploads',
  '/api/files/upload',
]);

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const activeToken = getAuthToken();
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      'تعذر الاتصال بالخادم، يرجى التحقق من شبكة الإنترنت والمحاولة مجدداً.',
      0,
    );
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    if (res.status === 401 && activeToken && onUnauthorizedHandler) {
      setAuthToken(null);
      onUnauthorizedHandler();
    }
    const errMsg =
      (data && typeof data.error === 'string' && data.error) ||
      'حدث خطأ غير متوقع، يرجى المحاولة مجدداً.';
    throw new ApiError(errMsg, res.status);
  }

  const method = (options.method || 'GET').toUpperCase();
  const basePath = path.split('?')[0];
  if (
    MUTATION_METHODS.has(method) &&
    !SKIP_SYNC_PATHS.has(basePath) &&
    postMutationSyncHook
  ) {
    await postMutationSyncHook(basePath, method);
  }

  return data as T;
}
