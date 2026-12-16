import React from 'react';
import Image from 'next/image';
import mascotLogo from '../public/assets/aistudio/Lime_Signal_Envelope_Mascot__1__0abdcf5f.png';

export function SeenPingMark({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <Image
      src={mascotLogo}
      alt="SeenPing mascot logo"
      width={128}
      height={128}
      sizes="128px"
      referrerPolicy="no-referrer"
      className={`object-contain shrink-0 select-none ${className}`}
      priority
    />
  );
}

export function GmailAppIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 9.5C4 8.11929 5.11929 7 6.5 7H8.5L16 12.6L23.5 7H25.5C26.8807 7 28 8.11929 28 9.5V22.5C28 23.8807 26.8807 25 25.5 25H23V13.8L16 19L9 13.8V25H6.5C5.11929 25 4 23.8807 4 22.5V9.5Z"
        fill="#EA4335"
      />
      <path d="M4 9.5C4 8.11929 5.11929 7 6.5 7H8.5V15.5L4 12.1V9.5Z" fill="#4285F4" />
      <path d="M28 9.5C28 8.11929 26.8807 7 25.5 7H23.5V15.5L28 12.1V9.5Z" fill="#34A853" />
      <path d="M23.5 7L16 12.6L8.5 7H23.5Z" fill="#FBBC05" opacity="0.2" />
    </svg>
  );
}

export function LinkedInAppIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="3" width="26" height="26" rx="6" fill="#0A66C2" />
      <path
        d="M10.4 13.4V22.5M10.4 9.8V10.1"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M15.2 22.5V16.8C15.2 14.9 16.5 13.6 18.4 13.6C20.3 13.6 21.4 14.9 21.4 16.8V22.5"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NotionAppIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="24"
        height="24"
        rx="5"
        fill="#FFFFFF"
        stroke="#111111"
        strokeWidth="2"
      />
      <path
        d="M10.5 21.5V10.5H13.2L19.1 18.2V10.5H21.5V21.5H18.9L12.9 13.7V21.5H10.5Z"
        fill="#111111"
      />
    </svg>
  );
}

export function DriveAppIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path d="M12.3 6H19.7L27.5 19.5H20.1L12.3 6Z" fill="#FBBC05" />
      <path d="M4.5 19.5L8.2 26H23.8L27.5 19.5H4.5Z" fill="#4285F4" />
      <path d="M12.3 6L4.5 19.5L8.2 26L16 12.5L12.3 6Z" fill="#0F9D58" />
    </svg>
  );
}

export function UpiQrGraphic({ className = 'w-40 h-40' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Mock UPI QR code for ₹31 SeenPing unlock"
    >
      <rect width="120" height="120" rx="12" fill="#FFFFFF" />
      {/* Top-left finder */}
      <rect x="12" y="12" width="28" height="28" rx="4" stroke="#111111" strokeWidth="4" />
      <rect x="20" y="20" width="12" height="12" rx="2" fill="#111111" />
      {/* Top-right finder */}
      <rect x="80" y="12" width="28" height="28" rx="4" stroke="#111111" strokeWidth="4" />
      <rect x="88" y="20" width="12" height="12" rx="2" fill="#111111" />
      {/* Bottom-left finder */}
      <rect x="12" y="80" width="28" height="28" rx="4" stroke="#111111" strokeWidth="4" />
      <rect x="20" y="88" width="12" height="12" rx="2" fill="#111111" />
      {/* Data modules */}
      <rect x="48" y="12" width="8" height="8" rx="1.5" fill="#111111" />
      <rect x="64" y="12" width="8" height="8" rx="1.5" fill="#111111" />
      <rect x="56" y="24" width="8" height="8" rx="1.5" fill="#111111" />
      <rect x="48" y="36" width="16" height="8" rx="1.5" fill="#111111" />
      <rect x="12" y="48" width="8" height="8" rx="1.5" fill="#111111" />
      <rect x="28" y="48" width="12" height="8" rx="1.5" fill="#111111" />
      <rect x="20" y="60" width="16" height="8" rx="1.5" fill="#111111" />
      {/* Center badge */}
      <rect x="48" y="48" width="24" height="24" rx="6" fill="#C6F45E" stroke="#111111" strokeWidth="2.5" />
      <circle cx="60" cy="60" r="4" fill="#111111" />
      {/* Right & bottom modules */}
      <rect x="80" y="48" width="12" height="8" rx="1.5" fill="#111111" />
      <rect x="100" y="48" width="8" height="16" rx="1.5" fill="#111111" />
      <rect x="80" y="64" width="12" height="8" rx="1.5" fill="#111111" />
      <rect x="48" y="80" width="8" height="16" rx="1.5" fill="#111111" />
      <rect x="64" y="80" width="16" height="8" rx="1.5" fill="#111111" />
      <rect x="64" y="96" width="8" height="12" rx="1.5" fill="#111111" />
      <rect x="80" y="96" width="12" height="12" rx="1.5" fill="#111111" />
      <rect x="100" y="80" width="8" height="12" rx="1.5" fill="#111111" />
      <rect x="100" y="100" width="8" height="8" rx="1.5" fill="#111111" />
    </svg>
  );
}
