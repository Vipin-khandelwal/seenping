'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  BellOff,
  BellRing,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Compass,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  Filter,
  Home,
  LayoutGrid,
  Link2,
  Mail,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { FaInstagram, FaLinkedinIn, FaXTwitter } from 'react-icons/fa6';
import { AiNudgeCard } from './AiNudgeCard';
import { SeenPingMark } from './BrandIcons';
import {
  buildOptimisticTrackerRecord,
  createTracker,
  deleteUserTracker,
  exportMyTrackersToExcelCSV,
  fetchDeepLinkedTracker,
  generatePrivateNtfyTopic,
  generateShortTrackerId,
  getDailyRateLimitStatus,
  getOrCreateOwnerToken,
  getSavedTrackerIds,
  getSavedUserEmail,
  getUserTrackers,
  isSafeHttpUrl,
  isSupabaseConfigured,
  isValidNtfyTopicField,
  logSupabaseSetupHelperOnce,
  RateLimitError,
  resetAllLocalDemoData,
  saveUserEmailToLocalStorage,
} from '@/lib/supabase';
import { normalizeHttpUrlInput, suggestCompanyFromUrl } from '@/lib/telemetry';
import { buildEmailPixelHtml, copyTrackingPixelToClipboard } from '@/lib/clipboard';
import {
  DailyRateLimitStatus,
  SAMPLE_RAZORPAY_TRACKER,
  TrackerRecord,
  TrackerStatus,
} from '@/types/tracker';

const SAVED_NTFY_TOPIC_KEY = 'seenping_saved_ntfy_topic';
const BROWSER_ALERTS_PREF_KEY = 'seenping_browser_alerts_enabled';

const DASH_SYNC_CLOCK_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

function subscribeBrowserAlertsStore(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => onStoreChange();
  window.addEventListener('storage', handler);
  window.addEventListener('seenping-alerts-pref', handler);
  return () => {
    window.removeEventListener('storage', handler);
    window.removeEventListener('seenping-alerts-pref', handler);
  };
}

function getBrowserAlertsSnapshot(): string {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  let enabled = false;
  try {
    enabled = window.localStorage.getItem(BROWSER_ALERTS_PREF_KEY) === 'true';
  } catch {
    enabled = false;
  }
  return `${Notification.permission}:${enabled ? '1' : '0'}`;
}

function getBrowserAlertsServerSnapshot(): string {
  return 'unsupported';
}

type SortField = 'created' | 'company' | 'opens';

const ENV_SNIPPET = `NEXT_PUBLIC_SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY"`;

export function TrackerDashboard() {
  const [appOrigin, setAppOrigin] = useState('https://seenping.in');
  const [trackers, setTrackers] = useState<TrackerRecord[]>([SAMPLE_RAZORPAY_TRACKER]);
  const [isSampleOnly, setIsSampleOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [trackerSource, setTrackerSource] = useState<'supabase' | 'local'>('local');
  const [rateLimit, setRateLimit] = useState<DailyRateLimitStatus>({
    used: 0,
    limit: 5,
    remaining: 5,
    isLimited: false,
    dateKey: '',
  });

  // Table Controls
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TrackerStatus>('all');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [sortField, setSortField] = useState<SortField>('created');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [expandedId, setExpandedId] = useState<string | null>(SAMPLE_RAZORPAY_TRACKER.id);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Supabase Setup Banner
  const [setupBannerDismissed, setSetupBannerDismissed] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  // Add New Tracker Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [company, setCompany] = useState('');
  const [resumeUrl, setResumeUrl] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [rememberedEmailLoaded, setRememberedEmailLoaded] = useState(false);
  const [autoDetectedCompany, setAutoDetectedCompany] = useState('');
  const [showPushField, setShowPushField] = useState(false);
  const [ntfyTopic, setNtfyTopic] = useState('');
  const [formErrors, setFormErrors] = useState<{
    company?: string;
    resumeUrl?: string;
    userEmail?: string;
    ntfyTopic?: string;
    rateLimit?: string;
  }>({});

  // Browser Desktop Notifications (zero-key instant alerts while dashboard polls)
  const browserAlertsSnapshot = useSyncExternalStore(
    subscribeBrowserAlertsStore,
    getBrowserAlertsSnapshot,
    getBrowserAlertsServerSnapshot
  );
  const browserAlertsSupported = browserAlertsSnapshot !== 'unsupported';
  const [notifPermission, notifPrefFlag] = browserAlertsSnapshot.split(':');
  const browserAlertsActive = notifPermission === 'granted' && notifPrefFlag === '1';
  const browserAlertsActiveRef = useRef(browserAlertsActive);
  useEffect(() => {
    browserAlertsActiveRef.current = browserAlertsActive;
  }, [browserAlertsActive]);

  // Toast & Row Refs
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const companyInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const lastSyncMsRef = useRef<number>(0);
  const prevPollSnapshotRef = useRef<Map<string, { status: TrackerStatus; eventCount: number }>>(
    new Map()
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }, []);

  const handleNudgesCached = useCallback(
    (
      id: string,
      payload: { emailNudge: string; linkedinNudge: string; eventCount: number }
    ) => {
      setTrackers((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                aiEmailNudge: payload.emailNudge,
                aiLinkedinNudge: payload.linkedinNudge,
                aiGeneratedForEventCount: payload.eventCount,
              }
            : item
        )
      );
    },
    []
  );

  const formatSyncClock = () => DASH_SYNC_CLOCK_FORMATTER.format(new Date());

  useEffect(() => {
    let active = true;
    logSupabaseSetupHelperOnce();
    getOrCreateOwnerToken();

    async function hydrateDashboard(isPoll = false) {
      let deepLinkId = '';
      if (!isPoll && typeof window !== 'undefined') {
        if (window.location?.origin) {
          setAppOrigin(window.location.origin);
        }
        const savedEmail = getSavedUserEmail();
        if (savedEmail) {
          setUserEmail(savedEmail);
          setRememberedEmailLoaded(true);
        }
        try {
          const savedTopic = window.localStorage.getItem(SAVED_NTFY_TOPIC_KEY);
          if (savedTopic && isValidNtfyTopicField(savedTopic)) {
            setNtfyTopic(savedTopic);
          }
        } catch {
          // Ignore storage error
        }
        deepLinkId = new URLSearchParams(window.location.search).get('tracker')?.trim() || '';
      }

      const savedIds = getSavedTrackerIds();
      const res = await getUserTrackers(savedIds);
      if (!active) return;
      lastSyncMsRef.current = Date.now();

      let nextTrackers = res.trackers;

      // Cross-device ?tracker=trk_xxxx deep-link support from alert emails
      if (!isPoll && deepLinkId) {
        let matched = nextTrackers.find((t) => t.id === deepLinkId) || null;
        if (!matched) {
          matched = await fetchDeepLinkedTracker(deepLinkId);
          if (!active) return;
          if (matched) {
            nextTrackers = [matched, ...nextTrackers];
          }
        }
        if (matched) {
          setTrackers(nextTrackers);
          setIsSampleOnly(false);
          setStatusFilter('all');
          setSearchQuery('');
          setCurrentPage(1);
          setExpandedId(matched.id);
          setHighlightedId(matched.id);
          setRateLimit(getDailyRateLimitStatus(nextTrackers));
          setTrackerSource(res.source);
          setLastSyncedAt(formatSyncClock());
          setLoading(false);
          const seedMap = new Map<string, { status: TrackerStatus; eventCount: number }>();
          for (const t of nextTrackers) {
            seedMap.set(t.id, { status: t.status, eventCount: t.events.length });
          }
          prevPollSnapshotRef.current = seedMap;
          window.setTimeout(() => {
            rowRefs.current[matched.id]?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            });
          }, 180);
          return;
        }
      }

      // Trigger zero-key browser desktop notifications on newly detected opens/clicks during live polls
      if (isPoll && nextTrackers.length > 0) {
        const prevMap = prevPollSnapshotRef.current;
        for (const t of nextTrackers) {
          const prev = prevMap.get(t.id);
          const newlyOpened =
            prev &&
            ((prev.status === 'waiting' && t.status === 'opened') ||
              t.events.length > prev.eventCount);
          if (
            newlyOpened &&
            browserAlertsActiveRef.current &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              const latestEvt = t.events[0];
              const actionWord =
                latestEvt?.event_type === 'link_click'
                  ? 'clicked your resume link'
                  : 'opened your application';
              const notif = new Notification(`SeenPing: ${t.company} ${actionWord}!`, {
                body: `${t.telemetry.location} · ${t.telemetry.device}`,
                tag: `seenping-${t.id}`,
              });
              notif.onclick = () => {
                window.focus();
                setExpandedId(t.id);
                setHighlightedId(t.id);
              };
            } catch {
              // Ignore OS notification errors cleanly
            }
          }
        }
      }

      if (nextTrackers.length > 0) {
        const nextMap = new Map<string, { status: TrackerStatus; eventCount: number }>();
        for (const t of nextTrackers) {
          nextMap.set(t.id, { status: t.status, eventCount: t.events.length });
        }
        prevPollSnapshotRef.current = nextMap;
        setTrackers(nextTrackers);
        setIsSampleOnly(false);
        if (!isPoll) {
          setExpandedId(nextTrackers[0].id);
        }
        setRateLimit(getDailyRateLimitStatus(nextTrackers));
      } else if (!isPoll) {
        setTrackers([SAMPLE_RAZORPAY_TRACKER]);
        setIsSampleOnly(true);
        setExpandedId(SAMPLE_RAZORPAY_TRACKER.id);
        setRateLimit(getDailyRateLimitStatus([]));
      }
      setTrackerSource(res.source);
      setLastSyncedAt(formatSyncClock());
      if (!isPoll) {
        setLoading(false);
      }
    }

    void hydrateDashboard(false);

    // Visibility-aware smart polling: pauses completely when tab is hidden, resumes & refreshes on return
    let pollInterval: number | null = null;

    const stopPolling = () => {
      if (pollInterval !== null) {
        window.clearInterval(pollInterval);
        pollInterval = null;
      }
    };

    const startPolling = () => {
      if (pollInterval !== null) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      pollInterval = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) {
          stopPolling();
          return;
        }
        void hydrateDashboard(true);
      }, 15_000);
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        stopPolling();
      } else {
        if (Date.now() - lastSyncMsRef.current > 3_000) {
          void hydrateDashboard(true);
        }
        startPolling();
      }
    };

    startPolling();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      active = false;
      stopPolling();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, []);

  const handleToggleBrowserAlerts = async () => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      showToast('Browser notifications are not supported in this browser.');
      return;
    }

    if (browserAlertsActive) {
      try {
        window.localStorage.setItem(BROWSER_ALERTS_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
      window.dispatchEvent(new Event('seenping-alerts-pref'));
      showToast('Desktop alerts paused');
      return;
    }

    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }

    if (permission === 'granted') {
      try {
        window.localStorage.setItem(BROWSER_ALERTS_PREF_KEY, 'true');
      } catch {
        // Ignore
      }
      window.dispatchEvent(new Event('seenping-alerts-pref'));
      showToast('Instant Desktop Alerts enabled!');
      try {
        new Notification('SeenPing Desktop Alerts Active', {
          body: 'You will get an instant notification as soon as a recruiter opens your email or link.',
        });
      } catch {
        // Ignore
      }
    } else {
      window.dispatchEvent(new Event('seenping-alerts-pref'));
      showToast('Allow notifications in browser site settings to receive Desktop Alerts.');
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const savedIds = getSavedTrackerIds();
      const res = await getUserTrackers(savedIds);
      if (res.trackers.length > 0) {
        setTrackers(res.trackers);
        setIsSampleOnly(false);
        setRateLimit(getDailyRateLimitStatus(res.trackers));
      } else {
        setTrackers([SAMPLE_RAZORPAY_TRACKER]);
        setIsSampleOnly(true);
        setRateLimit(getDailyRateLimitStatus([]));
      }
      setTrackerSource(res.source);
      setLastSyncedAt(formatSyncClock());
      showToast(
        res.source === 'supabase'
          ? 'Live status synced from Supabase'
          : 'Refreshed live local status'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopy = async (text: string, key: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback
    }
    setCopiedKey(key);
    showToast(toastMsg);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleCopyEmailPixel = async (pixelUrl: string, key: string, toastMsg?: string) => {
    const ok = await copyTrackingPixelToClipboard(pixelUrl);
    setCopiedKey(key);
    showToast(
      ok
        ? toastMsg || 'Email pixel copied! Paste inside Gmail (Ctrl+V / Cmd+V).'
        : 'Use Copy Raw Pixel URL if your browser blocks rich paste.'
    );
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleCopyEnvSnippet = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
    } catch {
      // Fallback
    }
    setCopiedEnv(true);
    showToast('Copied .env.local Supabase keys!');
    window.setTimeout(() => setCopiedEnv(false), 1800);
  };

  const openCreateModal = () => {
    const currentLimit = getDailyRateLimitStatus(isSampleOnly ? [] : trackers);
    setRateLimit(currentLimit);
    setFormErrors({});
    if (!userEmail.trim()) {
      const savedEmail = getSavedUserEmail();
      if (savedEmail) {
        setUserEmail(savedEmail);
        setRememberedEmailLoaded(true);
      }
    }
    setIsCreateModalOpen(true);
    window.setTimeout(() => {
      companyInputRef.current?.focus();
    }, 120);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const currentLimit = getDailyRateLimitStatus(isSampleOnly ? [] : trackers);
    setRateLimit(currentLimit);
    if (currentLimit.isLimited) {
      setFormErrors({
        rateLimit: `Daily limit reached (${currentLimit.limit}/${currentLimit.limit} links today). You can create more links after midnight IST.`,
      });
      return;
    }

    const cleanCompany = company.trim();
    const normalizedUrl = normalizeHttpUrlInput(resumeUrl);
    if (normalizedUrl !== resumeUrl) {
      setResumeUrl(normalizedUrl);
    }
    const cleanEmail = userEmail.trim();
    const cleanNtfy = ntfyTopic.trim() || undefined;

    const nextErrors: typeof formErrors = {};
    if (!cleanCompany) {
      nextErrors.company = 'Enter the target company name';
    } else if (cleanCompany.length > 80) {
      nextErrors.company = 'Company name must be 80 characters or fewer';
    }
    if (!normalizedUrl) {
      nextErrors.resumeUrl = 'Paste your resume or portfolio URL';
    } else if (normalizedUrl.length > 500) {
      nextErrors.resumeUrl = 'URL must be 500 characters or fewer';
    } else if (!isSafeHttpUrl(normalizedUrl)) {
      nextErrors.resumeUrl = 'Include https:// (e.g., https://drive.google.com/...)';
    }
    if (!cleanEmail) {
      nextErrors.userEmail = 'Enter your email for free instant alerts';
    } else if (cleanEmail.length > 120) {
      nextErrors.userEmail = 'Email must be 120 characters or fewer';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.userEmail = 'Enter a valid email address';
    }
    if (cleanNtfy && !isValidNtfyTopicField(cleanNtfy)) {
      nextErrors.ntfyTopic = 'Use 8–64 letters, numbers, dashes, or underscores';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }

    setFormErrors({});
    if (cleanNtfy && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SAVED_NTFY_TOPIC_KEY, cleanNtfy);
      } catch {
        // Ignore
      }
    }
    saveUserEmailToLocalStorage(cleanEmail);
    setRememberedEmailLoaded(true);

    // O(1) Optimistic insert: immediately reflect new tracker row & close modal while syncing
    const optimisticId = generateShortTrackerId();
    const optimisticTracker = buildOptimisticTrackerRecord({
      id: optimisticId,
      companyName: cleanCompany,
      destinationUrl: normalizedUrl,
      userEmail: cleanEmail,
    });

    const previousTrackers = trackers;
    const previousSampleOnly = isSampleOnly;
    const previousExpandedId = expandedId;
    const optimisticList = previousSampleOnly
      ? [optimisticTracker]
      : [optimisticTracker, ...previousTrackers];

    setTrackers(optimisticList);
    setIsSampleOnly(false);
    setRateLimit({
      ...currentLimit,
      used: currentLimit.used + 1,
      remaining: Math.max(0, currentLimit.remaining - 1),
      isLimited: currentLimit.used + 1 >= currentLimit.limit,
    });
    setExpandedId(optimisticId);
    setHighlightedId(optimisticId);
    setCompany('');
    setResumeUrl('');
    setAutoDetectedCompany('');
    setShowPushField(false);
    setIsCreateModalOpen(false);
    showToast(`Tracker ${optimisticId} created for ${cleanCompany}!`);

    void createTracker({
      clientId: optimisticId,
      companyName: cleanCompany,
      destinationUrl: normalizedUrl,
      userEmail: cleanEmail,
      ntfyTopic: cleanNtfy,
    })
      .then(({ tracker, source }) => {
        setTrackers((prev) =>
          prev.map((item) => (item.id === optimisticId ? tracker : item))
        );
        setTrackerSource(source);
        if (source === 'supabase') {
          showToast(`Saved ${tracker.id} to Supabase for ${tracker.company}`);
        }
      })
      .catch((err) => {
        setTrackers(previousTrackers);
        setIsSampleOnly(previousSampleOnly);
        setExpandedId(previousExpandedId);
        setHighlightedId(null);
        setRateLimit(getDailyRateLimitStatus(previousSampleOnly ? [] : previousTrackers));
        setCompany(cleanCompany);
        setResumeUrl(normalizedUrl);
        setUserEmail(cleanEmail);
        setIsCreateModalOpen(true);

        if (err instanceof RateLimitError) {
          setFormErrors({ rateLimit: err.message });
        } else {
          setFormErrors({ company: 'Unable to create tracker right now. Please try again.' });
        }
      });
  };

  const handleStatusChange = (id: string, status: TrackerStatus) => {
    setTrackers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
    );
  };

  const handleDeleteTracker = async (id: string) => {
    await deleteUserTracker(id);
    setTrackers((prev) => {
      const filtered = prev.filter((item) => item.id !== id);
      if (filtered.length === 0) {
        setIsSampleOnly(true);
        return [SAMPLE_RAZORPAY_TRACKER];
      }
      return filtered;
    });
    showToast('Removed tracker from your private dashboard');
  };

  const handleResetDemo = () => {
    resetAllLocalDemoData();
    setTrackers([SAMPLE_RAZORPAY_TRACKER]);
    setIsSampleOnly(true);
    setExpandedId(SAMPLE_RAZORPAY_TRACKER.id);
    setRateLimit(getDailyRateLimitStatus([]));
    showToast('Local workspace reset to sample view');
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'company');
    }
    setCurrentPage(1);
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = trackers.filter((item) => {
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.company.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'company') {
        cmp = a.company.localeCompare(b.company);
      } else if (sortField === 'opens') {
        const aOpens = a.status === 'opened' ? a.telemetry.openCount : 0;
        const bOpens = b.status === 'opened' ? b.telemetry.openCount : 0;
        cmp = aOpens - bOpens;
      } else {
        const aIso = a.createdAtIso || '';
        const bIso = b.createdAtIso || '';
        cmp = aIso < bIso ? -1 : aIso > bIso ? 1 : 0;
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [trackers, statusFilter, searchQuery, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = filteredAndSorted.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  // Memoize per-tracker display strings and URL validation so UI re-renders stay O(1) per row
  const trackerSummaryMap = useMemo(() => {
    const cleanHost = appOrigin.replace(/^https?:\/\//, '');
    const map = new Map<
      string,
      {
        trackedLink: string;
        displayHostPath: string;
        trackingPixelUrl: string;
        trackingPixel: string;
        safeResumeHref: string | null;
        initial: string;
      }
    >();
    for (let i = 0; i < trackers.length; i++) {
      const t = trackers[i];
      const pixelUrl = `${appOrigin}/p/${t.id}.png`;
      map.set(t.id, {
        trackedLink: `${appOrigin}/r/${t.id}`,
        displayHostPath: `${cleanHost}/r/${t.id}`,
        trackingPixelUrl: pixelUrl,
        trackingPixel: buildEmailPixelHtml(pixelUrl),
        safeResumeHref: isSafeHttpUrl(t.resumeUrl) ? t.resumeUrl : null,
        initial: (t.company.trim()[0] || 'S').toUpperCase(),
      });
    }
    return map;
  }, [trackers, appOrigin]);

  const totalCounts = useMemo(() => {
    let waiting = 0;
    let opened = 0;
    for (let i = 0; i < trackers.length; i++) {
      if (trackers[i].status === 'opened') opened++;
      else waiting++;
    }
    return {
      all: trackers.length,
      waiting,
      opened,
    };
  }, [trackers]);

  const handleExportOwnTrackers = () => {
    if (filteredAndSorted.length === 0) {
      showToast('No trackers to export yet');
      return;
    }
    const count = exportMyTrackersToExcelCSV(filteredAndSorted);
    showToast(`Exported ${count} of your tracked link${count === 1 ? '' : 's'} to CSV`);
  };

  return (
    <div className="min-h-screen bg-[#FAFAFC] flex flex-col lg:flex-row">
      {/* LEFT SIDEBAR (Dedicated Dashboard Navigation modeled after reference) */}
      <aside className="w-full lg:w-[248px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-black/8 p-4 sm:p-6 flex flex-col justify-between gap-6">
        <div>
          <div className="flex items-center justify-between gap-2 mb-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2 py-0.5 text-base font-bold tracking-tight text-[#111111] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] shrink-0"
            >
              <SeenPingMark className="w-11 h-11" />
              <span>SeenPing</span>
            </Link>
            <span className="inline-flex items-center rounded-full bg-[#EFEFF4] border border-black/8 px-2 py-0.5 text-[10px] font-semibold text-[#4A4D57] whitespace-nowrap shrink-0">
              Open Source
            </span>
          </div>

          <nav
            aria-label="Dashboard navigation"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1.5"
          >
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setCurrentPage(1);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === 'all'
                  ? 'bg-[#111111] text-white shadow-sm'
                  : 'text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <LayoutGrid
                  className={`h-4 w-4 ${
                    statusFilter === 'all' ? 'text-[#C6F45E]' : ''
                  }`}
                />
                <span>All Trackers</span>
              </span>
              <span className="font-mono-tabular text-[11px] opacity-75">
                {totalCounts.all}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('waiting');
                setCurrentPage(1);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === 'waiting'
                  ? 'bg-[#111111] text-white shadow-sm'
                  : 'text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Clock
                  className={`h-4 w-4 ${
                    statusFilter === 'waiting' ? 'text-[#C6F45E]' : ''
                  }`}
                />
                <span>Waiting</span>
              </span>
              <span className="font-mono-tabular text-[11px] opacity-75">
                {totalCounts.waiting}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('opened');
                setCurrentPage(1);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === 'opened'
                  ? 'bg-[#111111] text-white shadow-sm'
                  : 'text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Eye
                  className={`h-4 w-4 ${
                    statusFilter === 'opened' ? 'text-[#C6F45E]' : ''
                  }`}
                />
                <span>Opened</span>
              </span>
              <span className="font-mono-tabular text-[11px] opacity-75">
                {totalCounts.opened}
              </span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Create Tracker</span>
            </button>

            <div className="hidden lg:block my-2 border-t border-black/8" />

            <Link
              href="/"
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111] transition-colors whitespace-nowrap"
            >
              <Home className="h-4 w-4" />
              <span>Home</span>
            </Link>

            <Link
              href="/#how-it-works"
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111] transition-colors whitespace-nowrap"
            >
              <Compass className="h-4 w-4" />
              <span>How it works</span>
            </Link>

            <Link
              href="/#feedback-roadmap"
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-[#4A4D57] hover:bg-[#F5F6FA] hover:text-[#111111] transition-colors whitespace-nowrap"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span>Send Feedback</span>
            </Link>
          </nav>
        </div>

        <div className="pt-4 border-t border-black/8 flex flex-col gap-3">
          <button
            type="button"
            onClick={handleResetDemo}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium text-[#717582] hover:bg-[#F5F6FA] hover:text-[#111111] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Local View</span>
          </button>

          <div className="px-2 flex items-center justify-between gap-2 text-[11px] text-[#717582]">
            <span>
              Built by <span className="font-semibold text-[#111111]">Hardik Kawale</span>
            </span>
            <div className="flex items-center gap-1" aria-label="Hardik Kawale social links">
              <a
                href="https://www.linkedin.com/in/hardikkawale/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Hardik Kawale on LinkedIn"
                title="LinkedIn"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-black/10 bg-[#FAFAFC] text-[#4A4D57] hover:text-[#0A66C2] hover:border-[#0A66C2]/30 hover:bg-[#0A66C2]/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FaLinkedinIn className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="https://x.com/hardik_kawale"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Hardik Kawale on X"
                title="X (@hardik_kawale)"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-black/10 bg-[#FAFAFC] text-[#4A4D57] hover:text-[#111111] hover:border-black/25 hover:bg-black/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FaXTwitter className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="https://www.instagram.com/technohardik/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Hardik Kawale on Instagram"
                title="Instagram (@technohardik)"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-black/10 bg-[#FAFAFC] text-[#4A4D57] hover:text-[#E1306C] hover:border-[#E1306C]/30 hover:bg-[#E1306C]/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FaInstagram className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </aside>

      {/* RIGHT MAIN DASHBOARD WORKSPACE */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Workspace Search & Quota Bar */}
        <header className="px-5 sm:px-8 py-4 bg-white border-b border-black/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 max-w-lg">
            <Link
              href="/"
              className="inline-flex lg:hidden items-center gap-1 rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#F4F5F8] shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Home</span>
            </Link>
            <div className="relative flex-1">
              <Search
                className="h-4 w-4 text-[#717582] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search company, tracking ID, or email..."
                aria-label="Search your tracked links"
                className="w-full rounded-full bg-[#F4F5F8] border border-black/6 pl-10 pr-4 py-2 text-xs sm:text-sm text-[#111111] placeholder:text-[#717582] focus:bg-white focus:border-[#111111] focus:outline-none transition-colors"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              title="Maximum 5 tracked links can be created per day"
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold font-mono-tabular border ${
                rateLimit.isLimited
                  ? 'bg-[#FEF2F2] border-[#DC2626]/25 text-[#B91C1C]'
                  : 'bg-[#F5FCE4] border-[#C6F45E] text-[#111111]'
              }`}
            >
              <span>
                {rateLimit.used}/{rateLimit.limit} links today
              </span>
            </div>

            {browserAlertsSupported && (
              <button
                type="button"
                onClick={handleToggleBrowserAlerts}
                aria-pressed={browserAlertsActive}
                title="Zero-setup automatic desktop notifications whenever a recruiter opens while this tab is open"
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  browserAlertsActive
                    ? 'bg-[#111111] border-[#111111] text-white'
                    : 'bg-white border-black/10 text-[#111111] hover:bg-[#F4F5F8]'
                }`}
              >
                {browserAlertsActive ? (
                  <BellRing className="h-3.5 w-3.5 text-[#C6F45E]" />
                ) : (
                  <BellOff className="h-3.5 w-3.5 text-[#717582]" />
                )}
                <span>{browserAlertsActive ? 'Desktop Alerts On' : 'Enable Desktop Alerts'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              title={lastSyncedAt ? `Auto-polling every 15s · Last synced ${lastSyncedAt}` : 'Auto-polling every 15s'}
              className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh Live Status</span>
            </button>

            <div className="inline-flex items-center gap-1.5 text-xs text-[#4A4D57] pl-1">
              <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
              <span className="font-medium text-[#111111] whitespace-nowrap">
                {trackerSource === 'supabase' && !isSampleOnly
                  ? 'Private Supabase Sync'
                  : 'Only Your Data'}
              </span>
            </div>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="p-5 sm:p-8 flex-1 flex flex-col max-w-[1440px] w-full mx-auto">
          {/* Optional Supabase Setup Helper Banner (shown only when env vars are not yet set) */}
          {!isSupabaseConfigured && !setupBannerDismissed && (
            <div className="mb-6 rounded-2xl bg-white border border-black/10 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-[#C6F45E] text-[#111111] flex items-center justify-center shrink-0">
                  <Database className="h-4 w-4" />
                </div>
                <div className="text-xs sm:text-[13px] text-[#4A4D57] leading-relaxed">
                  <p className="font-semibold text-[#111111]">
                    Connect your free Supabase database in 30 seconds
                  </p>
                  <p className="mt-0.5">
                    Currently running in private browser fallback mode. Run{' '}
                    <code className="font-mono-tabular text-[#111111]">supabase/schema.sql</code> in
                    Supabase SQL Editor and add{' '}
                    <code className="font-mono-tabular text-[#111111]">
                      NEXT_PUBLIC_SUPABASE_URL
                    </code>{' '}
                    &amp;{' '}
                    <code className="font-mono-tabular text-[#111111]">
                      NEXT_PUBLIC_SUPABASE_ANON_KEY
                    </code>{' '}
                    to <code className="font-mono-tabular text-[#111111]">.env.local</code>.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
                <button
                  type="button"
                  onClick={handleCopyEnvSnippet}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#23252C] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedEnv ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#C6F45E]" />
                      <span>Copied .env Keys</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy .env Keys</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSetupBannerDismissed(true)}
                  aria-label="Dismiss Supabase setup reminder"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#717582] hover:bg-[#F1F2F6] hover:text-[#111111] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Table Action Toolbar (Matching Attached Reference) */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#111111]">
                Tracked Links
              </h1>
              {isSampleOnly && (
                <span className="rounded-full bg-[#EFEFF4] px-2.5 py-0.5 text-[11px] font-medium text-[#4A4D57]">
                  Sample Demo Row
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#4A4D57]">
                <span>Showing</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  aria-label="Rows per page"
                  className="rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-xs font-semibold font-mono-tabular text-[#111111] focus:border-[#111111] focus:outline-none cursor-pointer"
                >
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                </select>
              </label>

              <div className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-xs text-[#111111]">
                <Filter className="h-3.5 w-3.5 text-[#717582]" />
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as 'all' | TrackerStatus);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter status"
                  className="bg-transparent text-xs font-medium text-[#111111] focus:outline-none cursor-pointer"
                >
                  <option value="all">All Status</option>
                  <option value="waiting">Waiting</option>
                  <option value="opened">Opened</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleExportOwnTrackers}
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>

              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111111] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#23252C] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 text-[#C6F45E]" />
                <span>Add New Tracker</span>
              </button>
            </div>
          </div>

          {/* Multi-Link Data Table Card */}
          <div className="rounded-2xl bg-white border border-black/8 shadow-[0_14px_40px_-20px_rgba(17,17,17,0.08)] overflow-hidden flex-1 flex flex-col justify-between">
            {loading ? (
              <div className="p-16 text-center text-sm text-[#4A4D57]">
                Loading your private trackers...
              </div>
            ) : paginatedRows.length === 0 ? (
              <div className="p-16 text-center">
                <p className="text-sm font-semibold text-[#111111]">
                  No tracked links match your filter
                </p>
                <p className="mt-1 text-xs text-[#4A4D57]">
                  Clear your search or click Add New Tracker to generate a link.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-black/8 bg-[#FAFAFC] text-[11px] font-semibold text-[#717582]">
                      <th className="py-3.5 px-5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSort('company')}
                          className="inline-flex items-center gap-1 hover:text-[#111111] cursor-pointer"
                        >
                          <span>Company</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-3.5 px-5 whitespace-nowrap">Tracking ID</th>
                      <th className="py-3.5 px-5 whitespace-nowrap">Tracked Link</th>
                      <th className="py-3.5 px-5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSort('opens')}
                          className="inline-flex items-center gap-1 hover:text-[#111111] cursor-pointer"
                        >
                          <span>Opens / Clicks</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-3.5 px-5 whitespace-nowrap">City &amp; Device</th>
                      <th className="py-3.5 px-5 whitespace-nowrap">Status</th>
                      <th className="py-3.5 px-5 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-black/6 text-xs sm:text-[13px]">
                    {paginatedRows.map((tracker) => {
                      const isExpanded = expandedId === tracker.id;
                      const isHighlighted = highlightedId === tracker.id;
                      const summary = trackerSummaryMap.get(tracker.id);
                      const trackedLink = summary?.trackedLink ?? `${appOrigin}/r/${tracker.id}`;
                      const displayHostPath =
                        summary?.displayHostPath ??
                        `${appOrigin.replace(/^https?:\/\//, '')}/r/${tracker.id}`;
                      const trackingPixelUrl =
                        summary?.trackingPixelUrl ?? `${appOrigin}/p/${tracker.id}.png`;
                      const trackingPixel =
                        summary?.trackingPixel ?? buildEmailPixelHtml(trackingPixelUrl);
                      const safeResumeHref = summary?.safeResumeHref ?? null;
                      const initial =
                        summary?.initial ?? (tracker.company.trim()[0] || 'S').toUpperCase();

                      return (
                        <React.Fragment key={tracker.id}>
                          <tr
                            ref={(el) => {
                              rowRefs.current[tracker.id] = el;
                            }}
                            className={`transition-colors hover:bg-[#FAFAFC] ${
                              isHighlighted
                                ? 'bg-[#F5FCE4]/60 ring-2 ring-inset ring-[#C6F45E]'
                                : isExpanded
                                  ? 'bg-[#FAFAFC]'
                                  : 'bg-white'
                            }`}
                          >
                            {/* Company */}
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedId(isExpanded ? null : tracker.id)
                                }
                                className="flex items-center gap-3 text-left cursor-pointer"
                              >
                                <span className="h-8 w-8 rounded-full bg-[#111111] text-[#C6F45E] text-xs font-bold flex items-center justify-center shrink-0">
                                  {initial}
                                </span>
                                <div>
                                  <div className="font-semibold text-[#111111]">
                                    {tracker.company}
                                  </div>
                                  <div className="text-[11px] font-mono-tabular text-[#717582]">
                                    {tracker.createdAt}
                                  </div>
                                </div>
                              </button>
                            </td>

                            {/* Tracking ID */}
                            <td className="py-3.5 px-5 whitespace-nowrap font-mono-tabular text-[#4A4D57]">
                              #{tracker.id}
                            </td>

                            {/* Tracked Link + Quick Copy */}
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <span
                                  className="font-mono-tabular text-[#111111] max-w-[210px] truncate"
                                  title={trackedLink}
                                >
                                  {displayHostPath}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopy(
                                      trackedLink,
                                      `link_${tracker.id}`,
                                      `Copied link for ${tracker.company}`
                                    )
                                  }
                                  title="Copy tracked link"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/8 bg-white text-[#4A4D57] hover:text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer"
                                >
                                  {copiedKey === `link_${tracker.id}` ? (
                                    <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>

                            {/* Opens / Clicks */}
                            <td className="py-3.5 px-5 whitespace-nowrap font-mono-tabular">
                              {tracker.status === 'opened' ? (
                                <span className="font-semibold text-[#111111]">
                                  {tracker.telemetry.openCount} opens ·{' '}
                                  {tracker.telemetry.resumeClicks} clicks
                                </span>
                              ) : (
                                <span className="text-[#717582]">0 opens · 0 clicks</span>
                              )}
                            </td>

                            {/* City & Device */}
                            <td className="py-3.5 px-5 whitespace-nowrap text-[#4A4D57]">
                              {tracker.status === 'opened'
                                ? `${tracker.telemetry.location} · ${tracker.telemetry.device}`
                                : 'Awaiting first open'}
                            </td>

                            {/* Status */}
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              {tracker.status === 'opened' ? (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[11px] font-semibold text-[#166534]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
                                  Opened
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#92400E]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                                  Waiting
                                </span>
                              )}
                            </td>

                            {/* Action */}
                            <td className="py-3.5 px-5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {!tracker.hasRealEvents && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextStatus =
                                        tracker.status === 'waiting' ? 'opened' : 'waiting';
                                      handleStatusChange(tracker.id, nextStatus);
                                      if (nextStatus === 'opened') {
                                        setExpandedId(tracker.id);
                                      }
                                    }}
                                    title="Preview Demo Open"
                                    className="rounded-lg border border-black/10 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer"
                                  >
                                    {tracker.status === 'opened' ? 'Reset' : 'Preview Open'}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedId(isExpanded ? null : tracker.id)
                                  }
                                  aria-expanded={isExpanded}
                                  title="View pixel & AI follow-up nudge"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/8 bg-white text-[#4A4D57] hover:text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer"
                                >
                                  <ChevronDown
                                    className={`h-3.5 w-3.5 transition-transform ${
                                      isExpanded ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>

                                {!(isSampleOnly && tracker.id === 'trk_8r42p') && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTracker(tracker.id)}
                                    aria-label={`Delete ${tracker.company} tracker`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#717582] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {/* Expanded Detail Drawer */}
                          {isExpanded && (
                            <tr className="bg-[#FAFAFC]">
                              <td colSpan={7} className="p-4 sm:p-5 border-t border-black/6">
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                                  <div className="lg:col-span-5 space-y-2.5">
                                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white border border-black/8 px-3 py-2">
                                      <div className="min-w-0">
                                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#717582]">
                                          <Link2 className="h-3 w-3" />
                                          <span>Tracked Link</span>
                                        </div>
                                        <div className="text-xs font-mono-tabular text-[#111111] truncate">
                                          {trackedLink}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopy(
                                            trackedLink,
                                            `drawer_link_${tracker.id}`,
                                            'Tracked link copied!'
                                          )
                                        }
                                        className="rounded-full bg-[#111111] px-3 py-1 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                                      >
                                        {copiedKey === `drawer_link_${tracker.id}`
                                          ? 'Copied!'
                                          : 'Copy'}
                                      </button>
                                    </div>

                                    <div className="rounded-xl bg-white border border-black/8 px-3 py-2 space-y-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#717582]">
                                            <Code2 className="h-3 w-3" />
                                            <span>1x1 Email Pixel</span>
                                          </div>
                                          <div className="text-xs font-mono-tabular text-[#4A4D57] truncate">
                                            {trackingPixel}
                                          </div>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleCopyEmailPixel(
                                              trackingPixelUrl,
                                              `drawer_pixel_${tracker.id}`
                                            )
                                          }
                                          className="rounded-full border border-black/12 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#F4F5F8] shrink-0 cursor-pointer"
                                        >
                                          {copiedKey === `drawer_pixel_${tracker.id}`
                                            ? 'Copied!'
                                            : 'Copy Email Pixel'}
                                        </button>
                                      </div>
                                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-black/6">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <a
                                            href="https://mail.google.com/mail/?view=cm&fs=1"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={() =>
                                              void handleCopyEmailPixel(
                                                trackingPixelUrl,
                                                `drawer_pixel_${tracker.id}`,
                                                'Email pixel copied — press Ctrl+V / Cmd+V in Gmail compose!'
                                              )
                                            }
                                            className="inline-flex items-center gap-1.5 rounded-full bg-[#C6F45E] px-2.5 py-1 text-[11px] font-semibold text-[#111111] hover:brightness-95 transition-all"
                                          >
                                            <Mail className="h-3 w-3" />
                                            <span>Copy Pixel &amp; Open Gmail</span>
                                            <ExternalLink className="h-2.5 w-2.5" />
                                          </a>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleCopy(
                                                trackingPixelUrl,
                                                `drawer_pixel_url_${tracker.id}`,
                                                'Raw pixel URL copied!'
                                              )
                                            }
                                            className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-[#FAFAFC] px-2.5 py-1 text-[11px] font-semibold text-[#4A4D57] hover:text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer"
                                          >
                                            {copiedKey === `drawer_pixel_url_${tracker.id}`
                                              ? 'Copied URL!'
                                              : 'Copy Raw Pixel URL'}
                                          </button>
                                        </div>
                                        <span className="text-[10px] text-[#717582]">
                                          Insert Photo → Web Address
                                        </span>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between text-[11px] text-[#4A4D57] px-1">
                                      <span>Alert email: {tracker.userEmail}</span>
                                      {safeResumeHref && (
                                        <a
                                          href={safeResumeHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 font-semibold text-[#111111] hover:underline"
                                        >
                                          <span>Destination URL</span>
                                          <ExternalLink className="h-3 w-3" />
                                        </a>
                                      )}
                                    </div>
                                  </div>

                                  <AiNudgeCard
                                    tracker={tracker}
                                    onToast={showToast}
                                    onNudgesCached={handleNudgesCached}
                                  />
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-black/8 bg-white flex flex-wrap items-center justify-between gap-3 text-xs text-[#4A4D57]">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 font-medium text-[#111111] disabled:text-[#8D92A0] hover:underline cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => {
                  const active = page === safePage;
                  return (
                    <button
                      key={page}
                      type="button"
                      onClick={() => setCurrentPage(page)}
                      className={`h-7 min-w-7 px-2 rounded-lg font-mono-tabular text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111111] text-white'
                          : 'text-[#4A4D57] hover:bg-[#F4F5F8] hover:text-[#111111]'
                      }`}
                    >
                      {String(page).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 font-medium text-[#111111] disabled:text-[#8D92A0] hover:underline cursor-pointer disabled:cursor-not-allowed"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </main>
      </div>

      {/* ADD NEW TRACKER MODAL (Honors strict 5/day limit) */}
      <AnimatePresence>
        {isCreateModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setIsCreateModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-3xl bg-white border border-black/10 p-6 sm:p-7 shadow-[0_24px_60px_-16px_rgba(17,17,17,0.3)]"
            >
              <div className="flex items-start justify-between gap-3 mb-5">
                <div>
                  <h2 className="text-lg sm:text-xl font-semibold text-[#111111]">
                    Add New Tracked Link
                  </h2>
                  <p className="mt-0.5 text-xs text-[#4A4D57]">
                    Strictly private to your workspace · {rateLimit.remaining}/{rateLimit.limit}{' '}
                    remaining today
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  aria-label="Close create tracker modal"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#717582] hover:bg-[#F4F5F8] hover:text-[#111111] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {formErrors.rateLimit || rateLimit.isLimited ? (
                <div
                  role="alert"
                  className="mb-4 rounded-2xl border border-[#DC2626]/25 bg-[#FEF2F2] p-4 flex items-start gap-2.5 text-xs text-[#991B1B]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {formErrors.rateLimit ||
                      `Daily limit reached (${rateLimit.limit}/${rateLimit.limit} links today). You can create more links tomorrow after midnight IST.`}
                  </span>
                </div>
              ) : null}

              <form onSubmit={handleCreateSubmit} noValidate className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="dash-company-input"
                      className="block text-xs font-semibold text-[#111111]"
                    >
                      Target Company Name
                    </label>
                    {autoDetectedCompany && company === autoDetectedCompany && (
                      <span className="text-[11px] font-medium text-[#15803D]">
                        Auto-filled from URL
                      </span>
                    )}
                  </div>
                  <input
                    ref={companyInputRef}
                    id="dash-company-input"
                    type="text"
                    maxLength={80}
                    disabled={rateLimit.isLimited}
                    value={company}
                    onChange={(e) => {
                      setCompany(e.target.value);
                      if (autoDetectedCompany && e.target.value !== autoDetectedCompany) {
                        setAutoDetectedCompany('');
                      }
                      if (formErrors.company)
                        setFormErrors((p) => ({ ...p, company: undefined }));
                    }}
                    placeholder="Razorpay, Zerodha, Google"
                    className="w-full rounded-2xl border border-black/10 bg-[#FAFAFC] px-4 py-2.5 text-sm text-[#111111] placeholder:text-[#8D92A0] focus:bg-white focus:border-[#111111] focus:outline-none disabled:opacity-60"
                  />
                  {formErrors.company && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {formErrors.company}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="dash-resume-input"
                    className="block text-xs font-semibold text-[#111111] mb-1.5"
                  >
                    Your Resume / Portfolio URL
                  </label>
                  <input
                    id="dash-resume-input"
                    type="text"
                    inputMode="url"
                    maxLength={500}
                    disabled={rateLimit.isLimited}
                    value={resumeUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      setResumeUrl(val);
                      if (formErrors.resumeUrl)
                        setFormErrors((p) => ({ ...p, resumeUrl: undefined }));
                      if (!company.trim()) {
                        const suggested = suggestCompanyFromUrl(val);
                        if (suggested) {
                          setCompany(suggested);
                          setAutoDetectedCompany(suggested);
                        }
                      }
                    }}
                    onBlur={() => {
                      const normalized = normalizeHttpUrlInput(resumeUrl);
                      if (normalized && normalized !== resumeUrl) {
                        setResumeUrl(normalized);
                      }
                    }}
                    placeholder="drive.google.com/file/d/... (https:// added automatically)"
                    className="w-full rounded-2xl border border-black/10 bg-[#FAFAFC] px-4 py-2.5 text-sm text-[#111111] placeholder:text-[#8D92A0] focus:bg-white focus:border-[#111111] focus:outline-none disabled:opacity-60"
                  />
                  {formErrors.resumeUrl && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {formErrors.resumeUrl}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="dash-email-input"
                      className="block text-xs font-semibold text-[#111111]"
                    >
                      Your Email (for Free Instant Alerts)
                    </label>
                    {rememberedEmailLoaded && userEmail && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#4A4D57]">
                        <span>Remembered</span>
                        <button
                          type="button"
                          onClick={() => {
                            setUserEmail('');
                            setRememberedEmailLoaded(false);
                          }}
                          className="font-semibold text-[#111111] hover:underline cursor-pointer"
                        >
                          Change
                        </button>
                      </span>
                    )}
                  </div>
                  <input
                    id="dash-email-input"
                    type="email"
                    maxLength={120}
                    disabled={rateLimit.isLimited}
                    value={userEmail}
                    onChange={(e) => {
                      setUserEmail(e.target.value);
                      setRememberedEmailLoaded(false);
                      if (formErrors.userEmail)
                        setFormErrors((p) => ({ ...p, userEmail: undefined }));
                    }}
                    placeholder="arjun.dev@gmail.com"
                    className="w-full rounded-2xl border border-black/10 bg-[#FAFAFC] px-4 py-2.5 text-sm text-[#111111] placeholder:text-[#8D92A0] focus:bg-white focus:border-[#111111] focus:outline-none disabled:opacity-60"
                  />
                  {formErrors.userEmail && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {formErrors.userEmail}
                    </p>
                  )}
                </div>

                {/* Collapsible Zero-Key Instant Push (ntfy.sh) */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowPushField((v) => !v)}
                    aria-expanded={showPushField}
                    className="inline-flex items-center gap-2 text-xs font-medium text-[#4A4D57] hover:text-[#111111] transition-colors cursor-pointer"
                  >
                    <BellRing className="h-3.5 w-3.5 text-[#111111]" />
                    <span>Optional: Zero-key phone/desktop push (ntfy.sh)</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        showPushField ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showPushField && (
                    <div className="mt-2 rounded-2xl border border-black/8 bg-[#FAFAFC] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label
                          htmlFor="dash-ntfy-input"
                          className="text-xs font-semibold text-[#111111]"
                        >
                          Instant Phone / Desktop Push (ntfy.sh — Zero Keys)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextTopic = generatePrivateNtfyTopic();
                            setNtfyTopic(nextTopic);
                            setFormErrors((p) => ({ ...p, ntfyTopic: undefined }));
                            showToast('Private ntfy channel generated!');
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-white border border-black/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#111111] hover:bg-[#C6F45E] transition-colors cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Generate Channel</span>
                        </button>
                      </div>
                      <input
                        id="dash-ntfy-input"
                        type="text"
                        maxLength={64}
                        disabled={rateLimit.isLimited}
                        value={ntfyTopic}
                        onChange={(e) => {
                          setNtfyTopic(e.target.value);
                          if (formErrors.ntfyTopic)
                            setFormErrors((p) => ({ ...p, ntfyTopic: undefined }));
                        }}
                        placeholder="Click Generate Channel (e.g., seenping-9x4m2k...)"
                        className="w-full rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-mono-tabular text-[#111111] placeholder:text-[#8D92A0] focus:border-[#111111] focus:outline-none disabled:opacity-60"
                      />
                      {formErrors.ntfyTopic && (
                        <p className="mt-1 text-xs font-medium text-[#DC2626]">
                          {formErrors.ntfyTopic}
                        </p>
                      )}
                      {ntfyTopic.trim() && isValidNtfyTopicField(ntfyTopic) && (
                        <a
                          href={`https://ntfy.sh/${encodeURIComponent(ntfyTopic.trim())}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] hover:underline"
                        >
                          <span>Subscribe free at ntfy.sh/{ntfyTopic.trim()}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5">
                  <span className="inline-flex items-center rounded-full bg-[#F5FCE4] border border-[#C6F45E] px-3 py-1 text-[11px] font-semibold font-mono-tabular text-[#111111]">
                    {rateLimit.remaining} / {rateLimit.limit} free links left today
                  </span>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setIsCreateModalOpen(false)}
                      className="rounded-full border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-[#4A4D57] hover:text-[#111111] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={rateLimit.isLimited}
                      className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#23252C] transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <span>Create Tracker</span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#C6F45E]" />
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* TOAST NOTIFICATION */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-full bg-[#111111] px-4 py-2.5 text-xs font-medium text-white shadow-[0_14px_34px_-10px_rgba(17,17,17,0.45)]"
          >
            <Check className="h-3.5 w-3.5 text-[#C6F45E]" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
