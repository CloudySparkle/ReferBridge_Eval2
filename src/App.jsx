import React from 'react';
import { Provider } from 'react-redux';
import { store } from './store/store';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Home from './pages/Home';
import Dashboard from './pages/Dashboard';
import HospitalNetwork from './pages/HospitalNetwork';
import HospitalMap from './pages/HospitalMap';
import BedManagement from './pages/BedManagement';
import PatientRecords from './pages/PatientRecords';
import ReferralRequests from './pages/ReferralRequests';
import HospitalProfile from './pages/HospitalProfile';
import Analytics from './pages/Analytics';
import TransferTracking from './pages/TransferTracking';

export default function App() {
  return (
    <Provider store={store}>
      <ToastProvider>
        <AuthProvider>
          <HashRouter>
            <Routes>
              {/* Public Login & Register Routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />

              {/* App shell. Home (earth background) is the public landing page; every other page is protected. */}
              <Route path="/" element={<AppLayout />}>
                <Route index element={<Navigate to="/home" replace />} />
                <Route path="home" element={<Home />} />
                <Route path="dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                <Route path="network" element={<ProtectedRoute><HospitalNetwork /></ProtectedRoute>} />
                <Route path="map" element={<ProtectedRoute><HospitalMap /></ProtectedRoute>} />
                <Route path="beds" element={<ProtectedRoute><BedManagement /></ProtectedRoute>} />
                <Route path="patients" element={<ProtectedRoute><PatientRecords /></ProtectedRoute>} />
                <Route path="requests" element={<ProtectedRoute><ReferralRequests /></ProtectedRoute>} />
                <Route path="transfers" element={<ProtectedRoute><TransferTracking /></ProtectedRoute>} />


                <Route path="profile" element={<ProtectedRoute><HospitalProfile /></ProtectedRoute>} />
                <Route path="analytics" element={<ProtectedRoute><Analytics /></ProtectedRoute>} />
              </Route>

              {/* Catch-all */}
              <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
          </HashRouter>
        </AuthProvider>
      </ToastProvider>
    </Provider>
  );
}
