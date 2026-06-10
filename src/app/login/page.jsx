'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { validateEmail, validateField } from '@/lib/validation';
import Link from 'next/link';
import toast from 'react-hot-toast';

export default function LoginPage() {
  const router = useRouter();
  const { login, isLoading } = useAuth();
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState(null);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors = {};

    if (!formData.email) {
      newErrors.email = 'Email is required';
    } else if (!validateEmail(formData.email)) {
      newErrors.email = 'Please enter a valid email';
    }

    if (!formData.password) {
      newErrors.password = 'Password is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) return;

    const toastId = toast.loading('Signing in...', { id: 'login' });

    const result = await login(formData.email, formData.password);

    if (result.success) {
      toast.success('Welcome back!', { id: toastId });
      const role = result.user?.role;
      const routeMap = {
        admin: '/admin/dashboard',
        receptionist: '/receptionist/dashboard',
        doctor: '/doctor/dashboard',
        patient: '/patient/dashboard',
      };
      
      // Use setTimeout to ensure state updates before navigation
      setTimeout(() => {
        router.push(routeMap[role] || '/patient/dashboard');
      }, 500);
    } else {
      toast.error(result.error || 'Login failed', { id: toastId });
    }
  };

  const demoAccounts = [
    { email: 'admin@medsync.com', password: 'Demo@123456', role: 'Admin' },
    { email: 'doctor@medsync.com', password: 'Demo@123456', role: 'Doctor' },
    { email: 'receptionist@medsync.com', password: 'Demo@123456', role: 'Receptionist' },
    { email: 'patient@medsync.com', password: 'Demo@123456', role: 'Patient' },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 to-secondary-50 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Left side - Form */}
          <div className="flex flex-col justify-center">
            <div className="bg-white rounded-2xl shadow-elevation p-8">
              {/* Logo */}
              <div className="flex items-center gap-3 mb-8">
                <div className="w-12 h-12 bg-gradient-to-br from-primary-600 to-secondary-600 rounded-lg flex items-center justify-center">
                  <span className="text-white font-bold text-xl">M</span>
                </div>
                <h1 className="text-2xl font-bold text-gray-900">MedSync</h1>
              </div>

              <h2 className="text-3xl font-bold text-gray-900 mb-2">Welcome Back</h2>
              <p className="text-gray-600 mb-8">Sign in to your account to continue</p>

              {/* Login Form */}
              <form onSubmit={handleSubmit} className="space-y-6">
                {/* Email */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Email Address</label>
                  <input
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder="your.email@hospital.com"
                    className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                  />
                  {errors.email && <p className="text-red-500 text-sm mt-1">{errors.email}</p>}
                </div>

                {/* Password */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      value={formData.password}
                      onChange={handleChange}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-2.5 text-gray-500 hover:text-gray-700"
                    >
                      {showPassword ? '👁️' : '👁️‍🗨️'}
                    </button>
                  </div>
                  {errors.password && <p className="text-red-500 text-sm mt-1">{errors.password}</p>}
                </div>

                {/* Remember & Forgot */}
                <div className="flex items-center justify-between">
                  <label className="flex items-center">
                    <input type="checkbox" className="rounded border-gray-300" />
                    <span className="ml-2 text-sm text-gray-600">Remember me</span>
                  </label>
                  <a href="#" className="text-sm text-primary-600 hover:text-primary-700 font-medium">
                    Forgot password?
                  </a>
                </div>

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full btn-primary py-2.5 text-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isLoading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              {/* Divider */}
              <div className="relative my-8">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-200"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-2 bg-white text-gray-500">Demo Credentials</span>
                </div>
              </div>

              {/* Demo Accounts */}
              <div className="space-y-2 mb-6">
                {demoAccounts.map((account, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setFormData({ email: account.email, password: account.password });
                      setSelectedRole(account.role);
                    }}
                    className={`w-full p-3 rounded-lg border-2 transition-all text-left ${
                      selectedRole === account.role
                        ? 'border-primary-600 bg-primary-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <p className="font-medium text-gray-900 text-sm">{account.role}</p>
                    <p className="text-xs text-gray-500">{account.email}</p>
                  </button>
                ))}
              </div>

              {/* Sign Up Link */}
              <p className="text-center text-gray-600">
                Don't have an account?{' '}
                <Link href="/signup" className="text-primary-600 font-semibold hover:text-primary-700">
                  Sign up
                </Link>
              </p>
            </div>
          </div>

          {/* Right side - Info */}
          <div className="hidden md:flex flex-col justify-center space-y-8">
            <div className="bg-white rounded-2xl shadow-card p-8">
              <h3 className="text-2xl font-bold text-gray-900 mb-4">Quick Access</h3>
              <div className="space-y-4">
                <div className="flex gap-4">
                  <div className="text-3xl">🏥</div>
                  <div>
                    <h4 className="font-semibold text-gray-900">Administrators</h4>
                    <p className="text-sm text-gray-600">System management and financial reports</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="text-3xl">👨‍⚕️</div>
                  <div>
                    <h4 className="font-semibold text-gray-900">Doctors</h4>
                    <p className="text-sm text-gray-600">Patient records and MedBot AI support</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="text-3xl">👩‍💼</div>
                  <div>
                    <h4 className="font-semibold text-gray-900">Receptionists</h4>
                    <p className="text-sm text-gray-600">Patient registration and scheduling</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="text-3xl">👤</div>
                  <div>
                    <h4 className="font-semibold text-gray-900">Patients</h4>
                    <p className="text-sm text-gray-600">Bills, appointments, and health records</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-br from-primary-600 to-secondary-600 rounded-2xl shadow-card p-8 text-white">
              <h3 className="text-lg font-bold mb-3">🔒 Security First</h3>
              <ul className="space-y-2 text-sm">
                <li>✓ HIPAA Compliant</li>
                <li>✓ End-to-end Encryption</li>
                <li>✓ Two-Factor Authentication</li>
                <li>✓ Audit Logs & Monitoring</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
