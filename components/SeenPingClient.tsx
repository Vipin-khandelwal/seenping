'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  LayoutGrid,
  Link2,
  Mail,
  Plus,
  Radar,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { FaGithub, FaInstagram, FaLinkedinIn, FaXTwitter } from 'react-icons/fa6';
import {
  DriveAppIcon,
  GmailAppIcon,
  LinkedInAppIcon,
  NotionAppIcon,
  SeenPingMark,
} from './BrandIcons';
import { FeedbackSection } from './FeedbackSection';
import {
  buildOptimisticTrackerRecord,
  createTracker,
  generatePrivateNtfyTopic,
  generateShortTrackerId,
  getDailyRateLimitStatus,
  getOrCreateOwnerToken,
  getSavedTrackerIds,
  getSavedUserEmail,
  getUserTrackers,
  isSafeHttpUrl,
  isValidNtfyTopicField,
  logSupabaseSetupHelperOnce,
  RateLimitError,
  saveUserEmailToLocalStorage,
} from '@/lib/supabase';
import { normalizeHttpUrlInput, suggestCompanyFromUrl } from '@/lib/telemetry';
import { buildEmailPixelHtml, copyTrackingPixelToClipboard } from '@/lib/clipboard';
import { DailyRateLimitStatus, TrackerRecord } from '@/types/tracker';

const SAVED_NTFY_TOPIC_KEY = 'seenping_saved_ntfy_topic';

export function SeenPingClient() {
  const [appOrigin, setAppOrigin] = useState('https://seenping.in');
  const [userTrackers, setUserTrackers] = useState<TrackerRecord[]>([]);
  const [rateLimit, setRateLimit] = useState<DailyRateLimitStatus>({
    used: 0,
    limit: 5,
    remaining: 5,
    isLimited: false,
    dateKey: '',
  });

  // Hero toggle pill micro-interaction
  const [eyeToggleActive, setEyeToggleActive] = useState(true);

  // Generator Form State (State 1 & State 2)
  const [company, setCompany] = useState('');
  const [resumeUrl, setResumeUrl] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [rememberedEmailLoaded, setRememberedEmailLoaded] = useState(false);
  const [autoDetectedCompany, setAutoDetectedCompany] = useState('');
  const [showPushField, setShowPushField] = useState(false);
  const [ntfyTopic, setNtfyTopic] = useState('');
  const [errors, setErrors] = useState<{
    company?: string;
    resumeUrl?: string;
    userEmail?: string;
    ntfyTopic?: string;
    rateLimit?: string;
  }>({});
  const [shakeForm, setShakeForm] = useState(false);
  const [generatedTracker, setGeneratedTracker] = useState<TrackerRecord | null>(null);
  const [gmailGuideOpen, setGmailGuideOpen] = useState(true);
  const [copiedOutput, setCopiedOutput] = useState<'link' | 'pixel' | 'pixel_url' | null>(null);

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const companyInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  };

  // Hydrate this user's daily quota, remembered email, and optional push channel
  useEffect(() => {
    let active = true;
    logSupabaseSetupHelperOnce();
    getOrCreateOwnerToken();

    async function hydrateQuota() {
      if (typeof window !== 'undefined') {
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
      }
      const savedIds = getSavedTrackerIds();
      const trackersResult = await getUserTrackers(savedIds);
      if (!active) return;

      setUserTrackers(trackersResult.trackers);
      setRateLimit(getDailyRateLimitStatus(trackersResult.trackers));
    }

    void hydrateQuota();
    return () => {
      active = false;
    };
  }, []);

  const scrollToGenerator = () => {
    setGeneratedTracker(null);
    const el = document.getElementById('generator-box');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => {
      companyInputRef.current?.focus();
    }, 320);
  };

  const handleGenerateTracker = (e: React.FormEvent) => {
    e.preventDefault();

    const currentLimit = getDailyRateLimitStatus(userTrackers);
    setRateLimit(currentLimit);
    if (currentLimit.isLimited) {
      setErrors({
        rateLimit: `Daily limit reached (${currentLimit.limit}/${currentLimit.limit} links today). You can create more links tomorrow after midnight IST.`,
      });
      setShakeForm(true);
      window.setTimeout(() => setShakeForm(false), 400);
      return;
    }

    const cleanCompany = company.trim();
    const normalizedUrl = normalizeHttpUrlInput(resumeUrl);
    if (normalizedUrl !== resumeUrl) {
      setResumeUrl(normalizedUrl);
    }
    const cleanEmail = userEmail.trim();
    const cleanNtfy = ntfyTopic.trim() || undefined;

    const nextErrors: typeof errors = {};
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
      setErrors(nextErrors);
      setShakeForm(true);
      window.setTimeout(() => setShakeForm(false), 400);
      return;
    }

    setErrors({});
    if (cleanNtfy && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SAVED_NTFY_TOPIC_KEY, cleanNtfy);
      } catch {
        // Ignore
      }
    }
    saveUserEmailToLocalStorage(cleanEmail);
    setRememberedEmailLoaded(true);

    // O(1) Optimistic UI update: transition immediately to copy box while syncing in background
    const optimisticId = generateShortTrackerId();
    const optimisticTracker = buildOptimisticTrackerRecord({
      id: optimisticId,
      companyName: cleanCompany,
      destinationUrl: normalizedUrl,
      userEmail: cleanEmail,
    });

    const previousTrackers = userTrackers;
    const optimisticList = [optimisticTracker, ...previousTrackers];
    setUserTrackers(optimisticList);
    setRateLimit({
      ...currentLimit,
      used: currentLimit.used + 1,
      remaining: Math.max(0, currentLimit.remaining - 1),
      isLimited: currentLimit.used + 1 >= currentLimit.limit,
    });
    setGeneratedTracker(optimisticTracker);
    showToast(`Tracker ${optimisticId} ready for ${cleanCompany}!`);

    void createTracker({
      clientId: optimisticId,
      companyName: cleanCompany,
      destinationUrl: normalizedUrl,
      userEmail: cleanEmail,
      ntfyTopic: cleanNtfy,
    })
      .then(({ tracker, source }) => {
        setUserTrackers((prev) =>
          prev.map((item) => (item.id === optimisticId ? tracker : item))
        );
        setGeneratedTracker((prev) =>
          prev && prev.id === optimisticId ? tracker : prev
        );
        setRateLimit((prev) => {
          const updated = getDailyRateLimitStatus([
            tracker,
            ...previousTrackers.filter((t) => t.id !== tracker.id),
          ]);
          return updated.used >= prev.used ? updated : prev;
        });
        if (source === 'supabase') {
          showToast(`Saved ${tracker.id} for ${tracker.company}`);
        }
      })
      .catch((err) => {
        setUserTrackers(previousTrackers);
        setRateLimit(getDailyRateLimitStatus(previousTrackers));
        setGeneratedTracker(null);
        setCompany(cleanCompany);
        setResumeUrl(normalizedUrl);
        setUserEmail(cleanEmail);

        if (err instanceof RateLimitError) {
          setErrors({ rateLimit: err.message });
        } else {
          setErrors({ company: 'Unable to create tracker right now. Please try again.' });
        }
        setShakeForm(true);
        window.setTimeout(() => setShakeForm(false), 400);
      });
  };

  const handleCopyOutput = async (text: string, type: 'link' | 'pixel_url') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback
    }
    setCopiedOutput(type);
    showToast(type === 'link' ? 'Tracked link copied!' : 'Raw pixel URL copied!');
    window.setTimeout(() => {
      setCopiedOutput((prev) => (prev === type ? null : prev));
    }, 1800);
  };

  const handleCopyEmailPixel = async (pixelUrl: string, customToast?: string) => {
    const ok = await copyTrackingPixelToClipboard(pixelUrl);
    setCopiedOutput('pixel');
    showToast(
      ok
        ? customToast || 'Email pixel copied! Paste inside Gmail (Ctrl+V / Cmd+V).'
        : 'Use Copy Raw Pixel URL below if your browser blocks rich paste.'
    );
    window.setTimeout(() => {
      setCopiedOutput((prev) => (prev === 'pixel' ? null : prev));
    }, 1800);
  };

  const handleResetGeneratorToForm = () => {
    setGeneratedTracker(null);
    setCompany('');
    setResumeUrl('');
    setAutoDetectedCompany('');
    const savedEmail = getSavedUserEmail();
    if (savedEmail) {
      setUserEmail(savedEmail);
      setRememberedEmailLoaded(true);
    }
    setShowPushField(false);
    setErrors({});
    window.setTimeout(() => companyInputRef.current?.focus(), 100);
  };

  const generatedLink = generatedTracker
    ? `${appOrigin}/r/${generatedTracker.id}`
    : '';
  const generatedPixelUrl = generatedTracker
    ? `${appOrigin}/p/${generatedTracker.id}.png`
    : '';
  const generatedPixel = generatedPixelUrl ? buildEmailPixelHtml(generatedPixelUrl) : '';

  return (
    <div className="min-h-screen bg-[#FAFAFC] overflow-x-hidden">
      {/* TOP NAVIGATION BAR */}
      <header className="mx-auto max-w-[1380px] px-5 sm:px-10 pt-5 sm:pt-7 pb-4 flex items-center justify-between gap-4 md:grid md:grid-cols-[1fr_auto_1fr] md:items-center">
        <a
          href="#"
          className="inline-flex items-center gap-2.5 justify-self-start text-lg sm:text-xl font-bold tracking-tight text-[#111111] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] rounded-lg"
        >
          <SeenPingMark className="w-12 h-12 sm:w-14 sm:h-14" />
          <span>SeenPing</span>
          <span className="hidden sm:inline-flex md:hidden lg:inline-flex items-center rounded-full bg-[#EFEFF4] border border-black/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#4A4D57]">
            Open Source
          </span>
        </a>

        {/* Centered Soft-Gray Floating Pill Nav */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex justify-self-center items-center gap-1 rounded-full bg-[#EFEFF4] border border-black/5 p-1.5"
        >
          <Link
            href="#how-it-works"
            className="px-4 py-1.5 rounded-full text-sm font-medium text-[#4A4D57] hover:text-[#111111] hover:bg-white/80 transition-colors whitespace-nowrap shrink-0"
          >
            How it works
          </Link>
          <Link
            href="/dashboard"
            className="px-4 py-1.5 rounded-full text-sm font-medium text-[#4A4D57] hover:text-[#111111] hover:bg-white/80 transition-colors whitespace-nowrap shrink-0"
          >
            Dashboard
          </Link>
          <Link
            href="#feedback-roadmap"
            className="px-4 py-1.5 rounded-full text-sm font-medium text-[#4A4D57] hover:text-[#111111] hover:bg-white/80 transition-colors whitespace-nowrap shrink-0"
          >
            Feedback
          </Link>
        </nav>

        <div className="flex items-center gap-2 sm:gap-2.5 justify-self-end shrink-0">
          <Link
            href="/dashboard"
            className="inline-flex md:hidden items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#F4F5F8] transition-colors whitespace-nowrap"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Dashboard</span>
          </Link>

          <a
            href="https://github.com/Hardik-369/seenping"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Contribute on GitHub"
            title="Contribute on GitHub"
            className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-black/10 bg-white text-[#111111] hover:bg-[#F4F5F8] hover:border-black/20 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
          >
            <FaGithub className="h-4 w-4 sm:h-[18px] sm:w-[18px]" aria-hidden="true" />
          </a>

          {/* Right Black Pill CTA */}
          <button
            type="button"
            onClick={scrollToGenerator}
            className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-4 sm:px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#23252C] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
          >
            <span>Track Free</span>
            <ArrowRight className="h-4 w-4 text-[#C6F45E]" />
          </button>
        </div>
      </header>

      {/* HERO SECTION */}
      <section className="relative mx-auto max-w-[1380px] px-5 sm:px-10 pt-6 sm:pt-12 pb-12 sm:pb-16">
        <div className="mx-auto max-w-4xl text-center">
          {/* Top Micro-Pill */}
          <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-white border border-black/10 px-4 py-1.5 text-xs font-medium text-[#111111] shadow-[0_6px_18px_-8px_rgba(17,17,17,0.1)]">
            <Globe className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
            <span>100% Free Forever • Open Source • Private Workspace</span>
          </div>

          {/* Editorial Headline with Playful Inline Pill & Tactile Toggle */}
          <h1 className="font-editorial text-[2.25rem] sm:text-[3.35rem] lg:text-[4rem] leading-[1.12] tracking-[-0.02em] font-medium text-[#111111] text-balance">
            Stop sending resumes into a{' '}
            <span className="inline-flex items-center gap-2 align-middle rounded-full bg-[#111111] text-white px-4 py-1 sm:px-5 sm:py-1.5 text-[0.72em] font-sans font-semibold tracking-tight shadow-sm mx-1">
              <span
                className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#C6F45E] bg-[#111111]"
                aria-hidden="true"
              />
              <span>black hole</span>
            </span>
            . Know the exact second a recruiter{' '}
            <button
              type="button"
              onClick={() => {
                setEyeToggleActive((v) => !v);
                showToast(
                  eyeToggleActive
                    ? 'Email open alerts paused'
                    : 'Email open alerts active'
                );
              }}
              aria-pressed={eyeToggleActive}
              title="Toggle live alert indicator"
              className={`inline-flex items-center gap-2 align-middle rounded-full border px-2.5 py-1 sm:px-3 sm:py-1.5 text-[0.7em] font-sans font-semibold tracking-tight transition-all mx-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] ${
                eyeToggleActive
                  ? 'bg-white border-black/15 text-[#111111] shadow-[0_6px_18px_-6px_rgba(17,17,17,0.18)]'
                  : 'bg-[#EFEFF4] border-black/10 text-[#4A4D57]'
              }`}
            >
              <span className="pl-1.5">opens</span>
              <span
                className={`inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full transition-colors ${
                  eyeToggleActive
                    ? 'bg-[#C6F45E] text-[#111111]'
                    : 'bg-white text-[#717582]'
                }`}
              >
                <Eye className="h-4 w-4 stroke-[2.25]" />
              </span>
            </button>{' '}
            <span className="italic font-normal">your email.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-[#4A4D57]">
            Generate an invisible email tracking pixel &amp; smart portfolio link in seconds.
            Completely free for everyone—only you can view your tracked applications, up to 5 links
            per day.
          </p>
        </div>

        {/* CENTERPIECE STAGE: Floating Glass Cards + App Badges + Hero Generator Box */}
        <div className="relative mx-auto mt-10 sm:mt-14 max-w-6xl">
          <svg
            className="pointer-events-none hidden lg:block absolute inset-0 w-full h-full"
            viewBox="0 0 1152 460"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M 190 95 C 260 95, 250 185, 310 195"
              stroke="#111111"
              strokeOpacity="0.16"
              strokeWidth="1.5"
              strokeDasharray="5 5"
            />
            <circle cx="190" cy="95" r="3.5" fill="#111111" fillOpacity="0.35" />
            <path
              d="M 965 110 C 890 110, 900 200, 842 205"
              stroke="#111111"
              strokeOpacity="0.16"
              strokeWidth="1.5"
              strokeDasharray="5 5"
            />
            <circle cx="965" cy="110" r="3.5" fill="#C6F45E" stroke="#111111" strokeWidth="1.5" />
            <path
              d="M 175 340 C 245 340, 260 285, 310 285"
              stroke="#111111"
              strokeOpacity="0.14"
              strokeWidth="1.5"
              strokeDasharray="5 5"
            />
            <path
              d="M 970 335 C 905 335, 890 290, 842 290"
              stroke="#111111"
              strokeOpacity="0.14"
              strokeWidth="1.5"
              strokeDasharray="5 5"
            />
          </svg>

          <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Left Floating Glassmorphic Preview & App Badges (Desktop) */}
            <div className="hidden lg:flex lg:col-span-3 flex-col items-end gap-5 pr-2">
              <div className="w-full max-w-[235px] rounded-2xl bg-white/75 backdrop-blur-md border border-black/8 p-4 shadow-[0_14px_34px_-14px_rgba(17,17,17,0.12)] -rotate-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#4A4D57]">
                  <span>Read Signal</span>
                  <span className="font-mono-tabular text-[#15803D] font-semibold">Instant</span>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-[#111111]">
                  City &amp; Browser Signal
                </p>
                <p className="mt-1 text-xs text-[#717582]">
                  Alerts you the moment your email is opened
                </p>
              </div>

              <div className="flex items-center gap-3 self-center mr-4">
                <div
                  className="h-12 w-12 rounded-2xl bg-white border border-black/8 shadow-[0_10px_24px_-8px_rgba(17,17,17,0.14)] flex items-center justify-center -rotate-6"
                  title="Works in Gmail"
                >
                  <GmailAppIcon className="w-7 h-7" />
                </div>
                <div
                  className="h-12 w-12 rounded-2xl bg-white border border-black/8 shadow-[0_10px_24px_-8px_rgba(17,17,17,0.14)] flex items-center justify-center rotate-3"
                  title="Works in LinkedIn DMs"
                >
                  <LinkedInAppIcon className="w-7 h-7" />
                </div>
              </div>
            </div>

            {/* CENTERPIECE HERO CARD (State 1 & State 2) */}
            <div id="generator-box" className="lg:col-span-6 w-full">
              <div className="rounded-3xl bg-white border border-black/8 p-6 sm:p-8 shadow-[0_24px_60px_-18px_rgba(17,17,17,0.11)]">
                <AnimatePresence mode="wait">
                  {!generatedTracker ? (
                    /* STATE 1: FREE TRACKER GENERATOR BOX */
                    <motion.form
                      key="generator-form"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      onSubmit={handleGenerateTracker}
                      noValidate
                      className={shakeForm ? 'animate-shake' : ''}
                    >
                      <div className="flex items-center justify-between gap-3 mb-6">
                        <div>
                          <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[#111111]">
                            Create your free read-receipt
                          </h2>
                          <p className="mt-0.5 text-xs sm:text-sm text-[#4A4D57]">
                            Takes 5 seconds · Private to your browser
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold font-mono-tabular whitespace-nowrap shrink-0 ${
                            rateLimit.isLimited
                              ? 'bg-[#FEF2F2] text-[#B91C1C]'
                              : 'bg-[#C6F45E] text-[#111111]'
                          }`}
                        >
                          {rateLimit.remaining}/{rateLimit.limit} left today
                        </span>
                      </div>

                      {errors.rateLimit && (
                        <div
                          role="alert"
                          className="mb-4 rounded-2xl border border-[#DC2626]/25 bg-[#FEF2F2] p-3.5 flex items-start gap-2.5 text-xs text-[#991B1B]"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{errors.rateLimit}</span>
                        </div>
                      )}

                      <div className="space-y-4">
                        {/* Field 1: Target Company */}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor="company-input"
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
                            id="company-input"
                            type="text"
                            maxLength={80}
                            disabled={rateLimit.isLimited}
                            value={company}
                            onChange={(e) => {
                              setCompany(e.target.value);
                              if (autoDetectedCompany && e.target.value !== autoDetectedCompany) {
                                setAutoDetectedCompany('');
                              }
                              if (errors.company) setErrors((p) => ({ ...p, company: undefined }));
                            }}
                            placeholder="Acme Corp, Stripe, Linear"
                            className={`w-full rounded-2xl border bg-[#FAFAFC] px-4 py-3 text-sm text-[#111111] placeholder:text-[#8D92A0] transition-colors focus:bg-white focus:outline-none focus:ring-2 disabled:opacity-60 ${
                              errors.company
                                ? 'border-[#DC2626] focus:ring-[#DC2626]/20'
                                : 'border-black/10 focus:border-[#111111] focus:ring-[#111111]/10'
                            }`}
                          />
                          {errors.company && (
                            <p className="mt-1.5 text-xs font-medium text-[#DC2626]">
                              {errors.company}
                            </p>
                          )}
                        </div>

                        {/* Field 2: Resume / Portfolio URL */}
                        <div>
                          <label
                            htmlFor="resume-input"
                            className="block text-xs font-semibold text-[#111111] mb-1.5"
                          >
                            Your Resume / Portfolio URL
                          </label>
                          <input
                            id="resume-input"
                            type="text"
                            inputMode="url"
                            maxLength={500}
                            disabled={rateLimit.isLimited}
                            value={resumeUrl}
                            onChange={(e) => {
                              const val = e.target.value;
                              setResumeUrl(val);
                              if (errors.resumeUrl)
                                setErrors((p) => ({ ...p, resumeUrl: undefined }));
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
                            className={`w-full rounded-2xl border bg-[#FAFAFC] px-4 py-3 text-sm text-[#111111] placeholder:text-[#8D92A0] transition-colors focus:bg-white focus:outline-none focus:ring-2 disabled:opacity-60 ${
                              errors.resumeUrl
                                ? 'border-[#DC2626] focus:ring-[#DC2626]/20'
                                : 'border-black/10 focus:border-[#111111] focus:ring-[#111111]/10'
                            }`}
                          />
                          {errors.resumeUrl && (
                            <p className="mt-1.5 text-xs font-medium text-[#DC2626]">
                              {errors.resumeUrl}
                            </p>
                          )}
                        </div>

                        {/* Field 3: User Email (Remembered across links 2-5) */}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor="email-input"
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
                            id="email-input"
                            type="email"
                            maxLength={120}
                            disabled={rateLimit.isLimited}
                            value={userEmail}
                            onChange={(e) => {
                              setUserEmail(e.target.value);
                              setRememberedEmailLoaded(false);
                              if (errors.userEmail)
                                setErrors((p) => ({ ...p, userEmail: undefined }));
                            }}
                            placeholder="you@gmail.com"
                            className={`w-full rounded-2xl border bg-[#FAFAFC] px-4 py-3 text-sm text-[#111111] placeholder:text-[#8D92A0] transition-colors focus:bg-white focus:outline-none focus:ring-2 disabled:opacity-60 ${
                              errors.userEmail
                                ? 'border-[#DC2626] focus:ring-[#DC2626]/20'
                                : 'border-black/10 focus:border-[#111111] focus:ring-[#111111]/10'
                            }`}
                          />
                          {errors.userEmail && (
                            <p className="mt-1.5 text-xs font-medium text-[#DC2626]">
                              {errors.userEmail}
                            </p>
                          )}
                        </div>

                        {/* Collapsible Zero-Key Instant Push (ntfy.sh) */}
                        <div className="pt-0.5">
                          <button
                            type="button"
                            onClick={() => setShowPushField((v) => !v)}
                            aria-expanded={showPushField}
                            className="inline-flex items-center gap-2 text-xs font-medium text-[#4A4D57] hover:text-[#111111] transition-colors cursor-pointer"
                          >
                            <BellRing className="h-3.5 w-3.5 text-[#111111]" />
                            <span>
                              Optional: Zero-key phone/desktop push (ntfy.sh)
                            </span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${
                                showPushField ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {showPushField && (
                            <div className="mt-2.5 rounded-2xl border border-black/8 bg-[#FAFAFC] p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                                <label
                                  htmlFor="ntfy-topic-input"
                                  className="text-xs font-semibold text-[#111111]"
                                >
                                  Instant Phone / Desktop Push (ntfy.sh — Zero Keys)
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextTopic = generatePrivateNtfyTopic();
                                    setNtfyTopic(nextTopic);
                                    setErrors((p) => ({ ...p, ntfyTopic: undefined }));
                                    showToast('Private ntfy channel generated!');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-white border border-black/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#111111] hover:bg-[#C6F45E] transition-colors cursor-pointer"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  <span>Generate Channel</span>
                                </button>
                              </div>
                              <input
                                id="ntfy-topic-input"
                                type="text"
                                maxLength={64}
                                disabled={rateLimit.isLimited}
                                value={ntfyTopic}
                                onChange={(e) => {
                                  setNtfyTopic(e.target.value);
                                  if (errors.ntfyTopic)
                                    setErrors((p) => ({ ...p, ntfyTopic: undefined }));
                                }}
                                placeholder="Click Generate Channel (e.g., seenping-9x4m2k...)"
                                className={`w-full rounded-xl border bg-white px-3.5 py-2 text-xs sm:text-sm font-mono-tabular text-[#111111] placeholder:text-[#8D92A0] focus:outline-none focus:ring-2 disabled:opacity-60 ${
                                  errors.ntfyTopic
                                    ? 'border-[#DC2626] focus:ring-[#DC2626]/20'
                                    : 'border-black/10 focus:border-[#111111] focus:ring-[#111111]/10'
                                }`}
                              />
                              {errors.ntfyTopic && (
                                <p className="mt-1 text-xs font-medium text-[#DC2626]">
                                  {errors.ntfyTopic}
                                </p>
                              )}
                              {ntfyTopic.trim() && isValidNtfyTopicField(ntfyTopic) && (
                                <a
                                  href={`https://ntfy.sh/${encodeURIComponent(ntfyTopic.trim())}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] hover:underline"
                                >
                                  <span>
                                    Subscribe at ntfy.sh/{ntfyTopic.trim()} (works free with zero signup)
                                  </span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5FCE4] border border-[#C6F45E] px-3 py-1 font-semibold font-mono-tabular text-[#111111]">
                          {rateLimit.remaining} / {rateLimit.limit} free links left today
                        </span>
                        <span className="text-[11px] text-[#717582]">
                          Instant setup · No signup
                        </span>
                      </div>

                      <button
                        type="submit"
                        disabled={rateLimit.isLimited}
                        className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#111111] px-6 py-3.5 text-sm font-semibold text-white hover:bg-[#23252C] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
                      >
                        {rateLimit.isLimited ? (
                          <span>Daily Limit Reached (5/5 Used Today)</span>
                        ) : (
                          <>
                            <span>Generate Free Tracker</span>
                            <ArrowRight className="h-4 w-4 text-[#C6F45E]" />
                          </>
                        )}
                      </button>
                    </motion.form>
                  ) : (
                    /* STATE 2: TRACKER OUTPUT & COPY BOX */
                    <motion.div
                      key="generator-output"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
                            <Check className="h-4 w-4 stroke-[2.5]" />
                            <span>Live tracker ready · {generatedTracker.id}</span>
                          </div>
                          <h2 className="mt-1 text-lg sm:text-xl font-semibold tracking-tight text-[#111111]">
                            {generatedTracker.company} Application Assets
                          </h2>
                        </div>

                        <button
                          type="button"
                          onClick={handleResetGeneratorToForm}
                          disabled={rateLimit.isLimited}
                          className="inline-flex items-center gap-1.5 rounded-full border border-black/12 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#F5F6FA] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>New Tracker ({rateLimit.remaining} left)</span>
                        </button>
                      </div>

                      {/* Output 1: Tracked Resume / LinkedIn Link */}
                      <div className="rounded-2xl border border-black/8 bg-[#FAFAFC] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111111]">
                            <Link2 className="h-3.5 w-3.5" />
                            Tracked Resume / LinkedIn Link
                          </span>
                          <span className="text-[11px] text-[#4A4D57]">
                            Best for LinkedIn DMs &amp; job portals
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center gap-2 rounded-full bg-white border border-black/8 pl-4 pr-1.5 py-1.5">
                          <code className="flex-1 truncate text-xs sm:text-sm font-mono-tabular text-[#111111]">
                            {generatedLink}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyOutput(generatedLink, 'link')}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-[#23252C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedOutput === 'link' ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#C6F45E]" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy Link</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Output 2: Invisible 1x1 Email Tracking Pixel */}
                      <div className="rounded-2xl border border-black/8 bg-[#FAFAFC] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111111]">
                            <Code2 className="h-3.5 w-3.5" />
                            Invisible 1x1 Email Tracking Pixel
                          </span>
                          <span className="text-[11px] text-[#4A4D57]">
                            Zero visible footprint
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center gap-2 rounded-full bg-white border border-black/8 pl-4 pr-1.5 py-1.5">
                          <code className="flex-1 truncate text-xs font-mono-tabular text-[#4A4D57]">
                            {generatedPixel}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyEmailPixel(generatedPixelUrl)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-[#23252C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedOutput === 'pixel' ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#C6F45E]" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy Email Pixel</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <a
                            href="https://mail.google.com/mail/?view=cm&fs=1"
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              void handleCopyEmailPixel(
                                generatedPixelUrl,
                                'Email pixel copied — press Ctrl+V / Cmd+V in Gmail compose!'
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#C6F45E] border border-black/10 px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:brightness-95 transition-all"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Copy Pixel &amp; Open Gmail</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <span className="text-[11px] text-[#717582]">
                            Copies rich image for Gmail compose
                          </span>
                        </div>
                      </div>

                      {/* How to paste into Gmail (2-Step Micro-Guide) */}
                      <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setGmailGuideOpen((o) => !o)}
                          className="w-full px-4 py-3 flex items-center justify-between text-left text-xs font-semibold text-[#111111] hover:bg-[#FAFAFC] transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Mail className="h-3.5 w-3.5 text-[#111111]" />
                            How to paste into Gmail
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 text-[#4A4D57] transition-transform ${
                              gmailGuideOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {gmailGuideOpen && (
                          <div className="px-4 pb-4 pt-2.5 border-t border-black/6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#4A4D57]">
                            <div className="rounded-xl bg-[#FAFAFC] border border-black/6 p-3">
                              <span className="font-semibold text-[#111111]">
                                Method 1 (1-Click Paste)
                              </span>
                              <p className="mt-1 leading-relaxed">
                                Click <span className="font-semibold text-[#111111]">Copy Email Pixel</span>,
                                click anywhere at the bottom of your Gmail message body, and press{' '}
                                <code className="font-mono-tabular text-[#111111]">Ctrl + V</code> (
                                <code className="font-mono-tabular text-[#111111]">Cmd + V</code> on Mac).
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#FAFAFC] border border-black/6 p-3 flex flex-col justify-between gap-2">
                              <div>
                                <span className="font-semibold text-[#111111]">
                                  Method 2 (Gmail Toolbar)
                                </span>
                                <p className="mt-1 leading-relaxed">
                                  Click <span className="font-semibold text-[#111111]">Insert Photo → Web Address (URL)</span>{' '}
                                  in Gmail and paste the raw Pixel URL.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleCopyOutput(generatedPixelUrl, 'pixel_url')}
                                className="self-start inline-flex items-center gap-1.5 rounded-full border border-black/12 bg-white px-3 py-1 text-[11px] font-semibold text-[#111111] hover:bg-[#F4F5F8] transition-colors cursor-pointer"
                              >
                                {copiedOutput === 'pixel_url' ? (
                                  <>
                                    <Check className="h-3 w-3 text-[#16A34A]" />
                                    <span>Copied URL!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy Raw Pixel URL</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-end pt-1 text-xs">
                        <Link
                          href={`/dashboard?tracker=${encodeURIComponent(generatedTracker.id)}`}
                          className="inline-flex items-center gap-1 rounded-full bg-[#EFEFF4] px-3.5 py-1.5 font-semibold text-[#111111] hover:bg-[#C6F45E] transition-colors"
                        >
                          <span>Open Dashboard</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Right Floating Glassmorphic Preview & App Badges (Desktop) */}
            <div className="hidden lg:flex lg:col-span-3 flex-col items-start gap-5 pl-2">
              <div className="w-full max-w-[235px] rounded-2xl bg-white/75 backdrop-blur-md border border-black/8 p-4 shadow-[0_14px_34px_-14px_rgba(17,17,17,0.12)] rotate-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#4A4D57]">
                  <span>Follow-Up Window</span>
                  <span className="inline-flex h-2 w-2 rounded-full bg-[#C6F45E] border border-black/20" />
                </div>
                <p className="mt-1.5 text-sm font-semibold text-[#111111]">
                  AI Nudge Unlocked Free
                </p>
                <p className="mt-1 text-xs text-[#717582]">
                  Private to your workspace · 5 links/day
                </p>
              </div>

              <div className="flex items-center gap-3 self-center ml-4">
                <div
                  className="h-12 w-12 rounded-2xl bg-white border border-black/8 shadow-[0_10px_24px_-8px_rgba(17,17,17,0.14)] flex items-center justify-center -rotate-3"
                  title="Track Google Drive Resumes"
                >
                  <DriveAppIcon className="w-7 h-7" />
                </div>
                <div
                  className="h-12 w-12 rounded-2xl bg-white border border-black/8 shadow-[0_10px_24px_-8px_rgba(17,17,17,0.14)] flex items-center justify-center rotate-6"
                  title="Track Notion Portfolios"
                >
                  <NotionAppIcon className="w-7 h-7" />
                </div>
              </div>
            </div>
          </div>

          {/* Mobile App Support Strip */}
          <div className="mt-6 flex lg:hidden flex-wrap items-center justify-center gap-3">
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white border border-black/8 px-3 py-2 text-xs font-medium text-[#111111]">
              <GmailAppIcon className="w-4 h-4" />
              <span>Gmail</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white border border-black/8 px-3 py-2 text-xs font-medium text-[#111111]">
              <LinkedInAppIcon className="w-4 h-4" />
              <span>LinkedIn</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white border border-black/8 px-3 py-2 text-xs font-medium text-[#111111]">
              <DriveAppIcon className="w-4 h-4" />
              <span>Drive</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white border border-black/8 px-3 py-2 text-xs font-medium text-[#111111]">
              <NotionAppIcon className="w-4 h-4" />
              <span>Notion</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: PRIVATE FEEDBACK SUBMISSION (STORED IN DB, NEVER SHOWN PUBLICLY) */}
      <FeedbackSection onToast={showToast} />

      {/* BENTO METRIC & OPEN-SOURCE TRUST GRID */}
      <section className="px-5 sm:px-10 py-14 sm:py-20 border-t border-black/6 bg-[#FAFAFC]">
        <div className="mx-auto max-w-5xl">
          <div className="max-w-xl">
            <h2 className="font-editorial text-2xl sm:text-4xl font-medium tracking-tight text-[#111111] text-balance">
              Built in the open for job seekers, <span className="italic">not paywalls.</span>
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            <div className="md:col-span-5 rounded-3xl bg-white border border-black/8 p-7 sm:p-8 flex flex-col justify-between shadow-[0_12px_32px_-16px_rgba(17,17,17,0.06)]">
              <div>
                <span className="text-xs font-medium text-[#717582]">
                  Zero cost, zero catch
                </span>
                <div className="mt-3 text-5xl sm:text-6xl font-bold tracking-tight font-mono-tabular text-[#111111]">
                  ₹0 / $0
                </div>
              </div>
              <p className="mt-6 text-sm sm:text-base text-[#4A4D57] leading-relaxed">
                100% free forever. No paywalls, no trials, no hidden unlocks.
              </p>
            </div>

            <div className="md:col-span-7 flex flex-col gap-5">
              <div className="flex-1 rounded-3xl bg-[#C6F45E] border border-black/8 p-7 sm:p-8 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="text-xs font-semibold text-[#111111]/75">
                      Community Driven
                    </span>
                    <div className="mt-2 text-4xl sm:text-5xl font-bold tracking-tight text-[#111111]">
                      Open Source
                    </div>
                  </div>
                  <div className="h-10 w-10 rounded-full bg-[#111111] text-[#C6F45E] flex items-center justify-center shrink-0">
                    <Code2 className="h-5 w-5" />
                  </div>
                </div>
                <p className="mt-5 text-sm sm:text-base font-medium text-[#111111] leading-relaxed">
                  Transparent code built by and for job seekers. Inspect or self-host anytime.
                </p>
              </div>

              <div className="rounded-3xl bg-[#111111] p-6 sm:px-8 sm:py-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-white/65">
                    Instant open alerts, device signals &amp; AI follow-up nudges
                  </div>
                  <div className="text-sm text-white/90">
                    Up to 5 tracked links per day · Private per-user isolation
                  </div>
                </div>
                <div className="inline-flex items-center gap-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#C6F45E] whitespace-nowrap shrink-0">
                  <Zap className="h-6 w-6 shrink-0" />
                  <span>Real-Time</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3-STEP HORIZONTAL NUMBERED PROCESS BAR */}
      <section id="how-it-works" className="border-t border-black/8 bg-white">
        <div className="mx-auto max-w-6xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/8">
          <div className="p-7 sm:p-9 flex items-start gap-4">
            <div className="h-11 w-11 rounded-2xl bg-[#FAFAFC] border border-black/8 flex items-center justify-center text-[#111111] shrink-0">
              <Radar className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-mono-tabular font-semibold text-[#717582]">01</div>
              <h3 className="mt-1 text-base font-semibold text-[#111111]">
                Generate Free Pixel
              </h3>
              <p className="mt-1.5 text-sm text-[#4A4D57] leading-relaxed">
                Enter the target company and resume URL to mint a unique link and 1x1 email pixel.
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-[#8D92A0] mt-6 shrink-0" />
          </div>

          <div className="p-7 sm:p-9 flex items-start gap-4">
            <div className="h-11 w-11 rounded-2xl bg-[#FAFAFC] border border-black/8 flex items-center justify-center text-[#111111] shrink-0">
              <Mail className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-mono-tabular font-semibold text-[#717582]">02</div>
              <h3 className="mt-1 text-base font-semibold text-[#111111]">
                Paste in Gmail or LinkedIn
              </h3>
              <p className="mt-1.5 text-sm text-[#4A4D57] leading-relaxed">
                Drop the tracked link into cold LinkedIn DMs or embed the invisible pixel in Gmail.
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-[#8D92A0] mt-6 shrink-0" />
          </div>

          <div className="p-7 sm:p-9 flex items-start gap-4">
            <div className="h-11 w-11 rounded-2xl bg-[#FAFAFC] border border-black/8 flex items-center justify-center text-[#111111] shrink-0">
              <BellRing className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-mono-tabular font-semibold text-[#717582]">03</div>
              <h3 className="mt-1 text-base font-semibold text-[#111111]">
                Get Instant Open Alerts
              </h3>
              <p className="mt-1.5 text-sm text-[#4A4D57] leading-relaxed">
                Monitor all your links in one private table with open timestamps and AI nudges.
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-[#8D92A0] mt-6 shrink-0" />
          </div>
        </div>
      </section>

      {/* QUIET FOOTER */}
      <footer className="border-t border-black/8 bg-[#FAFAFC]">
        <div className="mx-auto max-w-[1380px] px-5 sm:px-10 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#717582]">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
            <SeenPingMark className="w-9 h-9" />
            <span className="font-semibold text-[#111111]">SeenPing</span>
            <span aria-hidden="true">·</span>
            <span>100% Free &amp; Open-Source Recruiter Read-Receipts</span>
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3">
            <span className="text-xs text-[#4A4D57]">
              Built by <span className="font-semibold text-[#111111]">Hardik Kawale</span>
            </span>

            <div className="flex items-center gap-1.5" aria-label="Hardik Kawale social links">
              <a
                href="https://www.linkedin.com/in/hardikkawale/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Hardik Kawale on LinkedIn"
                title="LinkedIn"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 bg-white text-[#4A4D57] hover:text-[#0A66C2] hover:border-[#0A66C2]/35 hover:bg-[#0A66C2]/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FaLinkedinIn className="h-3.5 w-3.5" aria-hidden="true" />
              </a>

              <a
                href="https://x.com/hardik_kawale"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Hardik Kawale on X"
                title="X (@hardik_kawale)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 bg-white text-[#4A4D57] hover:text-[#111111] hover:border-black/25 hover:bg-black/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FaXTwitter className="h-3.5 w-3.5" aria-hidden="true" />
              </a>

              <a
                href="https://www.instagram.com/technohardik/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Hardik Kawale on Instagram"
                title="Instagram (@technohardik)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/10 bg-white text-[#4A4D57] hover:text-[#E1306C] hover:border-[#E1306C]/35 hover:bg-[#E1306C]/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              >
                <FaInstagram className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </footer>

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
