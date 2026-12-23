import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clapperboard,
  ClipboardList,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Film,
  Link2,
  ListChecks,
  Loader2,
  MapPin,
  Play,
  Plus,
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
  GuideMediaAsset,
  MediaStorageAdminConfig,
  MediaStoragePreset,
  PolicyDocument,
} from '@shared/types';
import {
  bindExternalGuideVideo,
  createGuide,
  deleteGuide,
  generateAiGuide,
  publishGuideVideoToCdn,
  updateGuide,
  uploadGuideMedia,
} from '../../api/client';
import { ConfirmDialog } from './ConfirmDialog';
import { MediaStorageDialog } from './MediaStorageDialog';

interface MediaGuidesTabProps {
  college: CollegeConfig;
  guides: CampusProcessGuide[];
  policies: PolicyDocument[];
  mediaStorageConfig: MediaStorageAdminConfig | null;
  mediaStoragePresets: MediaStoragePreset[];
  onMediaStorageUpdated: (config: MediaStorageAdminConfig) => Promise<void> | void;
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

function getVideoDeliveryMeta(video: GuideMediaAsset): {
  label: string;
  tone: 'success' | 'warning' | 'neutral';
  canPushCdn: boolean;
} {
  if (video.deliveryStatus === 'cdn_published') {
    return {
      label: video.cdnProvider ? `CDN · ${video.cdnProvider}` : 'CDN 已发布',
      tone: 'success',
      canPushCdn: false,
    };
  }
  if (video.playbackKind === 'bilibili' || Boolean(video.embedUrl)) {
    return {
      label: video.bvid ? `B 站内嵌 · ${video.bvid}` : 'B 站内嵌',
      tone: 'success',
      canPushCdn: false,
    };
  }
  if (video.deliveryStatus === 'external_linked' || video.source === 'external') {
    return {
      label: '外部 HTTPS 直链',
      tone: 'success',
      canPushCdn: false,
    };
  }
  if (video.deliveryStatus === 'archived_pending') {
    return {
      label: '仅本地留档 · 待推 CDN',
      tone: 'warning',
      canPushCdn: true,
    };
  }
  return {
    label: video.source === 'seed' ? '内置演示视频' : '本地留档',
    tone: 'neutral',
    canPushCdn: true,
  };
}

function detectExternalLinkHint(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const bv = trimmed.match(/\b(BV[0-9A-Za-z]{10})\b/);
  if (bv) return `已识别 B 站视频 ${bv[1]}（将自动转为官方安全嵌入播放器）`;
  if (/^https?:\/\/b23\.tv\//i.test(trimmed)) return '已识别 B 站短链（保存时自动解析 BV 号）';
  if (/^https:\/\//i.test(trimmed)) return '已识别外部 HTTPS 视频直链（完整保留手机横屏剧场）';
  if (/^http:\/\//i.test(trimmed)) return '请使用 https:// 协议链接，避免微信 H5 拦截播放';
  return null;
}

type DetailSubTab = 'steps' | 'map' | 'materials' | 'storyboard';

export const MediaGuidesTab: React.FC<MediaGuidesTabProps> = ({
  college,
  guides,
  policies,
  mediaStorageConfig,
  mediaStoragePresets,
  onMediaStorageUpdated,
  onRefresh,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'with_video' | 'no_video'>('all');
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailSubTab>('steps');
  const [failedPosters, setFailedPosters] = useState<Record<string, boolean>>({});
  const [dragTargetId, setDragTargetId] = useState<string | null>(null);
  const [uploadingGuideId, setUploadingGuideId] = useState<string | null>(null);
  const [publishingGuideId, setPublishingGuideId] = useState<string | null>(null);
  const [storageDialogOpen, setStorageDialogOpen] = useState(false);

  // Dialog states
  const [previewGuide, setPreviewGuide] = useState<CampusProcessGuide | null>(null);
  const [storyboardGuide, setStoryboardGuide] = useState<CampusProcessGuide | null>(null);
  const [promptCopied, setPromptCopied] = useState(false);

  // Upload / External / Create / Edit guide modal
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit' | 'upload'>('closed');
  const [videoBindTab, setVideoBindTab] = useState<'upload' | 'external'>('upload');
  const [externalUrlInput, setExternalUrlInput] = useState('');
  const [externalPosterInput, setExternalPosterInput] = useState('');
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

  const selectedGuide = useMemo(() => {
    if (filteredGuides.length === 0) return null;
    if (selectedGuideId) {
      const hit = filteredGuides.find((g) => g.id === selectedGuideId);
      if (hit) return hit;
    }
    return filteredGuides[0];
  }, [filteredGuides, selectedGuideId]);

  const withVideoCount = useMemo(() => guides.filter((g) => Boolean(g.video)).length, [guides]);
  const cdnReady = Boolean(
    mediaStorageConfig?.enabled &&
      mediaStorageConfig?.hasCredentials &&
      mediaStorageConfig?.endpoint &&
      mediaStorageConfig?.bucket
  );
  const pendingLocalVideoCount = useMemo(
    () =>
      guides.filter(
        (g) => Boolean(g.video) && getVideoDeliveryMeta(g.video!).canPushCdn
      ).length,
    [guides]
  );

  // Reset detail sub-tab if storyboard is not present on newly selected guide
  useEffect(() => {
    if (
      detailTab === 'storyboard' &&
      selectedGuide &&
      (!selectedGuide.storyboard || selectedGuide.storyboard.length === 0) &&
      !selectedGuide.externalVideoPrompt
    ) {
      setDetailTab('steps');
    }
  }, [detailTab, selectedGuide]);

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

  // Direct drag-and-drop upload (local archive + auto CDN push if configured)
  const handleDirectUpload = async (guide: CampusProcessGuide, file: File) => {
    const err = validateMediaFile(file);
    if (err) {
      onToast(err, 'error');
      return;
    }
    setUploadingGuideId(guide.id);
    try {
      const res = await uploadGuideMedia(file, { title: guide.title, guideId: guide.id });
      setFailedPosters((prev) => ({ ...prev, [guide.id]: false }));
      await onRefresh();
      if (res.warning) {
        onToast(res.warning, 'error');
      } else if (res.media.deliveryStatus === 'cdn_published') {
        onToast(`已本地留档并自动推送至 CDN：《${guide.title}》`);
      } else {
        onToast(`已存入服务器留档（未配 CDN，暂不对学生直传）：《${guide.title}》`);
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : '视频上传失败', 'error');
    } finally {
      setUploadingGuideId(null);
    }
  };

  const handlePublishSingleToCdn = async (guide: CampusProcessGuide) => {
    if (!cdnReady) {
      setStorageDialogOpen(true);
      onToast('请先启用并完成云存储 / CDN 配置');
      return;
    }
    setPublishingGuideId(guide.id);
    try {
      await publishGuideVideoToCdn(guide.id);
      setFailedPosters((prev) => ({ ...prev, [guide.id]: false }));
      await onRefresh();
      onToast(`已将《${guide.title}》推送至 CDN 并切换为外链`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '推送至 CDN 失败', 'error');
    } finally {
      setPublishingGuideId(null);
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

  const openUploadForGuide = (
    guide: CampusProcessGuide,
    initialTab: 'upload' | 'external' = 'upload'
  ) => {
    setTargetGuide(guide);
    setUploadFile(null);
    setUploadMediaTitle(guide.video?.title ?? guide.title);
    setExternalUrlInput(
      guide.video?.externalPageUrl ||
        (guide.video?.source === 'external' ? guide.video.url : '')
    );
    setExternalPosterInput(
      guide.video?.posterUrl?.startsWith('https://') ? guide.video.posterUrl : ''
    );
    setVideoBindTab(initialTab);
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
      if (!targetGuide) return;
      if (videoBindTab === 'external') {
        if (!externalUrlInput.trim()) {
          setEditorError('请填写外部 HTTPS 视频直链或 B 站链接 / BV 号');
          return;
        }
        setEditorBusy(true);
        try {
          const res = await bindExternalGuideVideo(targetGuide.id, {
            url: externalUrlInput.trim(),
            title: uploadMediaTitle.trim() || targetGuide.title,
            posterUrl: externalPosterInput.trim() || undefined,
          });
          setFailedPosters((prev) => ({ ...prev, [targetGuide.id]: false }));
          await onRefresh();
          setEditorMode('closed');
          onToast(
            res.media.playbackKind === 'bilibili'
              ? `已为《${targetGuide.title}》绑定 B 站内嵌视频 (${res.media.bvid})`
              : `已为《${targetGuide.title}》绑定外部 HTTPS 视频源`
          );
        } catch (err) {
          setEditorError(err instanceof Error ? err.message : '绑定外部视频失败');
        } finally {
          setEditorBusy(false);
        }
        return;
      }

      if (!uploadFile) {
        setEditorError('请先选择本地视频文件');
        return;
      }
      setEditorBusy(true);
      try {
        const res = await uploadGuideMedia(uploadFile, {
          title: uploadMediaTitle.trim() || targetGuide.title,
          guideId: targetGuide.id,
        });
        setFailedPosters((prev) => ({ ...prev, [targetGuide.id]: false }));
        await onRefresh();
        setEditorMode('closed');
        if (res.warning) {
          onToast(res.warning, 'error');
        } else if (res.media.deliveryStatus === 'cdn_published') {
          onToast(`已本地留档并自动推送至 CDN：《${targetGuide.title}》`);
        } else {
          onToast(`已存入服务器留档，配置 CDN 后可一键推送上线`);
        }
      } catch (err) {
        setEditorError(err instanceof Error ? err.message : '视频上传失败');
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
        setSelectedGuideId(created.guide.id);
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
      setSelectedGuideId(res.guide.id);
      await onRefresh();
      setAiOpen(false);
      onToast(`已发布导览《${res.guide.title}》，可直接上传本地视频`);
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

  const inputClass =
    'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none';

  const selectedVideo = selectedGuide?.video;
  const selectedIsBilibili = Boolean(
    selectedVideo && (selectedVideo.playbackKind === 'bilibili' || selectedVideo.embedUrl)
  );
  const selectedDeliveryMeta = selectedVideo ? getVideoDeliveryMeta(selectedVideo) : null;
  const selectedPublishing = selectedGuide ? publishingGuideId === selectedGuide.id : false;
  const selectedIsGif =
    selectedVideo?.type === 'image' || selectedVideo?.mimeType === 'image/gif';
  const selectedPosterFailed = selectedGuide ? Boolean(failedPosters[selectedGuide.id]) : false;
  const selectedUploading = selectedGuide ? uploadingGuideId === selectedGuide.id : false;
  const selectedDragOver = selectedGuide ? dragTargetId === `stage-${selectedGuide.id}` : false;
  const selectedHasStoryboard = Boolean(
    selectedGuide &&
      (selectedGuide.externalVideoPrompt || (selectedGuide.storyboard?.length ?? 0) > 0)
  );

  return (
    <>
      <div className="space-y-4">
        {/* Desktop Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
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
                className={`tnum rounded-[6px] px-3 py-1 text-xs font-medium transition ${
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
              onClick={() => setStorageDialogOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  cdnReady ? 'bg-[var(--status-success-text)]' : 'bg-[var(--text-muted)]'
                }`}
              />
              <Cloud className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>{cdnReady ? `CDN · ${mediaStorageConfig?.providerName}` : '视频源 / CDN'}</span>
            </button>

            <button
              type="button"
              onClick={openCreateWithVideo}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
            >
              <Plus className="h-3.5 w-3.5" />
              新建导览
            </button>

            <button
              type="button"
              onClick={openAiGenerator}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI 生成导览
            </button>
          </div>
        </div>

        {/* Desktop Master-Detail Split */}
        {filteredGuides.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-12 text-center text-xs text-[var(--text-muted)]">
            <Clapperboard className="mx-auto mb-2 h-7 w-7 opacity-35" />
            当前筛选条件下暂无办事导览
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Left Guide Master List */}
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-5 xl:col-span-4">
              {filteredGuides.map((guide) => {
                const video = guide.video;
                const isSelected = selectedGuide?.id === guide.id;
                const isRowUploading = uploadingGuideId === guide.id;
                const isRowDragOver = dragTargetId === `row-${guide.id}`;
                const posterFailed = Boolean(failedPosters[guide.id]);
                const isGif = video?.type === 'image' || video?.mimeType === 'image/gif';

                return (
                  <button
                    key={guide.id}
                    type="button"
                    onClick={() => setSelectedGuideId(guide.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragTargetId !== `row-${guide.id}`) {
                        setDragTargetId(`row-${guide.id}`);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragTargetId === `row-${guide.id}`) setDragTargetId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragTargetId(null);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleDirectUpload(guide, file);
                    }}
                    className={`relative flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors ${
                      isRowDragOver
                        ? 'bg-[var(--accent-soft)] ring-2 ring-inset ring-[var(--accent)]'
                        : isSelected
                          ? 'bg-[var(--accent-soft)]/70'
                          : 'hover:bg-[var(--bg-subtle)]/50'
                    }`}
                  >
                    {/* Compact 16:9 Thumbnail */}
                    <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                      {video ? (
                        isGif ? (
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
                        ) : video.playbackKind === 'bilibili' || video.embedUrl ? (
                          <div className="flex h-full w-full flex-col items-center justify-center bg-[#1c1c1e] text-[10px] font-semibold text-white/85">
                            <span>B 站</span>
                          </div>
                        ) : (
                          <video
                            key={video.url}
                            src={video.url}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        )
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                          <Video className="h-4 w-4 opacity-50" />
                        </div>
                      )}

                      {isRowUploading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                          <Loader2 className="h-4 w-4 animate-spin" />
                        </div>
                      )}
                    </div>

                    {/* Text Metadata */}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {guide.title}
                      </div>
                      <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                        {guide.subtitle}
                      </div>
                      <div className="tnum mt-1 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              video
                                ? getVideoDeliveryMeta(video).tone === 'warning'
                                  ? 'bg-[var(--status-warning-text)]'
                                  : 'bg-[var(--status-success-text)]'
                                : 'bg-[var(--border-strong)]'
                            }`}
                          />
                          {video
                            ? video.deliveryStatus === 'archived_pending'
                              ? '待推 CDN'
                              : video.playbackKind === 'bilibili'
                                ? 'B 站内嵌'
                                : video.deliveryStatus === 'cdn_published'
                                  ? 'CDN'
                                  : video.durationSec
                                    ? `${video.durationSec}s`
                                    : '已配视频'
                            : '待配视频'}
                        </span>
                        <span>·</span>
                        <span>{guide.steps.length} 步</span>
                        <span>·</span>
                        <span>{guide.mapNodes.length} 点</span>
                        {guide.matterProfiles && guide.matterProfiles.length > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-[var(--accent)]">
                              {guide.matterProfiles.length} 事项
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Guide Studio & Preview Workspace */}
            {selectedGuide && (
              <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-7 xl:col-span-8">
                {/* Studio Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span>{selectedGuide.campus}</span>
                      <span>·</span>
                      <span>{selectedGuide.category}</span>
                      <span>·</span>
                      <span>{selectedGuide.targetCohorts.join(' / ')}</span>
                      {selectedGuide.aiGenerated && (
                        <>
                          <span>·</span>
                          <span className="text-[var(--accent)]">AI 辅助生成</span>
                        </>
                      )}
                    </div>
                    <h3 className="mt-1 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                      {selectedGuide.title}
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {selectedGuide.subtitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedUploading || selectedPublishing}
                      onClick={() => openUploadForGuide(selectedGuide, 'upload')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft-strong)] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {selectedVideo ? '更新视频' : '绑定视频'}
                    </button>

                    <button
                      type="button"
                      disabled={selectedUploading || selectedPublishing}
                      onClick={() => openUploadForGuide(selectedGuide, 'external')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      外链/B站
                    </button>

                    {selectedVideo && selectedDeliveryMeta?.canPushCdn && (
                      <button
                        type="button"
                        disabled={selectedPublishing || selectedUploading}
                        onClick={() => void handlePublishSingleToCdn(selectedGuide)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)]/60 px-2.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)] disabled:opacity-50"
                      >
                        {selectedPublishing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CloudUpload className="h-3.5 w-3.5" />
                        )}
                        {selectedPublishing ? '推送中...' : '推至 CDN'}
                      </button>
                    )}

                    {selectedVideo?.archiveFilename && (
                      <a
                        href={`/api/media/archive/${encodeURIComponent(selectedVideo.archiveFilename)}`}
                        download
                        title="下载服务器留档原始视频"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        留档
                      </a>
                    )}

                    {selectedHasStoryboard && (
                      <button
                        type="button"
                        onClick={() => setStoryboardGuide(selectedGuide)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <Film className="h-3.5 w-3.5" />
                        分镜
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditGuide(selectedGuide)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      编辑
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selectedGuide)}
                      aria-label="删除导览"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] transition hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Studio Body */}
                <div className="space-y-5 p-5">
                  {/* 16:9 Media Stage with Drag & Drop */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragTargetId !== `stage-${selectedGuide.id}`) {
                        setDragTargetId(`stage-${selectedGuide.id}`);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragTargetId === `stage-${selectedGuide.id}`) setDragTargetId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragTargetId(null);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleDirectUpload(selectedGuide, file);
                    }}
                    className={`relative aspect-video w-full overflow-hidden rounded-xl border transition ${
                      selectedDragOver
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft-strong)]'
                        : 'border-[var(--border-subtle)]'
                    } ${selectedVideo ? 'bg-[var(--bg-code)]' : 'bg-[var(--bg-subtle)]/55'}`}
                  >
                    {selectedVideo ? (
                      <>
                        {selectedIsGif ? (
                          <img
                            src={selectedVideo.url}
                            alt={selectedGuide.title}
                            className="h-full w-full object-cover"
                          />
                        ) : selectedVideo.posterUrl && !selectedPosterFailed ? (
                          <img
                            src={selectedVideo.posterUrl}
                            alt={selectedGuide.title}
                            onError={() =>
                              setFailedPosters((prev) => ({
                                ...prev,
                                [selectedGuide.id]: true,
                              }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : selectedIsBilibili ? (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#16181f] text-white/85">
                            <Film className="h-9 w-9 text-white/60" />
                            <div className="text-sm font-semibold">{selectedVideo.title}</div>
                            <div className="font-mono text-xs text-white/60">
                              B 站内嵌 · {selectedVideo.bvid || 'player.bilibili.com'}
                            </div>
                          </div>
                        ) : (
                          <video
                            key={selectedVideo.url}
                            src={selectedVideo.url}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => setPreviewGuide(selectedGuide)}
                          aria-label={`播放 ${selectedGuide.title}`}
                          className="group absolute inset-0 flex items-center justify-center bg-black/25 transition hover:bg-black/38"
                        >
                          <span className="flex h-13 w-13 items-center justify-center rounded-full bg-white/95 text-slate-900 shadow-lg transition group-hover:scale-105">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </button>

                        <div className="tnum absolute right-3 bottom-3 left-3 flex items-center justify-between gap-2">
                          <span className="rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                            {selectedDeliveryMeta?.label} · {selectedVideo.filename}
                          </span>
                          {(selectedVideo.durationSec || selectedVideo.sizeBytes) && (
                            <span className="rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                              {[
                                selectedVideo.durationSec ? `${selectedVideo.durationSec}s` : '',
                                formatBytes(selectedVideo.sizeBytes),
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openUploadForGuide(selectedGuide, 'upload')}
                        className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center transition hover:bg-[var(--bg-subtle)]"
                      >
                        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)]">
                          <Upload className="h-4.5 w-4.5" />
                        </div>
                        <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                          暂未挂载演示视频
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          拖拽视频至此自动留档/发布 CDN，或点击绑定外部直链 / B 站视频
                        </div>
                      </button>
                    )}

                    {selectedUploading && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 text-xs font-semibold text-white backdrop-blur-sm">
                        <Loader2 className="h-6 w-6 animate-spin" />
                        <span>正在上传并绑定视频...</span>
                      </div>
                    )}
                  </div>

                  {selectedVideo?.deliveryStatus === 'archived_pending' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-2.5 text-xs text-[var(--status-warning-text)]">
                      <span>
                        当前视频仅保存于本机留档，学生端暂不可见。配置云存储后可一键推送至 CDN，或改绑外部直链 / B 站。
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePublishSingleToCdn(selectedGuide)}
                        className="shrink-0 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] shadow-xs"
                      >
                        {cdnReady ? '立即推至 CDN' : '配置 CDN'}
                      </button>
                    </div>
                  )}

                  {/* Key Info Summary Grid */}
                  <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--border-subtle)] text-xs sm:grid-cols-2">
                    <div className="bg-[var(--bg-surface)] px-4 py-2.5">
                      <dt className="text-[11px] text-[var(--text-muted)]">办理时间</dt>
                      <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                        {selectedGuide.serviceHours || '—'}
                      </dd>
                    </div>
                    <div className="bg-[var(--bg-surface)] px-4 py-2.5">
                      <dt className="text-[11px] text-[var(--text-muted)]">联系窗口</dt>
                      <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                        {selectedGuide.contactInfo || '—'}
                      </dd>
                    </div>
                    <div className="bg-[var(--bg-surface)] px-4 py-2.5">
                      <dt className="text-[11px] text-[var(--text-muted)]">关联制度</dt>
                      <dd className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                        {selectedGuide.docTitle ? `《${selectedGuide.docTitle}》` : '—'}
                      </dd>
                    </div>
                    <div className="bg-[var(--bg-surface)] px-4 py-2.5">
                      <dt className="text-[11px] text-[var(--text-muted)]">触发关键词</dt>
                      <dd className="mt-0.5 truncate text-[var(--text-secondary)]">
                        {selectedGuide.triggerKeywords.join('、') || '—'}
                      </dd>
                    </div>
                    {selectedGuide.matterProfiles && selectedGuide.matterProfiles.length > 0 && (
                      <div className="bg-[var(--bg-surface)] px-4 py-2.5 sm:col-span-2">
                        <dt className="text-[11px] text-[var(--text-muted)]">覆盖子事项</dt>
                        <dd className="mt-1.5 flex flex-wrap gap-1.5">
                          {selectedGuide.matterProfiles.map((profile) => (
                            <span
                              key={profile.matterId}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                            >
                              <span>{profile.matterTitle}</span>
                              {profile.videoChapterLabel && (
                                <span className="tnum text-[10px] text-[var(--accent)]">
                                  · 视频定位
                                </span>
                              )}
                            </span>
                          ))}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {/* Structured Guide Sub-Views */}
                  <div className="space-y-3">
                    <div className="inline-flex flex-wrap rounded-lg bg-[var(--bg-subtle)] p-0.5">
                      {(
                        [
                          ['steps', `流程步骤 (${selectedGuide.steps.length})`],
                          ['map', `地图点位 (${selectedGuide.mapNodes.length})`],
                          ['materials', `必备材料 (${selectedGuide.materials.length})`],
                          ...(selectedHasStoryboard
                            ? [
                                [
                                  'storyboard',
                                  `分镜脚本 (${selectedGuide.storyboard?.length ?? 0})`,
                                ] as const,
                              ]
                            : []),
                        ] as ReadonlyArray<readonly [DetailSubTab, string]>
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setDetailTab(id)}
                          className={`tnum rounded-[6px] px-3 py-1 text-xs font-medium transition ${
                            detailTab === id
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {detailTab === 'steps' && (
                      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {selectedGuide.steps.length === 0 ? (
                          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                            暂未配置分步指引
                          </div>
                        ) : (
                          selectedGuide.steps.map((st) => (
                            <div key={st.stepNo} className="flex gap-3 px-4 py-3 text-xs">
                              <span className="tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)]">
                                {st.stepNo}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--text-primary)]">
                                    {st.title}
                                  </span>
                                  {st.location && (
                                    <span className="text-[11px] text-[var(--text-muted)]">
                                      {st.location}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
                                  {st.description}
                                </p>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {detailTab === 'map' && (
                      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {selectedGuide.mapNodes.length === 0 ? (
                          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                            暂未配置校园地图点位
                          </div>
                        ) : (
                          selectedGuide.mapNodes.map((node) => (
                            <div
                              key={node.id}
                              className="flex items-start justify-between gap-3 px-4 py-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                                  <span>{node.name}</span>
                                </div>
                                <p className="mt-0.5 text-[var(--text-secondary)]">
                                  {node.actionSummary}
                                </p>
                              </div>
                              <div className="shrink-0 text-right text-[11px] text-[var(--text-muted)]">
                                <div>{node.campus}</div>
                                {node.hours && <div className="tnum mt-0.5">{node.hours}</div>}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {detailTab === 'materials' && (
                      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {selectedGuide.materials.length === 0 ? (
                          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                            暂未配置必备材料清单
                          </div>
                        ) : (
                          selectedGuide.materials.map((mat) => (
                            <div
                              key={mat.id}
                              className="flex items-start justify-between gap-3 px-4 py-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                                  <span>{mat.name}</span>
                                  {mat.required && (
                                    <span className="text-[10.5px] font-medium text-[var(--status-danger-text)]">
                                      必备
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[var(--text-secondary)]">
                                  {mat.sourceHint}
                                </p>
                              </div>
                              {mat.note && (
                                <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                                  {mat.note}
                                </span>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {detailTab === 'storyboard' && selectedHasStoryboard && (
                      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {(selectedGuide.storyboard ?? []).map((sc) => (
                          <div key={sc.sceneNo} className="space-y-1 px-4 py-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                镜头 {sc.sceneNo} · {sc.title}
                              </span>
                              <span className="tnum text-[11px] text-[var(--text-muted)]">
                                {sc.durationSec}s
                              </span>
                            </div>
                            {sc.narration && (
                              <p className="text-[var(--text-secondary)]">{sc.narration}</p>
                            )}
                            <p className="text-[11px] text-[var(--accent)]">
                              字幕：{sc.overlayText}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}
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
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {previewGuide.video.title || previewGuide.title}
                </h3>
                <div className="tnum mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>{getVideoDeliveryMeta(previewGuide.video).label}</span>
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
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 overflow-y-auto p-5">
              {previewGuide.video.playbackKind === 'bilibili' || previewGuide.video.embedUrl ? (
                <div className="space-y-3">
                  <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                    <iframe
                      src={previewGuide.video.embedUrl || previewGuide.video.url}
                      title={previewGuide.video.title || previewGuide.title}
                      allow="autoplay; fullscreen; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="no-referrer"
                      className="h-full w-full border-0"
                    />
                  </div>
                  {previewGuide.video.externalPageUrl && (
                    <a
                      href={previewGuide.video.externalPageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      在 B 站打开原视频
                    </a>
                  )}
                </div>
              ) : previewGuide.video.type === 'image' ||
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

            <div className="pb-safe flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3">
              <button
                type="button"
                onClick={() => {
                  const target = previewGuide;
                  setPreviewGuide(null);
                  openUploadForGuide(target);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Upload className="h-3.5 w-3.5" />
                替换本地视频
              </button>
              <button
                type="button"
                onClick={() => setPreviewGuide(null)}
                className="h-8 rounded-lg bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
              >
                关闭
              </button>
            </div>
          </div>
        </dialog>
      )}

      {/* 2. Storyboard & Prompt Inspector Dialog */}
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
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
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
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
              {storyboardGuide.externalVideoPrompt && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      外部视频工具 Prompt（可灵 / 即梦 / Veo / Sora）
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
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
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
                  <p className="select-all rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    {storyboardGuide.externalVideoPrompt}
                  </p>
                </div>
              )}

              {storyboardGuide.storyboard && storyboardGuide.storyboard.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-muted)]">
                    逐镜脚本（{storyboardGuide.storyboard.length} 镜）
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    {storyboardGuide.storyboard.map((scene) => (
                      <div key={scene.sceneNo} className="space-y-1.5 p-4 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            镜头 {scene.sceneNo} · {scene.title}
                          </span>
                          <span className="tnum text-[11px] text-[var(--text-muted)]">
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

            <div className="pb-safe flex justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3">
              <button
                type="button"
                onClick={() => setStoryboardGuide(null)}
                className="h-8 rounded-lg bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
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
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {editorMode === 'upload'
                    ? '绑定 / 更新导览视频'
                    : editorMode === 'create'
                      ? '新建办事导览'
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
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
              {editorError && (
                <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                  {editorError}
                </div>
              )}

              {(editorMode === 'create' || editorMode === 'edit') && (
                <div className="space-y-3.5">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      导览标题
                    </label>
                    <input
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder="例如：杨浦校区图书馆自助打印成绩单导览"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      简要路径说明
                    </label>
                    <input
                      value={formSubtitle}
                      onChange={(e) => setFormSubtitle(e.target.value)}
                      placeholder="例如：图书馆 8 楼自助打印 → 致远楼 908 盖章"
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        业务分类
                      </label>
                      <input
                        value={formCategory}
                        onChange={(e) => setFormCategory(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        办理校区 / 地点
                      </label>
                      <input
                        value={formCampus}
                        onChange={(e) => setFormCampus(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        办理时间
                      </label>
                      <input
                        value={formServiceHours}
                        onChange={(e) => setFormServiceHours(e.target.value)}
                        placeholder="每周二、周四下午"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        联系窗口
                      </label>
                      <input
                        value={formContactInfo}
                        onChange={(e) => setFormContactInfo(e.target.value)}
                        placeholder="致远楼 908 · 辅导员"
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      触发关键词（逗号分隔）
                    </label>
                    <input
                      value={formKeywords}
                      onChange={(e) => setFormKeywords(e.target.value)}
                      placeholder="成绩单，排名证明，致远楼908"
                      className={inputClass}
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
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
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

              {editorMode === 'upload' && (
                <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setVideoBindTab('upload');
                      setEditorError(null);
                    }}
                    className={`flex-1 rounded-[6px] py-1.5 text-xs font-semibold transition ${
                      videoBindTab === 'upload'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    上传视频（留档 + CDN）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoBindTab('external');
                      setEditorError(null);
                    }}
                    className={`flex-1 rounded-[6px] py-1.5 text-xs font-semibold transition ${
                      videoBindTab === 'external'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-card)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    外部直链 / B 站内嵌
                  </button>
                </div>
              )}

              {editorMode === 'upload' && videoBindTab === 'external' && (
                <div className="space-y-3.5">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      外部视频链接或 B 站 BV 号
                    </label>
                    <input
                      value={externalUrlInput}
                      onChange={(e) => setExternalUrlInput(e.target.value)}
                      placeholder="https://cdn.example.edu.cn/guide.mp4 或 https://www.bilibili.com/video/BV..."
                      className={`font-mono ${inputClass}`}
                    />
                    {detectExternalLinkHint(externalUrlInput) && (
                      <div className="mt-1.5 text-[11px] font-medium text-[var(--accent)]">
                        {detectExternalLinkHint(externalUrlInput)}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      视频显示标题
                    </label>
                    <input
                      value={uploadMediaTitle}
                      onChange={(e) => setUploadMediaTitle(e.target.value)}
                      placeholder="在学生端播放器顶部展示的标题"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      自定义封面图 URL（选填，仅 https://）
                    </label>
                    <input
                      value={externalPosterInput}
                      onChange={(e) => setExternalPosterInput(e.target.value)}
                      placeholder="https://cdn.example.edu.cn/poster.png"
                      className={`font-mono ${inputClass}`}
                    />
                  </div>
                </div>
              )}

              {((editorMode === 'upload' && videoBindTab === 'upload') || editorMode === 'create') && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-3.5 py-2 text-[11.5px]">
                    <span className="text-[var(--text-secondary)]">
                      {cdnReady
                        ? `已接入 ${mediaStorageConfig?.providerName}：上传自动本地留档并推送 CDN 外链`
                        : '未配置云存储：上传仅存入服务器留档，不从本机对外传输视频'}
                    </span>
                    {!cdnReady && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditorMode('closed');
                          setStorageDialogOpen(true);
                        }}
                        className="shrink-0 font-semibold text-[var(--accent)] hover:underline"
                      >
                        配置 CDN
                      </button>
                    )}
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      {editorMode === 'create'
                        ? '上传视频（可选，MP4 / WebM / MOV / GIF）'
                        : '选择本地视频文件（MP4 / WebM / MOV / GIF，上限 60 MB）'}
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
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition ${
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
                          <Upload className="h-6 w-6 text-[var(--accent)]" />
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
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        视频显示标题
                      </label>
                      <input
                        value={uploadMediaTitle}
                        onChange={(e) => setUploadMediaTitle(e.target.value)}
                        placeholder="在学生端播放器顶部展示的标题"
                        className={inputClass}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pb-safe flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
              <button
                type="button"
                disabled={editorBusy}
                onClick={() => setEditorMode('closed')}
                className="h-8 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={editorBusy}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {editorBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editorBusy
                  ? '处理中...'
                  : editorMode === 'upload'
                    ? videoBindTab === 'external'
                      ? '绑定外部视频'
                      : cdnReady
                        ? '留档并发布至 CDN'
                        : '保存至服务器留档'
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

      {/* 4. 3-Step AI Structured Guide & Storyboard Generator Dialog */}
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
            {/* Header + Stepper */}
            <div className="border-b border-[var(--border-subtle)] px-6 py-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  AI 生成导览与分镜
                </h3>
                <button
                  type="button"
                  disabled={aiPublishing}
                  onClick={() => {
                    aiReqTokenRef.current += 1;
                    setAiOpen(false);
                  }}
                  aria-label="关闭生成器"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ol className="mt-3 flex items-center gap-2 text-xs">
                {(
                  [
                    [1, '选择来源'],
                    [2, '模型生成'],
                    [3, '审校发布'],
                  ] as const
                ).map(([num, label], idx) => {
                  const active = aiStep === num;
                  const done = aiStep > num;
                  return (
                    <React.Fragment key={num}>
                      <li className="flex items-center gap-1.5">
                        <span
                          className={`tnum flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                            done
                              ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                              : active
                                ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {done ? <Check className="h-3 w-3" /> : num}
                        </span>
                        <span
                          className={
                            active
                              ? 'font-semibold text-[var(--text-primary)]'
                              : 'text-[var(--text-muted)]'
                          }
                        >
                          {label}
                        </span>
                      </li>
                      {idx < 2 && <span className="h-px flex-1 bg-[var(--border-subtle)]" />}
                    </React.Fragment>
                  );
                })}
              </ol>
            </div>

            {/* Step 1: Select Source */}
            {aiStep === 1 && (
              <>
                <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
                  {aiError && (
                    <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                      {aiError}
                    </div>
                  )}

                  <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setAiSourceMode('policy')}
                      className={`flex-1 rounded-[6px] py-1.5 text-xs font-semibold transition ${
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
                      className={`flex-1 rounded-[6px] py-1.5 text-xs font-semibold transition ${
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
                        className={inputClass}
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
                        placeholder="粘贴办事通知或规章原文，系统自动提取地点、步骤、材料清单与视频分镜脚本..."
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      导览主题（选填）
                    </label>
                    <input
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="例如：大四政审表与就业推荐表办理"
                      className={inputClass}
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
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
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

                <div className="pb-safe flex justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
                  <button
                    type="button"
                    onClick={() => setAiOpen(false)}
                    className="h-8 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateAiGuide}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    开始生成
                  </button>
                </div>
              </>
            )}

            {/* Step 2: Calm Progress View */}
            {aiStep === 2 && (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
                <div className="flex h-13 w-13 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
                <h4 className="mt-4 text-sm font-semibold text-[var(--text-primary)]">
                  正在生成结构化办事导览与分镜脚本
                </h4>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
                  提取办理点位、分步流程、必备材料清单与视频工具 Prompt...
                </p>
                <button
                  type="button"
                  onClick={() => {
                    aiReqTokenRef.current += 1;
                    setAiStep(1);
                  }}
                  className="mt-6 h-8 rounded-lg border border-[var(--border-subtle)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  取消返回
                </button>
              </div>
            )}

            {/* Step 3: Review, Copy Prompt, Publish */}
            {aiStep === 3 && aiDraft && (
              <>
                <div className="subtle-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
                  {aiError && (
                    <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                      {aiError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/55 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)]" />
                      <span className="font-semibold text-[var(--text-primary)]">
                        {aiMode === 'live_llm' ? '在线模型生成完成' : '离线规则结构化生成完成'}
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

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        导览标题
                      </label>
                      <input
                        value={aiDraft.title}
                        onChange={(e) => setAiDraft({ ...aiDraft, title: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        触发关键词（逗号分隔）
                      </label>
                      <input
                        value={aiDraftKeywords}
                        onChange={(e) => setAiDraftKeywords(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  {aiDraft.externalVideoPrompt && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          外部视频工具 Prompt（可灵 / 即梦 / Veo / Sora）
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
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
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
                      <p className="select-all rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        {aiDraft.externalVideoPrompt}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                        地图点位（{aiDraft.mapNodes.length}）
                      </div>
                      <div className="space-y-2">
                        {aiDraft.mapNodes.map((node) => (
                          <div
                            key={node.id}
                            className="rounded-lg bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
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

                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <ClipboardList className="h-3.5 w-3.5 text-[var(--accent)]" />
                        必备材料（{aiDraft.materials.length}）
                      </div>
                      <div className="space-y-2">
                        {aiDraft.materials.map((mat) => (
                          <div
                            key={mat.id}
                            className="rounded-lg bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {mat.name}
                              </span>
                              {mat.required && (
                                <span className="text-[10px] font-semibold text-[var(--status-danger-text)]">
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

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" />
                      流程步骤（{aiDraft.steps.length}）
                    </div>
                    <ol className="space-y-2">
                      {aiDraft.steps.map((st) => (
                        <li
                          key={st.stepNo}
                          className="flex gap-2.5 rounded-lg bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                        >
                          <span className="tnum flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[10.5px] font-semibold text-[var(--accent)]">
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

                  {aiDraft.storyboard && aiDraft.storyboard.length > 0 && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
                        逐镜分镜脚本（{aiDraft.storyboard.length} 镜）
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {aiDraft.storyboard.map((sc) => (
                          <div
                            key={sc.sceneNo}
                            className="space-y-1 py-2.5 text-xs first:pt-0 last:pb-0"
                          >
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
                </div>

                <div className="pb-safe flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-3.5">
                  <button
                    type="button"
                    disabled={aiPublishing}
                    onClick={() => setAiStep(1)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    返回修改
                  </button>

                  <button
                    type="button"
                    disabled={aiPublishing}
                    onClick={handlePublishAiGuide}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {aiPublishing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {aiPublishing ? '发布中...' : '发布至学生端'}
                  </button>
                </div>
              </>
            )}
          </div>
        </dialog>
      )}

      {/* Cloud Storage & CDN Auto-Publish Configuration Dialog */}
      <MediaStorageDialog
        open={storageDialogOpen}
        config={mediaStorageConfig}
        presets={mediaStoragePresets}
        pendingLocalVideoCount={pendingLocalVideoCount}
        onClose={() => setStorageDialogOpen(false)}
        onUpdated={onMediaStorageUpdated}
        onGuidesMigrated={onRefresh}
        onToast={onToast}
      />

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
