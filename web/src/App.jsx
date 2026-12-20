import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import { Loading } from './components/ui';

// Each page is its own chunk, loaded the first time someone opens it, so signing in and the dashboard
// do not wait for the map, dispatch, insights or settings code. Login and the dashboard stay in the main bundle.
const Products = lazy(() => import('./pages/Products'));
const Stock = lazy(() => import('./pages/Stock'));
const Sales = lazy(() => import('./pages/Sales'));
const ReceiptPage = lazy(() => import('./pages/ReceiptPage'));
const Verify = lazy(() => import('./pages/Verify'));
const Insights = lazy(() => import('./pages/Insights'));
const Settings = lazy(() => import('./pages/Settings'));
const Account = lazy(() => import('./pages/Account'));
const NetworkMap = lazy(() => import('./pages/NetworkMap'));
const Dispatch = lazy(() => import('./pages/Dispatch'));
const Legal = lazy(() => import('./pages/Legal'));

const PageLoading = () => <div style={{ padding: 40 }}><Loading /></div>;

function Guard({ perm, children }) {
  const { user, booting, can } = useAuth();
  const loc = useLocation();
  if (booting) return <div style={{ padding: 40 }}><Loading /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc }} replace />;
  if (perm && !can(perm)) return <Navigate to={can('account:own') ? '/account' : can('dashboard:read') ? '/' : can('sale:read') ? '/sales' : can('dispatch:read') ? '/dispatch' : '/map'} replace />;
  return children;
}

export default function App() {
  return (
    <Suspense fallback={<PageLoading />}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/privacy" element={<Legal page="privacy" />} />
      <Route path="/terms" element={<Legal page="terms" />} />
      <Route path="/verify/:number" element={<Verify />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route index element={<Guard perm="dashboard:read"><Dashboard /></Guard>} />
        <Route path="products" element={<Guard perm="product:read"><Products /></Guard>} />
        <Route path="stock" element={<Guard perm="stock:read"><Stock /></Guard>} />
        <Route path="sales" element={<Guard perm="sale:read"><Sales /></Guard>} />
        <Route path="receipts/:id" element={<Guard perm="receipt:read"><ReceiptPage /></Guard>} />
        <Route path="insights" element={<Guard perm="dashboard:read"><Insights /></Guard>} />
        <Route path="settings" element={<Guard perm="users:read"><Settings /></Guard>} />
        <Route path="dispatch" element={<Guard perm="dispatch:read"><Dispatch /></Guard>} />
        <Route path="map" element={<Guard perm="location:read"><NetworkMap /></Guard>} />
        <Route path="account" element={<Guard perm="account:own"><Account /></Guard>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}
