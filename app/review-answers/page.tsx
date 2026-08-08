import Link from 'next/link';
import ReviewAnswers from '@/components/ReviewAnswers';

export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  if (!id) {
    return (
      <main className="container-app flex min-h-dvh flex-col items-center justify-center gap-4 text-center">
        <h1 className="text-2xl font-bold text-foreground">Session expired</h1>
        <p className="max-w-md text-base text-muted-foreground">
          This quiz link is missing a session — ask a parent to re-upload the
          worksheet from the home page.
        </p>
        <Link
          href="/"
          className="min-h-12 rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          Back to home
        </Link>
      </main>
    );
  }
  return (
    <main className="min-h-dvh bg-background">
      <ReviewAnswers id={id} />
    </main>
  );
}