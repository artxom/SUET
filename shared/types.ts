export type DocumentStatus = 'active' | 'archived';

export interface CollegeConfig {
  universityName: string;
  collegeName: string;
  assistantName: string;
  assistantTagline: string;
  isDemoPlaceholder: boolean;
  cohorts: string[];
  defaultCohort: string;
  counselorContact: {
    office: string;
    phone: string;
    workingHours: string;
    emergencyHotline: string;
    counselingCenterHotline: string;
  };
  noticeBoardName: string;
  noticeBoardUrl: string;
  disclaimerText: string;
}

export interface PolicyChunk {
  id: string;
  docId: string;
  docTitle: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  clauseNumber: string;
  heading: string;
  content: string;
  keywords: string[];
}

export interface PolicyDocument {
  id: string;
  title: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  status: DocumentStatus;
  effectiveDate: string;
  supersededByDocId?: string;
  summary: string;
  rawContent: string;
  chunks: PolicyChunk[];
  updatedAt: string;
}

export interface VerifiedQA {
  id: string;
  question: string;
  variants: string[];
  answer: string;
  docId: string;
  docTitle: string;
  docCode: string;
  clauseNumber: string;
  academicYear: string;
  targetCohorts: string[];
  status: DocumentStatus;
  suggestedFormId?: string;
  updatedAt: string;
}

export type MaskType = 'none' | 'idCard' | 'phone' | 'studentId' | 'sensitiveText';

export interface FormField {
  key: string;
  label: string;
  type: 'text' | 'tel' | 'date' | 'select' | 'textarea' | 'radio';
  required: boolean;
  placeholder?: string;
  options?: string[];
  isSensitive: boolean;
  maskType: MaskType;
  helperText?: string;
}

export interface FormSchema {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  privacyNotice: string;
  requiredMaterials: string[];
  triggerKeywords: string[];
  targetPlatformHint: string;
  fields: FormField[];
}

export interface Citation {
  chunkId: string;
  docId: string;
  docTitle: string;
  docCode: string;
  department: string;
  academicYear: string;
  targetCohorts: string[];
  clauseNumber: string;
  heading: string;
  excerpt: string;
  score: number;
}

export type GuardrailCategory =
  | 'prompt_injection'
  | 'sensitive_politics'
  | 'campus_reputation'
  | 'mental_health_care'
  | 'off_topic'
  | 'pii_in_chat';

export interface GuardrailDecision {
  blocked: boolean;
  category?: GuardrailCategory;
  severity: 'low' | 'medium' | 'high';
  reason?: string;
  safeReply?: string;
  suggestedFormId?: string;
}

export type ChatResponseMode =
  | 'verified_qa'
  | 'rag_grounded'
  | 'rag_llm'
  | 'refusal_no_evidence'
  | 'guardrail_blocked'
  | 'pii_redirect';

export interface ExpiredDocNotice {
  docId: string;
  docTitle: string;
  docCode: string;
  academicYear: string;
}

export interface ChatRequest {
  message: string;
  cohort: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
}

export interface ChatResponse {
  id: string;
  answer: string;
  mode: ChatResponseMode;
  confidence: number;
  citations: Citation[];
  filteredOutExpiredDocs: ExpiredDocNotice[];
  guardrail?: GuardrailDecision;
  suggestedForm?: FormSchema;
  counselorFallback?: {
    show: boolean;
    office: string;
    phone: string;
    workingHours: string;
    noticeBoardName: string;
  };
  disclaimer: string;
  llmMode: 'live_llm' | 'offline_demo';
  llmProvider: string;
  processingMs: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  cohort: string;
  maskedInput: string;
  category: GuardrailCategory;
  severity: 'low' | 'medium' | 'high';
  reason: string;
  actionTaken: string;
}

export interface FormSubmissionRecord {
  id: string;
  receiptNo: string;
  formId: string;
  formTitle: string;
  cohort: string;
  submittedAt: string;
  maskedFields: Record<string, string>;
  encryptedDigest: string;
  llmExposed: false;
  syncStatus: 'local_encrypted' | 'webhook_synced';
  syncTarget: string;
  requiredMaterials: string[];
}

export interface SystemStatus {
  appVersion?: string;
  schemaVersion?: string;
  llmMode: 'live_llm' | 'offline_demo';
  llmProvider: string;
  llmModel: string;
  externalPlatformName: string;
  externalWebhookConfigured: boolean;
  stats: {
    activeDocs: number;
    archivedDocs: number;
    totalChunks: number;
    activeVerifiedQAs: number;
    auditBlockedCount: number;
    formSubmissionCount: number;
  };
}
