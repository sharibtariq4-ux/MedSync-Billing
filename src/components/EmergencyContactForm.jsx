'use client';

import { useState } from 'react';
import { validatePhone } from '@/lib/validation';
import toast from 'react-hot-toast';

export default function EmergencyContactForm({ onSubmit, initialData = [], isLoading = false }) {
  const [contacts, setContacts] = useState(initialData || []);
  const [newContact, setNewContact] = useState({
    name: '',
    relationship: '',
    phone: '',
    email: '',
    isPrimary: false,
  });

  const [showForm, setShowForm] = useState(false);
  const [errors, setErrors] = useState({});

  const handleAddContact = async (e) => {
    e.preventDefault();
    const newErrors = {};

    if (!newContact.name.trim()) newErrors.name = 'Name is required';
    if (!newContact.relationship.trim()) newErrors.relationship = 'Relationship is required';
    if (!validatePhone(newContact.phone)) newErrors.phone = 'Invalid phone number';

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      toast.error('Please fix all errors');
      return;
    }

    const contact = { ...newContact, id: Date.now() };
    
    // If marking as primary, unset other primary contacts
    if (contact.isPrimary) {
      setContacts((prev) =>
        [...prev.map((c) => ({ ...c, isPrimary: false })), contact]
      );
    } else {
      setContacts((prev) => [...prev, contact]);
    }

    setNewContact({ name: '', relationship: '', phone: '', email: '', isPrimary: false });
    setShowForm(false);
    toast.success('Emergency contact added');
  };

  const handleRemoveContact = (id) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    toast.success('Emergency contact removed');
  };

  const handleSetPrimary = (id) => {
    setContacts((prev) =>
      prev.map((c) => ({ ...c, isPrimary: c.id === id ? true : false }))
    );
    toast.success('Primary contact updated');
  };

  const handleSave = async () => {
    if (contacts.length === 0) {
      toast.error('Please add at least one emergency contact');
      return;
    }
    toast.loading('Saving emergency contacts...', { id: 'emergencycontacts' });
    await onSubmit(contacts);
    toast.success('Emergency contacts saved!', { id: 'emergencycontacts' });
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setNewContact((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-gray-900">Emergency Contacts</h3>
        {!showForm && (
          <button onClick={() => setShowForm(true)} className="btn-primary text-sm">
            + Add Contact
          </button>
        )}
      </div>

      {/* Add New Contact Form */}
      {showForm && (
        <div className="card bg-gray-50">
          <form onSubmit={handleAddContact} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  name="name"
                  value={newContact.name}
                  onChange={handleInputChange}
                  placeholder="Jane Doe"
                  className={`w-full rounded-lg border px-4 py-2 ${
                    errors.name ? 'border-red-500 bg-red-50' : 'border-gray-300'
                  }`}
                />
                {errors.name && <p className="text-red-600 text-sm mt-1">{errors.name}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Relationship <span className="text-red-500">*</span>
                </label>
                <select
                  name="relationship"
                  value={newContact.relationship}
                  onChange={handleInputChange}
                  className={`w-full rounded-lg border px-4 py-2 ${
                    errors.relationship ? 'border-red-500 bg-red-50' : 'border-gray-300'
                  }`}
                >
                  <option value="">-- Select --</option>
                  <option value="SPOUSE">Spouse</option>
                  <option value="PARENT">Parent</option>
                  <option value="SIBLING">Sibling</option>
                  <option value="CHILD">Child</option>
                  <option value="RELATIVE">Relative</option>
                  <option value="FRIEND">Friend</option>
                  <option value="OTHER">Other</option>
                </select>
                {errors.relationship && (
                  <p className="text-red-600 text-sm mt-1">{errors.relationship}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Phone Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  name="phone"
                  value={newContact.phone}
                  onChange={handleInputChange}
                  placeholder="(555) 123-4567"
                  className={`w-full rounded-lg border px-4 py-2 ${
                    errors.phone ? 'border-red-500 bg-red-50' : 'border-gray-300'
                  }`}
                />
                {errors.phone && <p className="text-red-600 text-sm mt-1">{errors.phone}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  name="email"
                  value={newContact.email}
                  onChange={handleInputChange}
                  placeholder="jane@example.com"
                  className="w-full rounded-lg border border-gray-300 px-4 py-2"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                name="isPrimary"
                id="isPrimary"
                checked={newContact.isPrimary}
                onChange={handleInputChange}
                className="w-4 h-4 rounded"
              />
              <label htmlFor="isPrimary" className="text-sm font-semibold text-gray-700">
                Set as primary emergency contact
              </label>
            </div>

            <div className="flex gap-3">
              <button type="submit" className="btn-primary">
                Add Contact
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="btn-outline"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Contacts List */}
      <div className="space-y-3">
        {contacts.length === 0 ? (
          <div className="text-center py-8 bg-gray-50 rounded-lg">
            <p className="text-gray-600">No emergency contacts added yet</p>
          </div>
        ) : (
          contacts.map((contact) => (
            <div
              key={contact.id}
              className={`card ${contact.isPrimary ? 'border-l-4 border-primary-500 bg-primary-50' : ''}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h4 className="font-semibold text-gray-900">{contact.name}</h4>
                    {contact.isPrimary && (
                      <span className="badge badge-active">Primary</span>
                    )}
                    <span className="badge badge-default">{contact.relationship}</span>
                  </div>
                  <p className="text-sm text-gray-600">📱 {contact.phone}</p>
                  {contact.email && (
                    <p className="text-sm text-gray-600">📧 {contact.email}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  {!contact.isPrimary && (
                    <button
                      onClick={() => handleSetPrimary(contact.id)}
                      className="text-primary-600 hover:text-primary-900 font-semibold text-sm"
                    >
                      Set as Primary
                    </button>
                  )}
                  <button
                    onClick={() => handleRemoveContact(contact.id)}
                    className="text-red-600 hover:text-red-900 font-semibold"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Save Button */}
      {contacts.length > 0 && (
        <div className="flex gap-3 pt-4 border-t border-gray-200">
          <button onClick={handleSave} disabled={isLoading} className="btn-primary">
            {isLoading ? 'Saving...' : 'Save Emergency Contacts'}
          </button>
        </div>
      )}
    </div>
  );
}
