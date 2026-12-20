import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Products from './pages/Products';
import Stock from './pages/Stock';
import Sales from './pages/Sales';
import ReceiptPage from './pages/ReceiptPage';
import Verify from './pages/Verify';
import Insights from './pages/Insights';
import Settings from './pages/Settings';
import Account from './pages/Account';
import NetworkMap from './pages/NetworkMap';
import Dispatch from './pages/Dispatch';
import { Loading } from './components/ui';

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
    <Routes>
      <Route path="/login" element={<Login />} />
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
  );
}
