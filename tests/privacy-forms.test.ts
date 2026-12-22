import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decryptPayload,
  encryptPayload,
  PLACEHOLDER_PRIVACY_SECRET,
  resolvePrivacySecret,
  VAULT_KEY_FILENAME,
} from '../server/core/crypto.js';
import { AppError } from '../server/core/security.js';
import { createStore, type CampusStore } from '../server/core/storage.js';
import {
  isAllowedWebhookUrl,
  maskFieldValue,
  parseIsoDateStrict,
  submitPrivateForm,
} from '../server/modules/privacyForms/index.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const TEST_SECRET = 'suet-test-encryption-secret-key-0123456789abcdef';
const tempDirs: string[] = [];

function createTempDir(prefix = 'suet-privacy-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createIsolatedStore(): { store: CampusStore; dir: string } {
  const dir = createTempDir();
  const store = createStore({
    rootDir: REPO_ROOT,
    dataDir: path.join(REPO_ROOT, 'data'),
    runtimeDir: path.join(dir, 'runtime'),
    vaultDir: path.join(dir, 'vault'),
    secret: TEST_SECRET,
    isSmokeTest: true,
  });
  return { store, dir };
}

function validLeaveValues(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    studentName: '林同学',
    studentId: '2026010123',
    phone: '13812345678',
    leaveType: '病假',
    startDate: '2026-09-10',
    endDate: '2026-09-11',
    emergencyPhone: '13987654321',
    reason: '校医院诊断急性上呼吸道感染，建议休息两天',
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Privacy Crypto: AES-256-GCM + scrypt + AAD & Production Key Policy', () => {
  it('performs AES-256-GCM + scrypt + AAD encrypt/decrypt roundtrip with unique IVs and salts', () => {
    const payload = { studentName: '张三', idCard: '32010620080101481X', phone: '13812345678' };
    const first = encryptPayload(payload, {
      secret: TEST_SECRET,
      formId: 'financial_aid_precheck',
      receiptNo: 'XY-20261222-AAAA',
    });
    const second = encryptPayload(payload, {
      secret: TEST_SECRET,
      formId: 'financial_aid_precheck',
      receiptNo: 'XY-20261222-AAAA',
    });

    expect(first.envelope.v).toBe(2);
    expect(first.envelope.alg).toBe('aes-256-gcm');
    expect(first.envelope.kdf).toBe('scrypt');
    expect(first.envelope.salt).toHaveLength(32); // 16 bytes hex
    expect(first.envelope.iv).toHaveLength(24); // 12 bytes hex
    expect(first.envelope.aad).toBe('financial_aid_precheck:XY-20261222-AAAA');
    expect(first.envelope.iv).not.toBe(second.envelope.iv);
    expect(first.envelope.salt).not.toBe(second.envelope.salt);
    expect(first.envelope.ciphertext).not.toBe(second.envelope.ciphertext);

    const decrypted = decryptPayload(first.envelope, {
      secret: TEST_SECRET,
      expectedAad: 'financial_aid_precheck:XY-20261222-AAAA',
    });
    expect(decrypted).toEqual(payload);
  });

  it('rejects authTag tamper, ciphertext tamper, AAD mismatch, and wrong secret', () => {
    const { envelope } = encryptPayload(
      { idCard: '32010620080101481X' },
      { secret: TEST_SECRET, formId: 'leave_request', receiptNo: 'XY-20261222-BBBB' }
    );

    // Tamper authTag
    const badTag = (envelope.authTag[0] === 'a' ? 'b' : 'a') + envelope.authTag.slice(1);
    expect(() =>
      decryptPayload({ ...envelope, authTag: badTag }, { secret: TEST_SECRET })
    ).toThrow();

    // Tamper ciphertext
    const rawCipher = Buffer.from(envelope.ciphertext, 'base64');
    rawCipher[0] ^= 0xff;
    expect(() =>
      decryptPayload(
        { ...envelope, ciphertext: rawCipher.toString('base64') },
        { secret: TEST_SECRET }
      )
    ).toThrow();

    // AAD mismatch
    expect(() =>
      decryptPayload(envelope, {
        secret: TEST_SECRET,
        expectedAad: 'leave_request:XY-20261222-CCCC',
      })
    ).toThrow();

    // Envelope AAD tampered directly
    expect(() =>
      decryptPayload({ ...envelope, aad: 'other:receipt' }, { secret: TEST_SECRET })
    ).toThrow();

    // Wrong secret
    expect(() =>
      decryptPayload(envelope, { secret: 'wrong-secret-0123456789abcdef0123456789' })
    ).toThrow();
  });

  it('remains backward-compatible when decrypting legacy v1 AES-256-GCM envelopes', () => {
    const key = crypto.createHash('sha256').update(TEST_SECRET).digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify({ studentName: '旧版记录' });
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

    const legacyEnvelope = {
      iv: iv.toString('hex'),
      authTag: cipher.getAuthTag().toString('hex'),
      ciphertext: encrypted.toString('base64'),
    };
    expect(decryptPayload(legacyEnvelope, { secret: TEST_SECRET })).toEqual({
      studentName: '旧版记录',
    });
  });

  it('fails fast in NODE_ENV=production when secret is missing, < 32 chars, or placeholder', () => {
    const vaultDir = path.join(createTempDir(), 'vault');

    expect(() =>
      resolvePrivacySecret({ nodeEnv: 'production', secret: '', vaultDir })
    ).toThrow(/PRIVACY_ENCRYPTION_SECRET/);

    expect(() =>
      resolvePrivacySecret({ nodeEnv: 'production', secret: 'too-short-secret-12345', vaultDir })
    ).toThrow(/PRIVACY_ENCRYPTION_SECRET/);

    expect(() =>
      resolvePrivacySecret({
        nodeEnv: 'production',
        secret: PLACEHOLDER_PRIVACY_SECRET,
        vaultDir,
      })
    ).toThrow(/PRIVACY_ENCRYPTION_SECRET/);

    expect(
      resolvePrivacySecret({ nodeEnv: 'production', secret: TEST_SECRET, vaultDir })
    ).toBe(TEST_SECRET);
  });

  it('auto-generates and persists a 0600 vault key in dev/smoke mode when secret is unset', () => {
    const vaultDir = path.join(createTempDir(), 'vault');
    const generated1 = resolvePrivacySecret({
      nodeEnv: 'development',
      secret: PLACEHOLDER_PRIVACY_SECRET,
      vaultDir,
    });
    const generated2 = resolvePrivacySecret({
      nodeEnv: 'development',
      secret: '',
      vaultDir,
    });

    expect(generated1).toHaveLength(64);
    expect(generated1).toBe(generated2);
    expect(generated1).not.toBe(PLACEHOLDER_PRIVACY_SECRET);

    const keyPath = path.join(vaultDir, VAULT_KEY_FILENAME);
    expect(fs.existsSync(keyPath)).toBe(true);
    if (process.platform !== 'win32') {
      const mode = fs.statSync(keyPath).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });
});

describe('Privacy Forms: Validation, Date Regression, Approval Tiers, Pollution & Webhook', () => {
  it('strictly validates ISO dates and prevents NaN 天 regression', async () => {
    expect(parseIsoDateStrict('2026-09-10')).not.toBeNull();
    expect(parseIsoDateStrict('2026-02-30')).toBeNull();
    expect(parseIsoDateStrict('2026-13-01')).toBeNull();
    expect(parseIsoDateStrict('not-a-date')).toBeNull();
    expect(parseIsoDateStrict('2026/09/10')).toBeNull();

    const { store } = createIsolatedStore();
    const invalidDates = ['not-a-date', '2026-02-30', '2026-99-99', '2026/09/10'];
    for (const bad of invalidDates) {
      await expect(
        submitPrivateForm(
          { formId: 'leave_request', cohort: '2026级新生', values: validLeaveValues({ startDate: bad }) },
          { store, secret: TEST_SECRET }
        )
      ).rejects.toThrow(AppError);
    }

    // End date before start date
    await expect(
      submitPrivateForm(
        {
          formId: 'leave_request',
          cohort: '2026级新生',
          values: validLeaveValues({ startDate: '2026-09-15', endDate: '2026-09-10' }),
        },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/结束日期不能早于开始日期/);
  });

  it('validates required fields, phone format, ID card format, and option enums', async () => {
    const { store } = createIsolatedStore();

    // Missing required field
    await expect(
      submitPrivateForm(
        { formId: 'leave_request', cohort: '2026级新生', values: validLeaveValues({ studentName: '' }) },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/必填项/);

    // Invalid phone
    await expect(
      submitPrivateForm(
        { formId: 'leave_request', cohort: '2026级新生', values: validLeaveValues({ phone: '12345' }) },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/手机号/);

    // Invalid radio option
    await expect(
      submitPrivateForm(
        { formId: 'leave_request', cohort: '2026级新生', values: validLeaveValues({ leaveType: '随便假' }) },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/选项无效/);

    // Invalid ID card
    await expect(
      submitPrivateForm(
        {
          formId: 'financial_aid_precheck',
          cohort: '2026级新生',
          values: {
            studentName: '王同学',
            studentId: '2026010999',
            idCard: '320106200813451234',
            phone: '13812345678',
            difficultyCategory: '城乡低保 / 特困供养 / 孤儿',
            familyDetail: '测试情况说明',
          },
        },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/身份证号格式不正确/);
  });

  it('computes accurate approval hints for 1-3, 4-7, and 8+ day leave requests', async () => {
    const { store } = createIsolatedStore();

    // 1-3 days (3 days病假 -> 诊断证明书)
    const r3 = await submitPrivateForm(
      {
        formId: 'leave_request',
        cohort: '2026级新生',
        values: validLeaveValues({ startDate: '2026-09-10', endDate: '2026-09-12', leaveType: '病假' }),
      },
      { store, secret: TEST_SECRET }
    );
    expect(r3.record.maskedFields['核算请假天数']).toBe('3 天');
    expect(r3.record.maskedFields['核算请假天数']).not.toContain('NaN');
    expect(r3.approvalHint).toContain('年级辅导员');
    expect(r3.approvalHint).toContain('诊断证明书');
    expect(r3.record.llmExposed).toBe(false);

    // 4-7 days
    const r5 = await submitPrivateForm(
      {
        formId: 'leave_request',
        cohort: '2026级新生',
        values: validLeaveValues({ startDate: '2026-09-10', endDate: '2026-09-14', leaveType: '事假' }),
      },
      { store, secret: TEST_SECRET }
    );
    expect(r5.record.maskedFields['核算请假天数']).toBe('5 天');
    expect(r5.approvalHint).toContain('分管副书记');

    // 8+ days
    const r10 = await submitPrivateForm(
      {
        formId: 'leave_request',
        cohort: '2026级新生',
        values: validLeaveValues({ startDate: '2026-09-10', endDate: '2026-09-19', leaveType: '病假' }),
      },
      { store, secret: TEST_SECRET }
    );
    expect(r10.record.maskedFields['核算请假天数']).toBe('10 天');
    expect(r10.approvalHint).toContain('学生工作部及教务处联合审批');
  });

  it('blocks prototype pollution keys (__proto__, constructor, prototype) and non-plain objects', async () => {
    const { store } = createIsolatedStore();
    const pollutedPayload = JSON.parse(
      '{"__proto__":{"pollutedProp":"yes"},"studentName":"林同学"}'
    ) as Record<string, unknown>;

    await expect(
      submitPrivateForm(
        { formId: 'leave_request', cohort: '2026级新生', values: pollutedPayload },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/非法字段名/);

    await expect(
      submitPrivateForm(
        {
          formId: 'leave_request',
          cohort: '2026级新生',
          values: { constructor: 'bad', studentName: '林同学' },
        },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/非法字段名/);

    await expect(
      submitPrivateForm(
        { formId: 'leave_request', cohort: '2026级新生', values: [] as unknown as Record<string, unknown> },
        { store, secret: TEST_SECRET }
      )
    ).rejects.toThrow(/必须为对象/);

    expect(({} as Record<string, unknown>).pollutedProp).toBeUndefined();
  });

  it('enforces https:// on external webhooks, sends only masked data, and falls back on timeout', async () => {
    expect(isAllowedWebhookUrl('https://hook.campus.edu.cn/forms')).toBe(true);
    expect(isAllowedWebhookUrl('http://hook.campus.edu.cn/forms')).toBe(false);
    expect(isAllowedWebhookUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedWebhookUrl('not-a-url')).toBe(false);

    const { store } = createIsolatedStore();
    const idCard = '32010620080101481X';
    const phone = '13812345678';
    const aidValues = {
      studentName: '陈同学',
      studentId: '2026010888',
      idCard,
      phone,
      difficultyCategory: '城乡低保 / 特困供养 / 孤儿',
      familyDetail: '家里务农且有重病医疗开销',
    };

    // 1. Rejects non-HTTPS webhook without calling fetcher
    const httpFetcher = vi.fn();
    const resHttp = await submitPrivateForm(
      { formId: 'financial_aid_precheck', cohort: '2026级新生', values: aidValues },
      {
        store,
        secret: TEST_SECRET,
        webhookUrl: 'http://insecure.example.test/webhook',
        fetcher: httpFetcher,
      }
    );
    expect(httpFetcher).not.toHaveBeenCalled();
    expect(resHttp.record.syncStatus).toBe('local_encrypted');
    expect(resHttp.record.llmExposed).toBe(false);

    // 2. HTTPS webhook success receives ONLY masked fields (zero plaintext PII)
    let postedBody = '';
    const httpsFetcher = vi.fn(async (_url, init) => {
      postedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const resHttps = await submitPrivateForm(
      { formId: 'financial_aid_precheck', cohort: '2026级新生', values: aidValues },
      {
        store,
        secret: TEST_SECRET,
        webhookUrl: 'https://secure.example.test/webhook',
        externalPlatformName: '学院内网资助系统',
        fetcher: httpsFetcher,
      }
    );
    expect(httpsFetcher).toHaveBeenCalledTimes(1);
    expect(resHttps.record.syncStatus).toBe('webhook_synced');
    expect(postedBody).not.toContain(idCard);
    expect(postedBody).not.toContain(phone);
    expect(postedBody).not.toContain('家里务农');
    expect(postedBody).toContain('3201**********481X');
    expect(postedBody).toContain('138****5678');

    // 3. HTTPS webhook timeout falls back cleanly to local_encrypted
    const timeoutFetcher = vi.fn(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Timeout', 'AbortError'));
          });
        })
    );
    const resTimeout = await submitPrivateForm(
      { formId: 'financial_aid_precheck', cohort: '2026级新生', values: aidValues },
      {
        store,
        secret: TEST_SECRET,
        webhookUrl: 'https://slow.example.test/webhook',
        webhookTimeoutMs: 25,
        fetcher: timeoutFetcher,
      }
    );
    expect(timeoutFetcher).toHaveBeenCalledTimes(1);
    expect(resTimeout.record.syncStatus).toBe('local_encrypted');
  });

  it('masks fields according to maskType', () => {
    expect(
      maskFieldValue('32010620080101481X', {
        key: 'idCard',
        label: '身份证号',
        type: 'text',
        required: true,
        isSensitive: true,
        maskType: 'idCard',
      })
    ).toBe('3201**********481X');
    expect(
      maskFieldValue('2026010123', {
        key: 'studentId',
        label: '学号',
        type: 'text',
        required: true,
        isSensitive: true,
        maskType: 'studentId',
      })
    ).toBe('2026****23');
    expect(
      maskFieldValue('敏感说明内容', {
        key: 'reason',
        label: '说明',
        type: 'textarea',
        required: true,
        isSensitive: true,
        maskType: 'sensitiveText',
      })
    ).toContain('已加密隐藏');
  });
});
