'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Loader2,
  Mail,
  MessageSquare,
  RotateCw,
  Zap,
} from 'lucide-react';
import {
  BrowserAiSupportStatus,
  GeneratedNudgesResult,
  checkBrowserAiSupport,
  generateNudgesInBrowser,
  generateSmartTemplateFallback,
  getFollowUpTimingCue,
} from '@/lib/browserAi';
import { saveTrackerAiNudges } from '@/lib/supabase';
import { SAMPLE_RAZORPAY_TRACKER, TrackerRecord } from '@/types/tracker';

interface AiNudgeCardProps {
  tracker: TrackerRecord;
  onToast: (msg: string) => void;
  onNudgesCached?: (
    id: string,
    payload: { emailNudge: string; linkedinNudge: string; eventCount: number }
  ) => void;
}

export function AiNudgeCard({
  tracker,
  onToast,
  onNudgesCached,
}: AiNudgeCardProps) {
  const [activeChannel, setActiveChannel] = useState<'email' | 'linkedin'>('email');
  const [variationSeed, setVariationSeed] = useState<number>(0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [copiedActive, setCopiedActive] = useState<boolean>(false);
  const [browserAiStatus, setBrowserAiStatus] = useState<BrowserAiSupportStatus | null>(null);
  const [generatedState, setGeneratedState] = useState<{
    trackerId: string;
    eventCount: number;
    seed: number;
    result: GeneratedNudgesResult;
  } | null>(null);

  const onNudgesCachedRef = useRef(onNudgesCached);
  useEffect(() => {
    onNudgesCachedRef.current = onNudgesCached;
  }, [onNudgesCached]);

  const currentEventCount = tracker.hasRealEvents ? Math.max(1, tracker.events.length) : 1;
  const hasFreshCache = Boolean(
    tracker.aiEmailNudge &&
      tracker.aiLinkedinNudge &&
      tracker.aiGeneratedForEventCount === currentEventCount
  );

  const trackerSnapshotRef = useRef(tracker);
  useEffect(() => {
    trackerSnapshotRef.current = tracker;
  }, [tracker]);

  useEffect(() => {
    let cancelled = false;

    async function runLocalGeneration() {
      const support = await checkBrowserAiSupport();
      if (cancelled) return;
      setBrowserAiStatus(support);

      if (tracker.status !== 'opened') {
        return;
      }

      if (hasFreshCache && variationSeed === 0) {
        return;
      }

      setIsGenerating(true);
      const currentTracker = trackerSnapshotRef.current;
      const result = await generateNudgesInBrowser(currentTracker, { variationSeed });
      if (cancelled) return;

      setGeneratedState({
        trackerId: currentTracker.id,
        eventCount: currentEventCount,
        seed: variationSeed,
        result,
      });
      setIsGenerating(false);

      if (currentTracker.id !== SAMPLE_RAZORPAY_TRACKER.id || currentTracker.hasRealEvents) {
        void saveTrackerAiNudges(currentTracker.id, {
          emailNudge: result.emailNudge,
          linkedinNudge: result.linkedinNudge,
          eventCount: currentEventCount,
        });
        onNudgesCachedRef.current?.(currentTracker.id, {
          emailNudge: result.emailNudge,
          linkedinNudge: result.linkedinNudge,
          eventCount: currentEventCount,
        });
      }
    }

    void runLocalGeneration();

    return () => {
      cancelled = true;
    };
  }, [tracker.id, tracker.status, tracker.company, currentEventCount, hasFreshCache, variationSeed]);

  const timingCue = useMemo(() => getFollowUpTimingCue(tracker), [tracker]);

  const activeGenerated =
    generatedState &&
    generatedState.trackerId === tracker.id &&
    generatedState.eventCount === currentEventCount &&
    generatedState.seed === variationSeed
      ? generatedState.result
      : null;

  const fallbackPreview = useMemo(
    () => generateSmartTemplateFallback(tracker, variationSeed),
    [tracker, variationSeed]
  );

  const emailMessage =
    activeGenerated?.emailNudge ??
    (hasFreshCache && variationSeed === 0
      ? tracker.aiEmailNudge!
      : fallbackPreview.emailNudge);

  const linkedinMessage =
    activeGenerated?.linkedinNudge ??
    (hasFreshCache && variationSeed === 0
      ? tracker.aiLinkedinNudge!
      : fallbackPreview.linkedinNudge);

  const isChromeNanoActive =
    activeGenerated?.engine === 'chrome-nano' ||
    (hasFreshCache && browserAiStatus?.status === 'available');

  const enginePillLabel = isChromeNanoActive ? '✦ Local Browser AI' : '✦ Smart Follow-Up';

  const activeMessage = activeChannel === 'email' ? emailMessage : linkedinMessage;
  const emailWordCount = emailMessage.trim().split(/\s+/).filter(Boolean).length;

  const handleCopyActiveMessage = async () => {
    try {
      await navigator.clipboard.writeText(activeMessage);
    } catch {
      // Clipboard fallback ignored if blocked
    }
    setCopiedActive(true);
    onToast(
      activeChannel === 'email'
        ? 'Email bump copied to clipboard!'
        : 'LinkedIn DM copied to clipboard!'
    );
    window.setTimeout(() => {
      setCopiedActive(false);
    }, 1800);
  };

  const handleRegenerate = () => {
    setCopiedActive(false);
    setVariationSeed((prev) => prev + 1);
  };

  if (tracker.status !== 'opened') {
    return (
      <div className="lg:col-span-7 rounded-2xl bg-white border border-black/8 p-4 flex flex-col justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F5F8] border border-black/8 px-2.5 py-1 text-[11px] font-semibold text-[#111111]">
              {browserAiStatus?.status === 'available'
                ? '✦ Local Browser AI Ready'
                : '✦ Smart Follow-Up Ready'}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[#717582]">
              <Clock className="h-3 w-3" />
              <span>Awaiting recruiter open</span>
            </span>
          </div>
          <p className="mt-2.5 text-xs sm:text-[13px] text-[#4A4D57] leading-relaxed">
            Tailored Email Bump &amp; LinkedIn DM follow-ups generate automatically in your browser
            with zero API keys as soon as {tracker.company} opens your email or clicks your link.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[#717582]">
            {browserAiStatus?.status === 'available'
              ? '⚡ Chrome Built-in AI (Gemini Nano) detected locally'
              : 'Runs 100% locally in your browser'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="lg:col-span-7 rounded-2xl bg-[#F5FCE4] border border-[#C6F45E] p-4 flex flex-col justify-between gap-3.5">
      {/* Header: Engine Indicator Pill + Timing Window Badge */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-tight ${
                isChromeNanoActive
                  ? 'bg-[#111111] text-[#C6F45E]'
                  : 'bg-white border border-black/12 text-[#111111]'
              }`}
            >
              {enginePillLabel}
            </span>

            {isChromeNanoActive ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#111111]/80">
                <Zap className="h-3 w-3 text-[#16A34A]" />
                <span>Generated locally via Chrome Built-in AI (Gemini Nano)</span>
              </span>
            ) : browserAiStatus?.status === 'downloadable' ? (
              <span className="text-[11px] text-[#4A4D57]">
                Chrome Built-in AI model downloading locally
              </span>
            ) : null}
          </div>

          <span className="font-mono-tabular text-[11px] text-[#4A4D57]">
            {tracker.telemetry.exactTimestamp} · {tracker.telemetry.location}
          </span>
        </div>

        {/* Smart Timing Badge */}
        <div
          className={`inline-flex items-center rounded-xl px-3 py-1.5 text-[11px] font-semibold border ${
            timingCue.isPrimeWindow
              ? 'bg-white/95 border-[#16A34A]/25 text-[#166534]'
              : 'bg-white/80 border-black/10 text-[#4A4D57]'
          }`}
        >
          {timingCue.label}
        </div>
      </div>

      {/* Dual-Channel Copy Tabs + Generated Message */}
      <div className="rounded-xl bg-white/90 border border-black/8 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Follow-up channel"
            className="inline-flex items-center rounded-full bg-[#F2F3F7] p-0.5 border border-black/6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeChannel === 'email'}
              onClick={() => {
                setActiveChannel('email');
                setCopiedActive(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                activeChannel === 'email'
                  ? 'bg-[#111111] text-white shadow-xs'
                  : 'text-[#4A4D57] hover:text-[#111111]'
              }`}
            >
              <Mail className="h-3 w-3" />
              <span>Email Bump</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeChannel === 'linkedin'}
              onClick={() => {
                setActiveChannel('linkedin');
                setCopiedActive(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                activeChannel === 'linkedin'
                  ? 'bg-[#111111] text-white shadow-xs'
                  : 'text-[#4A4D57] hover:text-[#111111]'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              <span>LinkedIn DM</span>
            </button>
          </div>

          <span className="font-mono-tabular text-[10px] font-medium text-[#717582]">
            {activeChannel === 'email'
              ? `${emailWordCount} words · max 35`
              : `${linkedinMessage.length} / 220 chars`}
          </span>
        </div>

        {isGenerating ? (
          <div className="flex items-center gap-2 py-2 text-xs text-[#4A4D57]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#111111]" />
            <span>Drafting tailored follow-up locally in your browser...</span>
          </div>
        ) : (
          <p className="text-xs sm:text-sm text-[#111111] leading-relaxed font-medium">
            &ldquo;{activeMessage}&rdquo;
          </p>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleRegenerate}
          disabled={isGenerating}
          className="inline-flex items-center gap-1.5 rounded-full border border-black/15 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#FAFAFC] transition-colors cursor-pointer disabled:opacity-60"
        >
          <RotateCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
          <span>Regenerate</span>
        </button>

        <button
          type="button"
          onClick={handleCopyActiveMessage}
          disabled={isGenerating}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#23252C] transition-colors cursor-pointer disabled:opacity-60"
        >
          {copiedActive ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#C6F45E]" />
              <span>Copied! ✓</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-[#C6F45E]" />
              <span>Copy Message</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
