import type {
  AuditLogEntry,
  ChatRequest,
  ChatResponse,
  CollegeConfig,
  DocumentStatus,
  FormSchema,
  FormSubmissionRecord,
  PolicyChunk,
  PolicyDocument,
  SystemStatus,
  VerifiedQA,
} from '@shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export interface BootstrapResponse {
  college: CollegeConfig;
  forms: FormSchema[];
  status: SystemStatus;
}

export function fetchBootstrap() {
  return requestJson<BootstrapResponse>('/api/bootstrap');
}

export function sendChatMessage(payload: ChatRequest) {
  return requestJson<ChatResponse>('/api/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchPolicies() {
  return requestJson<{ policies: PolicyDocument[] }>('/api/policies');
}

export function fetchPolicyById(id: string) {
  return requestJson<{ policy: PolicyDocument }>(`/api/policies/${encodeURIComponent(id)}`);
}

export function previewCleanPolicy(payload: {
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  rawContent: string;
}) {
  return requestJson<{
    cleanedText: string;
    removedArtifacts: string[];
    chunks: PolicyChunk[];
  }>('/api/policies/preview-clean', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createPolicy(payload: {
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  summary?: string;
  rawContent: string;
  supersedeDocId?: string;
}) {
  return requestJson<{
    policy: PolicyDocument;
    removedArtifacts: string[];
    archivedOldDocTitle?: string;
    status: SystemStatus;
  }>('/api/policies', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updatePolicyStatus(id: string, status: DocumentStatus) {
  return requestJson<{ policy: PolicyDocument; status: SystemStatus }>(
    `/api/policies/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
}

export function fetchVerifiedQAs() {
  return requestJson<{ verifiedQAs: VerifiedQA[] }>('/api/verified-qas');
}

export function createVerifiedQA(payload: {
  question: string;
  variants: string[];
  answer: string;
  docTitle: string;
  docCode: string;
  clauseNumber: string;
  academicYear: string;
  targetCohorts: string[];
}) {
  return requestJson<{ qa: VerifiedQA; status: SystemStatus }>('/api/verified-qas', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateVerifiedQAStatus(id: string, status: DocumentStatus) {
  return requestJson<{ qa: VerifiedQA; status: SystemStatus }>(
    `/api/verified-qas/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
}

export function fetchAuditLogs() {
  return requestJson<{ logs: AuditLogEntry[] }>('/api/audit-logs');
}

export function submitPrivateForm(payload: {
  formId: string;
  cohort: string;
  values: Record<string, string>;
}) {
  return requestJson<{
    record: FormSubmissionRecord;
    approvalHint?: string;
    status: SystemStatus;
  }>('/api/forms/submit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchFormSubmissions() {
  return requestJson<{ submissions: FormSubmissionRecord[] }>('/api/forms/submissions');
}

export function updateCollegeConfig(payload: {
  universityName?: string;
  collegeName?: string;
  assistantName?: string;
  office?: string;
  phone?: string;
  workingHours?: string;
}) {
  return requestJson<{ college: CollegeConfig }>('/api/college-config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function resetDemoData() {
  return requestJson<{ ok: boolean; college: CollegeConfig; status: SystemStatus }>(
    '/api/demo/reset',
    { method: 'POST' }
  );
}
