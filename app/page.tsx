import { redirect } from 'next/navigation';
import { SeenPingClient } from '@/components/SeenPingClient';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ tracker?: string }>;
}) {
  const resolvedParams = await searchParams;
  const trackerId = typeof resolvedParams?.tracker === 'string' ? resolvedParams.tracker.trim() : '';

  if (trackerId && /^[a-zA-Z0-9_-]{3,40}$/.test(trackerId)) {
    redirect(`/dashboard?tracker=${encodeURIComponent(trackerId)}`);
  }

  return <SeenPingClient />;
}
