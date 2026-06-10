'use client';

import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function Home() {
  const { user, isAuthenticated } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isAuthenticated) {
      const role = user?.role;
      const routeMap = {
        admin: '/admin/dashboard',
        receptionist: '/receptionist/dashboard',
        doctor: '/doctor/dashboard',
        patient: '/patient/dashboard',
      };
      router.push(routeMap[role] || '/login');
    }
  }, [isAuthenticated, user, router]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 via-white to-secondary-50">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 bg-white shadow-card">
        <div className="max-w-7xl mx-auto px-6 py-4 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-gradient-to-br from-primary-600 to-secondary-600 rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-lg">M</span>
            </div>
            <h1 className="text-xl font-bold text-gray-900">MedSync</h1>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/login" className="btn-outline">
              Sign In
            </Link>
            <Link href="/signup" className="btn-primary">
              Get Started
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-6 py-20 grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
        <div>
          <h2 className="text-5xl md:text-6xl font-bold text-gray-900 leading-tight mb-6">
            Professional <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary-600 to-secondary-600">Medical Billing</span> Made Easy
          </h2>
          <p className="text-lg text-gray-600 mb-8">
            MedSync is an AI-powered Revenue Cycle Management platform designed for hospitals, clinics, and medical billing companies. Streamline claims, reduce denials, and accelerate revenue.
          </p>
          <div className="flex gap-4">
            <Link href="/signup" className="btn-primary px-8 py-3 text-lg">
              Start Free Trial
            </Link>
            <button className="btn-outline px-8 py-3 text-lg">
              Watch Demo
            </button>
          </div>
        </div>
        <div className="hidden md:block">
          <div className="bg-gradient-to-br from-primary-100 to-secondary-100 rounded-2xl p-8 min-h-96">
            <div className="flex items-center justify-center h-full text-gray-400">
              <div className="text-center">
                <p className="text-4xl mb-4">📊</p>
                <p className="font-semibold">Dashboard Preview</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="bg-gray-50 py-20 mt-20">
        <div className="max-w-7xl mx-auto px-6">
          <h3 className="text-4xl font-bold text-center text-gray-900 mb-4">Comprehensive Features</h3>
          <p className="text-center text-gray-600 mb-16 max-w-2xl mx-auto">
            Everything you need to manage patient billing, insurance claims, and revenue efficiently
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                icon: '👥',
                title: 'Patient Management',
                description: 'Complete patient profiles with insurance info and medical history',
              },
              {
                icon: '📅',
                title: 'Smart Scheduling',
                description: 'Online appointment booking with automated reminders',
              },
              {
                icon: '💳',
                title: 'Claims Processing',
                description: 'Automated claim generation and insurance submission',
              },
              {
                icon: '📋',
                title: 'Medical Coding',
                description: 'ICD-10, CPT, and HCPCS code management',
              },
              {
                icon: '💰',
                title: 'Payment Tracking',
                description: 'Real-time payment posting and balance tracking',
              },
              {
                icon: '🤖',
                title: 'MedBot AI',
                description: 'AI chatbot for patient support and medical assistance',
              },
            ].map((feature, idx) => (
              <div key={idx} className="card hover:shadow-elevation transition-shadow">
                <div className="text-4xl mb-4">{feature.icon}</div>
                <h4 className="text-xl font-semibold text-gray-900 mb-2">{feature.title}</h4>
                <p className="text-gray-600">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Role-Based Access */}
      <section className="max-w-7xl mx-auto px-6 py-20">
        <h3 className="text-4xl font-bold text-center text-gray-900 mb-4">Role-Based Access</h3>
        <p className="text-center text-gray-600 mb-16 max-w-2xl mx-auto">
          Tailored interfaces for different user roles
        </p>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          {[
            { role: 'Admin', desc: 'Full system access, user management, reports' },
            { role: 'Receptionist', desc: 'Patient registration, appointments, invoicing' },
            { role: 'Doctor', desc: 'Patient records, prescriptions, MedBot support' },
            { role: 'Patient', desc: 'View bills, book appointments, check reports' },
          ].map((item, idx) => (
            <div key={idx} className="card text-center">
              <div className="text-3xl mb-4">👤</div>
              <h4 className="text-lg font-semibold text-gray-900 mb-2">{item.role}</h4>
              <p className="text-sm text-gray-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA Section */}
      <section className="bg-gradient-to-r from-primary-600 to-secondary-600 py-20 mt-20">
        <div className="max-w-4xl mx-auto px-6 text-center text-white">
          <h3 className="text-4xl font-bold mb-4">Ready to Optimize Your Medical Billing?</h3>
          <p className="text-lg mb-8 text-primary-50">
            Join healthcare providers who are already saving time and reducing denials
          </p>
          <Link href="/signup" className="inline-block bg-white text-primary-600 px-8 py-3 rounded-lg font-semibold hover:bg-primary-50 transition-colors">
            Start Free Trial
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-gray-900 text-gray-300 py-12 mt-20">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div>
              <h5 className="font-semibold text-white mb-4">MedSync</h5>
              <p className="text-sm">Professional medical billing software for healthcare providers</p>
            </div>
            <div>
              <h5 className="font-semibold text-white mb-4">Product</h5>
              <ul className="space-y-2 text-sm">
                <li><a href="#" className="hover:text-white">Features</a></li>
                <li><a href="#" className="hover:text-white">Pricing</a></li>
                <li><a href="#" className="hover:text-white">Security</a></li>
              </ul>
            </div>
            <div>
              <h5 className="font-semibold text-white mb-4">Company</h5>
              <ul className="space-y-2 text-sm">
                <li><a href="#" className="hover:text-white">About</a></li>
                <li><a href="#" className="hover:text-white">Blog</a></li>
                <li><a href="#" className="hover:text-white">Contact</a></li>
              </ul>
            </div>
            <div>
              <h5 className="font-semibold text-white mb-4">Legal</h5>
              <ul className="space-y-2 text-sm">
                <li><a href="#" className="hover:text-white">Privacy</a></li>
                <li><a href="#" className="hover:text-white">Terms</a></li>
                <li><a href="#" className="hover:text-white">HIPAA</a></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-gray-800 pt-8 text-center text-sm">
            <p>&copy; 2026 MedSync Billing. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
