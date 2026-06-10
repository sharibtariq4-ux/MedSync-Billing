'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useState } from 'react';
import toast from 'react-hot-toast';

export default function SettingsPage() {
  const [settings, setSettings] = useState({
    emailNotifications: true,
    appointmentReminders: true,
    smsNotifications: false,
    darkMode: false,
    twoFactorAuth: true,
    language: 'English',
  });

  const handleToggle = (key) => {
    setSettings((prev) => {
      const updated = { ...prev, [key]: !prev[key] };
      toast.success('Settings updated!');
      return updated;
    });
  };

  const handleSelectChange = (key, value) => {
    setSettings((prev) => {
      const updated = { ...prev, [key]: value };
      toast.success('Settings updated!');
      return updated;
    });
  };

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-4xl">
        <div>
          <h1 className="text-4xl font-bold text-gray-900">Settings</h1>
          <p className="text-gray-600 mt-2">Manage your account preferences and security</p>
        </div>

        {/* Notification Settings */}
        <div className="card">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">Notifications</h2>
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="font-semibold text-gray-900">Email Notifications</p>
                <p className="text-sm text-gray-600">Receive email updates about your account</p>
              </div>
              <input
                type="checkbox"
                checked={settings.emailNotifications}
                onChange={() => handleToggle('emailNotifications')}
                className="w-5 h-5 rounded"
              />
            </div>

            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="font-semibold text-gray-900">Appointment Reminders</p>
                <p className="text-sm text-gray-600">Get reminded about your upcoming appointments</p>
              </div>
              <input
                type="checkbox"
                checked={settings.appointmentReminders}
                onChange={() => handleToggle('appointmentReminders')}
                className="w-5 h-5 rounded"
              />
            </div>

            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="font-semibold text-gray-900">SMS Notifications</p>
                <p className="text-sm text-gray-600">Receive text message notifications</p>
              </div>
              <input
                type="checkbox"
                checked={settings.smsNotifications}
                onChange={() => handleToggle('smsNotifications')}
                className="w-5 h-5 rounded"
              />
            </div>
          </div>
        </div>

        {/* Display Settings */}
        <div className="card">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">Display</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-3">Language</label>
              <select
                value={settings.language}
                onChange={(e) => handleSelectChange('language', e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-4 py-2"
              >
                <option>English</option>
                <option>Spanish</option>
                <option>French</option>
                <option>German</option>
              </select>
            </div>

            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="font-semibold text-gray-900">Dark Mode</p>
                <p className="text-sm text-gray-600">Enable dark theme (Coming Soon)</p>
              </div>
              <input
                type="checkbox"
                checked={settings.darkMode}
                onChange={() => handleToggle('darkMode')}
                disabled
                className="w-5 h-5 rounded opacity-50"
              />
            </div>
          </div>
        </div>

        {/* Security Settings */}
        <div className="card">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">Security</h2>
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
              <div>
                <p className="font-semibold text-gray-900">Two-Factor Authentication</p>
                <p className="text-sm text-gray-600">Add an extra layer of security</p>
              </div>
              <input
                type="checkbox"
                checked={settings.twoFactorAuth}
                onChange={() => handleToggle('twoFactorAuth')}
                className="w-5 h-5 rounded"
              />
            </div>

            <button className="w-full btn-outline text-left p-4">
              🔐 Change Password
            </button>

            <button className="w-full btn-outline text-left p-4">
              🔑 Manage API Keys
            </button>

            <button className="w-full btn-outline text-left p-4 text-red-600">
              ⚠️ Delete Account
            </button>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
