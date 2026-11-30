import Link from 'next/link';
import type { ReactNode } from 'react';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <nav aria-label="AOLMS navigation" className="mb-6 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-primary-700 dark:text-primary-300">
        <Link className="hover:underline" href="/controller/projects">AOLMS</Link>
        <Link className="hover:underline" href="/privacypolicy">Privacy Policy</Link>
        <Link className="hover:underline" href="/termsofservice">Terms of Service</Link>
      </nav>
      <article className="space-y-6 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 sm:p-10 [&_a]:underline [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_p+p]:mt-3">
        {children}
      </article>
    </main>
  );
}
