import type { Metadata } from 'next';
import { TrackerDashboard } from '@/components/TrackerDashboard';

export const metadata: Metadata = {
  title: 'Dashboard — SeenPing',
  description:
    'Manage your private recruiter read-receipt links, open timestamps, and AI follow-up nudges.',
};

export default function DashboardPage() {
  return <TrackerDashboard />;
}
