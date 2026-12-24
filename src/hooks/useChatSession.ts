import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChatResponse,
  ChatStreamEvent,
  CollegeConfig,
  FormSubmissionRecord,
  SystemStatus,
} from '@shared/types';
import { sendChatMessage, streamChatMessage } from '../api/client';
import {
  mergeTraceSteps,
  sanitizeHistoryText,
  type ChatMessage,
  type GradeLevel,
  type SubmittedFormReceipt,
} from '../utils/chatHelpers';

export interface LlmPublicConfig {
  llmMode?: 'live_llm' | 'offline_demo';
  llmProvider?: string;
  llmModel?: string;
  enableReasoning?: boolean;
  enableStreaming?: boolean;
}

export interface UseChatSessionOptions {
  college: CollegeConfig;
  llmStatus?: LlmPublicConfig | SystemStatus | null;
  status?: SystemStatus | null;
  isStudentMode: boolean;
  initialGrade?: GradeLevel;
  onRefreshStatus?: () => void;
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isFormSubmissionRecord(value: unknown): value is FormSubmissionRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    'receiptNo' in value &&
    'maskedFields' in value &&
    'formTitle' in value
  );
}

function isSubmittedFormReceipt(value: unknown): value is SubmittedFormReceipt {
  return (
    typeof value === 'object' &&
    value !== null &&
    'submissionId' in value &&
    'formName' in value &&
    'maskedSummary' in value
  );
}

export function useChatSession(options: UseChatSessionOptions) {
  const { college, llmStatus, status, isStudentMode, initialGrade, onRefreshStatus } = options;
  const effectiveStatus = llmStatus ?? status ?? null;

  const [grade, setGrade] = useState<GradeLevel>(() => {
    if (initialGrade && college.cohorts.includes(initialGrade)) {
      return initialGrade;
    }
    return college.defaultCohort;
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [deepThinking, setDeepThinking] = useState<boolean>(() =>
    isStudentMode ? false : (effectiveStatus?.enableReasoning ?? true),
  );
  const [demoMode, setDemoMode] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const gradeRef = useRef<GradeLevel>(grade);
  const inputRef = useRef<string>(input);
  const loadingRef = useRef<boolean>(loading);
  const deepThinkingRef = useRef<boolean>(deepThinking);
  const onRefreshStatusRef = useRef(onRefreshStatus);

  messagesRef.current = messages;
  gradeRef.current = grade;
  inputRef.current = input;
  loadingRef.current = loading;
  deepThinkingRef.current = deepThinking;
  onRefreshStatusRef.current = onRefreshStatus;

  useEffect(() => {
    if (college.cohorts.length > 0 && !college.cohorts.includes(grade)) {
      setGrade(college.defaultCohort);
    }
  }, [college.cohorts, college.defaultCohort, grade]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const stopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const resetConversation = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
    setMessages([]);
    setErrorBanner(null);
  }, []);

  const sendQuestion = useCallback(
    async (overrideText?: string, overrideGrade?: GradeLevel) => {
      const rawText = (overrideText ?? inputRef.current).trim();
      if (!rawText || loadingRef.current) return;

      const effectiveGrade = overrideGrade ?? gradeRef.current;
      if (overrideGrade && college.cohorts.includes(overrideGrade)) {
        setGrade(overrideGrade);
      }

      const nowTime = formatNowTime();
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: sanitizeHistoryText(rawText),
        createdAt: nowTime,
        cohort: effectiveGrade,
      };

      const assistantTempId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantPlaceholder: ChatMessage = {
        id: assistantTempId,
        role: 'assistant',
        content: '',
        createdAt: nowTime,
        cohort: effectiveGrade,
        isStreaming: true,
        streamStatus: '正在整理答复…',
        liveTraces: [],
        liveReasoning: '',
        liveCitations: [],
        liveFilteredPolicies: [],
        liveExpiredDocs: [],
        liveMatchedGuides: [],
      };

      const recentHistory = messagesRef.current
        .filter((m) => !m.isStreaming && m.content.trim().length > 0)
        .slice(-8)
        .map((m) => ({
          role: m.role,
          content: sanitizeHistoryText(m.content),
        }));

      setErrorBanner(null);
      setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
      if (overrideText === undefined) {
        setInput('');
      }
      setLoading(true);
      loadingRef.current = true;

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const payload = {
        message: rawText,
        cohort: effectiveGrade,
        history: recentHistory,
        enableReasoning: isStudentMode ? false : deepThinkingRef.current,
      };

      let finalized = false;
      const applyFinalResponse = (res: ChatResponse) => {
        if (finalized) return;
        finalized = true;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTempId
              ? {
                  ...m,
                  id: res.id || assistantTempId,
                  content: res.answer,
                  response: res,
                  isStreaming: false,
                  streamStatus: undefined,
                  liveTraces: res.traceSteps ?? m.liveTraces,
                  liveReasoning: res.reasoning ?? m.liveReasoning,
                  liveHighlights: res.highlights ?? m.liveHighlights,
                  liveFocusTopic: res.focusTopic ?? m.liveFocusTopic,
                  liveRelatedMatters: res.relatedMatters ?? m.liveRelatedMatters,
                  liveScopingTrace: res.scopingTrace ?? m.liveScopingTrace,
                  liveMatchedGuides: res.matchedGuides ?? m.liveMatchedGuides,
                  liveCitations: res.citations ?? m.liveCitations,
                  liveFilteredPolicies: res.filteredOutExpiredDocs ?? m.liveFilteredPolicies,
                  liveExpiredDocs: res.filteredOutExpiredDocs ?? m.liveExpiredDocs,
                  liveSuggestedForm: res.suggestedForm ?? m.liveSuggestedForm,
                  liveMentalHealthAlert: res.mentalHealthAlert ?? m.liveMentalHealthAlert,
                  liveMode: res.mode,
                  liveLlmMode: res.llmMode,
                  liveLlmProvider: res.llmProvider,
                }
              : m,
          ),
        );

        if (
          res.mode === 'guardrail_blocked' ||
          res.mode === 'pii_redirect' ||
          Boolean(res.mentalHealthAlert) ||
          (res.usage && res.usage.totalTokens > 0)
        ) {
          onRefreshStatusRef.current?.();
        }
      };

      try {
        const finalRes = await streamChatMessage(payload, {
          signal: controller.signal,
          onEvent: (ev: ChatStreamEvent) => {
            if (ev.type === 'trace') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId
                    ? {
                        ...m,
                        streamStatus: ev.step.label || m.streamStatus,
                        liveTraces: mergeTraceSteps(m.liveTraces ?? [], ev.step),
                      }
                    : m,
                ),
              );
            } else if (ev.type === 'meta') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId
                    ? {
                        ...m,
                        liveCitations: ev.citations ?? m.liveCitations,
                        liveFilteredPolicies:
                          ev.filteredOutExpiredDocs ?? m.liveFilteredPolicies,
                        liveExpiredDocs: ev.filteredOutExpiredDocs ?? m.liveExpiredDocs,
                        liveMatchedGuides: ev.matchedGuides ?? m.liveMatchedGuides,
                        liveSuggestedForm: ev.suggestedForm ?? m.liveSuggestedForm,
                        liveLlmMode: ev.llmMode ?? m.liveLlmMode,
                        liveLlmProvider: ev.llmProvider ?? m.liveLlmProvider,
                        liveFocusTopic: ev.focusTopic ?? m.liveFocusTopic,
                        liveHighlights: ev.highlights ?? m.liveHighlights,
                        liveRelatedMatters: ev.relatedMatters ?? m.liveRelatedMatters,
                        liveScopingTrace: ev.scopingTrace ?? m.liveScopingTrace,
                        liveMentalHealthAlert: ev.mentalHealthAlert ?? m.liveMentalHealthAlert,
                      }
                    : m,
                ),
              );
            } else if (ev.type === 'reasoning_delta') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId
                    ? {
                        ...m,
                        streamStatus: '正在深度思考…',
                        liveReasoning: (m.liveReasoning ?? '') + ev.delta,
                      }
                    : m,
                ),
              );
            } else if (ev.type === 'answer_delta') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId
                    ? {
                        ...m,
                        streamStatus: '正在生成答复…',
                        content: m.content + ev.delta,
                      }
                    : m,
                ),
              );
            } else if (ev.type === 'done') {
              applyFinalResponse(ev.response);
            }
          },
        });

        applyFinalResponse(finalRes);
      } catch (streamErr) {
        if (controller.signal.aborted) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTempId
                ? {
                    ...m,
                    isStreaming: false,
                    streamStatus: undefined,
                    content: m.content.trim()
                      ? `${m.content}\n\n> 已停止生成。`
                      : '已停止本次生成。',
                  }
                : m,
            ),
          );
        } else {
          try {
            const fallbackRes = await sendChatMessage(payload);
            applyFinalResponse(fallbackRes);
          } catch (fallbackErr) {
            const errMessage =
              fallbackErr instanceof Error
                ? fallbackErr.message
                : streamErr instanceof Error
                  ? streamErr.message
                  : '网络连接异常';
            setErrorBanner(`服务暂时不可用：${errMessage}`);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantTempId
                  ? {
                      ...m,
                      isStreaming: false,
                      streamStatus: undefined,
                      content: `服务暂时不可用：${errMessage}，请稍后重试或联系学院学工办。`,
                    }
                  : m,
              ),
            );
          }
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [college.cohorts, isStudentMode],
  );

  function attachFormReceipt(receipt: SubmittedFormReceipt, messageId?: string): void;
  function attachFormReceipt(messageId: string | undefined, receipt: SubmittedFormReceipt): void;
  function attachFormReceipt(
    record: FormSubmissionRecord,
    messageId?: string,
    approvalHint?: string,
  ): void;
  function attachFormReceipt(
    first: SubmittedFormReceipt | FormSubmissionRecord | string | undefined,
    second?: SubmittedFormReceipt | string,
    third?: string,
  ): void {
    let targetMessageId: string | undefined;
    let receipt: SubmittedFormReceipt | null = null;

    if (typeof first === 'string' || first === undefined) {
      targetMessageId = first;
      if (isSubmittedFormReceipt(second)) {
        receipt = second;
      }
    } else if (isFormSubmissionRecord(first)) {
      targetMessageId = typeof second === 'string' ? second : undefined;
      receipt = {
        submissionId: first.receiptNo || first.id,
        receiptNo: first.receiptNo,
        formName: first.formTitle,
        approvalHint: third,
        maskedSummary: first.maskedFields,
      };
    } else if (isSubmittedFormReceipt(first)) {
      targetMessageId = typeof second === 'string' ? second : undefined;
      receipt = first;
    }

    if (!receipt) return;
    const finalizedReceipt = receipt;

    onRefreshStatusRef.current?.();

    setMessages((prev) => {
      if (targetMessageId && prev.some((m) => m.id === targetMessageId)) {
        return prev.map((m) =>
          m.id === targetMessageId
            ? { ...m, submittedFormReceipt: finalizedReceipt }
            : m,
        );
      }
      return [
        ...prev,
        {
          id: `receipt-${finalizedReceipt.submissionId}-${Date.now()}`,
          role: 'assistant',
          content: `已完成「${finalizedReceipt.formName}」预登记，敏感字段已加密脱敏归档。`,
          createdAt: formatNowTime(),
          cohort: gradeRef.current,
          submittedFormReceipt: finalizedReceipt,
        },
      ];
    });
  }

  const attachFormReceiptCallback = useCallback(
    attachFormReceipt as {
      (receipt: SubmittedFormReceipt, messageId?: string): void;
      (messageId: string | undefined, receipt: SubmittedFormReceipt): void;
      (record: FormSubmissionRecord, messageId?: string, approvalHint?: string): void;
    },
    [],
  );

  return {
    grade,
    setGrade,
    messages,
    input,
    setInput,
    loading,
    errorBanner,
    setErrorBanner,
    deepThinking,
    setDeepThinking,
    demoMode,
    setDemoMode,
    sendQuestion,
    stopStreaming,
    resetConversation,
    attachFormReceipt: attachFormReceiptCallback,
  };
}
