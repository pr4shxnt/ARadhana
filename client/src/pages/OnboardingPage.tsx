import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useGetMeQuery, useLogoutMutation } from '../store/api/authApi';
import type { AuthUser } from '../store/api/authApi';
import { useCompleteOnboardingMutation } from '../store/api/userApi';
import ThemeToggle from '../components/ThemeToggle';

const fieldClass = 'min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none focus:border-crimson-600 focus:ring-2 focus:ring-crimson-500/30 dark:border-white/20 dark:bg-white/5 dark:text-white';

function ProfileForm({ user }: { user: AuthUser }) {
  const [name, setName] = useState(user.name ?? '');
  const [username, setUsername] = useState(user.username ?? '');
  const [phone, setPhone] = useState(user.phone ?? '');
  const [complete, { isLoading, error }] = useCompleteOnboardingMutation();
  const [logout, { isLoading: signingOut }] = useLogoutMutation();
  const errorSummary = useRef<HTMLParagraphElement>(null);
  const message = error && 'data' in error ? (error.data as { error?: string })?.error : null;

  async function save(event: FormEvent) {
    event.preventDefault();
    try { await complete({ name, username, phone }).unwrap(); }
    catch { requestAnimationFrame(() => errorSummary.current?.focus()); }
  }
  return (
    <main className="min-h-dvh bg-stone-50 px-5 py-8 text-stone-900 dark:bg-[#17140F] dark:text-white sm:py-14">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex items-center justify-between"><span className="text-lg font-bold tracking-tight">ARadhana</span><ThemeToggle /></div>
        <section className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-[#1E1A14] sm:p-8" aria-labelledby="onboarding-title">
          {user.avatar && <img src={user.avatar} alt="Your profile photo" referrerPolicy="no-referrer" className="mb-5 h-16 w-16 rounded-full object-cover" />}
          <p className="mb-2 text-sm font-semibold text-crimson-700 dark:text-crimson-300">Welcome, explorer</p>
          <h1 id="onboarding-title" className="text-2xl font-bold tracking-tight">Complete your profile</h1>
          <p className="mt-3 text-sm leading-6 text-stone-600 dark:text-stone-300">We’ve filled in what we already know. Add your missing details before your first heritage tour.</p>
          <form onSubmit={save} className="mt-6 space-y-5">
            {error && <p ref={errorSummary} tabIndex={-1} role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 outline-none focus:ring-2 focus:ring-red-500 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-200">{message ?? 'We couldn’t save your profile. Please try again.'}</p>}
            <div><label htmlFor="onboarding-name" className="mb-2 block text-sm font-semibold">Full name</label><input id="onboarding-name" className={fieldClass} autoComplete="name" required maxLength={200} value={name} onChange={e => setName(e.target.value)} /></div>
            <div><label htmlFor="onboarding-email" className="mb-2 block text-sm font-semibold">Email</label><input id="onboarding-email" className={`${fieldClass} bg-stone-100 dark:bg-white/10`} type="email" autoComplete="email" readOnly value={user.email} aria-describedby="email-hint" /><p id="email-hint" className="mt-2 text-xs text-stone-600 dark:text-stone-300">Your sign-in email. You can manage it later in your profile.</p></div>
            <div><label htmlFor="onboarding-username" className="mb-2 block text-sm font-semibold">Username</label><input id="onboarding-username" className={fieldClass} autoComplete="username" autoCapitalize="none" spellCheck={false} required minLength={3} maxLength={30} pattern="[A-Za-z0-9_]{3,30}" value={username} onChange={e => setUsername(e.target.value)} aria-describedby="username-hint" /><p id="username-hint" className="mt-2 text-xs text-stone-600 dark:text-stone-300">3–30 letters, numbers or underscores. Stored in lowercase.</p></div>
            <div><label htmlFor="onboarding-phone" className="mb-2 block text-sm font-semibold">Phone number</label><input id="onboarding-phone" className={fieldClass} type="tel" autoComplete="tel" required maxLength={30} placeholder="+977 9801234567" value={phone} onChange={e => setPhone(e.target.value)} aria-describedby="phone-hint" /><p id="phone-hint" className="mt-2 text-xs text-stone-600 dark:text-stone-300">Include your country code. Your phone stays private.</p></div>
            <button type="submit" disabled={isLoading || signingOut} className="min-h-12 w-full rounded-xl bg-crimson-600 px-5 py-3 font-semibold text-white transition-colors hover:bg-crimson-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-crimson-600 disabled:cursor-wait disabled:opacity-60">{isLoading ? 'Saving your profile…' : 'Save and continue'}</button>
          </form>
        </section>
        <button type="button" onClick={() => void logout()} disabled={signingOut || isLoading} className="mt-4 min-h-12 w-full rounded-xl text-sm font-medium text-stone-600 underline underline-offset-4 focus-visible:outline-2 dark:text-stone-300">{signingOut ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  const { data } = useGetMeQuery();
  if (!data) return null; // ProtectedRoute owns loading, authentication and retry.
  if (data.user.onboardingCompletedAt) return <Navigate to="/dashboard" replace />;
  return <ProfileForm key={data.user.id} user={data.user} />;
}
