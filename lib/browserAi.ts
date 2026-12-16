import { TrackerRecord } from '@/types/tracker';

export type BrowserAiAvailability = 'available' | 'downloadable' | 'unsupported';
export type NudgeEngineType = 'chrome-nano' | 'smart-template';

export interface GeneratedNudgesResult {
  emailNudge: string;
  linkedinNudge: string;
  engine: NudgeEngineType;
  badgeText: string;
  availability: BrowserAiAvailability;
}

export interface BrowserAiSupportStatus {
  status: BrowserAiAvailability;
  label: string;
}

interface ChromeLanguageModelSession {
  prompt(input: string): Promise<string>;
  destroy(): void;
}

interface ChromeLanguageModelCapabilities {
  available?: 'available' | 'readily' | 'downloadable' | 'after-download' | 'unavailable' | 'no';
}

interface ChromeLanguageModelFactory {
  availability?: () => Promise<
    'available' | 'readily' | 'downloadable' | 'after-download' | 'unavailable' | 'no'
  >;
  capabilities?: () => Promise<ChromeLanguageModelCapabilities>;
  create(options?: {
    systemPrompt?: string;
    temperature?: number;
    topK?: number;
  }): Promise<ChromeLanguageModelSession>;
}

interface BrowserGlobalWithAi {
  LanguageModel?: ChromeLanguageModelFactory;
  ai?: {
    languageModel?: ChromeLanguageModelFactory;
  };
}

function getLanguageModelFactory(): ChromeLanguageModelFactory | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as unknown as BrowserGlobalWithAi;
  if (g.LanguageModel && typeof g.LanguageModel.create === 'function') {
    return g.LanguageModel;
  }
  if (g.ai?.languageModel && typeof g.ai.languageModel.create === 'function') {
    return g.ai.languageModel;
  }
  return null;
}

/**
 * Checks whether Chrome's Built-in Browser AI (Gemini Nano via LanguageModel / window.ai.languageModel)
 * is ready locally on the user's device. Zero API keys required.
 */
export async function checkBrowserAiSupport(): Promise<BrowserAiSupportStatus> {
  const factory = getLanguageModelFactory();
  if (!factory) {
    return {
      status: 'unsupported',
      label: 'Smart Follow-Up Engine',
    };
  }

  try {
    let rawStatus: string | undefined;
    if (typeof factory.availability === 'function') {
      rawStatus = await factory.availability();
    } else if (typeof factory.capabilities === 'function') {
      const caps = await factory.capabilities();
      rawStatus = caps?.available;
    }

    if (rawStatus === 'available' || rawStatus === 'readily') {
      return {
        status: 'available',
        label: 'Generated locally via Chrome Built-in AI (Gemini Nano)',
      };
    }

    if (rawStatus === 'downloadable' || rawStatus === 'after-download') {
      return {
        status: 'downloadable',
        label: 'Chrome Built-in AI model downloading locally',
      };
    }
  } catch {
    // Fall through gracefully on unsupported browsers
  }

  return {
    status: 'unsupported',
    label: 'Smart Follow-Up Engine',
  };
}

function trimToMaxWords(text: string, maxWords: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length <= maxWords) return cleaned;
  return `${words.slice(0, maxWords).join(' ').replace(/[,:;—-]+$/, '')}.`;
}

function trimToMaxChars(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

function containsTrackingLeak(text: string): boolean {
  return /(tracking\s*pixel|read[\s-]*receipt|saw\s+you\s+(opened|clicked)|noticed\s+you\s+(opened|clicked)|tracker\s+showed|email\s+open)/i.test(
    text
  );
}

function getTelemetrySnapshot(tracker: TrackerRecord): {
  companyName: string;
  emailOpens: number;
  linkClicks: number;
  elapsedLabel: string;
} {
  const companyName = tracker.company.trim() || 'your team';
  const emailOpens = tracker.status === 'opened' ? Math.max(1, tracker.telemetry.openCount) : 0;
  const linkClicks = tracker.status === 'opened' ? tracker.telemetry.resumeClicks : 0;

  let elapsedLabel = 'recently';
  const latestIso = tracker.events?.[0]?.opened_at;
  if (latestIso) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(latestIso).getTime()) / 60000));
    elapsedLabel = mins < 60 ? `${mins}m ago` : `${Math.floor(mins / 60)}h ago`;
  } else if (tracker.status === 'opened') {
    elapsedLabel = 'just now';
  }

  return { companyName, emailOpens, linkClicks, elapsedLabel };
}

/**
 * Context-aware fallback engine that returns polished, randomized variations
 * tailored to company_name, linkClicks, and emailOpens with zero network calls.
 */
export function generateSmartTemplateFallback(
  tracker: TrackerRecord,
  variationSeed?: number
): { emailNudge: string; linkedinNudge: string } {
  const { companyName, emailOpens, linkClicks } = getTelemetrySnapshot(tracker);
  const idSeed = tracker.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const seed = typeof variationSeed === 'number' ? variationSeed : idSeed;

  // Signal 1: Recruiter actively clicked their resume / portfolio
  if (linkClicks > 0) {
    const variations = [
      {
        emailNudge: `Hi [Name], following up on my ${companyName} application—I recorded a quick 2-minute walkthrough of my latest shipped project if helpful while reviewing.`,
        linkedinNudge: `Hi [Name], shared my application for ${companyName} recently! Happy to send a 2-min walkthrough of a relevant project I built if useful for the team.`,
      },
      {
        emailNudge: `Hi [Name], quick note on my ${companyName} application—happy to share a brief architecture breakdown of my recent full-stack project if useful.`,
        linkedinNudge: `Hi [Name], applied to ${companyName} and wanted to connect—can share a quick 2-min demo of a project closely aligned with your stack.`,
      },
      {
        emailNudge: `Hi [Name], circling back on the ${companyName} role. I'd love to share a concise 2-minute Loom covering how I solved similar scaling challenges.`,
        linkedinNudge: `Hi [Name], checking in regarding my ${companyName} application—would love to send over a crisp 2-min project walkthrough anytime!`,
      },
    ];
    const picked = variations[Math.abs(seed) % variations.length];
    return {
      emailNudge: trimToMaxWords(picked.emailNudge, 35),
      linkedinNudge: trimToMaxChars(picked.linkedinNudge, 220),
    };
  }

  // Signal 2: High interest (re-opened multiple times)
  if (emailOpens >= 2) {
    const variations = [
      {
        emailNudge: `Hi [Name], circling back on my ${companyName} application. I'm available for a quick 15-minute intro chat this week—would Tuesday or Thursday work?`,
        linkedinNudge: `Hi [Name], following up on my ${companyName} application! Would love to hop on a quick 15-min chat this week if the team is still interviewing.`,
      },
      {
        emailNudge: `Hi [Name], wanted to bump my ${companyName} application briefly. Happy to jump on a short call this week whenever convenient for you.`,
        linkedinNudge: `Hi [Name], checking back on the ${companyName} role—I have flexible slots this week for a brief 15-minute intro call if helpful!`,
      },
      {
        emailNudge: `Hi [Name], quick follow-up regarding ${companyName}. I'd welcome a brief chat this week to discuss how my background fits the team's roadmap.`,
        linkedinNudge: `Hi [Name], very excited about the ${companyName} opening—happy to connect for a quick 15-min chat this week at your convenience.`,
      },
    ];
    const picked = variations[Math.abs(seed) % variations.length];
    return {
      emailNudge: trimToMaxWords(picked.emailNudge, 35),
      linkedinNudge: trimToMaxChars(picked.linkedinNudge, 220),
    };
  }

  // Signal 3: Gentle top-of-inbox bump highlighting 1 core skill
  const variations = [
    {
      emailNudge: `Hi [Name], gently bumping my ${companyName} application—especially excited to bring my TypeScript and product engineering experience to your team.`,
      linkedinNudge: `Hi [Name], applied for the role at ${companyName} recently and wanted to say hi! Excited to bring strong React/TypeScript execution to the team.`,
    },
    {
      emailNudge: `Hi [Name], quick note to keep my ${companyName} application top of mind—my background shipping fast, reliable web systems fits your stack closely.`,
      linkedinNudge: `Hi [Name], quick follow-up on my ${companyName} application—would love to bring my hands-on product & performance engineering experience to your team.`,
    },
    {
      emailNudge: `Hi [Name], touching base on my ${companyName} application. Would love to contribute my end-to-end frontend and API architecture skills when you're hiring.`,
      linkedinNudge: `Hi [Name], checking in on my ${companyName} application! My experience building clean, high-converting user flows aligns closely with your product.`,
    },
  ];
  const picked = variations[Math.abs(seed) % variations.length];
  return {
    emailNudge: trimToMaxWords(picked.emailNudge, 35),
    linkedinNudge: trimToMaxChars(picked.linkedinNudge, 220),
  };
}

function parseJsonNudges(raw: string): { emailNudge: string; linkedinNudge: string } | null {
  try {
    const cleaned = raw
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]) as {
      emailNudge?: unknown;
      linkedinNudge?: unknown;
    };

    if (typeof parsed.emailNudge !== 'string' || typeof parsed.linkedinNudge !== 'string') {
      return null;
    }

    const emailNudge = trimToMaxWords(parsed.emailNudge, 35);
    const linkedinNudge = trimToMaxChars(parsed.linkedinNudge, 220);

    if (
      emailNudge.length < 15 ||
      linkedinNudge.length < 15 ||
      containsTrackingLeak(emailNudge) ||
      containsTrackingLeak(linkedinNudge)
    ) {
      return null;
    }

    return { emailNudge, linkedinNudge };
  } catch {
    return null;
  }
}

/**
 * Generates tailored Email + LinkedIn follow-up nudges 100% locally in the browser.
 * Uses Chrome Built-in AI (Gemini Nano) when available, and silently falls back
 * to the context-aware local template engine on mobile, Safari, Firefox, or errors.
 */
export async function generateNudgesInBrowser(
  tracker: TrackerRecord,
  options?: { variationSeed?: number }
): Promise<GeneratedNudgesResult> {
  const support = await checkBrowserAiSupport();
  const factory = getLanguageModelFactory();

  if (support.status === 'available' && factory) {
    let session: ChromeLanguageModelSession | null = null;
    try {
      const { companyName, emailOpens, linkClicks, elapsedLabel } = getTelemetrySnapshot(tracker);

      const signalGuidance =
        linkClicks > 0
          ? `The recruiter clicked the resume/portfolio link (${linkClicks} clicks). Suggest a confident, value-add bump referencing a relevant project or offering a quick 2-minute walkthrough.`
          : emailOpens >= 2
            ? `High interest (${emailOpens} opens). Suggest a warm, brief bump offering availability for a quick 15-minute chat this week.`
            : `Single/early activity (${emailOpens} open, ${elapsedLabel}). Write a gentle top-of-inbox bump highlighting 1 core engineering/product skill relevant to ${companyName}.`;

      session = await factory.create({
        systemPrompt: [
          'You write concise, natural job application follow-up messages.',
          'Rule 1: NEVER mention tracking pixels, read receipts, or knowing they opened or clicked.',
          'Rule 2: Keep emailNudge <= 35 words. Keep linkedinNudge <= 220 characters.',
          'Rule 3: Output ONLY valid JSON in the exact format {"emailNudge":"...","linkedinNudge":"..."}.',
        ].join(' '),
        temperature: 0.7,
        topK: 3,
      });

      const promptText = [
        `Target company: ${companyName}`,
        `Signal context: ${signalGuidance}`,
        `Variation index: ${options?.variationSeed ?? 0}`,
        'Return strict JSON only: {"emailNudge":"...","linkedinNudge":"..."}',
      ].join('\n');

      const rawOutput = await session.prompt(promptText);
      const parsed = parseJsonNudges(rawOutput);
      if (parsed) {
        return {
          ...parsed,
          engine: 'chrome-nano',
          badgeText: '✦ Local Browser AI',
          availability: 'available',
        };
      }
    } catch {
      // Silent fallback to context-aware template engine
    } finally {
      try {
        session?.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  const fallback = generateSmartTemplateFallback(tracker, options?.variationSeed);
  return {
    ...fallback,
    engine: 'smart-template',
    badgeText: '✦ Smart Follow-Up',
    availability: support.status,
  };
}

/**
 * Returns a smart timing cue based on when the recruiter last opened or clicked.
 */
export function getFollowUpTimingCue(tracker: TrackerRecord): {
  isPrimeWindow: boolean;
  label: string;
} {
  const latestIso = tracker.events?.[0]?.opened_at;
  if (latestIso) {
    const diffMs = Date.now() - new Date(latestIso).getTime();
    if (!Number.isNaN(diffMs) && diffMs < 15 * 60 * 1000) {
      return {
        isPrimeWindow: true,
        label: '🔥 Prime window: Opened < 15 mins ago — send now while top of mind',
      };
    }
    return {
      isPrimeWindow: false,
      label: '💡 Opened earlier — ideal time for a gentle bump',
    };
  }

  // Demo preview state
  if (tracker.status === 'opened' && !tracker.hasRealEvents) {
    return {
      isPrimeWindow: true,
      label: '🔥 Prime window: Opened < 15 mins ago — send now while top of mind',
    };
  }

  return {
    isPrimeWindow: false,
    label: '💡 Opened earlier — ideal time for a gentle bump',
  };
}
