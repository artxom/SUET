import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_PLACEHOLDER_PRIVACY_SECRET } from './config.js';

export const PLACEHOLDER_PRIVACY_SECRET = DEFAULT_PLACEHOLDER_PRIVACY_SECRET;
export const MIN_PRIVACY_SECRET_LENGTH = 32;
export const VAULT_KEY_FILENAME = '.vault.key';

export interface EncryptedPayloadV2 {
  v: 2;
  alg: 'aes-256-gcm';
  kdf: 'scrypt';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  aad: string;
}

export interface LegacyEncryptedPayloadV1 {
  v?: 1;
  iv: string;
  authTag: string;
  ciphertext: string;
}

export type EncryptedPayload = EncryptedPayloadV2 | LegacyEncryptedPayloadV1;

export interface ResolvePrivacySecretOptions {
  secret?: string;
  nodeEnv?: string;
  vaultDir: string;
  isSmokeTest?: boolean;
}

export interface EncryptPayloadOptions {
  secret: string;
  formId: string;
  receiptNo: string;
}

export interface DecryptPayloadOptions {
  secret: string;
  expectedAad?: string;
}

export function isWeakOrPlaceholderSecret(secret: string | undefined): boolean {
  const trimmed = (secret || '').trim();
  return (
    trimmed.length < MIN_PRIVACY_SECRET_LENGTH || trimmed === PLACEHOLDER_PRIVACY_SECRET
  );
}

function tryChmod(targetPath: string, mode: number): void {
  try {
    fs.chmodSync(targetPath, mode);
  } catch {
    // Windows filesystems may ignore POSIX chmod bits
  }
}

function writeVaultKeyAtomic(keyPath: string, keyValue: string): void {
  const dir = path.dirname(keyPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    tryChmod(dir, 0o700);
  }
  const tmpPath = path.join(
    dir,
    `.${path.basename(keyPath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  try {
    fs.writeFileSync(tmpPath, `${keyValue}\n`, { encoding: 'utf8', mode: 0o600 });
    tryChmod(tmpPath, 0o600);
    fs.renameSync(tmpPath, keyPath);
    tryChmod(keyPath, 0o600);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup failure
    }
    throw err;
  }
}

/**
 * 解析并校验隐私表单加密密钥：
 * - 生产环境（非 --smoke-test）强制要求显式配置 >= 32 字符非占位密钥，否则快速失败；
 * - 开发/演示/冒烟模式未配置或为占位值时，自动生成 32 字节随机密钥并持久化至 <vaultDir>/.vault.key（权限 0600）。
 */
export function resolvePrivacySecret(options: ResolvePrivacySecretOptions): string {
  const trimmed = (options.secret || '').trim();
  const isProd = (options.nodeEnv || 'development').trim() === 'production';

  if (isProd && !options.isSmokeTest) {
    if (isWeakOrPlaceholderSecret(trimmed)) {
      throw new Error(
        '生产环境必须配置 PRIVACY_ENCRYPTION_SECRET（不少于 32 字符且不能使用默认占位密钥）'
      );
    }
    return trimmed;
  }

  if (!isWeakOrPlaceholderSecret(trimmed)) {
    return trimmed;
  }

  const keyPath = path.join(options.vaultDir, VAULT_KEY_FILENAME);
  if (fs.existsSync(keyPath)) {
    const existing = fs.readFileSync(keyPath, 'utf8').trim();
    if (!isWeakOrPlaceholderSecret(existing)) {
      tryChmod(keyPath, 0o600);
      return existing;
    }
  }

  const generated = crypto.randomBytes(32).toString('hex');
  writeVaultKeyAtomic(keyPath, generated);
  return generated;
}

export function buildPayloadAad(formId: string, receiptNo: string): string {
  return `${formId}:${receiptNo}`;
}

export function encryptPayload(
  payload: Record<string, string>,
  options: EncryptPayloadOptions
): { envelope: EncryptedPayloadV2; digest: string } {
  if (!options.secret || options.secret.trim().length < MIN_PRIVACY_SECRET_LENGTH) {
    throw new Error('加密密钥无效或长度不足 32 字符');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(options.secret, salt, 32);
  const aad = buildPayloadAad(options.formId, options.receiptNo);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));

  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const digest = crypto.createHash('sha256').update(encrypted).digest('hex').slice(0, 16);

  return {
    envelope: {
      v: 2,
      alg: 'aes-256-gcm',
      kdf: 'scrypt',
      salt: salt.toString('hex'),
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      ciphertext: encrypted.toString('base64'),
      aad,
    },
    digest,
  };
}

function isV2Payload(envelope: EncryptedPayload): envelope is EncryptedPayloadV2 {
  return (
    envelope.v === 2 ||
    ('salt' in envelope && typeof envelope.salt === 'string' && 'aad' in envelope)
  );
}

export function decryptPayload(
  envelope: EncryptedPayload,
  options: DecryptPayloadOptions
): Record<string, string> {
  if (!options.secret) {
    throw new Error('解密密钥缺失');
  }

  if (isV2Payload(envelope)) {
    if (options.expectedAad && envelope.aad !== options.expectedAad) {
      throw new Error('密文 AAD 校验不匹配');
    }
    const aadToVerify = options.expectedAad ?? envelope.aad;
    const salt = Buffer.from(envelope.salt, 'hex');
    const iv = Buffer.from(envelope.iv, 'hex');
    const authTag = Buffer.from(envelope.authTag, 'hex');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

    const key = crypto.scryptSync(options.secret, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(aadToVerify, 'utf8'));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted) as Record<string, string>;
  }

  // Backward-compatible legacy v1 payload decryption (SHA-256 KDF, no AAD)
  const key = crypto.createHash('sha256').update(options.secret).digest();
  const iv = Buffer.from(envelope.iv, 'hex');
  const authTag = Buffer.from(envelope.authTag, 'hex');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as Record<string, string>;
}
