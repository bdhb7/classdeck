import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { useMe } from './api/hooks';
import { AppLayout } from './components/Layout';
import { Alert, Spinner } from './components/ui';
import { ForgotPage, JoinPage, LoginPage, RegisterPage, ResetPage } from './routes/Auth';
import { AdminPage } from './routes/AdminPage';
import { ProfilePage } from './routes/ProfilePage';
import { LibraryPage } from './routes/Library';
import { NewLessonPage } from './routes/NewLesson';
import { EditLessonPage, LessonDetailPage } from './routes/LessonPages';
import { PresentPage } from './present/PresentPage';
import { HistoryPage } from './routes/HistoryPage';
import { TrashPage } from './routes/TrashPage';
import { PlansPage } from './routes/PlansPage';
import { PlanPage } from './routes/PlanPage';
import { PlanPresentPage } from './present/PlanPresentPage';
import { NotesPage } from './present/NotesPage';
import { PublicPage } from './present/PublicPage';

function RequireAuth() {
  const { data: me, isLoading, error } = useMe();
  const location = useLocation();
  if (isLoading) return <Spinner />;
  if (error) return <div className="p-6"><Alert>{error.message}</Alert></div>;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/join/:token" element={<JoinPage />} />
        <Route path="/forgot" element={<ForgotPage />} />
        <Route path="/reset/:token" element={<ResetPage />} />
        {/* Public, present-only links: no sign-in. */}
        <Route path="/s/:token" element={<PublicPage />} />
        <Route element={<RequireAuth />}>
          <Route path="/present/:id" element={<PresentPage />} />
          <Route path="/present/plan/:id" element={<PlanPresentPage />} />
          <Route path="/present/plan/:id/notes" element={<NotesPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<LibraryPage />} />
            <Route path="/new" element={<NewLessonPage />} />
            <Route path="/lessons/:id" element={<LessonDetailPage />} />
            <Route path="/lessons/:id/edit" element={<EditLessonPage />} />
            <Route path="/lessons/:id/history" element={<HistoryPage />} />
            <Route path="/trash" element={<TrashPage />} />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/plans/:id" element={<PlanPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<p className="py-16 text-center text-muted">Page not found.</p>} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
