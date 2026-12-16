import type { ReactNode } from "react";
import Link from "next/link";

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="grid min-h-svh lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]">
      <section className="relative hidden min-h-svh overflow-hidden text-white lg:block">
        <img
          src="/auth-gym-bg.jpg?v=2"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-[#0B1220]/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1220]/45 via-[#0B1220]/15 to-[#0B1220]/40" />
        <div className="relative flex h-full min-h-svh flex-col items-center justify-center px-10 py-12 text-center">
          <Link href="/login" className="inline-flex justify-center">
            <img
              src="/Alpha-Gym-02.png"
              alt="Alpha Gym"
              className="h-28 w-auto object-contain"
            />
          </Link>
          <p className="mt-8 max-w-lg text-lg leading-8 text-white/80">
            Keep memberships, attendance, trainers, and payments organized in one
            place. Spend less time managing operations and more time growing your
            gym.
          </p>
        </div>
      </section>

      <section className="flex items-center justify-center bg-[#F4F6F8] px-4 py-10">
        <div className="w-full max-w-[560px]">
          <Link href="/login" className="mb-8 flex justify-center lg:hidden">
            <img
              src="/Alpha-Gym-02.png"
              alt="Alpha Gym"
              className="h-14 w-auto object-contain"
            />
          </Link>
          <div className="rounded-3xl border border-[#E5E7EB] bg-white px-8 py-12 shadow-[0_20px_50px_-24px_rgba(17,24,39,0.35)] sm:px-12 sm:py-14">
            <h1 className="text-3xl font-semibold tracking-tight text-[#111827]">{title}</h1>
            <p className="mt-3 text-base leading-7 text-[#6B7280]">{subtitle}</p>
            <div className="mt-10">{children}</div>
          </div>
          {footer ? (
            <div className="mt-5 text-center text-sm text-[#6B7280]">{footer}</div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
