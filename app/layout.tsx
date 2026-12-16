import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SeenPing — 100% Free & Open-Source Recruiter Read-Receipt Tracker',
  description:
    'Generate an invisible email tracking pixel and smart portfolio link in seconds. Completely free forever and open-source—no hidden fees, no locked data.',
  openGraph: {
    title: 'SeenPing — 100% Free & Open-Source Recruiter Read-Receipt Tracker',
    description:
      'Know the exact second a recruiter opens your resume or email. 100% free forever, open-source, with instant AI follow-up nudges.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SeenPing — 100% Free & Open-Source Recruiter Read-Receipt Tracker',
    description:
      'Know the exact second a recruiter opens your resume or email. 100% free forever, open-source, with instant AI follow-up nudges.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        suppressHydrationWarning
        className="min-h-screen antialiased selection:bg-[#C6F45E] selection:text-[#111111]"
      >
        {children}
      </body>
    </html>
  );
}
