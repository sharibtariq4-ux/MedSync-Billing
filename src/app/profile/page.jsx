'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { useState } from 'react';
import toast from 'react-hot-toast';

export default function ProfilePage() {
  const { user, updateUser } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({
    firstName: user?.firstName || '',
    lastName: user?.lastName || '',
    email: user?.email || '',
    phone: user?.phone || '',
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSave = async () => {
    toast.loading('Saving profile...', { id: 'profile' });
    // Simulate API call
    await new Promise((resolve) => setTimeout(resolve, 1000));
    updateUser(formData);
    setIsEditing(false);
    toast.success('Profile updated successfully!', { id: 'profile' });
  };

  return (
    <DashboardLayout>
      <div className="space-y-8 max-w-4xl">
        <div>
          <h1 className="text-4xl font-bold text-gray-900">Profile</h1>
          <p className="text-gray-600 mt-2">Manage your account information</p>
        </div>

        {/* Profile Card */}
        <div className="card">
          <div className="flex items-start justify-between mb-8">
            <div className="flex items-center gap-6">
              <div className="w-20 h-20 bg-gradient-to-br from-primary-500 to-secondary-500 rounded-full flex items-center justify-center text-white text-3xl font-bold">
                {user?.firstName?.[0]}
                {user?.lastName?.[0]}
              </div>
              <div>
                <h2 className="text-2xl font-bold text-gray-900">
                  {user?.firstName} {user?.lastName}
                </h2>
                <p className="text-gray-600">{user?.role?.toUpperCase()}</p>
                <p className="text-sm text-gray-500 mt-1">Member since May 2026</p>
              </div>
            </div>
            {!isEditing && (
              <button onClick={() => setIsEditing(true)} className="btn-primary">
                Edit Profile
              </button>
            )}
          </div>

          {/* Profile Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-8 border-t border-gray-200">
            <div>
              <label className="text-sm font-semibold text-gray-600">First Name</label>
              {isEditing ? (
                <input
                  type="text"
                  name="firstName"
                  value={formData.firstName}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2 mt-2"
                />
              ) : (
                <p className="text-lg text-gray-900 mt-2">{formData.firstName}</p>
              )}
            </div>

            <div>
              <label className="text-sm font-semibold text-gray-600">Last Name</label>
              {isEditing ? (
                <input
                  type="text"
                  name="lastName"
                  value={formData.lastName}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2 mt-2"
                />
              ) : (
                <p className="text-lg text-gray-900 mt-2">{formData.lastName}</p>
              )}
            </div>

            <div>
              <label className="text-sm font-semibold text-gray-600">Email Address</label>
              {isEditing ? (
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2 mt-2"
                />
              ) : (
                <p className="text-lg text-gray-900 mt-2">{formData.email}</p>
              )}
            </div>

            <div>
              <label className="text-sm font-semibold text-gray-600">Phone Number</label>
              {isEditing ? (
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2 mt-2"
                />
              ) : (
                <p className="text-lg text-gray-900 mt-2">{formData.phone}</p>
              )}
            </div>
          </div>

          {isEditing && (
            <div className="flex gap-3 mt-8 pt-8 border-t border-gray-200">
              <button onClick={handleSave} className="btn-primary">
                Save Changes
              </button>
              <button onClick={() => setIsEditing(false)} className="btn-outline">
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
