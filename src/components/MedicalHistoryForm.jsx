'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';

export default function MedicalHistoryForm({ onSubmit, initialData = [], isLoading = false }) {
  const [conditions, setConditions] = useState(initialData || []);
  const [newCondition, setNewCondition] = useState({
    condition: '',
    diagnosisDate: '',
    status: 'ACTIVE',
    notes: '',
  });

  const [showForm, setShowForm] = useState(false);

  const handleAddCondition = async (e) => {
    e.preventDefault();
    if (!newCondition.condition.trim()) {
      toast.error('Please enter a condition');
      return;
    }

    const updatedConditions = [...conditions, { ...newCondition, id: Date.now() }];
    setConditions(updatedConditions);
    setNewCondition({ condition: '', diagnosisDate: '', status: 'ACTIVE', notes: '' });
    setShowForm(false);
    toast.success('Condition added');
  };

  const handleRemoveCondition = (id) => {
    setConditions((prev) => prev.filter((c) => c.id !== id));
    toast.success('Condition removed');
  };

  const handleSave = async () => {
    toast.loading('Saving medical history...', { id: 'medhistory' });
    await onSubmit(conditions);
    toast.success('Medical history saved!', { id: 'medhistory' });
  };

  const statusColors = {
    ACTIVE: 'badge-active',
    RESOLVED: 'badge-resolved',
    CHRONIC: 'badge-warning',
    PENDING: 'badge-pending',
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-gray-900">Medical History</h3>
        {!showForm && (
          <button onClick={() => setShowForm(true)} className="btn-primary text-sm">
            + Add Condition
          </button>
        )}
      </div>

      {/* Add New Condition Form */}
      {showForm && (
        <div className="card bg-gray-50">
          <form onSubmit={handleAddCondition} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Condition Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={newCondition.condition}
                onChange={(e) => setNewCondition({ ...newCondition, condition: e.target.value })}
                placeholder="e.g., Type 2 Diabetes"
                className="w-full rounded-lg border border-gray-300 px-4 py-2"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Diagnosis Date
                </label>
                <input
                  type="date"
                  value={newCondition.diagnosisDate}
                  onChange={(e) =>
                    setNewCondition({ ...newCondition, diagnosisDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-gray-300 px-4 py-2"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Status</label>
                <select
                  value={newCondition.status}
                  onChange={(e) => setNewCondition({ ...newCondition, status: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="RESOLVED">Resolved</option>
                  <option value="CHRONIC">Chronic</option>
                  <option value="PENDING">Pending Diagnosis</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Notes</label>
              <textarea
                value={newCondition.notes}
                onChange={(e) => setNewCondition({ ...newCondition, notes: e.target.value })}
                placeholder="Additional notes about this condition..."
                className="w-full rounded-lg border border-gray-300 px-4 py-2"
                rows="3"
              />
            </div>

            <div className="flex gap-3">
              <button type="submit" className="btn-primary">
                Add Condition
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

      {/* Conditions List */}
      <div className="space-y-3">
        {conditions.length === 0 ? (
          <div className="text-center py-8 bg-gray-50 rounded-lg">
            <p className="text-gray-600">No medical conditions added yet</p>
          </div>
        ) : (
          conditions.map((condition) => (
            <div key={condition.id} className="card bg-gradient-to-r from-gray-50 to-white">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h4 className="font-semibold text-gray-900">{condition.condition}</h4>
                    <span className={`badge ${statusColors[condition.status] || 'badge-default'}`}>
                      {condition.status}
                    </span>
                  </div>
                  {condition.diagnosisDate && (
                    <p className="text-sm text-gray-600">
                      📅 Diagnosed: {new Date(condition.diagnosisDate).toLocaleDateString()}
                    </p>
                  )}
                  {condition.notes && (
                    <p className="text-sm text-gray-600 mt-2">📝 {condition.notes}</p>
                  )}
                </div>
                <button
                  onClick={() => handleRemoveCondition(condition.id)}
                  className="text-red-600 hover:text-red-900 font-semibold"
                >
                  ✕
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Save Button */}
      {conditions.length > 0 && (
        <div className="flex gap-3 pt-4 border-t border-gray-200">
          <button onClick={handleSave} disabled={isLoading} className="btn-primary">
            {isLoading ? 'Saving...' : 'Save Medical History'}
          </button>
        </div>
      )}
    </div>
  );
}
