import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useGetMeQuery } from '../store/api/authApi';

const ProtectedRoute = ({ children, roles, allowIncomplete = false }: { children: ReactNode; roles?: string[]; allowIncomplete?: boolean }) => {
  const { data, isLoading, isError, error, refetch } = useGetMeQuery(undefined, { refetchOnMountOrArgChange: true });

  if (isLoading) return <p role="status" className="p-8 text-center text-stone-600 dark:text-stone-300">Loading your account…</p>;
  if (isError || !data) {
    if (error && 'status' in error && error.status === 401) return <Navigate to="/login" replace />;
    return <div className="p-8 text-center text-stone-700 dark:text-stone-200"><p role="alert">We couldn’t load your account. Please try again.</p><button className="mt-4 min-h-12 rounded-xl bg-crimson-600 px-6 text-white" onClick={() => void refetch()}>Try again</button></div>;
  }
  if (roles && !roles.includes(data!.user.role)) {
    // Send each role to its own home: admins never see user features and vice versa.
    return <Navigate to={data!.user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  }

  if (!allowIncomplete && data.user.role === 'user' && !data.user.onboardingCompletedAt) {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
