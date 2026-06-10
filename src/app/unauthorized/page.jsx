'use client';

import Link from 'next/link';

export default function UnauthorizedPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 to-secondary-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full text-center">
        <div className="bg-white rounded-2xl shadow-elevation p-12">
          <div className="text-6xl mb-6">🔒</div>
          <h1 className="text-3xl font-bold text-gray-900 mb-4">Access Denied</h1>
          <p className="text-gray-600 mb-8">
            You do not have permission to access this page. Please log in with the correct account.
          </p>
          <div className="space-y-3">
            <Link href="/login" className="btn-primary w-full block">
              Sign In
            </Link>
            <Link href="/" className="btn-outline w-full block">
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
