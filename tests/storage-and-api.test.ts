import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AuditLogEntry,
  ChatResponse,
  CollegeConfig,
  FormSubmissionRecord,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '../shared/types.js';
import { createApp } from '../server/app.js';
import { VAULT_KEY_FILENAME } from '../server/core/crypto.js';
import { createErrorHandler } from '../server/core/security.js';
import { createStore, writeJsonAtomic } from '../server/core/storage.js';
import { APP_VERSION, DATA_SCHEMA_VERSION } from '../server/core/version.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-api-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startServer(app: ReturnType<typeof express>): Promise<string> {
  const server = await new Promise<ReturnType<ReturnType<typeof express>['listen']>>(
    (resolve, reject) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
      srv.on('error', reject);
    }
  );
  activeServers.push(server);
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Storage Layer: Atomic Write & Three-Layer Physical Separation', () => {
  it('writes UTF-8 JSON atomically without leaving leftover .tmp files', () => {
    const dir = createTempDir();
    const target = path.join(dir, 'nested', 'state.json');

    writeJsonAtomic(target, { name: '示范学院', count: 42 });
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8')) as { name: string; count: number };
    expect(parsed).toEqual({ name: '示范学院', count: 42 });

    const siblings = fs.readdirSync(path.dirname(target));
    expect(siblings).toEqual(['state.json']);
  });

  it('performs zero eager disk writes on createStore() construction and separates Layer 2 vault from Layer 3 runtime', () => {
    const dir = createTempDir();
    const runtimeDir = path.join(dir, 'runtime');
    const vaultDir = path.join(dir, 'vault');

    const store = createStore({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
    });

    // Zero eager disk writes on construction
    expect(fs.existsSync(runtimeDir)).toBe(false);
    expect(fs.existsSync(vaultDir)).toBe(false);

    // Layer 3 runtime write
    store.updateCollegeConfig({ collegeName: '软件工程学院' });
    expect(fs.existsSync(path.join(runtimeDir, 'college.json'))).toBe(true);
    expect(fs.existsSync(path.join(vaultDir, 'college.json'))).toBe(false);

    // Layer 2 vault write (key + encrypted submission)
    const secret = store.getEncryptionSecret();
    expect(secret).toHaveLength(64);
    store.addSubmission({
      record: {
        id: 'sub-test-1',
        receiptNo: 'XY-20261222-TEST',
        formId: 'leave_request',
        formTitle: '请假预登记',
        cohort: '2026级新生',
        submittedAt: new Date().toISOString(),
        maskedFields: { 学生姓名: '张同学' },
        encryptedDigest: 'AES256-GCM#abcdef0123456789',
        llmExposed: false,
        syncStatus: 'local_encrypted',
        syncTarget: '本地加密归档',
        requiredMaterials: [],
      },
      encryptedPayload: {
        v: 2,
        alg: 'aes-256-gcm',
        kdf: 'scrypt',
        salt: '00'.repeat(16),
        iv: '11'.repeat(12),
        authTag: '22'.repeat(16),
        ciphertext: 'ZmFrZQ==',
        aad: 'leave_request:XY-20261222-TEST',
      },
    });

    const vaultKeyPath = path.join(vaultDir, VAULT_KEY_FILENAME);
    const vaultSubPath = path.join(vaultDir, 'submissions.json');
    expect(fs.existsSync(vaultKeyPath)).toBe(true);
    expect(fs.existsSync(vaultSubPath)).toBe(true);
    expect(fs.existsSync(path.join(runtimeDir, 'submissions.json'))).toBe(false);

    if (process.platform !== 'win32') {
      expect(fs.statSync(vaultKeyPath).mode & 0o777).toBe(0o600);
      expect(fs.statSync(vaultSubPath).mode & 0o777).toBe(0o600);
    }

    // Re-loading from disk preserves both layers accurately
    const reloaded = createStore({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
    });
    expect(reloaded.collegeConfig.collegeName).toBe('软件工程学院');
    expect(reloaded.submissions).toHaveLength(1);
    expect(reloaded.submissions[0].record.receiptNo).toBe('XY-20261222-TEST');
  });
});

describe('HTTP API Integration: All Endpoints, Headers, Vault Isolation & Sanitized Errors', () => {
  function bootTestApp(extra: Parameters<typeof createApp>[0] = {}) {
    const dir = createTempDir();
    const runtimeDir = path.join(dir, 'runtime');
    const vaultDir = path.join(dir, 'vault');
    const created = createApp({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
      disableRateLimit: true,
      serveStatic: false,
      env: { ...process.env, LLM_API_KEY: '', EXTERNAL_PLATFORM_WEBHOOK_URL: '' },
      ...extra,
    });
    return { ...created, dir, runtimeDir, vaultDir };
  }

  it('serves /api/health and /api/bootstrap with exact version/schema and strict security headers', async () => {
    const { app } = bootTestApp();
    const baseUrl = await startServer(app);

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-powered-by')).toBeNull();
    expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthRes.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(healthRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(healthRes.headers.get('permissions-policy')).toBeTruthy();
    expect(healthRes.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(healthRes.headers.get('cache-control')).toBe('no-store');

    const health = (await healthRes.json()) as {
      ok: boolean;
      version: string;
      schemaVersion: string;
    };
    expect(health.ok).toBe(true);
    expect(health.version).toBe(APP_VERSION);
    expect(health.schemaVersion).toBe(DATA_SCHEMA_VERSION);

    const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
    expect(bootRes.status).toBe(200);
    const boot = (await bootRes.json()) as {
      college: CollegeConfig;
      forms: unknown[];
      status: SystemStatus;
    };
    expect(boot.college.collegeName).toBe('电子与信息工程学院');
    expect(boot.forms).toHaveLength(3);
    expect(boot.status.appVersion).toBe(APP_VERSION);
    expect(boot.status.schemaVersion).toBe(DATA_SCHEMA_VERSION);
    expect(boot.status.stats.activeDocs).toBe(7);
    expect(boot.status.stats.archivedDocs).toBe(1);
  });

  it('handles /api/chat and records masked /api/audit-logs without exposing plaintext PII', async () => {
    const { app } = bootTestApp();
    const baseUrl = await startServer(app);

    // Empty message -> 400
    const badRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ', cohort: '2026级新生' }),
    });
    expect(badRes.status).toBe(400);

    // Valid PII interception
    const rawId = '32010620080101481X';
    const piiRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `老师我申请助学金，身份证号 ${rawId}`,
        cohort: '2026级新生',
      }),
    });
    expect(piiRes.status).toBe(200);
    const piiData = (await piiRes.json()) as ChatResponse;
    expect(piiData.mode).toBe('pii_redirect');

    const auditRes = await fetch(`${baseUrl}/api/audit-logs`);
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as { logs: AuditLogEntry[] };
    expect(JSON.stringify(auditBody.logs)).not.toContain(rawId);
    expect(auditBody.logs[0].maskedInput).toContain('3201**********481X');
  });

  it('supports full /api/policies* lifecycle including preview-clean, supersedeDocId auto-archive, and status toggle', async () => {
    const { app } = bootTestApp();
    const baseUrl = await startServer(app);

    // List & detail
    const listRes = await fetch(`${baseUrl}/api/policies`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { policies: PolicyDocument[] };
    expect(listBody.policies.length).toBe(8);

    const detailRes = await fetch(`${baseUrl}/api/policies/doc-leave-2026`);
    expect(detailRes.status).toBe(200);

    const missingRes = await fetch(`${baseUrl}/api/policies/doc-does-not-exist`);
    expect(missingRes.status).toBe(404);

    // Preview clean
    const previewRes = await fetch(`${baseUrl}/api/policies/preview-clean`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '2027版请假管理办法',
        rawContent: '- 1 -\n第一条 审批权限\n请假1至2天由辅导员审批，3天及以上报副书记审批。',
      }),
    });
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as { chunks: unknown[]; removedArtifacts: string[] };
    expect(previewBody.chunks).toHaveLength(1);
    expect(previewBody.removedArtifacts.some((r) => r.includes('页码'))).toBe(true);

    // Create new policy superseding doc-leave-2026
    const createRes = await fetch(`${baseUrl}/api/policies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '本科生请假与考勤管理办法（2027年新版）',
        docCode: '校教字〔2027〕01号',
        department: '教务处',
        academicYear: '2027-2028',
        targetCohorts: ['全年级'],
        supersedeDocId: 'doc-leave-2026',
        rawContent: '第一条 新审批标准\n请假1至2天由辅导员直接审批，3天及以上由学院副书记审批。',
      }),
    });
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as {
      policy: PolicyDocument;
      archivedOldDocTitle?: string;
    };
    expect(createBody.policy.status).toBe('active');
    expect(createBody.archivedOldDocTitle).toContain('2026年修订版');

    // Confirm old doc was auto-archived and linked
    const oldDocRes = await fetch(`${baseUrl}/api/policies/doc-leave-2026`);
    const oldDocBody = (await oldDocRes.json()) as { policy: PolicyDocument };
    expect(oldDocBody.policy.status).toBe('archived');
    expect(oldDocBody.policy.supersededByDocId).toBe(createBody.policy.id);

    // Toggle status via PATCH
    const patchRes = await fetch(`${baseUrl}/api/policies/${createBody.policy.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'archived' }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as { policy: PolicyDocument };
    expect(patchBody.policy.status).toBe('archived');

    // Invalid status -> 400
    const badPatch = await fetch(`${baseUrl}/api/policies/${createBody.policy.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'deleted' }),
    });
    expect(badPatch.status).toBe(400);
  });

  it('supports /api/verified-qas*, /api/forms/submit & masked /api/forms/submissions, /api/college-config, and /api/demo/reset', async () => {
    const { app, vaultDir } = bootTestApp();
    const baseUrl = await startServer(app);

    // Verified QAs create & status patch
    const qaCreateRes = await fetch(`${baseUrl}/api/verified-qas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: '新生校园卡在哪里补办？',
        variants: ['一卡通丢了怎么补办'],
        answer: '持身份证前往行政楼一楼师生服务大厅窗口办理补卡。',
        targetCohorts: ['2026级新生'],
      }),
    });
    expect(qaCreateRes.status).toBe(201);
    const qaCreated = (await qaCreateRes.json()) as { qa: VerifiedQA };

    const qaPatchRes = await fetch(`${baseUrl}/api/verified-qas/${qaCreated.qa.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'archived' }),
    });
    expect(qaPatchRes.status).toBe(200);
    expect(((await qaPatchRes.json()) as { qa: VerifiedQA }).qa.status).toBe('archived');

    const qaListRes = await fetch(`${baseUrl}/api/verified-qas`);
    expect(qaListRes.status).toBe(200);

    // Submit encrypted form & verify masked ledger never leaks encryptedPayload or plaintext PII
    const rawId = '32010620080101481X';
    const rawPhone = '13812345678';
    const submitRes = await fetch(`${baseUrl}/api/forms/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        formId: 'financial_aid_precheck',
        cohort: '2026级新生',
        values: {
          studentName: '赵同学',
          studentId: '2026010555',
          idCard: rawId,
          phone: rawPhone,
          difficultyCategory: '城乡低保 / 特困供养 / 孤儿',
          familyDetail: '单亲家庭低保户',
        },
      }),
    });
    expect(submitRes.status).toBe(201);
    const submitBody = (await submitRes.json()) as { record: FormSubmissionRecord };
    expect(submitBody.record.llmExposed).toBe(false);
    expect(submitBody.record.encryptedDigest).toMatch(/^AES256-GCM#[a-f0-9]{16}$/);

    const ledgerRes = await fetch(`${baseUrl}/api/forms/submissions`);
    expect(ledgerRes.status).toBe(200);
    const ledgerText = await ledgerRes.text();
    expect(ledgerText).not.toContain('encryptedPayload');
    expect(ledgerText).not.toContain('ciphertext');
    expect(ledgerText).not.toContain('authTag');
    expect(ledgerText).not.toContain(rawId);
    expect(ledgerText).not.toContain(rawPhone);
    expect(ledgerText).not.toContain('单亲家庭低保户');
    expect(ledgerText).toContain('3201**********481X');

    // Disk vault file stores ciphertext, never plaintext ID card
    const diskVaultText = fs.readFileSync(path.join(vaultDir, 'submissions.json'), 'utf8');
    expect(diskVaultText).toContain('encryptedPayload');
    expect(diskVaultText).not.toContain(rawId);
    expect(diskVaultText).not.toContain(rawPhone);

    // Update college config
    const cfgRes = await fetch(`${baseUrl}/api/college-config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        universityName: '深圳理工大学',
        collegeName: '计算机科学与控制工程学院',
        office: '学院楼 302 学工办',
      }),
    });
    expect(cfgRes.status).toBe(200);
    const cfgBody = (await cfgRes.json()) as { college: CollegeConfig };
    expect(cfgBody.college.collegeName).toBe('计算机科学与控制工程学院');
    expect(cfgBody.college.isDemoPlaceholder).toBe(false);

    // Reset demo runtime
    const resetRes = await fetch(`${baseUrl}/api/demo/reset`, { method: 'POST' });
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as { ok: boolean; college: CollegeConfig; status: SystemStatus };
    expect(resetBody.ok).toBe(true);
    expect(resetBody.college.collegeName).toBe('电子与信息工程学院');
    expect(resetBody.status.stats.formSubmissionCount).toBe(0);

    // Unknown API route -> 404 JSON
    const notFoundRes = await fetch(`${baseUrl}/api/non-existent-route`);
    expect(notFoundRes.status).toBe(404);
  });

  it('sanitizes unexpected 500 errors so filesystem paths are never leaked', async () => {
    const testExpress = express();
    testExpress.get('/api/boom', () => {
      throw new Error('ENOENT: open /Users/artxom/private/data/vault/.vault.key failed');
    });
    testExpress.use(createErrorHandler());

    const baseUrl = await startServer(testExpress);
    const res = await fetch(`${baseUrl}/api/boom`);
    expect(res.status).toBe(500);
    const bodyText = await res.text();
    expect(bodyText).not.toContain('/Users/');
    expect(bodyText).not.toContain('.vault.key');
    expect(bodyText).not.toContain('ENOENT');
    expect(JSON.parse(bodyText)).toEqual({ error: '服务内部处理失败，请稍后重试' });
  });

  it('enforces configurable rate limiting on /api/chat', async () => {
    const { app } = bootTestApp({ disableRateLimit: false, rateLimitChatMax: 2, rateLimitWindowMs: 10_000 });
    const baseUrl = await startServer(app);

    const payload = JSON.stringify({ message: '我想请假', cohort: '2026级新生' });
    const r1 = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    const r2 = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    const r3 = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.headers.get('retry-after')).toBeTruthy();
  });

  it('persists newly added Verified QA via POST /api/verified-qas (with whitespace trimming) and serves it verbatim immediately on POST /api/chat', async () => {
    const { app } = bootTestApp();
    const baseUrl = await startServer(app);
    const expectedAnswer = '那就去创业咯，此回答用作qa功能测试';

    const createRes = await fetch(`${baseUrl}/api/verified-qas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: ' 没有就业证明如何处理 ',
        variants: ['  没有就业证明如何处理 ', '没开出就业证明怎么办', '没开出就业证明怎么办'],
        answer: `  ${expectedAnswer}  `,
        targetCohorts: ['全年级'],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { qa: VerifiedQA };
    expect(created.qa.question).toBe('没有就业证明如何处理');
    expect(created.qa.answer).toBe(expectedAnswer);
    expect(created.qa.variants).toEqual(['没开出就业证明怎么办']);

    for (const msg of [' 没有就业证明如何处理', '没有就业证明如何处理？', '没有就业证明怎么办']) {
      const chatRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: msg,
          cohort: '2023级大四',
          history: [{ role: 'user', content: '你好' }],
        }),
      });
      expect(chatRes.status, msg).toBe(200);
      const body = (await chatRes.json()) as ChatResponse;
      expect(body.mode, msg).toBe('verified_qa');
      expect(body.answer, msg).toBe(expectedAnswer);
      expect(body.reasoning, msg).toBeUndefined();
    }
  });
});
