import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWhatsAppMessages } from '../../hooks/useWhatsAppMessages';
import { useInstagramMessages } from '../../hooks/useInstagramMessages';
import { useFacebookMessages } from '../../hooks/useFacebookMessages';
import { metaNativeAppSource } from '../../utils/metaNativeAppSource';
import { useResolveWhatsAppMedia } from '../../hooks/useResolveWhatsAppMedia';
import { useResolveInstagramMedia } from '../../hooks/useResolveInstagramMedia';
import { useResolveFacebookMedia } from '../../hooks/useResolveFacebookMedia';
import { useSendWhatsAppMessage } from '../../hooks/useSendWhatsAppMessage';
import { useSendInstagramMessage } from '../../hooks/useSendInstagramMessage';
import { useSendFacebookMessage } from '../../hooks/useSendFacebookMessage';
import type {
  LiveChatConversation,
  WhatsAppAccount,
  WhatsAppConversation,
  WhatsAppMessage,
  InstagramConversation,
  InstagramMessage,
  FacebookConversation,
  FacebookMessage,
  EmailConversation,
} from '../../types';
import { isMediaMessageType, isStickerMessageType, formatWhatsAppMediaPreviewLabel, WHATSAPP_MEDIA_TYPES } from '../../utils/whatsappLivechatMedia';
import { useAppTranslation } from '@/shared/i18n/useAppTranslation';
import {
  extractLeadMagnetButtonTitles,
  humanizeLeadMagnetPostbackBody,
  isLeadMagnetPostbackMessage,
  resolveLegacyLeadMagnetOutboundDisplay,
} from '@/shared/lib/leadMagnetLivechatDisplay';
import { Button } from '@/shared/components/ui/button';
import { Textarea } from '@/shared/components/ui/textarea';
import { isBlockedImageUrl } from '@/shared/components/ui/avatar';
import { supabase } from '@/shared/lib/supabaseClient';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog';
import { cn } from '@/shared/lib/utils';
import { useToolsModuleMobileViewport } from '@/shared/hooks/useToolsModuleMobileViewport';
import {
  Check,
  CheckCheck,
  Paperclip,
  FileText,
  X,
  Download,
  ChevronDown,
  Trash2,
  Reply,
  Copy,
  Image,
  Video,
  Music,
  Send,
  ExternalLink,
  Smile,
} from 'lucide-react';
import { messageContainsContactRequest } from '../../constants/contactRequestBlockPhrases';
import { maskEmailsForDisplay } from '../../utils/maskEmailForDisplay';
import {
  agentFacingSurveyBody,
  isSystemCustomerSurveyMessage,
} from '@/features/customer-survey/utils/customerSurveyAgentVisibility';
import { isLikelyInstagramId } from '../../constants/instagramId';
import {
  isExpiredStatusName,
  isMetaSessionExpired,
  isOutboundBlockedForLivechat,
  isResolvedStatus,
} from '../../constants/leadStatus';
import { LivechatFollowUpBar } from './LivechatFollowUpBar';
import { LivechatFollowUpDialog } from './LivechatFollowUpDialog';
import { LivechatFlowSendDialog, LivechatComposerAttachMenu } from './flow-send';
import { LivechatResolveHeaderButton } from './LivechatResolveHeaderButton';
import { CtwaAdBadge } from './CtwaAdBadge';
import { useConversationCtwaAds } from '../../hooks/useConversationCtwaAds';
import { useCurrentOrg } from '@/shared/auth/hooks/useCurrentOrg';
import { useWhatsAppAccounts } from '../../hooks/useWhatsAppAccounts';
import type { Locale } from 'date-fns';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { useOmnichannelOutboundEntitlement } from '@/5-3-whatsapp/hooks/useOmnichannelOutboundEntitlement';
import { useCentralizedUserData } from '@/shared/auth/contexts/CentralizedUserDataContext';
import { OUTBOUND_SIGN_SECONDS, signWhatsAppMediaPath } from '@/5-3-whatsapp/lib/whatsappMediaSigned';
import {
  isAssignedToOtherAgent,
  isConversationUnassigned,
} from '../../utils/assigneeSendGate';

/** Bucket yang sama dipakai untuk kirim (outbound) dan terima (webhook/resolve) media */
const WHATSAPP_MEDIA_BUCKET = 'whatsapp-media';

/** Composer textarea: grow with Shift+Enter; cap visible height (~this many lines) then scroll */
const CHAT_COMPOSER_MAX_LINES = 5;
const CHAT_COMPOSER_MIN_HEIGHT_PX = 44;
/** Horizontal inset shared by message list + composer (must stay matched). */
const CHAT_THREAD_GUTTER_CLASS = 'px-2';
/** Light gap between last bubble and composer (outside scroll area). */
const CHAT_MESSAGES_ABOVE_COMPOSER_GAP_CLASS = 'gap-1.5';

/** No-op: previously unlocked notification sound on user gesture. Bell sound removed. */
function unlockInboundNotificationAudio() {
  // no-op
}

function isTouchDevice() {
  return typeof window !== 'undefined' && ('ontouchstart' in window || (navigator as { maxTouchPoints?: number }).maxTouchPoints > 0);
}

function showSystemNotification(title: string, body: string) {
  if (typeof document === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      const n = new Notification(title, {
        body,
        tag: 'livechat-inbound',
        requireInteraction: false,
      });
      setTimeout(() => n.close(), 5000);
    } catch {
      // ignore
    }
    return;
  }
  if (Notification.permission === 'default') {
    Notification.requestPermission().then((permission) => {
      if (permission === 'granted') showSystemNotification(title, body);
    });
  }
}

function playInboundNotificationSound(options?: { conversationName?: string }) {
  if (typeof document === 'undefined') return;
  const isHidden = document.visibilityState === 'hidden';
  if (isHidden && 'Notification' in window) {
    const title = 'Pesan baru';
    const body = options?.conversationName ? `Dari ${options.conversationName}` : 'Pesan masuk di obrolan';
    showSystemNotification(title, body);
    return;
  }
  if (document.visibilityState === 'hidden') return;
  if (navigator.vibrate) navigator.vibrate(200);
}

interface ChatThreadProps {
  conversation: LiveChatConversation | null;
  /** Phone number IDs of currently connected WhatsApp accounts. If conversation.phone_number_id is not in this list, show "disconnected account" banner. */
  connectedPhoneNumberIds?: string[];
  /** When true, organisation has no connected WhatsApp account – disable send and show notice. */
  hasNoConnectedWhatsAppAccount?: boolean;
  /** When set, after messages load scroll to first message whose body contains this text (e.g. from search popup). */
  scrollToTextInChat?: string | null;
  /** Called after scroll-to-text is done so parent can clear scrollToTextInChat. */
  onScrollToTextDone?: () => void;
  /** When set, scroll to this message id and highlight it (e.g. from WhatsApp-style search result click). */
  scrollToMessageId?: string | null;
  /** Called after scroll-to-message and highlight is done. */
  onScrollToMessageDone?: () => void;
  /** When true, hide the in-component header (e.g. for mobile where parent provides back + avatar + name). */
  hideHeader?: boolean;
  /** When true, keyboard is open – use minimal bottom padding so input bar sticks to keyboard; when false, keep safe-area-bottom so position unchanged when keyboard closes. */
  keyboardOpen?: boolean;
  /** WhatsApp accounts for template follow-up modal (defaults to org accounts from hook). */
  waAccounts?: WhatsAppAccount[];
}

function formatMessageTime(iso: string, timeZone: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(d);
}

/** Calendar YYYY-MM-DD in the browser's chosen timezone (WIB / Jayapura / … — follows OS locale clock). */
function getChatDayKey(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function getChatTodayKey(timeZone: string): string {
  return getChatDayKey(new Date().toISOString(), timeZone);
}

/** Map date-fns locale → Intl for separator date wording. */
function separatorIntlLocale(locale: Locale): string {
  const code = (locale as { code?: string }).code ?? '';
  if (code.toLowerCase().startsWith('id')) return 'id-ID';
  return 'en-GB';
}

/**
 * How many calendar days the message day is **before** "today" in `timeZone`
 * (0 = hari ini, 1 = kemarin). Uses civil dates from day-keys, not UTC midnight shifts.
 */
function calendarDaysBehindToday(msgIso: string, timeZone: string): number | null {
  const msgKey = getChatDayKey(msgIso, timeZone);
  const todayKey = getChatTodayKey(timeZone);
  if (!msgKey || !todayKey) return null;
  const parseKey = (k: string) => {
    const [y, mo, d] = k.split('-').map((x) => Number(x));
    if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return NaN;
    return Date.UTC(y, mo - 1, d);
  };
  const msgMs = parseKey(msgKey);
  const todayMs = parseKey(todayKey);
  if (!Number.isFinite(msgMs) || !Number.isFinite(todayMs)) return null;
  return Math.round((todayMs - msgMs) / 86400000);
}

function formatDateSeparatorAbsolute(
  iso: string,
  locale: Locale,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat(separatorIntlLocale(locale), {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

/**
 * Label for date separator: "Hari ini", "Kemarin", "2 hari yang lalu", or absolute date.
 * Use `forceAbsolute` when a relative label would duplicate the previous separator (older day).
 */
function formatDateSeparator(
  iso: string,
  t: (key: string, fallback: string) => string,
  locale: Locale,
  timeZone: string,
  opts?: { forceAbsolute?: boolean },
): string {
  const key = getChatDayKey(iso, timeZone);
  if (!key) return '';
  if (opts?.forceAbsolute) return formatDateSeparatorAbsolute(iso, locale, timeZone);
  const behind = calendarDaysBehindToday(iso, timeZone);
  if (behind === 0) return t('whatsappInbox.today', 'Hari ini');
  if (behind === 1) return t('whatsappInbox.yesterday', 'Kemarin');
  if (behind === 2) return t('whatsappInbox.twoDaysAgo', '2 hari yang lalu');
  return formatDateSeparatorAbsolute(iso, locale, timeZone);
}

/** Stable chronological order so date separators only appear on real day boundaries. */
function compareTimelineMessages(a: { created_at: string; id: string }, b: { created_at: string; id: string }): number {
  const ta = new Date(a.created_at).getTime();
  const tb = new Date(b.created_at).getTime();
  const fa = Number.isFinite(ta);
  const fb = Number.isFinite(tb);
  if (!fa && !fb) return String(a.id).localeCompare(String(b.id));
  if (!fa) return 1;
  if (!fb) return -1;
  if (ta !== tb) return ta - tb;
  return String(a.id).localeCompare(String(b.id));
}

/** Normalize Meta WA message unix time: seconds (<1e12) vs milliseconds. */
function coerceWaUnixSecondsFromTimestampField(ts: unknown): number | null {
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts < 1e12 ? Math.floor(ts) : Math.round(ts / 1000);
  }
  if (typeof ts === 'string') {
    const s = ts.trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) {
      const n = Number(s);
      if (!Number.isFinite(n)) return null;
      return n < 1e12 ? Math.floor(n) : Math.round(n / 1000);
    }
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return n < 1e12 ? Math.floor(n) : Math.round(n / 1000);
  }
  return null;
}

/**
 * WhatsApp Cloud API: unix **seconds** on the message object (inbound webhook message,
 * optional nested shapes, or send-response `messages[0]`). Prefer over `created_at` when present.
 */
function extractWaMetaUnixSecondsFromRaw(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;

  const fromNode = (node: unknown): number | null => {
    if (!node || typeof node !== 'object') return null;
    return coerceWaUnixSecondsFromTimestampField((node as Record<string, unknown>).timestamp);
  };

  const candidates: unknown[] = [o, o.message, Array.isArray(o.messages) ? o.messages[0] : undefined];

  const val = o.value;
  if (val && typeof val === 'object') {
    const v = val as Record<string, unknown>;
    candidates.push(v, Array.isArray(v.messages) ? v.messages[0] : undefined);
  }

  for (const node of candidates) {
    const sec = fromNode(node);
    if (sec != null) return sec;
  }
  return null;
}

/** Instagram Messaging events: `timestamp` is normally unix milliseconds. */
function extractIgUnixMillisFromRaw(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const ts = (raw as Record<string, unknown>).timestamp;
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts < 1e12 ? ts * 1000 : ts;
  }
  if (typeof ts === 'string' && /^\d+$/.test(ts)) {
    const n = Number(ts);
    if (!Number.isFinite(n)) return null;
    return n < 1e12 ? n * 1000 : n;
  }
  return null;
}

/**
 * ISO instant for ordering + bubble clock + day separators.
 * WhatsApp: prefer Meta unix time embedded in `raw_metadata` (any direction) over DB `created_at`.
 */
function getChatTimelineIso(msg: { direction: string; created_at: string; raw_metadata?: unknown }, isMetaDm: boolean): string {
  const ca = msg.created_at;
  if (isMetaDm) {
    const ms = extractIgUnixMillisFromRaw(msg.raw_metadata);
    if (ms != null && Number.isFinite(ms)) return new Date(ms).toISOString();
    return ca;
  }
  const sec = extractWaMetaUnixSecondsFromRaw(msg.raw_metadata);
  if (sec != null) return new Date(sec * 1000).toISOString();
  return ca;
}

/** WhatsApp Web day pill — centered capsule, no side rules. */
function DateSeparator({ label }: { label: string }) {
  return (
    <div
      className="flex w-full min-w-0 shrink-0 justify-center py-2"
      data-date-separator
      data-date-label={label}
      role="separator"
      aria-label={label}
    >
      <span
        className="inline-block max-w-[min(100%,20rem)] rounded-[7.5px] px-3 py-[5px] text-center text-[12.5px] font-normal leading-[15px] tracking-[0.01em] text-[#54656f]"
        style={{
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 0.5px rgba(11,20,26,0.13)',
        }}
      >
        {label}
      </span>
    </div>
  );
}

/** Mask 4 digit terakhir nomor telepon untuk privasi di UI. */
function maskPhoneLast4(phone: string | null | undefined): string {
  if (phone == null || phone === '') return '';
  const s = String(phone).trim();
  if (s.length <= 4) return '****';
  return s.slice(0, -4) + '****';
}

/** WhatsApp Web bubble palette */
const WA_IN_BG = '#ffffff';
const WA_OUT_BG = '#d9fdd3';
const WA_TEXT = '#111b21';
const WA_TIME = '#667781';
const WA_SHADOW = '0 1px 0.5px rgba(11,20,26,0.13)';

/** Checklist outbound (WhatsApp): abu-abu / biru read — di atas bubble hijau muda. */
function MessageStatus({ status }: { status: WhatsAppMessage['status'] | 'sending' | string | null }) {
  const normalized = status === 'read' ? 'read' : status === 'delivered' ? 'delivered' : status === 'sending' ? 'sending' : status === 'sent' ? 'sent' : null;
  if (normalized === 'read') {
    return <CheckCheck className="h-[14px] w-[14px] shrink-0 text-[#53bdeb]" aria-label="Read" />;
  }
  if (normalized === 'delivered') {
    return <CheckCheck className="h-[14px] w-[14px] shrink-0 text-[#667781]" aria-label="Delivered" />;
  }
  if (normalized === 'sent' || normalized === 'sending' || !normalized) {
    return (
      <Check
        className="h-[14px] w-[14px] shrink-0 text-[#667781]"
        aria-label={normalized === 'sending' ? 'Sending' : 'Sent'}
      />
    );
  }
  return <span className="text-xs opacity-80">{status}</span>;
}

/**
 * Ekor bubble WhatsApp — harus menempel pojok rata (tanpa radius di sisi ekor).
 * Path sama seperti WA Web; digeser 1px ke dalam agar tidak ada celah anti-alias.
 */
function WhatsAppBubbleTail({ direction }: { direction: 'inbound' | 'outbound' }) {
  const isOut = direction === 'outbound';
  return (
    <span
      className={`pointer-events-none absolute top-0 z-0 block h-[13px] w-[8px] overflow-visible ${
        isOut ? '-right-2' : '-left-2'
      }`}
      style={{ color: isOut ? WA_OUT_BG : WA_IN_BG }}
      aria-hidden
    >
      <svg
        viewBox="0 0 8 13"
        width="8"
        height="13"
        className="block"
        style={{
          // Overlap 1px into the bubble so fill meets the flat corner (no gap).
          transform: isOut ? 'translateX(-1px)' : 'translateX(1px)',
        }}
      >
        {isOut ? (
          <path fill="currentColor" d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z" />
        ) : (
          <path fill="currentColor" d="M1.533 2.568 8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z" />
        )}
      </svg>
    </span>
  );
}

/** Spacer akhir baris terakhir — ruang timestamp WhatsApp tanpa mempersempit semua baris. */
function WhatsAppTimeEndSpacer() {
  return (
    <span className="inline-block w-[54px]" aria-hidden>
      {'\u00a0'}
    </span>
  );
}

function messageStatusTitle(status: WhatsAppMessage['status'] | 'sending' | string | null) {
  if (status === 'read') return 'Dibaca';
  if (status === 'delivered') return 'Terkirim';
  if (status === 'sending') return 'Mengirim...';
  return 'Terkirim';
}

/** Timestamp + outbound ticks; corner = teks (sudut kanan bawah), overlay = media tanpa caption. */
function ChatBubbleTimeMeta({
  iso,
  timeZone,
  direction,
  status,
  variant,
}: {
  iso: string;
  timeZone: string;
  direction: string;
  status: WhatsAppMessage['status'] | 'sending' | null;
  variant: 'corner' | 'overlay';
}) {
  const time = formatMessageTime(iso, timeZone);
  const isOutbound = direction === 'outbound';
  const statusEl = isOutbound ? (
    <span className="flex items-center" title={messageStatusTitle(status)}>
      <MessageStatus status={status} />
    </span>
  ) : null;
  const core = (
    <>
      <span>{time}</span>
      {statusEl}
    </>
  );

  if (variant === 'corner') {
    return (
      <span
        className="pointer-events-none absolute bottom-[3px] right-[7px] z-[2] inline-flex items-center gap-[3px] whitespace-nowrap text-[11px] leading-none"
        style={{ color: WA_TIME }}
        aria-hidden
      >
        {core}
      </span>
    );
  }

  return (
    <span
      className={`pointer-events-none absolute bottom-1 right-1.5 z-[2] inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1 py-px text-[10px] leading-none shadow-sm ${
        isOutbound ? 'bg-black/25 text-white/95' : 'bg-black/35 text-white/95'
      }`}
      aria-hidden
    >
      {core}
    </span>
  );
}

function getMediaType(file: File): 'image' | 'video' | 'document' {
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  return 'document';
}

const ACCEPT_MEDIA = 'image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip';

/** Widened to string so `.includes(rawType)` accepts unvalidated message types. */
const MEDIA_TYPES: readonly string[] = [...WHATSAPP_MEDIA_TYPES];

const DEFAULT_EXT: Record<string, string> = {
  image: 'jpg',
  video: 'mp4',
  document: 'pdf',
  audio: 'mp3',
  sticker: 'webp',
};

function isPdfMediaUrl(url: string): boolean {
  const base = url.split('?')[0].split('#')[0].toLowerCase();
  return base.endsWith('.pdf');
}

/** Embed PDF without heavy browser chrome where supported. */
function pdfViewerSrc(url: string): string {
  if (!url) return url;
  if (url.includes('#')) return url;
  return `${url}#toolbar=0&navpanes=0`;
}

/** Ikon tipe media untuk tampilan reply (WhatsApp-style). */
function ReplyMediaIcon({ messageType, className }: { messageType?: string | null; className?: string }) {
  const t = (messageType ?? '').toLowerCase();
  if (t === 'image') return <Image className={className} />;
  if (t === 'video') return <Video className={className} />;
  if (t === 'audio') return <Music className={className} />;
  if (t === 'document') return <FileText className={className} />;
  if (t === 'sticker') return <Smile className={className} />;
  return null;
}

/** Unduh media dari URL ke komputer. Jika fetch gagal (CORS), buka di tab baru. */
async function downloadMedia(url: string, messageType: string, messageId?: string): Promise<void> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error('Gagal mengunduh');
    const blob = await res.blob();
    const pathname = new URL(url).pathname;
    const segment = pathname.split('/').filter(Boolean).pop() ?? '';
    const ext = segment.includes('.') ? segment.replace(/^.*\./, '').slice(0, 6) : (DEFAULT_EXT[messageType] ?? 'bin');
    const name = segment && segment.includes('.') ? segment : `media-${messageId ?? Date.now()}.${ext}`;
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = name;
    a.click();
    URL.revokeObjectURL(objectUrl);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
    throw new Error('Buka di tab baru untuk menyimpan');
  }
}

/** Simpan media ke lokasi yang dipilih user (Save As). Fallback ke download jika API tidak tersedia. */
async function saveMediaAs(
  url: string,
  messageType: string,
  messageId?: string
): Promise<void> {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error('Failed to fetch');
  const blob = await res.blob();
  const pathname = new URL(url).pathname;
  const segment = pathname.split('/').filter(Boolean).pop() ?? '';
  const ext = segment.includes('.') ? segment.replace(/^.*\./, '').slice(0, 6) : (DEFAULT_EXT[messageType] ?? 'bin');
  const suggestedName = segment && segment.includes('.') ? segment : `media-${messageId ?? Date.now()}.${ext}`;

  const w = window as Window & { showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FileSystemFileHandle> };
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      throw err;
    }
  }
  await downloadMedia(url, messageType, messageId);
}

/** Ambil caption dari raw_metadata Meta (untuk pesan masuk lama yang body-nya masih placeholder). */
function getCaptionFromRawMetadata(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const msg = raw as Record<string, unknown>;
  const trim = (v: unknown) => (v != null ? String(v).trim() : '');
  const top = trim(msg.caption);
  if (top) return top;
  for (const key of ['image', 'video', 'document'] as const) {
    const obj = msg[key];
    if (obj && typeof obj === 'object' && obj !== null && 'caption' in obj) {
      const c = trim((obj as { caption?: unknown }).caption);
      if (c) return c;
    }
  }
  return null;
}

function formatDocumentFileSize(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function looksLikeFileName(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 120) return false;
  return /\.[a-z0-9]{2,8}$/i.test(t) && !/\s{2,}/.test(t);
}

function readDocumentNodeFromRaw(raw: unknown): {
  fileName: string | null;
  mimeType: string | null;
  byteSize: number | null;
} {
  let fileName: string | null = null;
  let mimeType: string | null = null;
  let byteSize: number | null = null;

  const readNode = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const d = node as Record<string, unknown>;
    if (typeof d.filename === 'string' && d.filename.trim()) fileName = d.filename.trim();
    if (typeof d.mime_type === 'string' && d.mime_type.trim()) mimeType = d.mime_type.trim();
    const fs = d.file_size ?? d.filesize;
    if (typeof fs === 'number' && Number.isFinite(fs) && fs > 0) byteSize = fs;
    else if (typeof fs === 'string' && /^\d+$/.test(fs)) byteSize = Number(fs);
  };

  if (!raw || typeof raw !== 'object') return { fileName, mimeType, byteSize };
  const msg = raw as Record<string, unknown>;
  readNode(msg.document);
  const message = msg.message;
  if (message && typeof message === 'object') readNode((message as Record<string, unknown>).document);
  const messages = msg.messages;
  if (Array.isArray(messages) && messages[0] && typeof messages[0] === 'object') {
    readNode((messages[0] as Record<string, unknown>).document);
  }
  const value = msg.value;
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    readNode(v.document);
    if (Array.isArray(v.messages) && v.messages[0]) {
      readNode((v.messages[0] as Record<string, unknown>).document);
    }
  }
  return { fileName, mimeType, byteSize };
}

function fileNameFromMediaUrl(mediaUrl: string | null | undefined): string | null {
  if (!mediaUrl) return null;
  try {
    const seg = decodeURIComponent(new URL(mediaUrl, window.location.origin).pathname.split('/').pop() ?? '');
    if (seg && seg.includes('.')) return seg;
  } catch {
    const parts = mediaUrl.split('/').filter(Boolean);
    const last = parts[parts.length - 1]?.split('?')[0] ?? '';
    if (last.includes('.')) return decodeURIComponent(last);
  }
  return null;
}

function documentExtensionLabel(fileName: string, mimeType: string | null): string {
  const fromName = fileName.split('.').pop()?.trim().toUpperCase();
  if (fromName && fromName.length >= 2 && fromName.length <= 8) return fromName;
  if (mimeType) {
    if (mimeType.includes('pdf')) return 'PDF';
    if (mimeType.includes('word') || mimeType.includes('msword')) return 'DOC';
    if (mimeType.includes('sheet') || mimeType.includes('excel')) return 'XLS';
    if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return 'PPT';
    if (mimeType.startsWith('text/')) return 'TXT';
    if (mimeType.startsWith('audio/')) return 'AUDIO';
    if (mimeType.startsWith('video/')) return 'VIDEO';
    const sub = mimeType.split('/')[1]?.split(';')[0]?.toUpperCase();
    if (sub && sub.length <= 8) return sub;
  }
  return 'FILE';
}

function documentIconBgClass(extension: string, isOutbound: boolean): string {
  if (extension === 'PDF') return isOutbound ? 'bg-[#e53935]' : 'bg-red-500';
  if (['DOC', 'DOCX', 'WORD'].includes(extension)) return isOutbound ? 'bg-[#1e88e5]' : 'bg-blue-500';
  if (['XLS', 'XLSX', 'CSV'].includes(extension)) return isOutbound ? 'bg-[#43a047]' : 'bg-green-600';
  if (['PPT', 'PPTX'].includes(extension)) return isOutbound ? 'bg-[#fb8c00]' : 'bg-orange-500';
  if (['MP3', 'M4A', 'OGG', 'WAV', 'AUDIO'].includes(extension)) return isOutbound ? 'bg-[#8e24aa]' : 'bg-purple-500';
  return isOutbound ? 'bg-white/30' : 'bg-gray-500';
}

type ParsedDocumentBubble = {
  fileName: string;
  extension: string;
  subtitle: string;
  caption: string | null;
};

function parseDocumentBubbleMeta(
  rawMetadata: unknown,
  mediaUrl: string | null | undefined,
  body: string | null,
  captionFromSources: string | null,
): ParsedDocumentBubble {
  const fromRaw = readDocumentNodeFromRaw(rawMetadata);
  let fileName = fromRaw.fileName ?? fileNameFromMediaUrl(mediaUrl) ?? null;
  const isPlaceholder = body != null && MEDIA_TYPES.some((t) => body === `[${t}]`);
  const bodyText = body && !isPlaceholder ? body.trim() : null;

  let caption = captionFromSources?.trim() || null;
  if (!caption && bodyText && !looksLikeFileName(bodyText)) {
    caption = bodyText;
  }

  if (!fileName && bodyText && looksLikeFileName(bodyText)) {
    fileName = bodyText;
    if (caption === bodyText) caption = null;
  }

  if (!fileName) {
    const extGuess = fromRaw.mimeType?.includes('pdf') || isPdfMediaUrl(mediaUrl ?? '') ? 'pdf' : 'file';
    fileName = extGuess === 'pdf' ? 'Document.pdf' : 'Document';
  }

  const extension = documentExtensionLabel(fileName, fromRaw.mimeType);
  const sizeLabel = formatDocumentFileSize(fromRaw.byteSize);
  const subtitle = sizeLabel ? `${extension} • ${sizeLabel}` : extension;

  return { fileName, extension, subtitle, caption };
}

function ChatDocumentBubble({
  meta,
  mediaUrl,
  messageType,
  isOutbound,
  onMediaClick,
  topRightAction,
  canResolve,
  onResolve,
  isResolving,
  messageId,
  t,
}: {
  meta: ParsedDocumentBubble;
  mediaUrl: string | null | undefined;
  messageType: string;
  isOutbound: boolean;
  onMediaClick?: (url: string, type: string) => void;
  topRightAction?: React.ReactNode;
  canResolve?: boolean;
  onResolve?: (id: string) => Promise<unknown>;
  isResolving?: boolean;
  messageId?: string;
  t: (key: string, fallback?: string) => string;
}) {
  const cardBg = 'bg-[#f0f2f5] hover:bg-[#e9edef]';
  const titleCls = 'text-[#111b21]';
  const subCls = 'text-[#667781]';
  const captionCls = 'text-[#111b21]';
  const iconBg = documentIconBgClass(meta.extension, false);

  const card = (
    <div
      className={`flex min-w-[228px] max-w-[300px] items-center gap-3 rounded-lg border border-[#d1d7db]/80 p-2.5 pr-3 shadow-sm ${cardBg} transition-colors`}
    >
      <div
        className={`flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-md ${iconBg}`}
        aria-hidden
      >
        {messageType === 'audio' ? (
          <Music className="h-6 w-6 text-white" />
        ) : (
          <span className="max-w-[38px] truncate px-0.5 text-center text-[11px] font-bold leading-none text-white">
            {meta.extension.slice(0, 4)}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 py-0.5">
        <p className={`line-clamp-2 text-[15px] font-medium leading-snug ${titleCls}`} title={meta.fileName}>
          {meta.fileName}
        </p>
        <p className={`mt-0.5 truncate text-xs ${subCls}`}>{meta.subtitle}</p>
      </div>
    </div>
  );

  if (!mediaUrl && canResolve && onResolve && messageId) {
    return (
      <span className="block">
        {card}
        <button
          type="button"
          onClick={async () => {
            try {
              await onResolve(messageId);
            } catch {
              /* hook shows errors */
            }
          }}
          disabled={isResolving}
          className="mt-2 text-xs font-medium text-[#027eb5] underline hover:no-underline disabled:opacity-50"
        >
          {isResolving ? t('whatsappInbox.loading', 'Loading...') : t('whatsappInbox.showDocument', 'Show document')}
        </button>
        {meta.caption ? (
          <p className={`mt-1.5 text-[14.2px] leading-[19px] whitespace-pre-wrap break-words ${captionCls}`}>
            {meta.caption}
            <WhatsAppTimeEndSpacer />
          </p>
        ) : null}
      </span>
    );
  }

  const clickable = mediaUrl ? (
    onMediaClick ? (
      <button
        type="button"
        onClick={() => onMediaClick(mediaUrl, messageType)}
        className="block max-w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
      >
        {card}
      </button>
    ) : (
      <a href={mediaUrl} target="_blank" rel="noopener noreferrer" className="block max-w-full rounded-lg">
        {card}
      </a>
    )
  ) : (
    card
  );

  return (
    <span className="block">
      <span className="relative inline-block max-w-full">
        {clickable}
        {topRightAction ? (
          <div className="absolute top-1 right-1 z-10" onClick={(e) => e.stopPropagation()}>
            {topRightAction}
          </div>
        ) : null}
      </span>
      {meta.caption ? (
        <p className={`mt-1.5 text-[14.2px] leading-[19px] whitespace-pre-wrap break-words ${captionCls}`}>
          {meta.caption}
          <WhatsAppTimeEndSpacer />
        </p>
      ) : null}
    </span>
  );
}

/** Caption untuk tampilan reply: body jika bukan placeholder, else dari raw_metadata (inbound media). */
function getMessageCaptionForReply(msg: { body: string | null; raw_metadata?: unknown; message_type?: string }): string | null {
  const isPlaceholder = msg.body != null && MEDIA_TYPES.some((t) => msg.body === `[${t}]`);
  if (msg.body && !isPlaceholder) return msg.body;
  if (msg.message_type && MEDIA_TYPES.includes(msg.message_type.toLowerCase())) {
    const fromRaw = getCaptionFromRawMetadata(msg.raw_metadata);
    if (fromRaw) return fromRaw;
  }
  return msg.body ?? null;
}

/** Legacy lead-API rows stored `[Template: name]` only; strip prefix when badge already shows Template. */
function getTemplateDisplayBody(body: string | null | undefined): string {
  const raw = String(body ?? "").trim();
  if (!raw) return "—";
  const withoutPrefix = raw.replace(/^\[Template:\s*[^\]]+\]\s*/i, "").trim();
  return withoutPrefix || raw;
}

function LeadMagnetButtonChips({
  titles,
}: {
  titles: string[];
  isOutbound?: boolean;
}) {
  if (!titles.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {titles.map((title) => (
        <span
          key={title}
          className="rounded-full border border-[#d1d7db] bg-white px-2 py-0.5 text-[10px] font-medium text-[#111b21]"
        >
          {title}
        </span>
      ))}
    </div>
  );
}

function MediaPreview({
  messageType,
  mediaUrl,
  body: rawBody,
  rawMetadata,
  isOutbound,
  messageId,
  direction,
  onResolve,
  isResolving,
  topRightAction,
  onMediaClick,
}: {
  messageType: string;
  mediaUrl: string | null | undefined;
  body: string | null;
  rawMetadata?: unknown;
  isOutbound: boolean;
  messageId?: string;
  direction?: 'inbound' | 'outbound';
  onResolve?: (id: string) => Promise<unknown>;
  isResolving?: boolean;
  /** Untuk pesan media inbound: titik tiga di dalam area media (overlay). */
  topRightAction?: React.ReactNode;
  /** Klik media → buka di modal (bukan new window). */
  onMediaClick?: (url: string, type: string) => void;
}) {
  const { t } = useAppTranslation();
  // Alamat email di percakapan ditampilkan ter-mask "*****" (display-only).
  // Teks asli tetap tersimpan & terkirim; masking hanya untuk tampilan.
  const body = maskEmailsForDisplay(rawBody) ?? null;
  const canResolve =
    !mediaUrl &&
    messageId &&
    direction === 'inbound' &&
    MEDIA_TYPES.includes(messageType);

  const waChipCls = isOutbound
    ? 'bg-black/[0.06] text-[#54656f]'
    : 'bg-[#f0f2f5] text-[#54656f]';
  const waBodyStyle = { color: WA_TEXT } as const;

  if (messageType === 'lead_magnet_buttons' || (messageType === 'text' && (body ?? '').includes('[Tombol:'))) {
    const legacy = resolveLegacyLeadMagnetOutboundDisplay(body, rawMetadata);
    const buttonTitles =
      messageType === 'lead_magnet_buttons'
        ? extractLeadMagnetButtonTitles(rawMetadata)
        : legacy.buttonTitles;
    const displayText = legacy.body || body || '—';
    return (
      <div className="min-w-0 max-w-full">
        {isOutbound ? (
          <span
            className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${waChipCls}`}
          >
            {t('whatsappInbox.leadMagnetAutomatedMessage', 'Pesan otomatis')}
          </span>
        ) : null}
        <p className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={waBodyStyle}>
          {displayText}
          <WhatsAppTimeEndSpacer />
        </p>
        <LeadMagnetButtonChips titles={buttonTitles} isOutbound={isOutbound} />
      </div>
    );
  }

  if (messageType === 'template') {
    return (
      <div className="min-w-0 max-w-full">
        <span
          className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${waChipCls}`}
        >
          {t('whatsappInbox.templateMessageLabel', 'Template')}
        </span>
        <p className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={waBodyStyle}>
          {getTemplateDisplayBody(body)}
          <WhatsAppTimeEndSpacer />
        </p>
      </div>
    );
  }

  if (messageType === 'interactive') {
    const flowInteractive = (rawMetadata as {
      flow_interactive?: {
        type?: string;
        action?: {
          button?: string;
          sections?: Array<{ rows?: Array<{ title?: string }> }>;
          buttons?: Array<{ reply?: { title?: string } }>;
        };
      };
    })?.flow_interactive;
    const interactiveType = flowInteractive?.type ?? 'list';
    const isReplyButtons = interactiveType === 'button';
    const buttonText = flowInteractive?.action?.button ?? t('whatsappInbox.listMessageButton', 'List message');
    const rows = flowInteractive?.action?.sections?.[0]?.rows ?? [];
    const replyButtons = flowInteractive?.action?.buttons ?? [];
    return (
      <div className="min-w-0 max-w-full">
        <span
          className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            isOutbound ? waChipCls : isReplyButtons ? 'bg-violet-100 text-violet-800' : 'bg-blue-100 text-blue-800'
          }`}
        >
          {isReplyButtons
            ? t('whatsappInbox.quickReplyLabel', 'Quick reply')
            : t('whatsappInbox.listMessageLabel', 'List message')}
        </span>
        <p className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={waBodyStyle}>
          {body || '—'}
          <WhatsAppTimeEndSpacer />
        </p>
        {isReplyButtons ? (
          <div className="mt-2 flex flex-wrap gap-1">
            {replyButtons.map((btn, index) => (
              <span
                key={`${btn.reply?.title ?? index}`}
                className="rounded-full border border-[#d1d7db] bg-white px-2 py-0.5 text-[10px] font-medium text-[#111b21]"
              >
                {btn.reply?.title ?? '…'}
              </span>
            ))}
          </div>
        ) : (
          <div className="mt-2 rounded border border-[#d1d7db] bg-white/80 px-2 py-1.5 text-xs text-[#111b21]">
            <span className="font-medium">{buttonText}</span>
            {rows.length > 0 ? (
              <ul className="mt-1 space-y-0.5 text-[#667781]">
                {rows.slice(0, 4).map((row, index) => (
                  <li key={`${row.title ?? index}`}>• {row.title}</li>
                ))}
                {rows.length > 4 ? <li>… +{rows.length - 4}</li> : null}
              </ul>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  if (messageType === 'nfm_reply') {
    return (
      <div className="min-w-0 max-w-full">
        <span
          className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            isOutbound ? waChipCls : 'bg-emerald-100 text-emerald-800'
          }`}
        >
          {t('whatsappInbox.formFlowSubmissionLabel', 'Form submission')}
        </span>
        <p className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={waBodyStyle}>
          {body || '—'}
          <WhatsAppTimeEndSpacer />
        </p>
      </div>
    );
  }

  if (messageType === 'quick_reply' || messageType === 'postback' || messageType === 'list_reply' || messageType === 'button_reply') {
    const leadMagnetClicked =
      messageType === 'postback' && isLeadMagnetPostbackMessage(body, rawMetadata);
    const chipLabel =
      leadMagnetClicked
        ? t('whatsappInbox.leadMagnetButtonClicked', 'Tombol diklik')
        : messageType === 'quick_reply'
          ? t('whatsappInbox.quickReplyLabel', 'Quick reply')
          : messageType === 'list_reply'
            ? t('whatsappInbox.listReplyLabel', 'List reply')
            : messageType === 'button_reply'
              ? t('whatsappInbox.buttonReplyLabel', 'Button reply')
              : t('whatsappInbox.postbackLabel', 'Postback');
    const displayBody = leadMagnetClicked
      ? humanizeLeadMagnetPostbackBody(body, rawMetadata)
      : (body || '—');
    return (
      <div className="min-w-0 max-w-full">
        <span
          className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            isOutbound ? waChipCls : 'bg-violet-100 text-violet-800'
          }`}
        >
          {chipLabel}
        </span>
        <p className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={waBodyStyle}>
          {displayBody}
          <WhatsAppTimeEndSpacer />
        </p>
      </div>
    );
  }

  if (!mediaUrl) {
    const fallbackCaption = direction === 'inbound' ? maskEmailsForDisplay(getCaptionFromRawMetadata(rawMetadata)) ?? null : null;
    const placeholderBody =
      body && isMediaMessageType(body.replace(/^\[|\]$/g, '')) ? formatWhatsAppMediaPreviewLabel(body, messageType) : null;
    const displayBody =
      (body && !MEDIA_TYPES.some((t) => body === `[${t}]`))
        ? body
        : (fallbackCaption ?? placeholderBody ?? (body || '[Media]'));
    if (messageType === 'document' || messageType === 'audio') {
      const docMeta = parseDocumentBubbleMeta(rawMetadata, null, body, fallbackCaption ?? displayBody);
      return (
        <ChatDocumentBubble
          meta={docMeta}
          mediaUrl={null}
          messageType={messageType}
          isOutbound={isOutbound}
          onMediaClick={onMediaClick}
          topRightAction={topRightAction}
          canResolve={canResolve}
          onResolve={onResolve}
          isResolving={isResolving}
          messageId={messageId}
          t={t}
        />
      );
    }
    if (canResolve && onResolve) {
      return (
        <span className="block">
          <p className="text-sm whitespace-pre-wrap break-words mb-2">{displayBody}</p>
          <button
            type="button"
            onClick={async () => {
              try {
                await onResolve(messageId!);
              } catch {
                // useResolveWhatsAppMedia throws; show toast in caller if needed
              }
            }}
            disabled={isResolving}
            className="text-xs font-medium underline hover:no-underline disabled:opacity-50"
          >
            {isResolving ? t('whatsappInbox.loading', 'Loading...') : messageType === 'sticker'
              ? t('whatsappInbox.showSticker', 'Show sticker')
              : t('whatsappInbox.showImage', 'Show image')}
            </button>
        </span>
      );
    }
    return (
      <p className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]" style={waBodyStyle}>
        {displayBody}
        <WhatsAppTimeEndSpacer />
      </p>
    );
  }
  // Caption: dari body (jika bukan placeholder), atau dari raw_metadata untuk pesan masuk lama
  const isPlaceholder = body && MEDIA_TYPES.some((t) => body === `[${t}]`);
  const captionFromBody = body && !isPlaceholder ? body : null;
  const captionFromRaw = direction === 'inbound' ? maskEmailsForDisplay(getCaptionFromRawMetadata(rawMetadata)) ?? null : null;
  const caption = captionFromBody ?? captionFromRaw ?? null;

  const mediaActionOverlay = topRightAction ? (
    <div className="absolute top-1 right-1 z-10" onClick={(e) => e.stopPropagation()}>
      {topRightAction}
    </div>
  ) : null;

  if (messageType === 'sticker' || (mediaUrl && isStickerMessageType(messageType))) {
    return (
      <span className="block">
        <span className="relative inline-block max-w-[180px]">
          {onMediaClick ? (
            <button type="button" onClick={() => onMediaClick(mediaUrl, 'sticker')} className="block w-full text-left">
              <img
                src={mediaUrl}
                alt=""
                className="max-w-[180px] max-h-[180px] object-contain cursor-pointer"
                loading="lazy"
              />
            </button>
          ) : (
            <a href={mediaUrl} target="_blank" rel="noopener noreferrer" className="block">
              <img src={mediaUrl} alt="" className="max-w-[180px] max-h-[180px] object-contain" loading="lazy" />
            </a>
          )}
          {mediaActionOverlay}
        </span>
      </span>
    );
  }
  // WhatsApp media tile: fixed column (parent ~330px), media edge-to-edge, caption same width.
  if (messageType === 'image' || messageType === 'video') {
    const isVideo = messageType === 'video';
    const mediaEl = isVideo ? (
      onMediaClick ? (
        <button type="button" onClick={() => onMediaClick(mediaUrl, 'video')} className="block w-full">
          <video src={mediaUrl} className="block h-auto w-full cursor-pointer" />
        </button>
      ) : (
        <video src={mediaUrl} controls className="block h-auto w-full" />
      )
    ) : onMediaClick ? (
      <button type="button" onClick={() => onMediaClick(mediaUrl, 'image')} className="block w-full text-left">
        <img src={mediaUrl} alt="" className="block h-auto w-full cursor-pointer" loading="lazy" />
      </button>
    ) : (
      <a href={mediaUrl} target="_blank" rel="noopener noreferrer" className="block w-full">
        <img src={mediaUrl} alt="" className="block h-auto w-full" loading="lazy" />
      </a>
    );

    return (
      <span className="block w-full min-w-0">
        <span className="relative block max-h-[420px] w-full overflow-hidden rounded-[6px] bg-[#0b141a]/5">
          {mediaEl}
          {mediaActionOverlay}
        </span>
        {caption ? (
          <p
            className="w-full px-1 pb-0 pt-[6px] text-[14.2px] leading-[19px] whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
            style={{ color: WA_TEXT }}
          >
            {caption}
            <WhatsAppTimeEndSpacer />
          </p>
        ) : null}
      </span>
    );
  }
  if (messageType === 'document' || messageType === 'audio') {
    const docMeta = parseDocumentBubbleMeta(rawMetadata, mediaUrl, body, caption);
    return (
      <ChatDocumentBubble
        meta={docMeta}
        mediaUrl={mediaUrl}
        messageType={messageType}
        isOutbound={isOutbound}
        onMediaClick={onMediaClick}
        topRightAction={topRightAction}
        canResolve={canResolve}
        onResolve={onResolve}
        isResolving={isResolving}
        messageId={messageId}
        t={t}
      />
    );
  }
  return <p className="inline text-sm whitespace-pre-wrap break-words">{body || '[Media]'}</p>;
}

type PendingMedia = {
  file: File;
  mediaType: 'image' | 'video' | 'document';
  previewUrl?: string;
};

export function ChatThread({
  conversation,
  connectedPhoneNumberIds,
  hasNoConnectedWhatsAppAccount,
  scrollToTextInChat,
  onScrollToTextDone,
  scrollToMessageId,
  onScrollToMessageDone,
  hideHeader,
  keyboardOpen,
  waAccounts: waAccountsProp,
}: ChatThreadProps) {
  const isMobileViewport = useToolsModuleMobileViewport();
  const { organizationId: ctwaOrgId } = useCurrentOrg();
  const ctwaConvs = useMemo(() => (conversation ? [conversation] : []), [conversation]);
  const { getCtwaAd } = useConversationCtwaAds(ctwaOrgId, ctwaConvs);
  const ctwaAd = conversation ? getCtwaAd(conversation) : null;
  const [text, setText] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PendingMedia | null>(null);
  type OptimisticEntry = {
    body: string;
    created_at: string;
    message_type?: string;
    media_url?: string | null;
    reply_to_body?: string | null;
    reply_to_wa_message_id?: string | null;
    reply_to_message_type?: string | null;
    reply_to_sender?: string | null;
  };
  const [optimisticMessage, setOptimisticMessage] = useState<OptimisticEntry | null>(null);
  const [optimisticMedia, setOptimisticMedia] = useState<OptimisticEntry | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const [stickyDateLabel, setStickyDateLabel] = useState<string | null>(null);
  const [stickyDateExiting, setStickyDateExiting] = useState(false);
  const [stickyDateAnimateIn, setStickyDateAnimateIn] = useState(false);
  const scrollEndTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stickyDateExitingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [replyTo, setReplyTo] = useState<{
    id: string;
    body: string | null;
    wa_message_id: string | null;
    message_type?: string;
    direction?: 'inbound' | 'outbound';
    media_url?: string | null;
  } | null>(null);
  const [mediaViewer, setMediaViewer] = useState<{ url: string; type: string } | null>(null);
  const [scrollToMessageIdLocal, setScrollToMessageIdLocal] = useState<string | null>(null);
  const [followUpDialogOpen, setFollowUpDialogOpen] = useState(false);
  const [flowSendDialogOpen, setFlowSendDialogOpen] = useState(false);
  const { accounts: waAccountsFromHook } = useWhatsAppAccounts();
  const waAccounts = waAccountsProp ?? waAccountsFromHook;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatInputBarRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const touchStartRef = useRef<{ msgId: string; startX: number; startY: number; intent?: 'reply' | 'scroll' } | null>(null);
  const [swipeOffset, setSwipeOffset] = useState<{ msgId: string; translateX: number } | null>(null);
  const [isDraggingReply, setIsDraggingReply] = useState(false);
  /** During drag we update this element's transform directly for 60fps smoothness (no React re-renders). */
  const swipeBubbleElRef = useRef<HTMLDivElement | null>(null);
  const knownInboundIdsRef = useRef<Set<string>>(new Set());
  const hasScrollTargetRef = useRef(false);

  /** Threshold (px) to lock direction: one decision only — scroll OR reply (no diagonal). Same as ConversationList. */
  const DIRECTION_LOCK_PX = 4;
  const DIRECTION_LOCK_MARGIN_PX = 6;
  const SWIPE_REPLY_TRIGGER_PX = 42;
  const SWIPE_REPLY_MAX_TRANSLATE_PX = 92;
  const SNAP_TRANSITION = 'transform 0.25s cubic-bezier(0.33, 1, 0.68, 1)';

  /** Decide once: reply-swipe OR scroll. Lock vertical scroll only when intent is reply (mobile). Needs passive: false so preventDefault works. */
  useEffect(() => {
    if (!hideHeader) return;
    const el = messagesScrollRef.current;
    if (!el) return;
      const handleTouchMove = (e: TouchEvent) => {
      const start = touchStartRef.current;
      if (!start || !e.touches[0]) return;
      const t = e.touches[0];
      const deltaX = t.clientX - start.startX;
      const deltaY = t.clientY - start.startY;
      if (start.intent === undefined) {
        const absX = Math.abs(deltaX);
        const absY = Math.abs(deltaY);
        if (absX > DIRECTION_LOCK_PX || absY > DIRECTION_LOCK_PX) {
          start.intent = absX > absY + DIRECTION_LOCK_MARGIN_PX ? 'reply' : 'scroll';
        }
      }
      if (start.intent === 'reply' && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
    return () => el.removeEventListener('touchmove', handleTouchMove, { capture: true });
  }, [hideHeader]);

  /** Sticky date: show at top while scrolling. Label = date separator that is topmost in the visible area (so when scrolled past 26 Feb, show 25 Feb). */
  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const SCROLL_END_MS = 1500;
    const FADEOUT_MS = 220;

    /** Sticky = date of the section we're currently viewing at the top of the viewport.
     * That is the section we've "entered" = the topmost separator that is at or above the top edge (the one we just passed). Pick the one with largest top among those = closest to top = e.g. "16 February" when 17 Feb is below. */
    const updateStickyDateFromVisible = () => {
      const containerRect = el.getBoundingClientRect();
      const containerTop = containerRect.top;
      const separators = el.querySelectorAll<HTMLElement>('[data-date-separator]');
      let bestLabelAtOrAbove: string | null = null;
      let bestTopAtOrAbove = -Infinity;
      let fallbackLabel: string | null = null;
      let fallbackTop = Infinity;
      for (const node of separators) {
        const label = node.getAttribute('data-date-label');
        if (!label) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top <= containerTop) {
          if (rect.top > bestTopAtOrAbove) {
            bestTopAtOrAbove = rect.top;
            bestLabelAtOrAbove = label;
          }
        } else {
          if (rect.top < fallbackTop) {
            fallbackTop = rect.top;
            fallbackLabel = label;
          }
        }
      }
      if (bestLabelAtOrAbove != null) setStickyDateLabel(bestLabelAtOrAbove);
      else if (fallbackLabel != null) setStickyDateLabel(fallbackLabel);
    };

    const handleScroll = () => {
      setIsScrolling(true);
      setStickyDateExiting(false);
      if (stickyDateExitingTimeoutRef.current) {
        clearTimeout(stickyDateExitingTimeoutRef.current);
        stickyDateExitingTimeoutRef.current = null;
      }
      if (scrollEndTimeoutRef.current) clearTimeout(scrollEndTimeoutRef.current);
      updateStickyDateFromVisible();
      scrollEndTimeoutRef.current = setTimeout(() => {
        scrollEndTimeoutRef.current = null;
        setStickyDateExiting(true);
        stickyDateExitingTimeoutRef.current = setTimeout(() => {
          stickyDateExitingTimeoutRef.current = null;
          setIsScrolling(false);
          setStickyDateExiting(false);
        }, FADEOUT_MS);
      }, SCROLL_END_MS);
    };
    el.addEventListener('scroll', handleScroll, { passive: true });
    const observer = new IntersectionObserver(
      () => updateStickyDateFromVisible(),
      { root: el, rootMargin: '0px', threshold: 0 }
    );
    const observeSeparators = () => {
      el.querySelectorAll<HTMLElement>('[data-date-separator]').forEach((node) => observer.observe(node));
    };
    observeSeparators();
    const mo = new MutationObserver(observeSeparators);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener('scroll', handleScroll);
      if (scrollEndTimeoutRef.current) clearTimeout(scrollEndTimeoutRef.current);
      if (stickyDateExitingTimeoutRef.current) clearTimeout(stickyDateExitingTimeoutRef.current);
      observer.disconnect();
      mo.disconnect();
    };
  }, [conversation?.id]);

  /** Sticky date badge: trigger fade-in after mount, reset when hidden */
  const stickyDateVisible = (isScrolling || stickyDateExiting) && stickyDateLabel;
  useLayoutEffect(() => {
    if (!stickyDateVisible) {
      setStickyDateAnimateIn(false);
      return;
    }
    const id = requestAnimationFrame(() => setStickyDateAnimateIn(true));
    return () => cancelAnimationFrame(id);
  }, [stickyDateVisible]);

  /** Composer grows with content (Shift+Enter); max CHAT_COMPOSER_MAX_LINES then vertical scroll */
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const computed = window.getComputedStyle(el);
    let lineHeight = parseFloat(computed.lineHeight);
    if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
      const fs = parseFloat(computed.fontSize) || 16;
      lineHeight = fs * 1.375;
    }
    const padY = parseFloat(computed.paddingTop) + parseFloat(computed.paddingBottom);
    const borderY =
      parseFloat(computed.borderTopWidth || '0') + parseFloat(computed.borderBottomWidth || '0');
    const verticalChrome = padY + borderY;
    const maxScrollHeight = Math.ceil(lineHeight * CHAT_COMPOSER_MAX_LINES + verticalChrome);

    el.style.overflowY = 'hidden';
    el.style.height = 'auto';
    const contentScrollH = el.scrollHeight;
    const minH = Math.max(CHAT_COMPOSER_MIN_HEIGHT_PX, Math.ceil(lineHeight + verticalChrome));
    const nextH = Math.min(Math.max(contentScrollH, minH), maxScrollHeight);
    el.style.height = `${nextH}px`;
    el.style.overflowY = contentScrollH > maxScrollHeight ? 'auto' : 'hidden';
  }, [text, hideHeader]);

  const vibrate = useCallback((ms = 50) => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms);
  }, []);
  const triggerReplyHaptic = useCallback(async () => {
    vibrate(30);
    if (!Capacitor.isNativePlatform()) return;
    try {
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // fallback already handled by navigator.vibrate
    }
  }, [vibrate]);

  const focusInputToKeepKeyboard = useCallback(() => {
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, []);

  const scrollMessagesToBottom = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
  }, []);

  const clearPendingMedia = useCallback(() => {
    setPendingMedia((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);
  const { t, dateFnsLocale } = useAppTranslation();
  /** Olah tanggal/jam chat sama seperti jam sistem browser (Jakarta=WIB, Jayapura=WIT, dll.). */
  const browserTimeZone =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const queryClient = useQueryClient();
  const { employee } = useCentralizedUserData();
  const currentEmployeeId = employee?.id ?? null;
  const { lacksOmnichannelEntitlement, showNoAddonWarning } = useOmnichannelOutboundEntitlement();
  const isInstagram = (conversation as LiveChatConversation)?.source === 'instagram';
  const isFacebook = (conversation as LiveChatConversation)?.source === 'facebook';
  const isMetaDm = isInstagram || isFacebook;
  const waMessagesQuery = useWhatsAppMessages(!isMetaDm ? conversation?.id ?? null : null);
  const igMessagesQuery = useInstagramMessages(isInstagram ? conversation?.id ?? null : null);
  const fbMessagesQuery = useFacebookMessages(isFacebook ? conversation?.id ?? null : null);
  const waMessages = waMessagesQuery.data ?? [];
  const igMessages = igMessagesQuery.data ?? [];
  const fbMessages = fbMessagesQuery.data ?? [];
  const messages: Array<WhatsAppMessage | (InstagramMessage & { wa_message_id?: string | null; reply_to_wa_message_id?: string | null }) | (FacebookMessage & { wa_message_id?: string | null; reply_to_wa_message_id?: string | null })> = isInstagram
    ? (igMessages as InstagramMessage[]).map((m) => ({
        ...m,
        wa_message_id: m.platform_message_id,
        reply_to_wa_message_id: m.reply_to_platform_message_id ?? undefined,
        source: metaNativeAppSource(m),
      }))
    : isFacebook
      ? (fbMessages as FacebookMessage[]).map((m) => ({
          ...m,
          wa_message_id: m.platform_message_id,
          reply_to_wa_message_id: m.reply_to_platform_message_id ?? undefined,
          source: metaNativeAppSource(m),
        }))
      : waMessages;
  const isLoading = isInstagram ? igMessagesQuery.isLoading : isFacebook ? fbMessagesQuery.isLoading : waMessagesQuery.isLoading;
  const { send, isSending: isSendingWhatsApp } = useSendWhatsAppMessage();
  const { send: sendInstagram, isSending: isSendingInstagram } = useSendInstagramMessage();
  const { send: sendFacebook, isSending: isSendingFacebook } = useSendFacebookMessage();
  const { resolve: resolveWaMedia, isResolving: isResolvingWaMedia, resolvingMessageId: resolvingWaMessageId } = useResolveWhatsAppMedia(!isMetaDm ? conversation?.id ?? null : null);
  const { resolve: resolveIgMedia, isResolving: isResolvingIgMedia, resolvingMessageId: resolvingIgMessageId } = useResolveInstagramMedia(isInstagram ? conversation?.id ?? null : null);
  const { resolve: resolveFbMedia, isResolving: isResolvingFbMedia, resolvingMessageId: resolvingFbMessageId } = useResolveFacebookMedia(isFacebook ? conversation?.id ?? null : null);
  const resolveMedia = isInstagram ? resolveIgMedia : isFacebook ? resolveFbMedia : resolveWaMedia;
  const isResolvingMedia = isInstagram ? isResolvingIgMedia : isFacebook ? isResolvingFbMedia : isResolvingWaMedia;
  const resolvingMessageId = isInstagram ? resolvingIgMessageId : isFacebook ? resolvingFbMessageId : resolvingWaMessageId;

  const autoResolvedStickerIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (isMetaDm || !resolveMedia) return;
    for (const m of waMessages) {
      if (
        m.direction === 'inbound' &&
        isStickerMessageType(m.message_type) &&
        !String(m.media_url ?? '').trim() &&
        !autoResolvedStickerIdsRef.current.has(m.id)
      ) {
        autoResolvedStickerIdsRef.current.add(m.id);
        void resolveMedia(m.id).catch(() => {
          autoResolvedStickerIdsRef.current.delete(m.id);
        });
      }
    }
  }, [waMessages, isMetaDm, resolveMedia]);

  const hasConversationId = !!conversation?.id;
  const statusQueryKey = isInstagram
    ? ['instagram-conversation-status', conversation?.id]
    : isFacebook
      ? ['facebook-conversation-status', conversation?.id]
      : ['whatsapp-conversation-status', conversation?.id];
  const { data: conversationStatusRow, isSuccess: conversationStatusLoaded } = useQuery({
    queryKey: statusQueryKey,
    initialData: () => {
      if (!conversation?.id) return undefined;
      return queryClient.getQueryData<{
        lead_status_id?: string;
        last_inbound_at?: string | null;
        created_at?: string;
        assignee_id?: string | null;
        meta_session_expires_at?: string | null;
      }>(statusQueryKey);
    },
    queryFn: async () => {
      if (!conversation?.id) return null;
      if (isInstagram) {
        const { data, error } = await supabase
          .from('instagram_conversations')
          .select('lead_status_id, last_inbound_at, created_at, assignee_id, meta_session_expires_at')
          .eq('id', conversation.id)
          .maybeSingle();
        if (error) throw error;
        return data as {
          lead_status_id?: string;
          last_inbound_at?: string | null;
          created_at?: string;
          assignee_id?: string | null;
          meta_session_expires_at?: string | null;
        } | null;
      }
      if (isFacebook) {
        const { data, error } = await supabase
          .from('facebook_conversations')
          .select('lead_status_id, last_inbound_at, created_at, assignee_id, meta_session_expires_at')
          .eq('id', conversation.id)
          .maybeSingle();
        if (error) throw error;
        return data as {
          lead_status_id?: string;
          last_inbound_at?: string | null;
          created_at?: string;
          assignee_id?: string | null;
          meta_session_expires_at?: string | null;
        } | null;
      }
      const { data, error } = await supabase
        .from('whatsapp_conversations')
        .select('lead_status_id, last_inbound_at, created_at, assignee_id, meta_session_expires_at')
        .eq('id', conversation.id)
        .maybeSingle();
      if (error) throw error;
      return data as {
        lead_status_id?: string;
        last_inbound_at?: string | null;
        created_at?: string;
        assignee_id?: string | null;
        meta_session_expires_at?: string | null;
      } | null;
    },
    enabled: hasConversationId,
    refetchInterval: 5000,
  });
  const conversationStatusId = conversationStatusRow?.lead_status_id ?? null;
  const { data: leadStatuses = [] } = useQuery({
    queryKey: ['lead-statuses'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_statuses')
        .select('id, name')
        .eq('is_active', true)
        .order('sort_order');
      if (error) throw error;
      return (data ?? []) as unknown as Array<{ id: string; name: string }>;
    },
    enabled: hasConversationId,
  });
  const statusNameFromQuery =
    conversationStatusId != null
      ? leadStatuses.find((s) => s.id === conversationStatusId)?.name ?? null
      : null;
  const effectiveStatusName =
    statusNameFromQuery ??
    (conversation && conversation.source !== 'email' ? (conversation as WhatsAppConversation | InstagramConversation).lead_status_name ?? null : null);

  const isWhatsAppConversation = conversation?.source === 'whatsapp';
  const isResolved = isResolvedStatus(effectiveStatusName);
  const metaSessionExpiresAt = conversationStatusRow?.meta_session_expires_at ?? null;
  const lastInboundAt = conversationStatusRow?.last_inbound_at ?? null;
  const outboundSessionBlocked =
    (isWhatsAppConversation || isMetaDm) &&
    isOutboundBlockedForLivechat({
      statusName: effectiveStatusName,
      metaSessionExpiresAt,
      lastInboundAt,
    });
  const blockReasonResolved = isResolved;
  const blockReasonExpiredOrMeta =
    isExpiredStatusName(effectiveStatusName) ||
    (!blockReasonResolved && isMetaSessionExpired(metaSessionExpiresAt, lastInboundAt));
  const sendDisabledByNoAccount = Boolean(hasNoConnectedWhatsAppAccount && isWhatsAppConversation);
  /** WA/IG outbound: block only after subscription + roster resolve and no paid seats / agents. */
  const sendDisabledByNoOmnichannelAddon =
    (isWhatsAppConversation || isMetaDm) && lacksOmnichannelEntitlement;
  const conversationAssigneeId = conversationStatusLoaded
    ? (conversationStatusRow?.assignee_id ?? null)
    : null;
  const assigneeGateApplies = isWhatsAppConversation || isMetaDm;
  /** Avoid flashing "belum di-assign" while assignee_id is still loading from DB. */
  const sendDisabledByNoAssignee =
    conversationStatusLoaded &&
    assigneeGateApplies &&
    isConversationUnassigned(conversationAssigneeId);
  const sendDisabledByNotAssignee =
    conversationStatusLoaded &&
    assigneeGateApplies &&
    isAssignedToOtherAgent(conversationAssigneeId, currentEmployeeId);
  const hasAssignee =
    conversationStatusLoaded && !isConversationUnassigned(conversationAssigneeId);
  const showFollowUpComposer =
    isWhatsAppConversation &&
    (isResolvedStatus(effectiveStatusName) || isExpiredStatusName(effectiveStatusName));
  const followUpActionDisabled =
    sendDisabledByNoAccount || sendDisabledByNoOmnichannelAddon;
  const flowSendDisabled =
    sendDisabledByNoAccount || sendDisabledByNoOmnichannelAddon || sendDisabledByNotAssignee;
  const sendDisabled =
    outboundSessionBlocked ||
    sendDisabledByNoAccount ||
    sendDisabledByNoOmnichannelAddon ||
    sendDisabledByNoAssignee ||
    sendDisabledByNotAssignee;

  const { data: assigneeEmployeeRow } = useQuery({
    queryKey: ['omnichannel-assignee-display', conversationAssigneeId],
    queryFn: async () => {
      if (!conversationAssigneeId) return null;
      const { data, error } = await supabase
        .from('employees')
        .select('full_name, email')
        .eq('id', conversationAssigneeId)
        .maybeSingle();
      if (error) throw error;
      return data as { full_name?: string | null; email?: string | null } | null;
    },
    enabled: sendDisabledByNotAssignee && Boolean(conversationAssigneeId),
    staleTime: 60_000,
  });
  const assigneeDisplayName =
    (assigneeEmployeeRow?.full_name && String(assigneeEmployeeRow.full_name).trim()) ||
    (assigneeEmployeeRow?.email && String(assigneeEmployeeRow.email).trim()) ||
    null;

  const isInstagramConversation = isInstagram;
  const isFacebookConversation = isFacebook;
  const isMetaDmConversation = isMetaDm;
  const isSending = isSendingWhatsApp || isSendingInstagram || isSendingFacebook;
  const customerId = isInstagram
    ? (
        (conversation as InstagramConversation)?.customer_external_id?.trim()
        || (conversation as InstagramConversation)?.customer_ig_id
      )
    : isFacebook
      ? (conversation as FacebookConversation)?.customer_psid
      : (conversation as WhatsAppConversation)?.customer_wa_id;
  const displayName =
    conversation?.source === 'email'
      ? (conversation as EmailConversation).from_display_name ?? (conversation as EmailConversation).from_email
      : (conversation as WhatsAppConversation | InstagramConversation | FacebookConversation).customer_name ?? null;

  const optimisticEntry = optimisticMessage || optimisticMedia;

  /** Pesan asli sudah ada di list (dari setQueryData/refetch) → jangan tampilkan duplikat & hapus optimistic. */
  const hasMatchingRealMessage = useCallback(
    (list: typeof messages, entry: NonNullable<typeof optimisticEntry>) => {
      const cutoff = Date.now() - 15000;
      return list.some((m) => {
        if (m.direction !== 'outbound' || m.body !== entry.body) return false;
        if (new Date(m.created_at).getTime() < cutoff) return false;
        const entryReplyId = entry.reply_to_wa_message_id ?? null;
        const mReplyId = m.reply_to_wa_message_id ?? null;
        if (entryReplyId !== mReplyId) return false;
        const entryBody = entry.reply_to_body ?? null;
        const mBody = m.reply_to_body ?? null;
        if (entryBody == null && mBody == null) return true;
        if (entryBody == null || mBody == null) return false;
        return (
          entryBody === mBody ||
          entryBody.slice(0, 500) === mBody ||
          mBody === entryBody.slice(0, 500)
        );
      });
    },
    []
  );

  useEffect(() => {
    if (!optimisticEntry || !conversation?.id) return;
    if (hasMatchingRealMessage(messages, optimisticEntry)) {
      setOptimisticMessage(null);
      setOptimisticMedia(null);
    }
  }, [messages, optimisticEntry, conversation?.id, hasMatchingRealMessage]);

  useEffect(() => {
    if (!conversation?.id) return;
    knownInboundIdsRef.current = new Set();
  }, [conversation?.id]);

  const notificationConversationName =
    (conversation as { customer_name?: string })?.customer_name ??
    (conversation as { from_display_name?: string })?.from_display_name ??
    (conversation as { from_email?: string })?.from_email ??
    null;

  useEffect(() => {
    const inboundIds = messages.filter((m) => m.direction === 'inbound').map((m) => m.id);
    const known = knownInboundIdsRef.current;
    const hasNewInbound = inboundIds.some((id) => !known.has(id));
    const isFirstMessageInEmptyConvo = hasNewInbound && known.size === 0 && inboundIds.length === 1;
    const isNewMessageAfterExisting = hasNewInbound && known.size > 0;
    if (isFirstMessageInEmptyConvo || isNewMessageAfterExisting) {
      playInboundNotificationSound({
        conversationName: notificationConversationName ?? undefined,
      });
    }
    inboundIds.forEach((id) => known.add(id));
    knownInboundIdsRef.current = known;
  }, [messages, notificationConversationName]);

  const hasScrollTarget = !!(scrollToMessageId ?? scrollToTextInChat?.trim());
  hasScrollTargetRef.current = hasScrollTarget;

  useEffect(() => {
    if (!hideHeader) return;
    if (hasScrollTarget) return;
    if (optimisticEntry) {
      requestAnimationFrame(() => scrollMessagesToBottom());
    }
  }, [hideHeader, hasScrollTarget, optimisticEntry, scrollMessagesToBottom]);

  useEffect(() => {
    if (!hideHeader) return;
    const el = messagesScrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (hasScrollTargetRef.current) return;
      scrollMessagesToBottom();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hideHeader, scrollMessagesToBottom]);

  const filteredMessages = messages.filter(
    (m) => m.message_type !== 'unsupported' && m.body !== '[unsupported]'
  );
  const showOptimistic = optimisticEntry && !hasMatchingRealMessage(filteredMessages, optimisticEntry);
  type DisplayMessage = (WhatsAppMessage | (InstagramMessage & { wa_message_id?: string | null; reply_to_wa_message_id?: string | null; read_at?: null; reply_to_sender?: string | null })) & { status?: WhatsAppMessage['status'] | 'sending'; source?: string | null };
  const displayMessages: DisplayMessage[] = [
    ...(filteredMessages as DisplayMessage[]),
    ...(showOptimistic
      ? [
          {
            id: 'optimistic-pending',
            conversation_id: conversation?.id ?? '',
            direction: 'outbound' as const,
            wa_message_id: null,
            body: optimisticEntry.body,
            message_type: optimisticEntry.message_type ?? 'text',
            raw_metadata: null,
            created_at: optimisticEntry.created_at,
            status: 'sending' as const,
            status_updated_at: null,
            read_at: null,
            media_url: optimisticEntry.media_url ?? null,
            reply_to_body: optimisticEntry.reply_to_body ?? null,
            reply_to_wa_message_id: optimisticEntry.reply_to_wa_message_id ?? null,
            reply_to_message_type: optimisticEntry.reply_to_message_type ?? null,
            reply_to_sender: optimisticEntry.reply_to_sender ?? null,
          } as DisplayMessage,
        ]
      : []),
  ];

  const timelineMessages = useMemo(() => {
    const seen = new Set<string>();
    const unique = displayMessages.filter((m) => {
      const id = String(m.id ?? '');
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return unique.sort((a, b) =>
      compareTimelineMessages(
        { created_at: getChatTimelineIso(a, isMetaDmConversation), id: String(a.id) },
        { created_at: getChatTimelineIso(b, isMetaDmConversation), id: String(b.id) },
      ),
    );
  }, [displayMessages, isMetaDmConversation]);

  const scrollToTextInChatTrimmed = scrollToTextInChat?.trim();
  const onScrollToTextDoneRef = useRef(onScrollToTextDone);
  onScrollToTextDoneRef.current = onScrollToTextDone;
  useLayoutEffect(() => {
    if (!scrollToTextInChatTrimmed || isLoading || displayMessages.length === 0) return;
    const q = scrollToTextInChatTrimmed.toLowerCase();
    const allMatches = displayMessages.filter((msg) => {
      const body = (msg.body ?? '').toLowerCase();
      const caption = (getMessageCaptionForReply(msg) ?? '').toLowerCase();
      return body.includes(q) || caption.includes(q);
    });
    const firstMatch = allMatches[0] ?? null;
    const done = () => onScrollToTextDoneRef.current?.();
    if (firstMatch) {
      const el = document.getElementById(`msg-${firstMatch.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'center' });
        done();
      } else {
        done();
      }
    } else {
      done();
    }
  }, [scrollToTextInChatTrimmed, isLoading, displayMessages]);

  const onScrollToMessageDoneRef = useRef(onScrollToMessageDone);
  onScrollToMessageDoneRef.current = onScrollToMessageDone;
  const scrollHighlightTimeoutRef = useRef<number | null>(null);
  const effectiveScrollToMessageId = scrollToMessageId ?? scrollToMessageIdLocal;
  const fromPropRef = useRef(false);
  useLayoutEffect(() => {
    if (!effectiveScrollToMessageId || isLoading || displayMessages.length === 0) return;
    const el = document.getElementById(`msg-${effectiveScrollToMessageId}`);
    const fromProp = scrollToMessageId != null && scrollToMessageId === effectiveScrollToMessageId;
    fromPropRef.current = fromProp;
    const done = () => {
      if (fromPropRef.current) onScrollToMessageDoneRef.current?.();
      else setScrollToMessageIdLocal(null);
    };
    if (el) {
      const bubble = el.querySelector<HTMLElement>(`[data-msg-bubble="${effectiveScrollToMessageId}"]`);
      const highlightTarget = bubble ?? el;
      el.scrollIntoView({ behavior: 'auto', block: 'center' });
      highlightTarget.classList.add('ring-2', 'ring-[#25D366]', 'bg-[#25D366]/15', 'rounded-lg');
      scrollHighlightTimeoutRef.current = window.setTimeout(() => {
        highlightTarget.classList.remove('ring-2', 'ring-[#25D366]', 'bg-[#25D366]/15', 'rounded-lg');
        scrollHighlightTimeoutRef.current = null;
        done();
      }, 2500);
    } else {
      done();
    }
    return () => {
      if (scrollHighlightTimeoutRef.current != null) {
        window.clearTimeout(scrollHighlightTimeoutRef.current);
        scrollHighlightTimeoutRef.current = null;
      }
    };
  }, [effectiveScrollToMessageId, scrollToMessageId, isLoading, displayMessages]);

  /** Hilangkan highlight segera saat user klik pesan yang sedang disorot (klik kedua). */
  const clearHighlightImmediately = useCallback(() => {
    if (!effectiveScrollToMessageId) return;
    const el = document.getElementById(`msg-${effectiveScrollToMessageId}`);
    if (el) {
      const bubble = el.querySelector<HTMLElement>(`[data-msg-bubble="${effectiveScrollToMessageId}"]`);
      (bubble ?? el).classList.remove('ring-2', 'ring-[#25D366]', 'bg-[#25D366]/15', 'rounded-lg');
    }
    if (scrollHighlightTimeoutRef.current != null) {
      window.clearTimeout(scrollHighlightTimeoutRef.current);
      scrollHighlightTimeoutRef.current = null;
    }
    if (fromPropRef.current) onScrollToMessageDoneRef.current?.();
    else setScrollToMessageIdLocal(null);
  }, [effectiveScrollToMessageId]);

  const SEND_TIMEOUT_MS = 12000;

  const sendMediaWithCaption = useCallback(
    async (
      file: File,
      mediaType: 'image' | 'video' | 'document',
      caption: string,
      replyToWaMessageId?: string | null,
      replyToBody?: string | null,
      replyToMessageType?: string | null,
      replyToSender?: string | null
    ) => {
      if (!customerId?.trim()) {
        toast.error(t('whatsappInbox.recipientNotAvailable', 'Penerima tidak tersedia.'));
        return;
      }
      if (isInstagramConversation || isFacebookConversation) {
        if (mediaType === 'document') {
          toast.error(t('whatsappInbox.instagramDocumentNotSupported', 'Dokumen ke Instagram/Messenger belum tersedia. Kirim gambar atau video.'));
          return;
        }
      } else {
        if (!customerId.replace(/\D/g, '')) {
          toast.error('Nomor WhatsApp penerima tidak tersedia.');
          return;
        }
      }
      if (sendDisabled) {
        if (sendDisabledByNoAccount) {
          toast.error(
            t('whatsappInbox.noWhatsAppAccountCannotSend', 'Tidak ada akun WhatsApp terhubung untuk organisasi ini. Hubungkan akun di Connect WhatsApp untuk mengirim pesan.'),
          );
        } else if (sendDisabledByNoOmnichannelAddon) {
          toast.error(
            t(
              'whatsappInbox.noOmnichannelAddonCannotSend',
              'Add-on omnichannel belum aktif. Aktifkan atau beli seat add-on di Langganan → Paket atau Pengaturan Omnichannel untuk membalas chat.',
            ),
          );
        } else if (sendDisabledByNoAssignee) {
          toast.error(
            t(
              'whatsappInbox.assignFromLeadsFirst',
              'Tetapkan assignee di Leads Management sebelum membalas.',
            ),
          );
        } else if (sendDisabledByNotAssignee) {
          toast.error(
            t(
              'whatsappInbox.sendOnlyAssignedAgent',
              'Hanya agen yang ditetapkan (assignee) pada chat ini yang dapat membalas.',
            ),
          );
        } else if (blockReasonResolved) {
          toast.error(
            t('whatsappInbox.conversationResolvedCannotSend', 'Chat sudah di-resolve. Kirim pesan tidak diizinkan sampai ada pesan masuk baru dari customer.'),
          );
        } else if (blockReasonExpiredOrMeta) {
          toast.error(
            t(
              'whatsappInbox.metaSessionExpiredCannotSend',
              'Sesi percakapan Meta sudah berakhir. Gunakan pesan template untuk menghubungi customer.',
            ),
          );
        } else {
          toast.error(
            t(
              'whatsappInbox.metaSessionExpiredCannotSend',
              'Sesi percakapan Meta sudah berakhir. Gunakan pesan template untuk menghubungi customer.',
            ),
          );
        }
        return;
      }
      const displayBody = caption || `[${mediaType}]`;
      const storagePath = isMetaDmConversation
        ? `${isFacebookConversation ? 'fb' : 'ig'}/${conversation.id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
        : `${conversation.id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      setIsUploading(true);
      setOptimisticMedia({
        body: displayBody,
        created_at: new Date().toISOString(),
        message_type: mediaType,
        reply_to_body: replyToBody ?? null,
        reply_to_wa_message_id: replyToWaMessageId ?? null,
        reply_to_message_type: replyToMessageType ?? null,
        reply_to_sender: replyToSender ?? null,
      });
      try {
        const { error: uploadError } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).upload(storagePath, file, {
          cacheControl: '31536000',
          upsert: false,
        });
        if (uploadError) throw new Error(uploadError.message);
        // Signed link (bucket is going private): Meta downloads the file from it when the message is sent.
        // The stored media_url is re-signed by the inbox on every load (whatsappMediaSigned).
        const signedUrl = await signWhatsAppMediaPath(storagePath, OUTBOUND_SIGN_SECONDS);
        const publicUrl = signedUrl ?? supabase.storage.from(WHATSAPP_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl;
        setOptimisticMedia((prev) => (prev ? { ...prev, media_url: publicUrl } : null));
        if (isInstagramConversation) {
          await sendInstagram({
            to: customerId,
            text: caption || '',
            conversation_id: conversation.id,
            media_type: mediaType === 'video' ? 'video' : 'image',
            media_link: publicUrl,
            caption: caption || undefined,
            reply_to_wa_message_id: replyToWaMessageId ?? undefined,
          });
        } else if (isFacebookConversation) {
          await sendFacebook({
            to: customerId,
            text: caption || '',
            conversation_id: conversation.id,
            media_type: mediaType === 'video' ? 'video' : 'image',
            media_link: publicUrl,
            caption: caption || undefined,
            reply_to_wa_message_id: replyToWaMessageId ?? undefined,
          });
        } else {
          await send({
            to: customerId,
            text: '',
            conversation_id: conversation.id,
            media_type: mediaType,
            media_link: publicUrl,
            caption: caption || undefined,
            reply_to_wa_message_id: replyToWaMessageId ?? undefined,
            reply_to_body: replyToBody ?? undefined,
            reply_to_message_type: replyToMessageType ?? undefined,
            reply_to_sender: replyToSender ?? undefined,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengirim media.';
        toast.error(msg);
        setOptimisticMedia(null);
      } finally {
        setIsUploading(false);
      }
      // Optimistic media dihapus saat pesan asli ada di list (useEffect hasMatchingRealMessage)
    },
    [conversation, customerId, send, sendInstagram, sendFacebook, isInstagramConversation, isFacebookConversation, t, sendDisabled, sendDisabledByNoAccount, sendDisabledByNoOmnichannelAddon, sendDisabledByNoAssignee, sendDisabledByNotAssignee, blockReasonResolved, blockReasonExpiredOrMeta]
  );

  /** Blokir pesan yang meminta kontak. Default ON; set VITE_WHATSAPP_BLOCK_CONTACT_REQUESTS=false untuk nonaktifkan. */
  const blockContactRequests =
    (import.meta.env.VITE_WHATSAPP_BLOCK_CONTACT_REQUESTS as string) !== 'false';

  const handleSend = async () => {
    if (!conversation) return;
    if (sendDisabled) {
      if (sendDisabledByNoAccount) {
        toast.error(t('whatsappInbox.noWhatsAppAccountCannotSend', 'Tidak ada akun WhatsApp terhubung untuk organisasi ini. Hubungkan akun di Connect WhatsApp untuk mengirim pesan.'));
      } else if (sendDisabledByNoOmnichannelAddon) {
        toast.error(
          t(
            'whatsappInbox.noOmnichannelAddonCannotSend',
            'Add-on omnichannel belum aktif. Aktifkan atau beli seat add-on di Langganan → Paket atau Pengaturan Omnichannel untuk membalas chat.',
          ),
        );
      } else if (sendDisabledByNoAssignee) {
        toast.error(
          t(
            'whatsappInbox.assignFromLeadsFirst',
            'Tetapkan assignee di Leads Management sebelum membalas.',
          ),
        );
      } else if (sendDisabledByNotAssignee) {
        toast.error(
          t(
            'whatsappInbox.sendOnlyAssignedAgent',
            'Hanya agen yang ditetapkan (assignee) pada chat ini yang dapat membalas.',
          ),
        );
      } else if (blockReasonResolved) {
        toast.error(t('whatsappInbox.conversationResolvedCannotSend', 'Chat sudah di-resolve. Kirim pesan tidak diizinkan sampai ada pesan masuk baru dari customer.'));
      } else if (blockReasonExpiredOrMeta) {
        toast.error(
          t(
            'whatsappInbox.metaSessionExpiredCannotSend',
            'Sesi percakapan Meta sudah berakhir. Gunakan pesan template untuk menghubungi customer.',
          ),
        );
      } else {
        toast.error(
          t(
            'whatsappInbox.metaSessionExpiredCannotSend',
            'Sesi percakapan Meta sudah berakhir. Gunakan pesan template untuk menghubungi customer.',
          ),
        );
      }
      return;
    }
    const trimmed = text.trim();

    if (blockContactRequests && messageContainsContactRequest(trimmed)) {
      toast.error(
        t('whatsappInbox.blockContactRequest', 'Pesan mengandung permintaan kontak dan tidak dapat dikirim.')
      );
      return;
    }

    const replySender =
      replyTo?.direction === 'inbound'
        ? (isMetaDmConversation && !displayName?.trim()
          ? (isFacebookConversation
            ? t('livechat.messengerContact', 'Kontak Messenger')
            : t('whatsappInbox.instagramContact', 'Kontak Instagram'))
          : (displayName || (customerId ? maskPhoneLast4(customerId) : '') || ''))
        : replyTo?.direction === 'outbound'
          ? t('whatsappInbox.you', 'You')
          : '';
    const replyMessageType = replyTo?.message_type ?? undefined;

    if (!customerId?.trim()) {
      toast.error(t('whatsappInbox.recipientNotAvailable', 'Penerima tidak tersedia.'));
      return;
    }

    if (pendingMedia) {
      const toSend = pendingMedia;
      const replyWaId = replyTo?.wa_message_id ?? undefined;
      const replyBody = replyTo?.body ?? undefined;
      clearPendingMedia();
      setText('');
      setReplyTo(null);
      try {
        await sendMediaWithCaption(toSend.file, toSend.mediaType, trimmed, replyWaId, replyBody, replyMessageType || undefined, replySender || undefined);
      } catch {
        toast.error(t('whatsappInbox.sendMediaFailed', 'Gagal mengirim media.'));
        focusInputToKeepKeyboard();
      }
      return;
    }

    if (!trimmed) return;
    const replyWaId = replyTo?.wa_message_id ?? undefined;
    const replyBody = replyTo?.body ?? undefined;
    setOptimisticMessage({
      body: trimmed,
      created_at: new Date().toISOString(),
      reply_to_body: replyBody ?? null,
      reply_to_wa_message_id: replyWaId ?? null,
      reply_to_message_type: replyMessageType ?? null,
      reply_to_sender: replySender || null,
    });
    setText('');
    setReplyTo(null);
    try {
      if (isInstagramConversation) {
        const sendPromise = sendInstagram({
          to: customerId,
          text: trimmed,
          conversation_id: conversation.id,
          reply_to_wa_message_id: replyWaId ?? undefined,
        });
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Request timed out. Please try again.')), SEND_TIMEOUT_MS)
        );
        await Promise.race([sendPromise, timeoutPromise]);
      } else if (isFacebookConversation) {
        const sendPromise = sendFacebook({
          to: customerId,
          text: trimmed,
          conversation_id: conversation.id,
          reply_to_wa_message_id: replyWaId ?? undefined,
        });
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Request timed out. Please try again.')), SEND_TIMEOUT_MS)
        );
        await Promise.race([sendPromise, timeoutPromise]);
      } else {
        const sendPromise = send({
          to: customerId,
          text: trimmed,
          conversation_id: conversation.id,
          reply_to_wa_message_id: replyWaId ?? undefined,
          reply_to_body: replyBody ?? undefined,
          reply_to_message_type: replyMessageType ?? undefined,
          reply_to_sender: replySender || undefined,
        });
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Request timed out. Please try again.')), SEND_TIMEOUT_MS)
        );
        await Promise.race([sendPromise, timeoutPromise]);
      }
      // Optimistic dihapus saat pesan asli sudah ada di list (useEffect hasMatchingRealMessage)
    } catch (err) {
      setOptimisticMessage(null);
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pesan.';
      toast.error(msg);
      focusInputToKeepKeyboard();
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !conversation) return;
    e.target.value = '';
    if (sendDisabled) return;
    const mediaType = getMediaType(file);
    const previewUrl = mediaType === 'image' ? URL.createObjectURL(file) : undefined;
    setPendingMedia({ file, mediaType, previewUrl });
  };

  if (!conversation) {
    return (
      <div className="flex-1 min-w-0 flex items-center justify-center text-gray-500 bg-gray-50">
        <p>{t('whatsappInbox.selectConversation', 'Select a conversation to view and reply.')}</p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col min-h-0 relative bg-[#efeae2] border-l border-gray-200">
      {!hideHeader && (
        <>
          <div className="flex-shrink-0 flex items-center justify-between gap-2 px-3 py-2 min-h-[60px] border-b border-gray-200 bg-[#f0f2f5]">
            <div className="min-w-0 flex-1">
              <h3 className="font-medium text-gray-900 truncate">
                {isInstagramConversation && !displayName?.trim()
                  ? t('whatsappInbox.instagramContact', 'Kontak Instagram')
                  : isFacebookConversation && !displayName?.trim()
                    ? t('whatsappInbox.messengerContact', 'Messenger contact')
                    : (displayName || (customerId ? maskPhoneLast4(customerId) : '') || 'Unknown')}
              </h3>
              {displayName && !isInstagramConversation && !isFacebookConversation && customerId && (
                <p className="text-xs text-gray-500 truncate">{maskPhoneLast4(customerId)}</p>
              )}
            </div>
            <LivechatResolveHeaderButton conversationId={conversation.id} />
          </div>
        </>
      )}
      {ctwaAd && (
        <div className="flex-shrink-0 flex min-w-0 items-center gap-2 border-b border-gray-200 bg-white px-3 py-1.5">
          <CtwaAdBadge
            ad={ctwaAd}
            leadStatusName={(conversation as { lead_status_name?: string | null } | null)?.lead_status_name ?? null}
          />
          {ctwaAd.sourceUrl ? (
            <a
              href={ctwaAd.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 text-xs text-blue-700 hover:underline"
            >
              Lihat iklan
            </a>
          ) : null}
        </div>
      )}
      {isWhatsAppConversation &&
        (conversation as WhatsAppConversation).phone_number_id &&
        Array.isArray(connectedPhoneNumberIds) &&
        connectedPhoneNumberIds.length > 0 &&
        !connectedPhoneNumberIds.includes((conversation as WhatsAppConversation).phone_number_id!) && (
          <div className="flex-shrink-0 px-3 py-2 border-b border-amber-200 bg-amber-50 text-sm text-amber-900" role="alert">
            <p className="font-medium">{t('whatsappInbox.disconnectedAccountBannerTitle', 'Percakapan dari akun yang sudah diputus')}</p>
            <p className="mt-0.5 text-amber-800">
              {t(
                'whatsappInbox.disconnectedAccountBannerBody',
                'Pesan masuk (inbound) di thread ini dari akun WhatsApp yang sudah Anda disconnect di Connect WhatsApp. Pesan baru dari customer tidak akan muncul di sini. Untuk menerima pesan masuk, pastikan customer mengirim ke nomor akun yang saat ini terhubung.'
              )}
            </p>
            <p className="mt-1 text-amber-800 text-xs">
              {t(
                'whatsappInbox.disconnectedAccountSendNote',
                'Pesan yang Anda kirim dari thread ini akan dikirim dari nomor akun yang saat ini terhubung (bukan dari akun yang sudah diputus).'
              )}
            </p>
          </div>
        )}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {stickyDateVisible && (
          <div
            className="pointer-events-none absolute left-0 right-0 top-2 z-20 px-2 transition-all duration-200 ease-out"
            style={{
              opacity: stickyDateExiting || !stickyDateAnimateIn ? 0 : 1,
              transform: stickyDateExiting || !stickyDateAnimateIn ? 'translateY(-6px)' : 'translateY(0)',
            }}
          >
            <div className="mx-auto flex w-full max-w-full items-center gap-2">
              <div className="h-px min-w-[1.25rem] flex-1 bg-neutral-400/45 drop-shadow-sm" aria-hidden />
              <span className="shrink-0 bg-[#efeae2]/90 px-1 text-center text-[11px] font-medium leading-none text-neutral-600 shadow-sm backdrop-blur-[1px]">
                {stickyDateLabel}
              </span>
              <div className="h-px min-w-[1.25rem] flex-1 bg-neutral-400/45 drop-shadow-sm" aria-hidden />
            </div>
          </div>
        )}
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${CHAT_THREAD_GUTTER_CLASS} ${CHAT_MESSAGES_ABOVE_COMPOSER_GAP_CLASS}`}
        >
      <div
        ref={messagesScrollRef}
        className="flex min-h-0 flex-1 flex-col-reverse gap-y-1 overflow-x-hidden overflow-y-auto bg-[#efeae2] pt-6 scrollbar-hide seamless-scroll nested-scroll-touch-chain [-ms-overflow-style:none] [scrollbar-width:none] [scrollbar-gutter:stable] [&::-webkit-scrollbar]:hidden"
        {...(hideHeader ? { onTouchStart: unlockInboundNotificationAudio } : {})}
      >
        {isLoading ? (
          <p className="text-sm text-gray-500">{t('whatsappInbox.loadingMessages', 'Loading messages...')}</p>
        ) : (
          (() => {
            const chron = timelineMessages;
            const n = chron.length;
            const tz = browserTimeZone;
            const tlIso = (m: DisplayMessage) => getChatTimelineIso(m, isMetaDmConversation);
            const showSepAfterRev = new Array<boolean>(n).fill(false);
            for (let i = 1; i < n; i++) {
              if (
                getChatDayKey(tlIso(chron[i]), tz) !== getChatDayKey(tlIso(chron[i - 1]), tz)
              ) {
                showSepAfterRev[n - 1 - i] = true;
              }
            }
            const reversedMessages = [...chron].reverse();
            /** Visual top → bottom = reversed index n-1 … 0; skip consecutive separators for the same calendar day (label can match twice). */
            let prevSepDayKeyTopDown: string | null = null;
            const showSepAfterRevDeduped = new Array<boolean>(n).fill(false);
            for (let revIdx = n - 1; revIdx >= 0; revIdx--) {
              if (!showSepAfterRev[revIdx]) continue;
              const dayKey = getChatDayKey(tlIso(reversedMessages[revIdx]), tz);
              if (!dayKey || dayKey === prevSepDayKeyTopDown) continue;
              prevSepDayKeyTopDown = dayKey;
              showSepAfterRevDeduped[revIdx] = true;
            }
            /**
             * Visual top → bottom: enforce readable labels.
             * Dedupe by normalized **final text** (not only calendarDaysBehindToday): i18n / edge cases can still yield two "Kemarin".
             */
            const sepLabelByRevIdx = new Array<string | null>(n).fill(null);
            let prevSepVisibleLabelTopDown: string | null = null;
            const normSepLabel = (s: string) => s.normalize('NFKC').trim().toLowerCase();
            const canonToday = normSepLabel(t('whatsappInbox.today', 'Hari ini'));
            const canonYesterday = normSepLabel(t('whatsappInbox.yesterday', 'Kemarin'));
            const canonTwoDays = normSepLabel(t('whatsappInbox.twoDaysAgo', '2 hari yang lalu'));
            let relSepHits = { today: 0, yesterday: 0, twoDays: 0 };
            for (let revIdx = n - 1; revIdx >= 0; revIdx--) {
              if (!showSepAfterRevDeduped[revIdx]) continue;
              const iso = tlIso(reversedMessages[revIdx]);
              let lab = formatDateSeparator(iso, t, dateFnsLocale, tz);
              let nLab = normSepLabel(lab);

              let duplicateRelative = false;
              if (nLab === canonToday) {
                relSepHits.today += 1;
                duplicateRelative = relSepHits.today > 1;
              } else if (nLab === canonYesterday) {
                relSepHits.yesterday += 1;
                duplicateRelative = relSepHits.yesterday > 1;
              } else if (nLab === canonTwoDays) {
                relSepHits.twoDays += 1;
                duplicateRelative = relSepHits.twoDays > 1;
              }
              if (duplicateRelative) {
                lab = formatDateSeparator(iso, t, dateFnsLocale, tz, { forceAbsolute: true });
                nLab = normSepLabel(lab);
              }

              if (
                prevSepVisibleLabelTopDown != null &&
                lab !== '' &&
                nLab === normSepLabel(prevSepVisibleLabelTopDown)
              ) {
                lab = formatDateSeparator(iso, t, dateFnsLocale, tz, { forceAbsolute: true });
              }
              prevSepVisibleLabelTopDown = lab;
              sepLabelByRevIdx[revIdx] = lab;
            }
            return reversedMessages.map((msg, index) => {
            /** Separator sits above older msgs & below newer msgs (flex-col-reverse); label = day of block BELOW the line (= msg / newer side). */
            const showDateSeparatorAfter = showSepAfterRevDeduped[index];
            const dateSeparatorLabel = sepLabelByRevIdx[index];
            const marginBetween = 'mb-0';

            if (!isInstagramConversation && isSystemCustomerSurveyMessage(msg.raw_metadata)) {
              const noticeBody = agentFacingSurveyBody(msg.body, msg.raw_metadata);
              return (
                <React.Fragment key={msg.id}>
                  <div className={`flex w-full shrink-0 justify-center ${marginBetween}`}>
                    <div
                      className="max-w-[min(100%,28rem)] rounded-lg border border-amber-200/80 bg-amber-50 px-3 py-2 text-center text-xs text-amber-900"
                      role="status"
                    >
                      <p className="font-medium">
                        {t('whatsappInbox.surveySentToCustomerTitle', 'Customer survey sent')}
                      </p>
                      {noticeBody ? (
                        <p className="mt-1 whitespace-pre-wrap break-words text-amber-800/90">{noticeBody}</p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-amber-700/80">
                        {t(
                          'whatsappInbox.surveySentToCustomerHint',
                          'The survey link was sent on WhatsApp to the customer only. It is hidden here so your team cannot open or fill it.',
                        )}
                      </p>
                    </div>
                  </div>
                  {showDateSeparatorAfter && dateSeparatorLabel ? (
                    <DateSeparator
                      key={`date-sep-${index}-${String(msg.id)}`}
                      label={dateSeparatorLabel}
                    />
                  ) : null}
                </React.Fragment>
              );
            }

            const handleSaveAs = async () => {
              if (msg.media_url) {
                try {
                  await saveMediaAs(msg.media_url, msg.message_type ?? 'image', msg.id);
                  toast.success(t('whatsappInbox.mediaSaved', 'Media saved.'));
                } catch (err) {
                  const m = err instanceof Error ? err.message : '';
                  if (m.includes('Buka di tab baru') || m.includes('new tab')) {
                    toast.info(t('whatsappInbox.openInNewTab', 'Media opened in new tab. Use Save from browser.'));
                  } else toast.error(t('whatsappInbox.saveFailed', 'Failed to download media.'));
                }
              } else {
                toast.info(t('whatsappInbox.clickToLoadMedia', 'Click "Show image" first to load media.'));
              }
            };
            const handleDeleteMsg = async () => {
              const confirmed = window.confirm(t('whatsappInbox.confirmDelete', 'Are you sure you want to delete this message?'));
              if (!confirmed) return;
              const table = isInstagramConversation
                ? 'instagram_messages'
                : isFacebookConversation
                  ? 'facebook_messages'
                  : 'whatsapp_messages';
              const { error } = await supabase.from(table).delete().eq('id', msg.id);
              if (error) {
                toast.error(t('whatsappInbox.deleteFailed', 'Failed to delete message.'));
                return;
              }
              if (conversation?.id) {
                if (isInstagramConversation) {
                  queryClient.invalidateQueries({ queryKey: ['instagram-messages', conversation.id] });
                  queryClient.invalidateQueries({ queryKey: ['instagram-conversations'] });
                } else if (isFacebookConversation) {
                  queryClient.invalidateQueries({ queryKey: ['facebook-messages', conversation.id] });
                  queryClient.invalidateQueries({ queryKey: ['facebook-conversations'] });
                } else {
                  queryClient.invalidateQueries({ queryKey: ['whatsapp-messages', conversation.id] });
                  queryClient.invalidateQueries({ queryKey: ['whatsapp-conversations'] });
                }
              }
              toast.success(t('whatsappInbox.messageDeleted', 'Message deleted.'));
            };

            const isInboundMedia =
              msg.direction === 'inbound' &&
              !!msg.media_url &&
              MEDIA_TYPES.includes(msg.message_type ?? '');
            const isInboundText =
              msg.direction === 'inbound' &&
              !isInboundMedia;
            const dropdownTriggerClass =
              'group h-7 w-7 flex items-center justify-center text-gray-600 hover:text-gray-800 p-0 min-w-0 border-0 bg-transparent shadow-none hover:bg-transparent rounded-none';
            const handleCopyMessage = () => {
              const text = getMessageCaptionForReply(msg) ?? msg.body ?? '';
              if (text.trim()) {
                navigator.clipboard.writeText(text.trim());
                toast.success(t('whatsappInbox.copiedToClipboard', 'Copied to clipboard'));
              } else {
                toast.info(t('whatsappInbox.noTextToCopy', 'No text to copy'));
              }
            };
            const replyMenuItem = (
              <DropdownMenuItem onClick={() => setReplyTo({ id: msg.id, body: getMessageCaptionForReply(msg) ?? msg.body, wa_message_id: msg.wa_message_id, message_type: msg.message_type, direction: msg.direction, media_url: msg.media_url ?? null })}>
                <Reply className="w-4 h-4 mr-2" />
                {t('whatsappInbox.reply', 'Reply')}
              </DropdownMenuItem>
            );
            const copyMenuItem = (
              <DropdownMenuItem onClick={handleCopyMessage}>
                <Copy className="w-4 h-4 mr-2" />
                {t('whatsappInbox.copy', 'Copy')}
              </DropdownMenuItem>
            );
            const inboundDropdown = msg.direction === 'inbound' && !hideHeader ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={dropdownTriggerClass}
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Opsi pesan"
                  >
                    <ChevronDown className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {isInboundText ? (
                    <>
                      {copyMenuItem}
                      {replyMenuItem}
                    </>
                  ) : (
                    <>
                      {copyMenuItem}
                      <DropdownMenuItem onClick={handleSaveAs}>
                        <Download className="w-4 h-4 mr-2" />
                        {t('whatsappInbox.saveAs', 'Save as')}
                      </DropdownMenuItem>
                      {replyMenuItem}
                      <DropdownMenuItem onClick={handleDeleteMsg} className="text-red-600 focus:text-red-600">
                        <Trash2 className="w-4 h-4 mr-2" />
                        {t('whatsappInbox.delete', 'Delete')}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null;

            const isOutboundText =
              msg.direction === 'outbound' &&
              !(msg.media_url && MEDIA_TYPES.includes(msg.message_type ?? ''));
            const isOutboundMedia =
              msg.direction === 'outbound' &&
              !!(msg.media_url && MEDIA_TYPES.includes(msg.message_type ?? ''));
            const hasReplyBlock = !!(msg.reply_to_body ?? msg.reply_to_wa_message_id ?? msg.reply_to_sender);
            const dropdownTriggerClassOutbound =
              'group h-7 w-7 flex items-center justify-center text-white/90 hover:text-white p-0 min-w-0 border-0 bg-transparent shadow-none hover:bg-transparent rounded-none';
            const outboundDropdown = msg.direction === 'outbound' && !hideHeader ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={dropdownTriggerClassOutbound}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={t('whatsappInbox.messageOptions', 'Message options')}
                  >
                    <ChevronDown className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {isOutboundText ? (
                    <>
                      {copyMenuItem}
                      {replyMenuItem}
                    </>
                  ) : (
                    <>
                      {copyMenuItem}
                      <DropdownMenuItem onClick={handleSaveAs}>
                        <Download className="w-4 h-4 mr-2" />
                        {t('whatsappInbox.saveAs', 'Save as')}
                      </DropdownMenuItem>
                      {replyMenuItem}
                      <DropdownMenuItem onClick={handleDeleteMsg} className="text-red-600 focus:text-red-600">
                        <Trash2 className="w-4 h-4 mr-2" />
                        {t('whatsappInbox.delete', 'Delete')}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null;

            const isMediaBubble = Boolean(
              msg.media_url && isMediaMessageType(msg.message_type),
            );
            const isStickerBubble =
              isStickerMessageType(msg.message_type) && Boolean(String(msg.media_url ?? '').trim());
            /** Image/video tile — WhatsApp fixed-width media bubble (not sticker/doc/audio). */
            const isWaMediaTile =
              Boolean(msg.media_url) &&
              (msg.message_type === 'image' || msg.message_type === 'video');
            const bodyIsPlaceholder =
              msg.body != null && MEDIA_TYPES.some((t) => msg.body === `[${t}]`);
            const hasVisibleTextBody = Boolean(
              (msg.body && !bodyIsPlaceholder) ||
                msg.message_type === 'template' ||
                (!isMediaBubble && msg.body),
            );
            const hasMediaCaption = Boolean(
              isMediaBubble &&
                ((msg.body && !bodyIsPlaceholder) ||
                  (msg.direction === 'inbound' && getCaptionFromRawMetadata(msg.raw_metadata))),
            );
            const timeOverMedia =
              isMediaBubble &&
              !hasMediaCaption &&
              (msg.message_type === 'image' || msg.message_type === 'video' || msg.message_type === 'sticker');

            // WhatsApp: ekor hanya di pesan pertama grup arah yang sama (urutan kronologis).
            const chronIndex = n - 1 - index;
            const prevChron = chronIndex > 0 ? chron[chronIndex - 1] : null;
            const showWaTail =
              !isStickerBubble &&
              (!prevChron ||
                prevChron.direction !== msg.direction ||
                getChatDayKey(tlIso(prevChron), tz) !== getChatDayKey(tlIso(msg), tz));
            const waRadius = showWaTail
              ? msg.direction === 'outbound'
                ? 'rounded-tl-[7.5px] rounded-tr-none rounded-br-[7.5px] rounded-bl-[7.5px]'
                : 'rounded-tl-none rounded-tr-[7.5px] rounded-br-[7.5px] rounded-bl-[7.5px]'
              : 'rounded-[7.5px]';

            return (
            <React.Fragment key={msg.id}>
            <div
              id={`msg-${msg.id}`}
              className={`flex items-start gap-2 shrink-0 ${marginBetween} ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'} ${effectiveScrollToMessageId === msg.id ? 'cursor-pointer' : ''}`}
              onClick={
                effectiveScrollToMessageId === msg.id
                  ? (e) => {
                      e.stopPropagation();
                      clearHighlightImmediately();
                    }
                  : undefined
              }
              role={effectiveScrollToMessageId === msg.id ? 'button' : undefined}
              tabIndex={effectiveScrollToMessageId === msg.id ? 0 : undefined}
              onKeyDown={
                effectiveScrollToMessageId === msg.id
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        clearHighlightImmediately();
                      }
                    }
                  : undefined
              }
              title={effectiveScrollToMessageId === msg.id ? t('whatsappInbox.clickToRemoveHighlight', 'Click to remove highlight') : undefined}
              aria-label={effectiveScrollToMessageId === msg.id ? t('whatsappInbox.clickToRemoveHighlight', 'Click to remove highlight') : undefined}
            >
              <div
                data-msg-bubble={msg.id}
                className={
                  isWaMediaTile
                    ? `relative w-[min(100%,330px)] max-w-[85%] ${msg.direction === 'outbound' ? 'mr-2' : 'ml-2'}`
                    : `relative w-fit max-w-[85%] ${msg.direction === 'outbound' ? 'mr-2' : 'ml-2'}`
                }
                style={
                  hideHeader && swipeOffset?.msgId === msg.id
                    ? isDraggingReply
                      ? { transition: 'none', willChange: 'transform' as const, touchAction: 'pan-y' as const }
                      : {
                          transform: `translateX(${swipeOffset.translateX}px)`,
                          transition: SNAP_TRANSITION,
                          willChange: 'transform',
                          touchAction: 'pan-y' as const,
                        }
                    : undefined
                }
                {...(hideHeader
                  ? {
                      onTouchStart: (e: React.TouchEvent) => {
                        e.stopPropagation();
                        const touch = e.touches[0];
                        touchStartRef.current = { msgId: msg.id, startX: touch.clientX, startY: touch.clientY };
                        swipeBubbleElRef.current = e.currentTarget as HTMLDivElement;
                        setIsDraggingReply(true);
                        setSwipeOffset({ msgId: msg.id, translateX: 0 });
                      },
                      onTouchMove: (e: React.TouchEvent) => {
                        const start = touchStartRef.current;
                        if (!start || start.msgId !== msg.id) return;
                        const currentX = e.touches[0].clientX;
                        const currentY = e.touches[0].clientY;
                        const deltaX = currentX - start.startX;
                        const deltaY = currentY - start.startY;
                        if (start.intent === undefined) {
                          const absX = Math.abs(deltaX);
                          const absY = Math.abs(deltaY);
                          if (absX > DIRECTION_LOCK_PX || absY > DIRECTION_LOCK_PX) {
                            start.intent = absX > absY + DIRECTION_LOCK_MARGIN_PX ? 'reply' : 'scroll';
                            if (start.intent === 'scroll') {
                              const el = swipeBubbleElRef.current;
                              if (el) {
                                el.style.transition = '';
                                el.style.transform = '';
                                swipeBubbleElRef.current = null;
                              }
                              setIsDraggingReply(false);
                              setSwipeOffset({ msgId: msg.id, translateX: 0 });
                              setTimeout(() => setSwipeOffset(null), 250);
                              touchStartRef.current = null;
                              return;
                            }
                          }
                        }
                        if (start.intent !== 'reply') return;
                        const translateX = Math.min(Math.max(0, deltaX), SWIPE_REPLY_MAX_TRANSLATE_PX);
                        const el = swipeBubbleElRef.current;
                        if (el) {
                          el.style.transition = 'none';
                          el.style.transform = `translateX(${translateX}px)`;
                        }
                      },
                      onTouchEnd: (e: React.TouchEvent) => {
                        const start = touchStartRef.current;
                        if (!start || start.msgId !== msg.id) return;
                        if (start.intent === 'scroll') return;
                        const endX = e.changedTouches[0].clientX;
                        const swipeDistance = endX - start.startX;
                        const triggeredReply = swipeDistance > SWIPE_REPLY_TRIGGER_PX;
                        if (triggeredReply) {
                          void triggerReplyHaptic();
                          setReplyTo({
                            id: msg.id,
                            body: getMessageCaptionForReply(msg) ?? msg.body ?? null,
                            wa_message_id: msg.wa_message_id ?? null,
                            message_type: msg.message_type ?? undefined,
                            direction: msg.direction,
                            media_url: msg.media_url ?? null,
                          });
                        }
                        const el = swipeBubbleElRef.current;
                        if (el) {
                          el.style.transition = SNAP_TRANSITION;
                          el.style.transform = 'translateX(0)';
                        }
                        setIsDraggingReply(false);
                        setSwipeOffset({ msgId: msg.id, translateX: 0 });
                        setTimeout(() => {
                          setSwipeOffset(null);
                          swipeBubbleElRef.current = null;
                        }, 250);
                        touchStartRef.current = null;
                      },
                      onTouchCancel: () => {
                        if (touchStartRef.current?.msgId === msg.id) {
                          const el = swipeBubbleElRef.current;
                          if (el) {
                            el.style.transition = SNAP_TRANSITION;
                            el.style.transform = 'translateX(0)';
                          }
                          setIsDraggingReply(false);
                          setSwipeOffset({ msgId: msg.id, translateX: 0 });
                          setTimeout(() => {
                            setSwipeOffset(null);
                            swipeBubbleElRef.current = null;
                          }, 250);
                          touchStartRef.current = null;
                        }
                      },
                      onPointerDown: (e: React.PointerEvent) => {
                        if (e.pointerType === 'touch') return;
                        e.stopPropagation();
                        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                        touchStartRef.current = { msgId: msg.id, startX: e.clientX, startY: e.clientY };
                        swipeBubbleElRef.current = e.currentTarget as HTMLDivElement;
                        setIsDraggingReply(true);
                        setSwipeOffset({ msgId: msg.id, translateX: 0 });
                      },
                      onPointerMove: (e: React.PointerEvent) => {
                        if (e.pointerType === 'touch') return;
                        const start = touchStartRef.current;
                        if (!start || start.msgId !== msg.id) return;
                        const deltaX = e.clientX - start.startX;
                        const deltaY = e.clientY - start.startY;
                        if (start.intent === undefined) {
                          const absX = Math.abs(deltaX);
                          const absY = Math.abs(deltaY);
                          if (absX > DIRECTION_LOCK_PX || absY > DIRECTION_LOCK_PX) {
                            start.intent = absX > absY + DIRECTION_LOCK_MARGIN_PX ? 'reply' : 'scroll';
                            if (start.intent === 'scroll') {
                              const el = swipeBubbleElRef.current;
                              if (el) {
                                el.style.transition = '';
                                el.style.transform = '';
                                swipeBubbleElRef.current = null;
                              }
                              setIsDraggingReply(false);
                              setSwipeOffset({ msgId: msg.id, translateX: 0 });
                              setTimeout(() => setSwipeOffset(null), 250);
                              touchStartRef.current = null;
                              return;
                            }
                          }
                        }
                        if (start.intent !== 'reply') return;
                        const translateX = Math.min(Math.max(0, deltaX), SWIPE_REPLY_MAX_TRANSLATE_PX);
                        const el = swipeBubbleElRef.current;
                        if (el) {
                          el.style.transition = 'none';
                          el.style.transform = `translateX(${translateX}px)`;
                        }
                      },
                      onPointerUp: (e: React.PointerEvent) => {
                        if (e.pointerType === 'touch') return;
                        const start = touchStartRef.current;
                        if (!start || start.msgId !== msg.id) return;
                        if (start.intent === 'scroll') return;
                        const swipeDistance = e.clientX - start.startX;
                        const triggeredReply = swipeDistance > SWIPE_REPLY_TRIGGER_PX;
                        if (triggeredReply) {
                          void triggerReplyHaptic();
                          setReplyTo({
                            id: msg.id,
                            body: getMessageCaptionForReply(msg) ?? msg.body ?? null,
                            wa_message_id: msg.wa_message_id ?? null,
                            message_type: msg.message_type ?? undefined,
                            direction: msg.direction,
                            media_url: msg.media_url ?? null,
                          });
                        }
                        const el = swipeBubbleElRef.current;
                        if (el) {
                          el.style.transition = SNAP_TRANSITION;
                          el.style.transform = 'translateX(0)';
                        }
                        setIsDraggingReply(false);
                        setSwipeOffset({ msgId: msg.id, translateX: 0 });
                        setTimeout(() => {
                          setSwipeOffset(null);
                          swipeBubbleElRef.current = null;
                        }, 250);
                        touchStartRef.current = null;
                      },
                      onPointerLeave: (e: React.PointerEvent) => {
                        if (e.pointerType === 'touch') return;
                        if (touchStartRef.current?.msgId === msg.id) {
                          const el = swipeBubbleElRef.current;
                          if (el) {
                            el.style.transition = SNAP_TRANSITION;
                            el.style.transform = 'translateX(0)';
                          }
                          setIsDraggingReply(false);
                          setSwipeOffset({ msgId: msg.id, translateX: 0 });
                          setTimeout(() => {
                            setSwipeOffset(null);
                            swipeBubbleElRef.current = null;
                          }, 250);
                          touchStartRef.current = null;
                        }
                      },
                      onPointerCancel: (e: React.PointerEvent) => {
                        if (e.pointerType === 'touch') return;
                        (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
                        if (touchStartRef.current?.msgId === msg.id) {
                          const el = swipeBubbleElRef.current;
                          if (el) {
                            el.style.transition = SNAP_TRANSITION;
                            el.style.transform = 'translateX(0)';
                          }
                          setIsDraggingReply(false);
                          setSwipeOffset({ msgId: msg.id, translateX: 0 });
                          setTimeout(() => {
                            setSwipeOffset(null);
                            swipeBubbleElRef.current = null;
                          }, 250);
                          touchStartRef.current = null;
                        }
                      },
                    }
                  : {})}
              >
                <div
                  className={`relative max-w-full ${
                    isStickerBubble
                      ? 'rounded-xl bg-transparent px-0 py-0 shadow-none'
                      : isWaMediaTile
                        ? `block w-full ${waRadius} px-[3px] pt-[3px] ${
                            timeOverMedia ? 'pb-[3px]' : 'pb-[18px]'
                          }`
                        : isMediaBubble
                          ? `block ${waRadius} px-1 py-1`
                          : // WhatsApp text: pojok ekor rata agar SVG menempel (bukan terpisah)
                            `inline-block ${waRadius} pb-[8px] pl-[9px] pr-[7px] pt-[6px]`
                  }`}
                  style={
                    isStickerBubble
                      ? undefined
                      : {
                          backgroundColor: msg.direction === 'outbound' ? WA_OUT_BG : WA_IN_BG,
                          color: WA_TEXT,
                          boxShadow: WA_SHADOW,
                        }
                  }
                >
                  {showWaTail ? (
                    <WhatsAppBubbleTail direction={msg.direction === 'outbound' ? 'outbound' : 'inbound'} />
                  ) : null}
                  {isInboundText && inboundDropdown && (
                    <div className="absolute top-1 right-1 z-[3]" onClick={(e) => e.stopPropagation()}>
                      {inboundDropdown}
                    </div>
                  )}
                  {msg.direction === "outbound" && msg.source === "flow_automation" ? (
                    <div className="mb-1 inline-flex rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#54656f]">
                      {t("whatsappInbox.automationBadge", "Automation")}
                    </div>
                  ) : null}
                  {msg.direction === "outbound" && msg.source === "business_app" ? (
                    <div className="mb-1 inline-flex rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#54656f]">
                      {t("whatsappInbox.businessAppBadge", "Dibalas dari HP")}
                    </div>
                  ) : null}
                  {msg.direction === 'outbound' && !hasReplyBlock && outboundDropdown && (
                    <div className="absolute top-1 right-1 z-[3]" onClick={(e) => e.stopPropagation()}>
                      {outboundDropdown}
                    </div>
                  )}
                  {(msg.reply_to_body ?? msg.reply_to_wa_message_id ?? msg.reply_to_sender) && (() => {
                    const repliedToMsg = messages.find((m) => m.wa_message_id === msg.reply_to_wa_message_id);
                    const replyThumbUrl = repliedToMsg?.media_url && ['image', 'video', 'sticker'].includes(repliedToMsg.message_type ?? '')
                      ? repliedToMsg.media_url
                      : null;
                    const goToRepliedMessage = () => {
                      if (repliedToMsg?.id) setScrollToMessageIdLocal(repliedToMsg.id);
                    };
                    return (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); goToRepliedMessage(); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goToRepliedMessage(); } }}
                      className="mb-1.5 -ml-0.5 -mr-0.5 flex cursor-pointer items-start gap-1.5 rounded-r-sm border-b border-r border-l-2 border-l-[#25D366] border-b-[#e9edef] border-r-[#e9edef] bg-[#f0f2f5] px-1 pb-1.5 hover:opacity-95"
                      title={t('whatsappInbox.scrollToRepliedMessage', 'Click to go to the replied message')}
                      aria-label={t('whatsappInbox.scrollToRepliedMessage', 'Click to go to the replied message')}
                    >
                      {replyThumbUrl && !isBlockedImageUrl(replyThumbUrl) && (
                        <img src={replyThumbUrl} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#25D366]">
                          {msg.reply_to_sender?.trim() || t('whatsappInbox.replyTo', 'Balas: ')}
                        </div>
                        <div className="mt-0.5 flex min-w-0 items-start gap-1.5 text-xs break-words line-clamp-2 text-[#667781]">
                          {MEDIA_TYPES.includes((msg.reply_to_message_type ?? '').toLowerCase()) && !replyThumbUrl && (
                            <span className="mt-0.5 shrink-0 opacity-90">
                              <ReplyMediaIcon messageType={msg.reply_to_message_type} className="h-3.5 w-3.5" />
                            </span>
                          )}
                          <span>
                            {maskEmailsForDisplay(msg.reply_to_body)?.slice(0, 120) ?? (MEDIA_TYPES.includes((msg.reply_to_message_type ?? '').toLowerCase()) ? `[${(msg.reply_to_message_type ?? 'media').toLowerCase()}]` : '[Pesan]')}
                            {(msg.reply_to_body?.length ?? 0) > 120 ? '...' : ''}
                          </span>
                        </div>
                      </div>
                      {msg.direction === 'outbound' && outboundDropdown && (
                        <div className="shrink-0 self-center" onClick={(e) => e.stopPropagation()}>
                          {outboundDropdown}
                        </div>
                      )}
                    </div>
                    );
                  })()}
                  {timeOverMedia ? (
                    <div className="relative min-w-0 w-full text-left">
                      <div className="w-full min-w-0">
                        <MediaPreview
                          messageType={msg.message_type ?? 'text'}
                          mediaUrl={msg.media_url}
                          body={msg.body}
                          rawMetadata={msg.raw_metadata}
                          isOutbound={msg.direction === 'outbound'}
                          messageId={msg.id}
                          direction={msg.direction}
                          onResolve={resolveMedia}
                          isResolving={isResolvingMedia && resolvingMessageId === msg.id}
                          topRightAction={isInboundMedia ? inboundDropdown : undefined}
                          onMediaClick={(url, type) => setMediaViewer({ url, type })}
                        />
                      </div>
                      <ChatBubbleTimeMeta
                        iso={tlIso(msg)}
                        timeZone={browserTimeZone}
                        direction={msg.direction}
                        status={msg.status ?? null}
                        variant="overlay"
                      />
                    </div>
                  ) : (
                    <>
                      <div
                        className={
                          isWaMediaTile
                            ? 'block w-full min-w-0 text-left leading-snug'
                            : 'relative block w-fit max-w-full min-w-0 text-left leading-snug'
                        }
                      >
                        <MediaPreview
                          messageType={msg.message_type ?? 'text'}
                          mediaUrl={msg.media_url}
                          body={msg.body}
                          rawMetadata={msg.raw_metadata}
                          isOutbound={msg.direction === 'outbound'}
                          messageId={msg.id}
                          direction={msg.direction}
                          onResolve={resolveMedia}
                          isResolving={isResolvingMedia && resolvingMessageId === msg.id}
                          topRightAction={isInboundMedia ? inboundDropdown : undefined}
                          onMediaClick={(url, type) => setMediaViewer({ url, type })}
                        />
                      </div>
                      <ChatBubbleTimeMeta
                        iso={tlIso(msg)}
                        timeZone={browserTimeZone}
                        direction={msg.direction}
                        status={msg.status ?? null}
                        variant="corner"
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
              {showDateSeparatorAfter && dateSeparatorLabel ? (
                <DateSeparator
                  key={`date-sep-${index}-${String(msg.id)}`}
                  label={dateSeparatorLabel}
                />
              ) : null}
            </React.Fragment>
            );
          });
          })()
        )}
      </div>
      <div
        ref={chatInputBarRef}
        className={`z-10 w-full min-w-0 flex-shrink-0 bg-[#efeae2] ${keyboardOpen ? 'pb-2' : 'pb-[max(0.5rem,calc(env(safe-area-inset-bottom,0px)+0.5rem))]'}`}
      >
        <div className="flex w-full min-w-0 flex-col gap-1.5">
        {sendDisabledByNoAccount && (
          <div
            className="text-sm font-medium text-slate-800 bg-slate-100 border-2 border-slate-300 rounded-lg px-3 py-2.5 flex items-center gap-2"
            role="alert"
            aria-live="assertive"
          >
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-slate-500 flex items-center justify-center text-white text-xs" aria-hidden>
              !
            </span>
            <span>
              {t('whatsappInbox.noWhatsAppAccountCannotSend', 'Tidak ada akun WhatsApp terhubung untuk organisasi ini. Hubungkan akun di Connect WhatsApp untuk mengirim pesan.')}
            </span>
          </div>
        )}
        {showNoAddonWarning && !sendDisabledByNoAccount && (
          <div
            className="text-sm font-medium text-sky-900 bg-sky-100 border-2 border-sky-400 rounded-lg px-3 py-2.5 flex items-center gap-2"
            role="alert"
            aria-live="assertive"
          >
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-sky-600 flex items-center justify-center text-white text-xs" aria-hidden>
              !
            </span>
            <span>
              {t(
                'whatsappInbox.noOmnichannelAddonCannotSend',
                'Add-on omnichannel belum aktif. Aktifkan atau beli seat add-on di Langganan → Paket atau Pengaturan Omnichannel untuk membalas chat.',
              )}
            </span>
          </div>
        )}
        {sendDisabledByNoAssignee &&
          !showFollowUpComposer &&
          !sendDisabledByNoAccount &&
          !sendDisabledByNoOmnichannelAddon && (
          <div
            className="text-sm font-medium text-slate-900 bg-violet-50 border-2 border-violet-300 rounded-lg px-3 py-2.5 flex items-center gap-2"
            role="alert"
            aria-live="polite"
          >
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-violet-600 flex items-center justify-center text-white text-xs" aria-hidden>
              !
            </span>
            <span>
              {t(
                'whatsappInbox.assignFromLeadsFirst',
                'Tetapkan assignee di Leads Management sebelum membalas.',
              )}
            </span>
          </div>
        )}
        {sendDisabledByNotAssignee &&
          !showFollowUpComposer &&
          !sendDisabledByNoAccount &&
          !sendDisabledByNoOmnichannelAddon && (
          <div
            className="text-sm font-medium text-slate-900 bg-amber-50 border-2 border-amber-300 rounded-lg px-3 py-2.5 flex items-center gap-2"
            role="alert"
            aria-live="polite"
          >
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-600 flex items-center justify-center text-white text-xs" aria-hidden>
              !
            </span>
            <span>
              {assigneeDisplayName
                ? t('whatsappInbox.sendOnlyAssignedAgentNamed', 'Hanya {{name}} (assignee) yang dapat membalas chat ini.', {
                    name: assigneeDisplayName,
                  })
                : t(
                    'whatsappInbox.sendOnlyAssignedAgent',
                    'Hanya agen yang ditetapkan (assignee) pada chat ini yang dapat membalas.',
                  )}
            </span>
          </div>
        )}
        {showFollowUpComposer && !hasAssignee && !sendDisabledByNoAccount && !sendDisabledByNoOmnichannelAddon && (
          <div
            className="text-sm text-slate-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2.5"
            role="status"
          >
            {t(
              'whatsappInbox.followUp.autoAssignHint',
              'Saat Anda mengirim follow-up, Anda akan otomatis ditetapkan sebagai agen percakapan ini.',
            )}
          </div>
        )}
        {outboundSessionBlocked && !sendDisabledByNoAccount && !sendDisabledByNoOmnichannelAddon && !sendDisabledByNoAssignee && !sendDisabledByNotAssignee && (
          <div
            className="text-sm font-medium text-amber-800 bg-amber-100 border-2 border-amber-400 rounded-lg px-3 py-2.5 flex items-center gap-2"
            role="alert"
            aria-live="assertive"
          >
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-500 flex items-center justify-center text-white text-xs" aria-hidden>
              !
            </span>
            <span>
              {blockReasonResolved
                ? t(
                    'whatsappInbox.conversationResolvedFollowUpHint',
                    'Chat sudah di-resolve. Gunakan tombol Follow-up untuk mengirim template; balasan bebas setelah customer membalas.',
                  )
                : showFollowUpComposer
                  ? t(
                      'whatsappInbox.metaSessionExpiredFollowUpHint',
                      'Sesi percakapan Meta sudah berakhir. Gunakan tombol Follow-up untuk mengirim template.',
                    )
                  : t(
                      'whatsappInbox.metaSessionExpiredFlowHint',
                      'Sesi percakapan Meta sudah berakhir. Gunakan tombol Kirim Flow untuk mengirim Flow Template.',
                    )}
            </span>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT_MEDIA}
          className="hidden"
          onChange={handleFileSelect}
        />
        {pendingMedia && (
          <div className="flex items-center gap-2 p-2 rounded-lg bg-gray-100 border border-gray-200">
            {pendingMedia.previewUrl ? (
              <img
                src={pendingMedia.previewUrl}
                alt=""
                className="w-12 h-12 object-cover rounded shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded bg-gray-200 flex items-center justify-center shrink-0">
                <FileText className="w-6 h-6 text-gray-500" />
              </div>
            )}
            <span className="text-sm text-gray-700 truncate flex-1 min-w-0" title={pendingMedia.file.name}>
              {pendingMedia.file.name}
            </span>
            <span className="text-xs text-gray-500 shrink-0">+ caption</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0 h-8 w-8"
              onClick={clearPendingMedia}
              title={t('whatsappInbox.removeAttachment', 'Remove attachment')}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        )}
        {showFollowUpComposer ? (
          <LivechatFollowUpBar
            compact={hideHeader}
            disabled={followUpActionDisabled}
            onOpen={() => setFollowUpDialogOpen(true)}
          />
        ) : (
        <div className={`flex w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0 ${sendDisabled ? 'opacity-70' : ''} min-h-[44px]`}>
          {replyTo && (
            <div className="flex items-start gap-2 px-2 pt-2 pb-1.5 border-b border-border bg-muted/50">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                {(replyTo.media_url && ['image', 'video', 'sticker'].includes(replyTo.message_type ?? '')) ? (
                  <img
                    src={replyTo.media_url}
                    alt=""
                    className="w-10 h-10 object-cover rounded shrink-0"
                  />
                ) : replyTo.message_type && MEDIA_TYPES.includes(replyTo.message_type.toLowerCase()) ? (
                  <div className="w-10 h-10 rounded bg-muted flex items-center justify-center shrink-0">
                    <ReplyMediaIcon messageType={replyTo.message_type} className="w-5 h-5 text-gray-500" />
                  </div>
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-[#128C7E]">
                    {replyTo.direction === 'inbound'
                      ? (isInstagramConversation && !displayName?.trim()
                        ? t('whatsappInbox.instagramContact', 'Kontak Instagram')
                        : isFacebookConversation && !displayName?.trim()
                          ? t('whatsappInbox.messengerContact', 'Messenger contact')
                          : (displayName ?? (customerId ? maskPhoneLast4(customerId) : null) ?? 'Contact'))
                      : t('whatsappInbox.you', 'You')}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 text-sm text-muted-foreground min-w-0">
                    {replyTo.message_type && MEDIA_TYPES.includes(replyTo.message_type.toLowerCase()) && !(replyTo.media_url && (replyTo.message_type === 'image' || replyTo.message_type === 'video')) && (
                      <span className="shrink-0 text-gray-500">
                        <ReplyMediaIcon messageType={replyTo.message_type} className="w-4 h-4" />
                      </span>
                    )}
                    <span className={replyTo.body ? 'truncate flex-1 min-w-0' : 'flex-1 min-w-0 text-gray-500'}>
                      {maskEmailsForDisplay(replyTo.body)?.slice(0, 80) ?? (replyTo.message_type && MEDIA_TYPES.includes(replyTo.message_type.toLowerCase()) ? `[${replyTo.message_type}]` : '[Pesan]')}
                      {(replyTo.body?.length ?? 0) > 80 ? '...' : ''}
                    </span>
                  </div>
                </div>
              </div>
              <Button type="button" variant="ghost" size="icon" className="shrink-0 h-8 w-8" onClick={() => setReplyTo(null)} aria-label={t('whatsappInbox.cancelReply', 'Cancel reply')}>
                <X className="w-4 h-4" />
              </Button>
            </div>
          )}
          <div className="flex min-h-[44px] items-center gap-0.5">
          <LivechatComposerAttachMenu
            compactMenu={hideHeader}
            attachDisabled={sendDisabled}
            onAttach={() => fileInputRef.current?.click()}
            showFlowSend={!showFollowUpComposer && isWhatsAppConversation}
            flowSendDisabled={flowSendDisabled}
            onFlowSend={() => setFlowSendDialogOpen(true)}
            isSending={isSending}
            isUploading={isUploading}
          />
          <Textarea
            ref={textareaRef}
            placeholder={pendingMedia ? t('whatsappInbox.writeCaption', 'Write caption (optional)...') : t('whatsappInbox.typeMessage', 'Type a message...')}
            value={text}
            onChange={(e) => !sendDisabled && setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              if (e.shiftKey) return;
              if (e.nativeEvent.isComposing) return;
              e.preventDefault();
              const canSubmit =
                !sendDisabled &&
                !isSending &&
                !isUploading &&
                (text.trim().length > 0 || !!pendingMedia);
              if (!canSubmit) return;
              void handleSend();
            }}
            onFocus={() => {
              unlockInboundNotificationAudio();
              if (hideHeader && chatInputBarRef.current) {
                setTimeout(() => {
                  chatInputBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                }, 300);
              }
            }}
            rows={1}
            readOnly={sendDisabled}
            className={`resize-none flex-1 border-0 bg-transparent pl-0 pr-1 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 overflow-x-hidden seamless-scroll ${hideHeader ? 'min-h-[36px] py-2 text-base leading-normal' : 'min-h-[36px] py-2'}`}
          />
          <button
            type="button"
            onPointerDown={(e) => {
                e.preventDefault();
                unlockInboundNotificationAudio();
              }}
            onClick={handleSend}
            disabled={sendDisabled || (!text.trim() && !pendingMedia) || isSending || isUploading}
            title={t('whatsappInbox.send', 'Send')}
            aria-label={t('whatsappInbox.send', 'Send')}
            className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-muted disabled:opacity-50 disabled:hover:bg-background"
          >
            <Send className={hideHeader ? 'w-4 h-4' : 'w-4 h-4'} strokeWidth={2.5} />
          </button>
          </div>
        </div>
        )}
        </div>
      </div>
        </div>
      </div>
      {showFollowUpComposer && conversation?.source === 'whatsapp' ? (
        <LivechatFollowUpDialog
          open={followUpDialogOpen}
          onOpenChange={setFollowUpDialogOpen}
          conversation={conversation as WhatsAppConversation}
          waAccounts={waAccounts}
        />
      ) : null}
      {!showFollowUpComposer && conversation?.source === 'whatsapp' ? (
        <LivechatFlowSendDialog
          open={flowSendDialogOpen}
          onOpenChange={setFlowSendDialogOpen}
          conversation={conversation as WhatsAppConversation}
          waAccounts={waAccounts}
        />
      ) : null}
      {/* Image / video: immersive dark overlay (full screen on mobile app / mobile browser) */}
      <Dialog
        open={!!mediaViewer && (mediaViewer.type === 'image' || mediaViewer.type === 'video')}
        onOpenChange={(open) => !open && setMediaViewer(null)}
      >
        <DialogContent
          hideCloseButton
          fullscreenAnimation={isMobileViewport}
          overlayClassName={isMobileViewport ? 'bg-black' : undefined}
          className={cn(
            'gap-0 overflow-hidden border-0 bg-black p-0 shadow-none',
            isMobileViewport
              ? 'fixed inset-0 left-0 right-0 top-0 flex h-dvh max-h-none w-full max-w-none translate-x-0 translate-y-0 rounded-none'
              : 'max-h-[90vh] w-auto max-w-[95vw] bg-black/95',
          )}
        >
          <DialogTitle className="sr-only">
            {mediaViewer?.type === 'image'
              ? t('whatsappInbox.imagePreview', 'Image preview')
              : t('whatsappInbox.videoPreview', 'Video preview')}
          </DialogTitle>
          {mediaViewer && (mediaViewer.type === 'image' || mediaViewer.type === 'video') && (
            <div
              className={cn(
                'relative flex items-center justify-center',
                isMobileViewport
                  ? 'h-full min-h-0 w-full p-0'
                  : 'min-h-[200px] max-h-[90vh] p-2',
              )}
            >
              <button
                type="button"
                onClick={() => setMediaViewer(null)}
                aria-label={t('whatsappInbox.close', 'Tutup')}
                className={cn(
                  'absolute z-10 flex h-9 w-9 items-center justify-center rounded-md bg-white text-gray-800 shadow-md hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-black/50',
                  isMobileViewport
                    ? 'right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))]'
                    : 'right-3 top-3',
                )}
              >
                <X className="h-5 w-5" />
              </button>
              {mediaViewer.type === 'image' ? (
                <img
                  src={mediaViewer.url}
                  alt=""
                  className={cn(
                    'object-contain',
                    isMobileViewport
                      ? 'h-full max-h-full w-full max-w-full'
                      : 'max-h-[85vh] max-w-full rounded',
                  )}
                />
              ) : (
                <video
                  src={mediaViewer.url}
                  controls
                  autoPlay
                  className={cn(
                    'object-contain',
                    isMobileViewport
                      ? 'h-full max-h-full w-full max-w-full'
                      : 'max-h-[85vh] max-w-full rounded',
                  )}
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Document / invoice PDF: light panel aligned with ops invoice preview */}
      <Dialog
        open={!!mediaViewer && (mediaViewer.type === 'document' || mediaViewer.type === 'audio')}
        onOpenChange={(open) => !open && setMediaViewer(null)}
      >
        <DialogContent
          className="flex max-h-[min(90vh,920px)] w-[min(92vw,56rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0"
          aria-describedby={undefined}
        >
          {mediaViewer && (mediaViewer.type === 'document' || mediaViewer.type === 'audio') && (
            <>
              <DialogHeader className="flex-shrink-0 flex-row items-center justify-between space-y-0 border-b border-border/60 px-4 py-3 pr-12">
                <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                  <FileText className="h-4 w-4 shrink-0 text-brand-blue" />
                  {mediaViewer.type === 'audio'
                    ? t('whatsappInbox.audioPreview', 'Audio preview')
                    : isPdfMediaUrl(mediaViewer.url)
                      ? t('whatsappInbox.invoiceDocumentPreview', 'Invoice preview')
                      : t('whatsappInbox.documentPreview', 'Document preview')}
                </DialogTitle>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => void downloadMedia(mediaViewer.url, mediaViewer.type)}
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    {t('companyAssets.downloadDocument', 'Download document')}
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 text-xs" asChild>
                    <a href={mediaViewer.url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      {t('whatsappInbox.openInNewTabLink', 'Open in new tab')}
                    </a>
                  </Button>
                </div>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 p-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {mediaViewer.type === 'audio' ? (
                  <div className="mx-auto flex w-full max-w-lg flex-col items-center gap-4 rounded-lg border bg-white p-6 shadow-sm">
                    <audio src={mediaViewer.url} controls autoPlay className="w-full" />
                  </div>
                ) : (
                  <div className="mx-auto w-full overflow-hidden rounded-lg border border-border/80 bg-white shadow-sm">
                    <iframe
                      src={
                        isPdfMediaUrl(mediaViewer.url)
                          ? pdfViewerSrc(mediaViewer.url)
                          : mediaViewer.url
                      }
                      title={
                        isPdfMediaUrl(mediaViewer.url)
                          ? t('whatsappInbox.invoiceDocumentPreview', 'Invoice preview')
                          : t('whatsappInbox.documentPreview', 'Document preview')
                      }
                      className="block h-[min(72vh,780px)] w-full min-h-[480px] border-0 bg-white"
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
