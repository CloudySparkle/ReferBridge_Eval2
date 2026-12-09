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
import AmbulanceTracking from './pages/AmbulanceTracking';
import DriverDashboard from './pages/DriverDashboard';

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

              {/* Protected Application Routes */}
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="home" element={<Home />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="network" element={<HospitalNetwork />} />
                <Route path="map" element={<HospitalMap />} />
                <Route path="beds" element={<BedManagement />} />
                <Route path="patients" element={<PatientRecords />} />
                <Route path="requests" element={<ReferralRequests />} />
                <Route path="transfers" element={<TransferTracking />} />
                <Route path="ambulances" element={<AmbulanceTracking />} />
                <Route path="driver" element={<DriverDashboard />} />
                <Route path="profile" element={<HospitalProfile />} />
                <Route path="analytics" element={<Analytics />} />
              </Route>

              {/* Catch-all */}
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </HashRouter>
        </AuthProvider>
      </ToastProvider>
    </Provider>
  );
}
