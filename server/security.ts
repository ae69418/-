import crypto from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  if (!secret || !storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(secret, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateStudentCode(length = 8): string {
  const finalLength = Math.max(8, length);
  let code = '';
  for (let i = 0; i < finalLength; i++) {
    const idx = crypto.randomInt(0, CODE_ALPHABET.length);
    code += CODE_ALPHABET[idx];
  }
  return code;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB server hard limit after client compression
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // 4 MB max for PDF/study library/homework attachments

export interface ValidatedImageUpload {
  buffer: Buffer;
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface ValidatedFileUpload {
  buffer: Buffer;
  ext: 'jpg' | 'png' | 'webp' | 'pdf';
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
}

function checkImageMagicBytes(buffer: Buffer, mime: string): boolean {
  const isJpeg =
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (mime === 'image/jpeg') return isJpeg;
  if (mime === 'image/png') return isPng;
  if (mime === 'image/webp') return isWebp;
  return false;
}

export function validateImageDataUrl(dataUrl: string): ValidatedImageUpload {
  if (typeof dataUrl !== 'string') {
    throw new Error('صيغة الملف غير صالحة.');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('يُسمح برفع ملفات الصور فقط (JPG، PNG، WebP).');
  }
  const mime = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    throw new Error('نوع الصورة غير مدعوم.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('حجم الصورة يتجاوز الحد المسموح به (2 ميجابايت).');
  }

  if (checkImageMagicBytes(buffer, mime)) {
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    return { buffer, ext, mime };
  }

  throw new Error('محتوى الملف لا يطابق صيغة صورة صالحة.');
}

export function validateDocumentOrImageDataUrl(dataUrl: string): ValidatedFileUpload {
  if (typeof dataUrl !== 'string') {
    throw new Error('صيغة الملف غير صالحة.');
  }
  const match = dataUrl.match(
    /^data:(application\/pdf|image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/,
  );
  if (!match) {
    throw new Error('يُسمح فقط برفع ملفات PDF أو الصور (JPG، PNG، WebP).');
  }
  const mime = match[1] as ValidatedFileUpload['mime'];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_DOCUMENT_BYTES) {
    throw new Error('حجم الملف يتجاوز الحد المسموح به (4 ميجابايت).');
  }

  if (mime === 'application/pdf') {
    const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    if (!isPdf) {
      throw new Error('محتوى الملف لا يطابق صيغة PDF صالحة.');
    }
    return { buffer, ext: 'pdf', mime };
  }

  if (checkImageMagicBytes(buffer, mime)) {
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    return { buffer, ext, mime };
  }

  throw new Error('محتوى الملف لا يطابق الصيغة المعلنة.');
}

export function generateVaultKey(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function encryptVaultText(plainText: string, hexKey: string): string {
  if (!plainText || !hexKey || hexKey.length !== 64) return '';
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptVaultText(cipherText: string | undefined, hexKey: string): string {
  if (!cipherText || !hexKey || hexKey.length !== 64) return '';
  const parts = cipherText.split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const key = Buffer.from(hexKey, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('تعذر جلب مفاتيح التحقق من Google.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number.parseInt(maxAgeMatch[1], 10)) : 3600;
  cachedCerts = { certs, expiresAt: now + maxAgeSec * 1000 };
  return certs;
}

function decodeJwtSegment<T>(segment: string): T {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const json = Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    throw new Error('صيغة رمز Firebase غير صالحة.');
  }
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string,
): Promise<VerifiedFirebaseToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('رمز تحقق Firebase مفقود.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('صيغة رمز Firebase غير صالحة.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtSegment<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeJwtSegment<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    header.alg !== 'RS256' ||
    !header.kid ||
    payload.aud !== expectedProjectId ||
    payload.iss !== `https://securetoken.google.com/${expectedProjectId}` ||
    !payload.sub ||
    typeof payload.sub !== 'string' ||
    payload.sub.length > 128 ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec - 30 ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    throw new Error('انتهت صلاحية جلسة Firebase أو الرمز غير مطابق للمشروع.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('مفتاح توقيع Firebase غير صالح.');
  }

  const sigNorm = sigB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigPad = (4 - (sigNorm.length % 4)) % 4;
  const signature = Buffer.from(sigNorm + '='.repeat(sigPad), 'base64');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  if (!verifier.verify(pem, signature)) {
    throw new Error('فشل التحقق من توقيع جلسة Firebase.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' ? payload.name : '',
  };
}

