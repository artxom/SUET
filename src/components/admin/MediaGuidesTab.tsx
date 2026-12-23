import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clapperboard,
  ClipboardList,
  Copy,
  Edit3,
  Film,
  ListChecks,
  Loader2,
  MapPin,
  Play,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import type {
  CampusProcessGuide,
  ChatUsageSummary,
  CollegeConfig,
  PolicyDocument,
} from '@shared/types';
import {
  createGuide,
  deleteGuide,
  generateAiGuide,
  updateGuide,
  uploadGuideMedia,
} from '../../api/client';
import { ConfirmDialog } from './ConfirmDialog';

interface MediaGuidesTabProps {
  college: CollegeConfig;
  guides: CampusProcessGuide[];
  policies: PolicyDocument[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

const MAX_VIDEO_BYTES = 60 * 1024 * 1024; // 60 MB
const ALLOWED_EXT_RE = /\.(mp4|webm|mov|gif)$/i;
const ALLOWED_MIME_SET = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'image/gif',
]);

function validateMediaFile(file: File): string | null {
  if (file.size <= 0) return '文件内容为空';
  if (file.size > MAX_VIDEO_BYTES) return '文件超过 60 MB 上限，请压缩后重试';
  const extOk = ALLOWED_EXT_RE.test(file.name);
  const mimeOk = Boolean(file.type) && ALLOWED_MIME_SET.has(file.type.toLowerCase());
  if (!extOk && !mimeOk) {
    return '仅支持 MP4、WebM、MOV 或 GIF 格式';
  }
  return null;
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function parseKeywords(raw: string): string[] {
  return raw
    .split(/[,，、\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const container =
      (document.activeElement instanceof HTMLElement &&
        document.activeElement.closest('dialog')) ||
      document.body;
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    container.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    container.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

const SOURCE_LABELS: Record<'seed' | 'uploaded' | 'external', string> = {
  seed: '内置演示',
  uploaded: '本地上传',
  external: '外部视频',
};

export const MediaGuidesTab: React.FC<MediaGuidesTabProps> = ({
  college,
  guides,
  policies,
  onRefresh,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'with_video' | 'no_video'>('all');
  const [failedPosters, setFailedPosters] = useState<Record<string, boolean>>({});
  const [cardDragId, setCardDragId] = useState<string | null>(null);
  const [cardUploadingId, setCardUploadingId] = useState<string | null>(null);

  // Dialog states
  const [previewGuide, setPreviewGuide] = useState<CampusProcessGuide | null>(null);
  const [storyboardGuide, setStoryboardGuide] = useState<CampusProcessGuide | null>(null);
  const [promptCopied, setPromptCopied] = useState(false);

  // Upload / Create / Edit guide modal
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit' | 'upload'>('closed');
  const [targetGuide, setTargetGuide] = useState<CampusProcessGuide | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formCategory, setFormCategory] = useState('校园办事导览');
  const [formCampus, setFormCampus] = useState('杨浦校区');
  const [formServiceHours, setFormServiceHours] = useState('');
  const [formContactInfo, setFormContactInfo] = useState('');
  const [formKeywords, setFormKeywords] = useState('');
  const [formCohorts, setFormCohorts] = useState<string[]>([college.defaultCohort]);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadMediaTitle, setUploadMediaTitle] = useState('');
  const [uploadDragActive, setUploadDragActive] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  // AI Guide & Storyboard generator 3-step modal
  const [aiOpen, setAiOpen] = useState(false);
  const [aiStep, setAiStep] = useState<1 | 2 | 3>(1);
  const [aiSourceMode, setAiSourceMode] = useState<'policy' | 'raw'>('policy');
  const [aiDocId, setAiDocId] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiRawText, setAiRawText] = useState('');
  const [aiCohorts, setAiCohorts] = useState<string[]>([college.defaultCohort]);
  const [aiDraft, setAiDraft] = useState<Omit<CampusProcessGuide, 'id' | 'updatedAt'> | null>(null);
  const [aiDraftKeywords, setAiDraftKeywords] = useState('');
  const [aiUsage, setAiUsage] = useState<ChatUsageSummary | null>(null);
  const [aiMode, setAiMode] = useState<'live_llm' | 'offline_demo'>('offline_demo');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiPublishing, setAiPublishing] = useState(false);
  const [aiPromptCopied, setAiPromptCopied] = useState(false);
  const aiReqTokenRef = useRef(0);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<CampusProcessGuide | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Dialog refs
  const previewDialogRef = useRef<HTMLDialogElement | null>(null);
  const storyboardDialogRef = useRef<HTMLDialogElement | null>(null);
  const editorDialogRef = useRef<HTMLDialogElement | null>(null);
  const aiDialogRef = useRef<HTMLDialogElement | null>(null);
  const modalFileInputRef = useRef<HTMLInputElement | null>(null);

  const activePolicies = useMemo(
    () => policies.filter((p) => p.status === 'active'),
    [policies]
  );

  const cohortOptions = useMemo(() => {
    const set = new Set<string>([...college.cohorts, '全年级']);
    return Array.from(set);
  }, [college.cohorts]);

  const filteredGuides = useMemo(() => {
    if (filter === 'with_video') return guides.filter((g) => Boolean(g.video));
    if (filter === 'no_video') return guides.filter((g) => !g.video);
    return guides;
  }, [guides, filter]);

  const withVideoCount = useMemo(() => guides.filter((g) => Boolean(g.video)).length, [guides]);

  // Sync native <dialog> open/close states
  useEffect(() => {
    const el = previewDialogRef.current;
    if (!el) return;
    if (previewGuide && !el.open) el.showModal();
    else if (!previewGuide && el.open) el.close();
  }, [previewGuide]);

  useEffect(() => {
    const el = storyboardDialogRef.current;
    if (!el) return;
    if (storyboardGuide && !el.open) {
      setPromptCopied(false);
      el.showModal();
    } else if (!storyboardGuide && el.open) {
      el.close();
    }
  }, [storyboardGuide]);

  useEffect(() => {
    const el = editorDialogRef.current;
    if (!el) return;
    if (editorMode !== 'closed' && !el.open) el.showModal();
    else if (editorMode === 'closed' && el.open) el.close();
  }, [editorMode]);

  useEffect(() => {
    const el = aiDialogRef.current;
    if (!el) return;
    if (aiOpen && !el.open) el.showModal();
    else if (!aiOpen && el.open) el.close();
  }, [aiOpen]);

  // Direct card drag-and-drop upload
  const handleDirectCardUpload = async (guide: CampusProcessGuide, file: File) => {
    const err = validateMediaFile(file);
    if (err) {
      onToast(err, 'error');
      return;
    }
    setCardUploadingId(guide.id);
    try {
      await uploadGuideMedia(file, { title: guide.title, guideId: guide.id });
      setFailedPosters((prev) => ({ ...prev, [guide.id]: false }));
      await onRefresh();
      onToast(`已为《${guide.title}》挂载本地视频`);
    } catch (e) {
      onToast(e instanceof Error ? e.message : '视频上传失败', 'error');
    } finally {
      setCardUploadingId(null);
    }
  };

  // Open editor dialogs
  const openCreateWithVideo = () => {
    setTargetGuide(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormCategory('校园办事导览');
    setFormCampus('杨浦校区');
    setFormServiceHours(college.counselorContact.workingHours);
    setFormContactInfo(`${college.counselorContact.office} · ${college.counselorContact.phone}`);
    setFormKeywords('');
    setFormCohorts([college.defaultCohort]);
    setUploadFile(null);
    setUploadMediaTitle('');
    setEditorError(null);
    setEditorMode('create');
  };

  const openEditGuide = (guide: CampusProcessGuide) => {
    setTargetGuide(guide);
    setFormTitle(guide.title);
    setFormSubtitle(guide.subtitle);
    setFormCategory(guide.category);
    setFormCampus(guide.campus);
    setFormServiceHours(guide.serviceHours ?? '');
    setFormContactInfo(guide.contactInfo ?? '');
    setFormKeywords(guide.triggerKeywords.join('，'));
    setFormCohorts(guide.targetCohorts.length > 0 ? guide.targetCohorts : [college.defaultCohort]);
    setUploadFile(null);
    setUploadMediaTitle(guide.video?.title ?? guide.title);
    setEditorError(null);
    setEditorMode('edit');
  };

  const openUploadForGuide = (guide: CampusProcessGuide) => {
    setTargetGuide(guide);
    setUploadFile(null);
    setUploadMediaTitle(guide.video?.title ?? guide.title);
    setEditorError(null);
    setEditorMode('upload');
  };

  const handleSelectModalFile = (file: File | undefined) => {
    if (!file) return;
    const err = validateMediaFile(file);
    if (err) {
      setEditorError(err);
      return;
    }
    setEditorError(null);
    setUploadFile(file);
    if (!uploadMediaTitle.trim()) {
      setUploadMediaTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    if (editorMode === 'create' && !formTitle.trim()) {
      setFormTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const toggleCohort = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    item: string
  ) => {
    if (list.includes(item)) {
      if (list.length === 1) return;
      setter(list.filter((c) => c !== item));
    } else {
      setter([...list, item]);
    }
  };

  const handleSubmitEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditorError(null);

    if (editorMode === 'upload') {
      if (!targetGuide || !uploadFile) {
        setEditorError('请先选择本地视频文件');
        return;
      }
      setEditorBusy(true);
      try {
        await uploadGuideMedia(uploadFile, {
          title: uploadMediaTitle.trim() || targetGuide.title,
          guideId: targetGuide.id,
        });
        setFailedPosters((prev) => ({ ...prev, [targetGuide.id]: false }));
        await onRefresh();
        setEditorMode('closed');
        onToast(`已更新《${targetGuide.title}》的视频`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '视频上传失败';
        setEditorError(msg);
      } finally {
        setEditorBusy(false);
      }
      return;
    }

    if (!formTitle.trim()) {
      setEditorError('请填写导览标题');
      return;
    }

    setEditorBusy(true);
    try {
      const keywords = parseKeywords(formKeywords);
      if (editorMode === 'create') {
        const created = await createGuide({
          title: formTitle.trim(),
          subtitle: formSubtitle.trim() || `${formCampus.trim() || '校园'}办事流程导览`,
          category: formCategory.trim() || '校园办事导览',
          campus: formCampus.trim() || '杨浦校区',
          serviceHours: formServiceHours.trim() || undefined,
          contactInfo: formContactInfo.trim() || undefined,
          triggerKeywords: keywords.length > 0 ? keywords : [formTitle.trim()],
          targetCohorts: formCohorts,
          status: 'active',
          importantWarnings: [],
          mapNodes: [],
          materials: [],
          steps: [],
        });

        if (uploadFile) {
          await uploadGuideMedia(uploadFile, {
            title: uploadMediaTitle.trim() || formTitle.trim(),
            guideId: created.guide.id,
          });
        }
        await onRefresh();
        setEditorMode('closed');
        onToast(
          uploadFile
            ? `已创建导览《${created.guide.title}》并挂载本地视频`
            : `已创建导览《${created.guide.title}》`
        );
      } else if (editorMode === 'edit' && targetGuide) {
        await updateGuide(targetGuide.id, {
          title: formTitle.trim(),
          subtitle: formSubtitle.trim(),
          category: formCategory.trim() || targetGuide.category,
          campus: formCampus.trim() || targetGuide.campus,
          serviceHours: formServiceHours.trim() || undefined,
          contactInfo: formContactInfo.trim() || undefined,
          triggerKeywords: keywords.length > 0 ? keywords : targetGuide.triggerKeywords,
          targetCohorts: formCohorts,
        });
        await onRefresh();
        setEditorMode('closed');
        onToast(`已保存导览《${formTitle.trim()}》`);
      }
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setEditorBusy(false);
    }
  };

  // AI Guide Generator handlers
  const openAiGenerator = () => {
    setAiStep(1);
    setAiSourceMode(activePolicies.length > 0 ? 'policy' : 'raw');
    setAiDocId(activePolicies[0]?.id ?? '');
    setAiTopic('');
    setAiRawText('');
    setAiCohorts([college.defaultCohort]);
    setAiDraft(null);
    setAiDraftKeywords('');
    setAiUsage(null);
    setAiError(null);
    setAiPromptCopied(false);
    setAiOpen(true);
  };

  const handleGenerateAiGuide = async () => {
    if (aiSourceMode === 'policy' && !aiDocId) {
      setAiError('请选择一份现行制度文档');
      return;
    }
    if (aiSourceMode === 'raw' && !aiRawText.trim()) {
      setAiError('请粘贴办事规章正文');
      return;
    }
    setAiError(null);
    setAiStep(2);
    const reqToken = ++aiReqTokenRef.current;

    try {
      const res = await generateAiGuide({
        docId: aiSourceMode === 'policy' ? aiDocId : undefined,
        rawText: aiSourceMode === 'raw' ? aiRawText.trim() : undefined,
        topic: aiTopic.trim() || undefined,
        targetCohorts: aiCohorts,
      });
      if (aiReqTokenRef.current !== reqToken) return;
      setAiDraft(res.guideDraft);
      setAiDraftKeywords(res.guideDraft.triggerKeywords.join('，'));
      setAiUsage(res.usage ?? null);
      setAiMode(res.mode);
      setAiStep(3);
    } catch (err) {
      if (aiReqTokenRef.current !== reqToken) return;
      setAiError(err instanceof Error ? err.message : '生成失败，请重试');
      setAiStep(1);
    }
  };

  const handlePublishAiGuide = async () => {
    if (!aiDraft || !aiDraft.title.trim()) {
      setAiError('请确认导览标题');
      return;
    }
    setAiPublishing(true);
    setAiError(null);
    try {
      const keywords = parseKeywords(aiDraftKeywords);
      const res = await createGuide({
        ...aiDraft,
        title: aiDraft.title.trim(),
        triggerKeywords: keywords.length > 0 ? keywords : aiDraft.triggerKeywords,
        status: 'active',
        aiGenerated: true,
      });
      await onRefresh();
      setAiOpen(false);
      onToast(`已发布导览《${res.guide.title}》，后续可直接点击上传本地视频`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '发布导览失败');
    } finally {
      setAiPublishing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteGuide(deleteTarget.id);
      await onRefresh();
      onToast(`已删除导览《${deleteTarget.title}》`);
      setDeleteTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
            {(
              [
                ['all', `全部 ${guides.length}`],
                ['with_video', `含视频 ${withVideoCount}`],
                ['no_video', `待配视频 ${guides.length - withVideoCount}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`tnum rounded-[10px] px-3 py-1.5 text-xs font-medium transition ${
                  filter === id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateWithVideo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
            >
              <Upload className="h-3.5 w-3.5" />
              新建导览并上传视频
            </button>

            <button
              type="button"
              onClick={openAiGenerator}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI 生成导览与分镜
            </button>
          </div>
        </div>

        {/* Guide Cards Grid */}
        {filteredGuides.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
            <Clapperboard className="mx-auto mb-2 h-7 w-7 opacity-40" />
            当前筛选条件下暂无办事导览
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredGuides.map((guide) => {
              const video = guide.video;
              const isUploading = cardUploadingId === guide.id;
              const isDragOver = cardDragId === guide.id;
              const posterFailed = Boolean(failedPosters[guide.id]);
              const isGif = video?.type === 'image' || video?.mimeType === 'image/gif';

              return (
                <article
                  key={guide.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (cardDragId !== guide.id) setCardDragId(guide.id);
                  }}
                  onDragLeave={() => {
                    if (cardDragId === guide.id) setCardDragId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setCardDragId(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      handleDirectCardUpload(guide, file);
                    }
                  }}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-[var(--bg-surface)] shadow-[var(--shadow-card)] transition ${
                    isDragOver
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft-strong)]'
                      : 'border-[var(--border-subtle)]'
                  }`}
                >
                  {/* Video Cover / Dropzone */}
                  <div
                    className={`relative aspect-video w-full overflow-hidden ${
                      video
                        ? 'bg-[var(--bg-code)]'
                        : 'border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {video ? (
                      <>
                        {isGif ? (
                          <img
                            src={video.url}
                            alt={guide.title}
                            className="h-full w-full object-cover"
                          />
                        ) : video.posterUrl && !posterFailed ? (
                          <img
                            src={video.posterUrl}
                            alt={guide.title}
                            onError={() =>
                              setFailedPosters((prev) => ({ ...prev, [guide.id]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <video
                            key={video.url}
                            src={video.url}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => setPreviewGuide(guide)}
                          aria-label={`播放 ${guide.title}`}
                          className="group absolute inset-0 flex items-center justify-center bg-black/25 transition hover:bg-black/40"
                        >
                          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/92 text-slate-900 shadow-lg transition group-hover:scale-105">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </button>

                        {/* Bottom-right duration & file size */}
                        {(video.durationSec || video.sizeBytes) && (
                          <span className="tnum absolute right-2.5 bottom-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm">
                            {[
                              video.durationSec ? `${video.durationSec}s` : '',
                              formatBytes(video.sizeBytes),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openUploadForGuide(guide)}
                        className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--bg-subtle)] p-4 text-center transition hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] shadow-[var(--shadow-card)]">
                          <Upload className="h-4.5 w-4.5" />
                        </div>
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          暂未挂载演示视频
                        </div>
                        <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                          拖拽文件至此或点击上传 MP4 / WebM / MOV / GIF（≤ 60 MB）
                        </div>
                      </button>
                    )}

                    {/* Uploading Overlay */}
                    {isUploading && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 text-xs font-semibold text-white backdrop-blur-sm">
                        <Loader2 className="h-6 w-6 animate-spin" />
                        <span>正在上传并绑定视频...</span>
                      </div>
                    )}
                  </div>

                  {/* Card Content */}
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {video && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${
                              video.source === 'uploaded'
                                ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                                : 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]'
                            }`}
                          >
                            <Video className="h-3 w-3" />
                            {SOURCE_LABELS[video.source]}
                          </span>
                        )}
                        <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                          {guide.category}
                        </span>
                        {guide.docTitle && (
                          <span className="truncate rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                            《{guide.docTitle}》
                          </span>
                        )}
                        <span className="rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                          {guide.targetCohorts.join(' / ')}
                        </span>
                        {guide.aiGenerated && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-privacy-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-privacy-text)]">
                            <Sparkles className="h-2.5 w-2.5" />
                            AI 生成
                          </span>
                        )}
                      </div>

                      <div>
                        <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                          {guide.title}
                        </h4>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {guide.subtitle}
                        </p>
                      </div>

                      {/* Structured Asset Counts */}
                      <div className="tnum flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-[var(--accent)]" />
                          地图 {guide.mapNodes.length} 点
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ListChecks className="h-3 w-3 text-[var(--accent)]" />
                          流程 {guide.steps.length} 步
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ClipboardList className="h-3 w-3 text-[var(--accent)]" />
                          材料 {guide.materials.length} 项
                        </span>
                        {guide.storyboard && guide.storyboard.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[var(--status-privacy-text)]">
                            <Film className="h-3 w-3" />
                            分镜 {guide.storyboard.length} 镜
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => openUploadForGuide(guide)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft-strong)] disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {video ? '替换本地视频' : '上传本地视频'}
                      </button>

                      <div className="flex items-center gap-1.5">
                        {(guide.externalVideoPrompt || (guide.storyboard?.length ?? 0) > 0) && (
                          <button
                            type="button"
                            onClick={() => setStoryboardGuide(guide)}
                            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <Film className="h-3 w-3" />
                            分镜
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditGuide(guide)}
                          aria-label="编辑导览"
                          className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <Edit3 className="h-3 w-3" />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(guide)}
                          aria-label="删除导览"
                          className="flex h-7 w-7 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-muted)] transition hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* 1. Video Preview Native Dialog */}
      {previewGuide && previewGuide.video && (
        <dialog
          ref={previewDialogRef}
          data-size="lg"
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setPreviewGuide(null);
          }}
          onClick={(e) => {
            if (e.target === previewDialogRef.current) setPreviewGuide(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {previewGuide.video.title || previewGuide.title}
                </h3>
                <div className="tnum mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>{SOURCE_LABELS[previewGuide.video.source]}</span>
                  <span className="font-mono">{previewGuide.video.filename}</span>
                  {previewGuide.video.sizeBytes && (
                    <span>{formatBytes(previewGuide.video.sizeBytes)}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewGuide(null)}
                aria-label="关闭视频预览"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 overflow-y-auto p-4">
              {previewGuide.video.type === 'image' ||
              previewGuide.video.mimeType === 'image/gif' ? (
                <img
                  src={previewGuide.video.url}
                  alt={previewGuide.title}
                  className="mx-auto max-h-[64dvh] w-auto rounded-xl object-contain"
                />
              ) : (
                <video
                  key={previewGuide.video.url}
                  src={previewGuide.video.url}
                  poster={previewGuide.video.posterUrl}
                  controls
                  playsInline
                  autoPlay
                  className="max-h-[64dvh] w-full rounded-xl bg-black"
                />
              )}

              {previewGuide.video.caption && (
                <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {previewGuide.video.caption}
                </p>
              )}
            </div>

            <div className="pb-safe flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  const target = previewGuide;
                  setPreviewGuide(null);
                  openUploadForGuide(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Upload className="h-3.5 w-3.5" />
                替换本地视频
              </button>
              <button
                type="button"
                onClick={() => setPreviewGuide(null)}
                className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
              >
                关闭
              </button>
            </div>
          </div>
        </dialog>
      )}

      {/* 2. Existing Guide Storyboard & Prompt Inspector Dialog */}
      {storyboardGuide && (
        <dialog
          ref={storyboardDialogRef}
          data-size="lg"
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            setStoryboardGuide(null);
          }}
          onClick={(e) => {
            if (e.target === storyboardDialogRef.current) setStoryboardGuide(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                  分镜脚本与视频 Prompt
                </h3>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {storyboardGuide.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStoryboardGuide(null)}
                aria-label="关闭分镜弹窗"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {storyboardGuide.externalVideoPrompt && (
                <div className="rounded-2xl border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)]/50 p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--status-privacy-text)]">
                      外部 AI 视频工具 Prompt（适配可灵 / 即梦 / Veo / Sora）
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyToClipboard(
                          storyboardGuide.externalVideoPrompt || ''
                        );
                        if (ok) {
                          setPromptCopied(true);
                          onToast('已复制外部视频 Prompt');
                          window.setTimeout(() => setPromptCopied(false), 2000);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-card)] hover:bg-[var(--bg-subtle)]"
                    >
                      {promptCopied ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--status-success-text)]" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制 Prompt
                        </>
                      )}
                    </button>
                  </div>
                  <p className="select-all rounded-xl bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    {storyboardGuide.externalVideoPrompt}
                  </p>
                </div>
              )}

              {storyboardGuide.storyboard && storyboardGuide.storyboard.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    逐镜脚本（{storyboardGuide.storyboard.length} 镜）
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
                    {storyboardGuide.storyboard.map((scene) => (
                      <div key={scene.sceneNo} className="space-y-1.5 p-3.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            镜头 {scene.sceneNo} · {scene.title}
                          </span>
                          <span className="tnum rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                            {scene.durationSec}s
                          </span>
                        </div>
                        <p className="text-[var(--text-secondary)]">
                          <span className="font-medium text-[var(--text-muted)]">画面：</span>
                          {scene.visualPrompt}
                        </p>
                        {scene.narration && (
                          <p className="text-[var(--text-secondary)]">
                            <span className="font-medium text-[var(--text-muted)]">旁白：</span>
                            {scene.narration}
                          </p>
                        )}
                        <p className="text-[var(--accent)]">
                          <span className="font-medium text-[var(--text-muted)]">字幕：</span>
                          {scene.overlayText}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pb-safe flex justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
              <button
                type="button"
                onClick={() => setStoryboardGuide(null)}
                className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
              >
                完成
              </button>
            </div>
          </div>
        </dialog>
      )}

      {/* 3. Create / Edit Guide & Local Video Upload Dialog */}
      {editorMode !== 'closed' && (
        <dialog
          ref={editorDialogRef}
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            if (!editorBusy) setEditorMode('closed');
          }}
          onClick={(e) => {
            if (e.target === editorDialogRef.current && !editorBusy) setEditorMode('closed');
          }}
        >
          <form
            onSubmit={handleSubmitEditor}
            className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {editorMode === 'upload'
                    ? '上传 / 替换本地视频'
                    : editorMode === 'create'
                      ? '新建导览并上传视频'
                      : '编辑导览信息'}
                </h3>
                {editorMode === 'upload' && targetGuide && (
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">{targetGuide.title}</p>
                )}
              </div>
              <button
                type="button"
                disabled={editorBusy}
                onClick={() => setEditorMode('closed')}
                aria-label="关闭窗口"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {editorError && (
                <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                  {editorError}
                </div>
              )}

              {/* Metadata fields for create & edit */}
              {(editorMode === 'create' || editorMode === 'edit') && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      导览标题
                    </label>
                    <input
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder="例如：杨浦校区图书馆自助打印成绩单导览"
                      className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      简要路径说明
                    </label>
                    <input
                      value={formSubtitle}
                      onChange={(e) => setFormSubtitle(e.target.value)}
                      placeholder="例如：图书馆 8 楼自助打印 → 致远楼 908 盖章"
                      className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        业务分类
                      </label>
                      <input
                        value={formCategory}
                        onChange={(e) => setFormCategory(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        办理校区 / 地点
                      </label>
                      <input
                        value={formCampus}
                        onChange={(e) => setFormCampus(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        办理时间
                      </label>
                      <input
                        value={formServiceHours}
                        onChange={(e) => setFormServiceHours(e.target.value)}
                        placeholder="每周二、周四下午"
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        联系窗口
                      </label>
                      <input
                        value={formContactInfo}
                        onChange={(e) => setFormContactInfo(e.target.value)}
                        placeholder="致远楼 908 · 辅导员"
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      学生提问触发关键词（逗号分隔）
                    </label>
                    <input
                      value={formKeywords}
                      onChange={(e) => setFormKeywords(e.target.value)}
                      placeholder="成绩单，排名证明，致远楼908"
                      className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      适用年级
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {cohortOptions.map((c) => {
                        const active = formCohorts.includes(c);
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => toggleCohort(formCohorts, setFormCohorts, c)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                            }`}
                          >
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Drag-and-drop Video Picker for upload & create */}
              {(editorMode === 'upload' || editorMode === 'create') && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      {editorMode === 'create'
                        ? '挂载本地视频（可选，支持 MP4 / WebM / MOV / GIF）'
                        : '选择本地视频文件（支持 MP4 / WebM / MOV / GIF，最大 60 MB）'}
                    </label>
                    <input
                      ref={modalFileInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,image/gif,.mp4,.webm,.mov,.gif"
                      className="hidden"
                      onChange={(e) => {
                        handleSelectModalFile(e.target.files?.[0]);
                        if (modalFileInputRef.current) modalFileInputRef.current.value = '';
                      }}
                    />

                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => modalFileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          modalFileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setUploadDragActive(true);
                      }}
                      onDragLeave={() => setUploadDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setUploadDragActive(false);
                        handleSelectModalFile(e.dataTransfer.files?.[0]);
                      }}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
                        uploadDragActive
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)]/70'
                      }`}
                    >
                      {uploadFile ? (
                        <>
                          <CheckCircle2 className="h-7 w-7 text-[var(--status-success-text)]" />
                          <div className="mt-2 max-w-full truncate text-xs font-semibold text-[var(--text-primary)]">
                            {uploadFile.name}
                          </div>
                          <div className="tnum mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {formatBytes(uploadFile.size)} · 点击或拖入新文件替换
                          </div>
                        </>
                      ) : (
                        <>
                          <Upload className="h-7 w-7 text-[var(--accent)]" />
                          <div className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                            拖拽视频到此处，或点击浏览本地文件
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            MP4 / WebM / MOV / GIF · 单文件上限 60 MB
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {uploadFile && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        视频显示标题
                      </label>
                      <input
                        value={uploadMediaTitle}
                        onChange={(e) => setUploadMediaTitle(e.target.value)}
                        placeholder="在学生端播放器顶部展示的标题"
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pb-safe flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
              <button
                type="button"
                disabled={editorBusy}
                onClick={() => setEditorMode('closed')}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={editorBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {editorBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editorBusy
                  ? '上传处理中...'
                  : editorMode === 'upload'
                    ? '开始上传'
                    : editorMode === 'create'
                      ? uploadFile
                        ? '创建并上传'
                        : '创建导览'
                      : '保存修改'}
              </button>
            </div>
          </form>
        </dialog>
      )}

      {/* 4. 3-Step AI Structured Guide & Storyboard Prompt Dialog */}
      {aiOpen && (
        <dialog
          ref={aiDialogRef}
          data-size="lg"
          data-sheet="mobile"
          className="hig-dialog"
          onCancel={(e) => {
            e.preventDefault();
            if (!aiPublishing) {
              aiReqTokenRef.current += 1;
              setAiOpen(false);
            }
          }}
          onClick={(e) => {
            if (e.target === aiDialogRef.current && !aiPublishing) {
              aiReqTokenRef.current += 1;
              setAiOpen(false);
            }
          }}
        >
          <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-elevated)] md:rounded-2xl">
            {/* Dialog Header + Stepper */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="flex items-center gap-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  AI 生成导览与分镜
                </h3>
                <div className="tnum hidden items-center gap-1.5 text-[11px] sm:flex">
                  {(
                    [
                      [1, '选择来源'],
                      [2, '模型生成'],
                      [3, '审校发布'],
                    ] as const
                  ).map(([num, label]) => (
                    <span
                      key={num}
                      className={`rounded-full px-2.5 py-0.5 font-medium ${
                        aiStep === num
                          ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                          : aiStep > num
                            ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {num}. {label}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={aiPublishing}
                onClick={() => {
                  aiReqTokenRef.current += 1;
                  setAiOpen(false);
                }}
                aria-label="关闭生成器"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step 1: Select Source */}
            {aiStep === 1 && (
              <>
                <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-5">
                  {aiError && (
                    <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                      {aiError}
                    </div>
                  )}

                  <div className="flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setAiSourceMode('policy')}
                      className={`flex-1 rounded-[10px] py-1.5 text-xs font-semibold transition ${
                        aiSourceMode === 'policy'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      关联现行制度
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiSourceMode('raw')}
                      className={`flex-1 rounded-[10px] py-1.5 text-xs font-semibold transition ${
                        aiSourceMode === 'raw'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      粘贴规章正文
                    </button>
                  </div>

                  {aiSourceMode === 'policy' ? (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        选择现行制度
                      </label>
                      <select
                        value={aiDocId}
                        onChange={(e) => setAiDocId(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      >
                        {activePolicies.map((p) => (
                          <option key={p.id} value={p.id}>
                            《{p.title}》 · {p.docCode}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        规章正文
                      </label>
                      <textarea
                        rows={6}
                        value={aiRawText}
                        onChange={(e) => setAiRawText(e.target.value)}
                        placeholder="粘贴学院办事通知或规章原文，系统将自动提取办理地点、步骤、材料清单与视频分镜脚本..."
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      导览主题（选填，用于聚焦具体办事事项）
                    </label>
                    <input
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="例如：大四政审表与就业推荐表办理"
                      className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      适用年级
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {cohortOptions.map((c) => {
                        const active = aiCohorts.includes(c);
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => toggleCohort(aiCohorts, setAiCohorts, c)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                            }`}
                          >
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="pb-safe flex justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => setAiOpen(false)}
                    className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateAiGuide}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    调用大模型生成
                  </button>
                </div>
              </>
            )}

            {/* Step 2: Calm Progress View */}
            {aiStep === 2 && (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Loader2 className="h-7 w-7 animate-spin" />
                </div>
                <h4 className="mt-4 text-sm font-semibold text-[var(--text-primary)]">
                  正在生成结构化办事导览与分镜脚本
                </h4>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
                  自动解析地点坐标、办理步骤、必带材料清单与外部 AI 视频工具 Prompt...
                </p>
                <button
                  type="button"
                  onClick={() => {
                    aiReqTokenRef.current += 1;
                    setAiStep(1);
                  }}
                  className="mt-6 rounded-xl border border-[var(--border-subtle)] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  取消返回
                </button>
              </div>
            )}

            {/* Step 3: Review, Copy Prompt, Publish */}
            {aiStep === 3 && aiDraft && (
              <>
                <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {aiError && (
                    <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                      {aiError}
                    </div>
                  )}

                  {/* Generation Summary Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)]" />
                      <span className="font-semibold text-[var(--text-primary)]">
                        {aiMode === 'live_llm' ? '在线大模型生成完成' : '离线规则结构化生成完成'}
                      </span>
                    </div>
                    {aiUsage && (
                      <span className="tnum text-[11px] text-[var(--text-muted)]">
                        {aiUsage.model} · {aiUsage.totalTokens.toLocaleString()} Token ·{' '}
                        {aiUsage.currency === 'USD' ? '$' : '¥'}
                        {aiUsage.estimatedCost.toFixed(4)}
                      </span>
                    )}
                  </div>

                  {/* Quick Editable Title & Keywords */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        导览标题（可微调）
                      </label>
                      <input
                        value={aiDraft.title}
                        onChange={(e) => setAiDraft({ ...aiDraft, title: e.target.value })}
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        触发关键词（逗号分隔）
                      </label>
                      <input
                        value={aiDraftKeywords}
                        onChange={(e) => setAiDraftKeywords(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* External Video Tool Prompt Box */}
                  {aiDraft.externalVideoPrompt && (
                    <div className="rounded-2xl border border-[var(--status-privacy-border)] bg-[var(--status-privacy-bg)]/50 p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--status-privacy-text)]">
                          外部 AI 视频工具 Prompt（适配可灵 / 即梦 / Veo / Sora）
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyToClipboard(aiDraft.externalVideoPrompt || '');
                            if (ok) {
                              setAiPromptCopied(true);
                              onToast('已复制外部视频 Prompt');
                              window.setTimeout(() => setAiPromptCopied(false), 2000);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-card)] hover:bg-[var(--bg-subtle)]"
                        >
                          {aiPromptCopied ? (
                            <>
                              <Check className="h-3 w-3 text-[var(--status-success-text)]" />
                              已复制
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              复制 Prompt
                            </>
                          )}
                        </button>
                      </div>
                      <p className="select-all rounded-xl bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        {aiDraft.externalVideoPrompt}
                      </p>
                    </div>
                  )}

                  {/* Map Nodes + Materials */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                        地图节点预览（{aiDraft.mapNodes.length}）
                      </div>
                      <div className="space-y-2">
                        {aiDraft.mapNodes.map((node) => (
                          <div
                            key={node.id}
                            className="rounded-xl bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {node.name}
                              </span>
                              <span className="text-[10.5px] text-[var(--text-muted)]">
                                {node.campus}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              {node.actionSummary}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <ClipboardList className="h-3.5 w-3.5 text-[var(--accent)]" />
                        必带材料清单（{aiDraft.materials.length}）
                      </div>
                      <div className="space-y-2">
                        {aiDraft.materials.map((mat) => (
                          <div
                            key={mat.id}
                            className="rounded-xl bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {mat.name}
                              </span>
                              {mat.required && (
                                <span className="rounded bg-[var(--status-danger-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-danger-text)]">
                                  必备
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              {mat.sourceHint}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Process Steps */}
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" />
                      流程步骤（{aiDraft.steps.length}）
                    </div>
                    <ol className="space-y-2">
                      {aiDraft.steps.map((st) => (
                        <li
                          key={st.stepNo}
                          className="flex gap-2.5 rounded-xl bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                        >
                          <span className="tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[10.5px] font-semibold text-[var(--accent-text)]">
                            {st.stepNo}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[var(--text-primary)]">
                              {st.title}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                              {st.description}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* Video Storyboard Scenes */}
                  {aiDraft.storyboard && aiDraft.storyboard.length > 0 && (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <Film className="h-3.5 w-3.5 text-[var(--status-privacy-text)]" />
                        逐镜视频分镜脚本（{aiDraft.storyboard.length} 镜）
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {aiDraft.storyboard.map((sc) => (
                          <div key={sc.sceneNo} className="space-y-1 py-2.5 first:pt-0 last:pb-0 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[var(--text-primary)]">
                                镜头 {sc.sceneNo} · {sc.title}
                              </span>
                              <span className="tnum text-[11px] text-[var(--text-muted)]">
                                {sc.durationSec}s
                              </span>
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              <span className="text-[var(--text-muted)]">画面：</span>
                              {sc.visualPrompt}
                            </p>
                            {sc.narration && (
                              <p className="text-[11px] text-[var(--text-secondary)]">
                                <span className="text-[var(--text-muted)]">旁白：</span>
                                {sc.narration}
                              </p>
                            )}
                            <p className="text-[11px] text-[var(--accent)]">
                              <span className="text-[var(--text-muted)]">字幕：</span>
                              {sc.overlayText}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-[var(--text-muted)]">
                    发布后可在导览卡片点击「上传本地视频」，将外部视频工具生成的 MP4 直接挂载至学生端。
                  </p>
                </div>

                <div className="pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
                  <button
                    type="button"
                    disabled={aiPublishing}
                    onClick={() => setAiStep(1)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    返回修改
                  </button>

                  <button
                    type="button"
                    disabled={aiPublishing}
                    onClick={handlePublishAiGuide}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {aiPublishing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {aiPublishing ? '发布中...' : '发布上线到学生端'}
                  </button>
                </div>
              </>
            )}
          </div>
        </dialog>
      )}

      {/* Delete Guide Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除办事导览"
        description={
          deleteTarget
            ? `确定删除导览《${deleteTarget.title}》吗？删除后学生端将不再匹配该地图路线与视频导览。`
            : ''
        }
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
};
