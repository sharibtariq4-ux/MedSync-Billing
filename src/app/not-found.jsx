'use client';

import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 to-secondary-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full text-center">
        <div className="bg-white rounded-2xl shadow-elevation p-12">
          <div className="text-6xl mb-6">❌</div>
          <h1 className="text-4xl font-bold text-gray-900 mb-2">404</h1>
          <h2 className="text-2xl font-semibold text-gray-700 mb-4">Page Not Found</h2>
          <p className="text-gray-600 mb-8">
            The page you're looking for doesn't exist or has been moved.
          </p>
          <div className="space-y-3">
            <Link href="/" className="btn-primary w-full block">
              Go to Home
            </Link>
            <Link href="/login" className="btn-outline w-full block">
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
