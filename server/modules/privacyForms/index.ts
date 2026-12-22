import crypto from 'node:crypto';
import type { FormField, FormSchema, FormSubmissionRecord } from '../../../shared/types.js';
import type { CampusStore } from '../../core/storage.js';
import { encryptPayload } from '../../core/crypto.js';
import { AppError } from '../../core/security.js';

export interface SubmitFormInput {
  formId: string;
  cohort: string;
  values: Record<string, unknown>;
}

export interface SubmitFormResult {
  record: FormSubmissionRecord;
  approvalHint?: string;
}

export interface PrivacyFormDeps {
  store: CampusStore;
  secret?: string;
  webhookUrl?: string;
  externalPlatformName?: string;
  webhookTimeoutMs?: number;
  fetcher?: typeof fetch;
}

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const CHINA_PHONE_REGEX = /^1[3-9]\d{9}$/;
const CHINA_ID_CARD_REGEX =
  /^[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]$/;

const MAX_STANDARD_FIELD_LENGTH = 200;
const MAX_TEXTAREA_FIELD_LENGTH = 2000;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 8000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasForbiddenKeys(obj: Record<string, unknown>): boolean {
  const keys = Object.getOwnPropertyNames(obj);
  return keys.some((key) => FORBIDDEN_OBJECT_KEYS.has(key));
}

export function parseIsoDateStrict(raw: string): Date | null {
  const match = raw.match(ISO_DATE_REGEX);
  if (!match) return null;

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function isAllowedWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function maskFieldValue(value: string, field: FormField): string {
  const v = value.trim();
  if (!v) return '—';
  switch (field.maskType) {
    case 'idCard':
      return v.length >= 10 ? `${v.slice(0, 4)}**********${v.slice(-4)}` : '******************';
    case 'phone':
      return v.length >= 7 ? `${v.slice(0, 3)}****${v.slice(-4)}` : '***-****';
    case 'studentId':
      return v.length >= 6 ? `${v.slice(0, 4)}****${v.slice(-2)}` : '******';
    case 'sensitiveText':
      return `已加密隐藏（共 ${v.length} 字，仅授权辅导员可见）`;
    default:
      return v;
  }
}

/**
 * 独立于聊天与大模型的加密表单提交通道：
 * 1. 严格校验字段类型、原型污染键、长度上限、日期与证件格式；
 * 2. 使用 AES-256-GCM + scrypt + AAD（formId:receiptNo）加密落盘至私有保险箱；
 * 3. 可选同步至外部 HTTPS Webhook（仅传脱敏摘要，8s 超时熔断并回退本地归档）。
 */
export async function submitPrivateForm(
  input: SubmitFormInput,
  deps: PrivacyFormDeps
): Promise<SubmitFormResult> {
  if (!input || typeof input.formId !== 'string' || !input.formId.trim()) {
    throw new AppError('表单标识无效', 400);
  }
  if (!isPlainObject(input.values)) {
    throw new AppError('表单字段参数必须为对象', 400);
  }
  if (hasForbiddenKeys(input.values)) {
    throw new AppError('表单参数包含非法字段名', 400);
  }

  const schema: FormSchema | undefined = deps.store.forms.find((f) => f.id === input.formId);
  if (!schema) {
    throw new AppError('未找到对应的流程表单配置', 400);
  }

  const cleanValues: Record<string, string> = {};
  const maskedFields: Record<string, string> = {};

  for (const field of schema.fields) {
    const rawValue = Object.prototype.hasOwnProperty.call(input.values, field.key)
      ? input.values[field.key]
      : '';

    if (rawValue !== undefined && rawValue !== null && typeof rawValue !== 'string') {
      throw new AppError(`${field.label}格式无效`, 400);
    }

    const rawVal = (rawValue ?? '').trim();
    const maxLen =
      field.type === 'textarea' ? MAX_TEXTAREA_FIELD_LENGTH : MAX_STANDARD_FIELD_LENGTH;
    if (rawVal.length > maxLen) {
      throw new AppError(`${field.label}长度不能超过 ${maxLen} 字符`, 400);
    }

    if (field.required && !rawVal) {
      throw new AppError(`请填写必填项：${field.label}`, 400);
    }

    if (
      rawVal &&
      (field.type === 'select' || field.type === 'radio') &&
      Array.isArray(field.options) &&
      field.options.length > 0 &&
      !field.options.includes(rawVal)
    ) {
      throw new AppError(`${field.label}选项无效`, 400);
    }

    if (rawVal && field.type === 'date' && !parseIsoDateStrict(rawVal)) {
      throw new AppError(`${field.label}格式不正确，请填写有效的 YYYY-MM-DD 日期`, 400);
    }

    if (rawVal && field.maskType === 'phone' && !CHINA_PHONE_REGEX.test(rawVal)) {
      throw new AppError(`${field.label}格式不正确，请输入 11 位大陆手机号`, 400);
    }

    if (rawVal && field.maskType === 'idCard' && !CHINA_ID_CARD_REGEX.test(rawVal)) {
      throw new AppError('身份证号格式不正确，请核对 18 位居民身份证号', 400);
    }

    cleanValues[field.key] = rawVal;
    maskedFields[field.label] = maskFieldValue(rawVal, field);
  }

  // 请假单核算天数并按 2026 现行分级审批规则生成提示
  let approvalHint: string | undefined;
  if (schema.id === 'leave_request' && cleanValues.startDate && cleanValues.endDate) {
    const start = parseIsoDateStrict(cleanValues.startDate);
    const end = parseIsoDateStrict(cleanValues.endDate);
    if (!start || !end) {
      throw new AppError('请填写有效的开始日期与结束日期（格式：YYYY-MM-DD）', 400);
    }
    if (end.getTime() < start.getTime()) {
      throw new AppError('结束日期不能早于开始日期', 400);
    }
    const days = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      throw new AppError('请假天数超出有效范围（1 至 365 天）', 400);
    }

    maskedFields['核算请假天数'] = `${days} 天`;
    if (days <= 3) {
      approvalHint = `核算请假 ${days} 天（1～3 天）：按 2026 现行规定由年级辅导员直接审批；${
        cleanValues.leaveType === '病假' && days >= 3
          ? '因病假满 3 天，请附校医院或二级甲等及以上医院正式诊断证明书。'
          : '返校后须在 24 小时内办理销假。'
      }`;
    } else if (days <= 7) {
      approvalHint = `核算请假 ${days} 天（4～7 天）：按 2026 现行规定须经辅导员初审，再由学院分管副书记审批。`;
    } else {
      approvalHint = `核算请假 ${days} 天（8 天及以上）：须经学院审核后报学生工作部及教务处联合审批（单次事假原则上不超过 7 天）。`;
    }
  }

  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  const receiptNo = `XY-${datePart}-${randPart}`;

  // AES-256-GCM + scrypt + AAD 加密落盘，绝不经由大模型
  const secret = deps.secret ?? deps.store.getEncryptionSecret();
  const encrypted = encryptPayload(cleanValues, {
    secret,
    formId: schema.id,
    receiptNo,
  });

  // 外部平台 HTTPS Webhook 同步位（仅发送脱敏字段与加密摘要，8 秒超时）
  const webhookUrl = (deps.webhookUrl ?? process.env.EXTERNAL_PLATFORM_WEBHOOK_URL ?? '').trim();
  const externalPlatformName =
    (deps.externalPlatformName ?? process.env.EXTERNAL_PLATFORM_NAME ?? '').trim() ||
    '暂未对接（本地 AES-256-GCM 加密归档）';
  let syncStatus: 'local_encrypted' | 'webhook_synced' = 'local_encrypted';

  if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
    const fetcher = deps.fetcher ?? globalThis.fetch;
    const timeoutMs = deps.webhookTimeoutMs ?? DEFAULT_WEBHOOK_TIMEOUT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetcher(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'campus_form_submitted',
          receiptNo,
          formId: schema.id,
          formTitle: schema.title,
          cohort: input.cohort,
          maskedFields,
          encryptedDigest: encrypted.digest,
          submittedAt: now.toISOString(),
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        syncStatus = 'webhook_synced';
      }
    } catch {
      syncStatus = 'local_encrypted';
    } finally {
      clearTimeout(timeout);
    }
  }

  const record: FormSubmissionRecord = {
    id: `sub-${crypto.randomUUID().slice(0, 8)}`,
    receiptNo,
    formId: schema.id,
    formTitle: schema.title,
    cohort: input.cohort,
    submittedAt: now.toISOString(),
    maskedFields,
    encryptedDigest: `AES256-GCM#${encrypted.digest}`,
    llmExposed: false,
    syncStatus,
    syncTarget: externalPlatformName,
    requiredMaterials: schema.requiredMaterials,
  };

  deps.store.addSubmission({
    record,
    encryptedPayload: encrypted.envelope,
  });

  return { record, approvalHint };
}
