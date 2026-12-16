'use client';

import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, MessageSquarePlus } from 'lucide-react';
import { submitFeedback } from '@/lib/supabase';
import { FeedbackCategory } from '@/types/tracker';

const CATEGORIES: FeedbackCategory[] = [
  'Feature Request',
  'Bug Report',
  'UI Improvement',
  'Integration (WhatsApp/Telegram)',
];

interface FeedbackSectionProps {
  onToast: (message: string) => void;
}

export function FeedbackSection({ onToast }: FeedbackSectionProps) {
  const [category, setCategory] = useState<FeedbackCategory>('Feature Request');
  const [message, setMessage] = useState('');
  const [author, setAuthor] = useState('');
  const [messageError, setMessageError] = useState<string | null>(null);
  const [submittedConfirmation, setSubmittedConfirmation] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 6) {
      setMessageError('Please write a brief note (at least 6 characters).');
      return;
    }

    const cleanAuthor = author.trim() || 'Anonymous';
    setMessageError(null);
    setMessage('');
    setSubmittedConfirmation(true);
    onToast('Feedback received — saving privately!');

    void submitFeedback({
      category,
      message: trimmed,
      author: cleanAuthor,
    }).catch(() => {
      setMessage(trimmed);
      setAuthor(cleanAuthor === 'Anonymous' ? '' : cleanAuthor);
      setSubmittedConfirmation(false);
      setMessageError('Could not submit feedback right now. Please try again.');
    });
  };

  return (
    <section
      id="feedback-roadmap"
      className="px-5 sm:px-10 py-14 sm:py-18 border-t border-black/6 bg-white"
    >
      <div className="mx-auto max-w-3xl">
        <div className="rounded-3xl bg-[#FAFAFC] border border-black/8 p-6 sm:p-10 shadow-[0_18px_50px_-20px_rgba(17,17,17,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#4A4D57]">
              <MessageSquarePlus className="h-4 w-4 text-[#111111]" />
              <span>Private Developer Inbox · Open-Source Product</span>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#717582]">
              <Lock className="h-3 w-3" />
              <span>Stored privately for maintainers</span>
            </span>
          </div>

          <h2 className="mt-2.5 font-editorial text-2xl sm:text-3xl font-medium tracking-tight text-[#111111]">
            Help Shape SeenPing <span className="italic">(Open Source)</span>
          </h2>
          <p className="mt-2 text-sm text-[#4A4D57] leading-relaxed">
            Tell us what feature, bug fix, or integration you want next. Submissions go directly
            into our private maintainer database and are never displayed publicly to other users.
          </p>

          {submittedConfirmation ? (
            <div className="mt-6 rounded-2xl bg-white border border-black/8 p-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#C6F45E] text-[#111111]">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-[#111111]">
                Thank you — feedback received
              </h3>
              <p className="text-xs sm:text-sm text-[#4A4D57] max-w-md mx-auto">
                Your note has been recorded securely in our database. Your privacy is preserved and
                your submission is visible only to the SeenPing maintainers.
              </p>
              <button
                type="button"
                onClick={() => setSubmittedConfirmation(false)}
                className="inline-flex items-center justify-center rounded-full border border-black/12 bg-white px-5 py-2 text-xs font-semibold text-[#111111] hover:bg-[#F5F6FA] transition-colors cursor-pointer"
              >
                Send another suggestion
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
              {/* 1. Category Pill Selector */}
              <div>
                <span className="block text-xs font-semibold text-[#111111] mb-2">
                  Category
                </span>
                <div
                  role="radiogroup"
                  aria-label="Feedback category"
                  className="flex flex-wrap gap-2"
                >
                  {CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setCategory(cat)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] ${
                          active
                            ? 'bg-[#111111] text-white shadow-sm'
                            : 'bg-white border border-black/10 text-[#4A4D57] hover:text-[#111111] hover:border-black/20'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Feedback Message */}
              <div>
                <label
                  htmlFor="feedback-message"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  Your Idea / Feedback Message
                </label>
                <textarea
                  id="feedback-message"
                  rows={3}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (messageError) setMessageError(null);
                  }}
                  placeholder="e.g., Add WhatsApp read alerts, Gmail Chrome extension, or custom link slugs..."
                  className={`w-full rounded-2xl border bg-white px-4 py-3 text-sm text-[#111111] placeholder:text-[#8D92A0] transition-colors focus:outline-none focus:ring-2 resize-y ${
                    messageError
                      ? 'border-[#DC2626] focus:ring-[#DC2626]/20'
                      : 'border-black/10 focus:border-[#111111] focus:ring-[#111111]/10'
                  }`}
                />
                {messageError && (
                  <p className="mt-1.5 text-xs font-medium text-[#DC2626]">{messageError}</p>
                )}
              </div>

              {/* 3. Name or GitHub Handle (Optional) */}
              <div>
                <label
                  htmlFor="feedback-author"
                  className="block text-xs font-semibold text-[#111111] mb-1.5"
                >
                  Your Name or GitHub Handle (Optional)
                </label>
                <input
                  id="feedback-author"
                  type="text"
                  maxLength={80}
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="@arjun-dev or Arjun Sharma"
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-2.5 text-sm text-[#111111] placeholder:text-[#8D92A0] transition-colors focus:border-[#111111] focus:outline-none focus:ring-2 focus:ring-[#111111]/10"
                />
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#111111] px-6 py-3 text-sm font-semibold text-white hover:bg-[#23252C] active:scale-[0.99] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
                >
                  <span>Submit Feedback</span>
                  <ArrowRight className="h-4 w-4 text-[#C6F45E]" />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
