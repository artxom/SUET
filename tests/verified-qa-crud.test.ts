import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatResponse, SystemStatus, VerifiedQA } from '../shared/types.js';
import { createApp } from '../server/app.js';
import { createStore } from '../server/core/storage.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];
const activeServers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

function createTempDir(prefix = 'suet-qa-crud-test-'): string {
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

describe('Storage Layer: VerifiedQA updateVerifiedQA & deleteVerifiedQA', () => {
  it('updates allowed fields, trims strings, deduplicates variants against question, and persists across store reload', () => {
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

    const target = store.verifiedQAs[0];
    const originalDocId = target.docId;
    const originalUpdatedAt = target.updatedAt;

    const updated = store.updateVerifiedQA(target.id, {
      question: '  生病或有事请假几天找辅导员审批？  ',
      variants: [
        '  生病或有事请假几天找辅导员审批？ ',
        ' 请假怎么审批 ',
        '请假怎么审批',
        '  ',
        '病假证明要求',
      ],
      answer: '  1至3天由辅导员审批，4至7天由副书记审批。  ',
      docTitle: '  本科生请假与考勤管理办法（2026修正版） ',
      docCode: ' 校教字〔2026〕15号 ',
      clauseNumber: ' 第一条—第五条 ',
      academicYear: ' 2026-2027 ',
      targetCohorts: [' 2026级新生 ', '2026级新生', ' 2023级大四 '],
      status: 'archived',
      suggestedFormId: '  leave_request  ',
    });

    expect(updated).toBeDefined();
    expect(updated!.id).toBe(target.id);
    expect(updated!.docId).toBe(originalDocId);
    expect(updated!.question).toBe('生病或有事请假几天找辅导员审批？');
    expect(updated!.variants).toEqual(['请假怎么审批', '病假证明要求']);
    expect(updated!.answer).toBe('1至3天由辅导员审批，4至7天由副书记审批。');
    expect(updated!.docTitle).toBe('本科生请假与考勤管理办法（2026修正版）');
    expect(updated!.docCode).toBe('校教字〔2026〕15号');
    expect(updated!.clauseNumber).toBe('第一条—第五条');
    expect(updated!.academicYear).toBe('2026-2027');
    expect(updated!.targetCohorts).toEqual(['2026级新生', '2023级大四']);
    expect(updated!.status).toBe('archived');
    expect(updated!.suggestedFormId).toBe('leave_request');
    expect(updated!.updatedAt).not.toBe(originalUpdatedAt);
    expect(fs.existsSync(path.join(runtimeDir, 'verifiedQAs.json'))).toBe(true);

    // Changing question to match an existing variant removes that variant automatically
    const updatedAgain = store.updateVerifiedQA(target.id, {
      question: '请假怎么审批',
      suggestedFormId: '',
    });
    expect(updatedAgain?.variants).toEqual(['病假证明要求']);
    expect(updatedAgain?.suggestedFormId).toBeUndefined();

    // Unknown ID returns undefined
    expect(store.updateVerifiedQA('qa-non-existent', { question: '测试' })).toBeUndefined();

    // Reload from disk preserves updates faithfully
    const reloaded = createStore({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
    });
    const reloadedItem = reloaded.verifiedQAs.find((q) => q.id === target.id);
    expect(reloadedItem).toBeDefined();
    expect(reloadedItem!.question).toBe('请假怎么审批');
    expect(reloadedItem!.variants).toEqual(['病假证明要求']);
    expect(reloadedItem!.docCode).toBe('校教字〔2026〕15号');
    expect(reloadedItem!.targetCohorts).toEqual(['2026级新生', '2023级大四']);
    expect(reloadedItem!.status).toBe('archived');
    expect(reloadedItem!.suggestedFormId).toBeUndefined();
  });

  it('deletes a VerifiedQA atomically, persists across store reload, and returns false when not found', () => {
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

    const initialCount = store.verifiedQAs.length;
    const victimId = store.verifiedQAs[0].id;

    expect(store.deleteVerifiedQA('qa-missing-id')).toBe(false);
    expect(store.deleteVerifiedQA(victimId)).toBe(true);
    expect(store.verifiedQAs).toHaveLength(initialCount - 1);
    expect(store.verifiedQAs.some((q) => q.id === victimId)).toBe(false);
    expect(store.deleteVerifiedQA(victimId)).toBe(false);

    // Reload from disk confirms deletion persisted
    const reloaded = createStore({
      rootDir: REPO_ROOT,
      dataDir: path.join(REPO_ROOT, 'data'),
      runtimeDir,
      vaultDir,
      isSmokeTest: true,
    });
    expect(reloaded.verifiedQAs).toHaveLength(initialCount - 1);
    expect(reloaded.verifiedQAs.some((q) => q.id === victimId)).toBe(false);
  });
});

describe('HTTP API: PATCH & DELETE /api/verified-qas/:id + Live /api/chat Integration', () => {
  it('supports editing all allowed fields via PATCH /api/verified-qas/:id and validates invalid inputs', async () => {
    const { app } = bootTestApp();
    const baseUrl = await startServer(app);

    const createRes = await fetch(`${baseUrl}/api/verified-qas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: '毕业学位服在哪里租赁？',
        variants: ['学士服怎么借'],
        answer: '旧答复：前往学生活动中心 101 登记领取。',
        targetCohorts: ['2023级大四'],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { qa: VerifiedQA; status: SystemStatus };
    const qaId = created.qa.id;
    const activeCountAfterCreate = created.status.stats.activeVerifiedQAs;

    // 1. Valid PATCH updates all metadata & trims/deduplicates variants
    const patchRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: '  毕业学位服去哪里统一租赁？ ',
        variants: ['毕业学位服去哪里统一租赁？', ' 学位服借用流程 ', '学位服借用流程', '学士服领取地点'],
        answer: '  新答复：大四毕业生于 6 月上旬凭校园卡至致远楼 908 统一登记领取学位服。 ',
        docTitle: '  2026届毕业生离校与学位服租赁须知 ',
        docCode: ' 电信院学字〔2026〕08号 ',
        clauseNumber: ' 第三条 ',
        academicYear: ' 2025-2026 ',
        targetCohorts: ['2023级大四', '全年级'],
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { qa: VerifiedQA; status: SystemStatus };
    expect(patched.qa.id).toBe(qaId);
    expect(patched.qa.question).toBe('毕业学位服去哪里统一租赁？');
    expect(patched.qa.variants).toEqual(['学位服借用流程', '学士服领取地点']);
    expect(patched.qa.answer).toBe(
      '新答复：大四毕业生于 6 月上旬凭校园卡至致远楼 908 统一登记领取学位服。'
    );
    expect(patched.qa.docTitle).toBe('2026届毕业生离校与学位服租赁须知');
    expect(patched.qa.docCode).toBe('电信院学字〔2026〕08号');
    expect(patched.qa.clauseNumber).toBe('第三条');
    expect(patched.qa.academicYear).toBe('2025-2026');
    expect(patched.qa.targetCohorts).toEqual(['2023级大四', '全年级']);
    expect(patched.status.stats.activeVerifiedQAs).toBe(activeCountAfterCreate);

    // 2. Reject empty question with 400
    const emptyQuestionRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '   ' }),
    });
    expect(emptyQuestionRes.status).toBe(400);

    // 3. Reject empty answer with 400
    const emptyAnswerRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer: '' }),
    });
    expect(emptyAnswerRes.status).toBe(400);

    // 4. Reject invalid status with 400
    const badStatusRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'deleted' }),
    });
    expect(badStatusRes.status).toBe(400);

    // 5. Reject non-array variants with 400
    const badVariantsRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variants: 'not-an-array' }),
    });
    expect(badVariantsRes.status).toBe(400);

    // 6. Unknown id returns 404
    const notFoundRes = await fetch(`${baseUrl}/api/verified-qas/qa-does-not-exist`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '不存在的条目' }),
    });
    expect(notFoundRes.status).toBe(404);
  });

  it('serves edited QA answer immediately on /api/chat and stops matching after DELETE /api/verified-qas/:id', async () => {
    const { app } = bootTestApp();
    const baseUrl = await startServer(app);

    const createRes = await fetch(`${baseUrl}/api/verified-qas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: '校园失物招领箱放在哪里？',
        variants: ['丢了东西去哪找回'],
        answer: '初始版本：请前往行政楼 102 保卫处失物招领窗查询。',
        targetCohorts: ['全年级'],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { qa: VerifiedQA; status: SystemStatus };
    const qaId = created.qa.id;
    const countWithNewQA = created.status.stats.activeVerifiedQAs;

    // Edit QA answer and add a new variant
    const updatedAnswer = '更新版本：请持校园卡前往杨浦校区致远楼大厅电子失物招领柜自助认领。';
    const editRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answer: updatedAnswer,
        variants: ['丢了东西去哪找回', '校园卡丢了在哪个失物招领柜找'],
      }),
    });
    expect(editRes.status).toBe(200);

    // /api/chat immediately returns the updated verified QA answer verbatim
    const chatAfterEditRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '校园失物招领箱放在哪里？',
        cohort: '2026级新生',
      }),
    });
    expect(chatAfterEditRes.status).toBe(200);
    const chatAfterEdit = (await chatAfterEditRes.json()) as ChatResponse;
    expect(chatAfterEdit.mode).toBe('verified_qa');
    expect(chatAfterEdit.answer).toBe(updatedAnswer);

    // New variant also hits updated answer
    const chatVariantRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '校园卡丢了在哪个失物招领柜找',
        cohort: '2026级新生',
      }),
    });
    expect(chatVariantRes.status).toBe(200);
    const chatVariant = (await chatVariantRes.json()) as ChatResponse;
    expect(chatVariant.mode).toBe('verified_qa');
    expect(chatVariant.answer).toBe(updatedAnswer);

    // Delete QA and verify status.stats.activeVerifiedQAs decrements
    const deleteRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'DELETE',
    });
    expect(deleteRes.status).toBe(200);
    const deletedBody = (await deleteRes.json()) as { ok: boolean; status: SystemStatus };
    expect(deletedBody.ok).toBe(true);
    expect(deletedBody.status.stats.activeVerifiedQAs).toBe(countWithNewQA - 1);

    // Deleting again or deleting unknown id returns 404
    const deleteAgainRes = await fetch(`${baseUrl}/api/verified-qas/${qaId}`, {
      method: 'DELETE',
    });
    expect(deleteAgainRes.status).toBe(404);

    const deleteUnknownRes = await fetch(`${baseUrl}/api/verified-qas/qa-unknown-999`, {
      method: 'DELETE',
    });
    expect(deleteUnknownRes.status).toBe(404);

    // Deleted QA no longer appears in GET /api/verified-qas
    const listRes = await fetch(`${baseUrl}/api/verified-qas`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { verifiedQAs: VerifiedQA[] };
    expect(listBody.verifiedQAs.some((q) => q.id === qaId)).toBe(false);

    // /api/chat no longer matches the deleted QA
    const chatAfterDeleteRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '校园失物招领箱放在哪里？',
        cohort: '2026级新生',
      }),
    });
    expect(chatAfterDeleteRes.status).toBe(200);
    const chatAfterDelete = (await chatAfterDeleteRes.json()) as ChatResponse;
    expect(chatAfterDelete.mode).not.toBe('verified_qa');
    expect(chatAfterDelete.answer).not.toBe(updatedAnswer);
  });

  it('protects PATCH and DELETE /api/verified-qas/:id behind admin auth when ADMIN_PASSWORD is enabled', async () => {
    const adminPassword = 'Suet-QA-Admin-Password-2026!';
    const { app, store } = bootTestApp({
      env: {
        ...process.env,
        LLM_API_KEY: '',
        ADMIN_PASSWORD: adminPassword,
      },
    });
    const baseUrl = await startServer(app);
    const existingId = store.verifiedQAs[0].id;

    // Unauthenticated PATCH & DELETE rejected with 401
    const unauthPatch = await fetch(`${baseUrl}/api/verified-qas/${existingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '未授权修改' }),
    });
    expect(unauthPatch.status).toBe(401);

    const unauthDelete = await fetch(`${baseUrl}/api/verified-qas/${existingId}`, {
      method: 'DELETE',
    });
    expect(unauthDelete.status).toBe(401);

    // Login as admin
    const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: adminPassword }),
    });
    expect(loginRes.status).toBe(200);
    const cookiePair = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    expect(cookiePair).toContain('campus_admin_session=');

    // Authenticated PATCH succeeds
    const authedPatch = await fetch(`${baseUrl}/api/verified-qas/${existingId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
      },
      body: JSON.stringify({ docCode: '校教字〔2026〕99号' }),
    });
    expect(authedPatch.status).toBe(200);
    const patchedBody = (await authedPatch.json()) as { qa: VerifiedQA };
    expect(patchedBody.qa.docCode).toBe('校教字〔2026〕99号');

    // Authenticated DELETE succeeds
    const authedDelete = await fetch(`${baseUrl}/api/verified-qas/${existingId}`, {
      method: 'DELETE',
      headers: { Cookie: cookiePair },
    });
    expect(authedDelete.status).toBe(200);
    const deletedBody = (await authedDelete.json()) as { ok: boolean };
    expect(deletedBody.ok).toBe(true);
  });
});
