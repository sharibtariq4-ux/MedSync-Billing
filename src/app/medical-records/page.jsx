'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { useState } from 'react';
import toast from 'react-hot-toast';

/**
 * Medical Records Management Page
 * Supports: View, Upload, Download, Edit, Delete operations
 */
export default function MedicalRecordsPage() {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadData, setUploadData] = useState({
    title: '',
    type: 'lab_result',
    description: '',
    date: new Date().toISOString().split('T')[0],
  });

  const recordTypes = {
    lab_result: { label: 'Lab Result', icon: '🧪', color: 'blue' },
    xray: { label: 'X-Ray', icon: '🖼️', color: 'purple' },
    prescription: { label: 'Prescription', icon: '💊', color: 'green' },
    diagnosis: { label: 'Diagnosis', icon: '📋', color: 'orange' },
    discharge: { label: 'Discharge Summary', icon: '📄', color: 'red' },
    vaccination: { label: 'Vaccination', icon: '💉', color: 'teal' },
    imaging: { label: 'Imaging', icon: '📸', color: 'indigo' },
    other: { label: 'Other', icon: '📁', color: 'gray' },
  };

  // Mock records data
  const [records, setRecords] = useState([
    {
      id: 1,
      title: 'Blood Test Results',
      type: 'lab_result',
      date: '2026-05-10',
      provider: 'Dr. Sarah Johnson',
      description: 'Complete Blood Count (CBC), Metabolic Panel',
      fileSize: '2.4 MB',
      uploadDate: '2026-05-10',
      status: 'reviewed',
    },
    {
      id: 2,
      title: 'Chest X-Ray',
      type: 'xray',
      date: '2026-04-28',
      provider: 'Radiology Center',
      description: 'Routine chest X-ray - No abnormalities detected',
      fileSize: '5.8 MB',
      uploadDate: '2026-04-28',
      status: 'reviewed',
    },
    {
      id: 3,
      title: 'Prescription - Antibiotics',
      type: 'prescription',
      date: '2026-05-05',
      provider: 'Dr. Michael Chen',
      description: 'Amoxicillin 500mg - 30 tablets - Take twice daily',
      fileSize: '1.2 MB',
      uploadDate: '2026-05-05',
      status: 'active',
    },
    {
      id: 4,
      title: 'Diabetes Diagnosis',
      type: 'diagnosis',
      date: '2026-03-15',
      provider: 'Dr. Emily Williams',
      description: 'Type 2 Diabetes Mellitus - Newly diagnosed',
      fileSize: '0.8 MB',
      uploadDate: '2026-03-15',
      status: 'reviewed',
    },
    {
      id: 5,
      title: 'Hospital Discharge Summary',
      type: 'discharge',
      date: '2026-02-20',
      provider: 'Memorial Hospital',
      description: 'Discharge after successful appendectomy. Follow-up appointment scheduled.',
      fileSize: '3.2 MB',
      uploadDate: '2026-02-20',
      status: 'reviewed',
    },
    {
      id: 6,
      title: 'COVID-19 Vaccination Certificate',
      type: 'vaccination',
      date: '2026-01-10',
      provider: 'Health Department',
      description: 'Booster shot - Moderna vaccine - Lot: 12345678',
      fileSize: '0.5 MB',
      uploadDate: '2026-01-10',
      status: 'verified',
    },
  ]);

  const filteredRecords = records.filter((record) => {
    const matchesType = filterType === 'all' || record.type === filterType;
    const matchesSearch =
      record.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      record.provider.toLowerCase().includes(searchQuery.toLowerCase()) ||
      record.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesType && matchesSearch;
  });

  const getStatusColor = (status) => {
    switch (status) {
      case 'reviewed':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
      case 'active':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200';
      case 'verified':
        return 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
    }
  };

  const handleUploadRecord = () => {
    if (!uploadData.title.trim()) {
      toast.error('Please enter a title');
      return;
    }

    toast.loading('Uploading record...', { id: 'upload' });
    setTimeout(() => {
      const newRecord = {
        id: records.length + 1,
        title: uploadData.title,
        type: uploadData.type,
        date: uploadData.date,
        provider: user?.firstName + ' ' + user?.lastName,
        description: uploadData.description,
        fileSize: '1.0 MB',
        uploadDate: new Date().toISOString().split('T')[0],
        status: 'reviewed',
      };

      setRecords([newRecord, ...records]);
      setUploadData({ title: '', type: 'lab_result', description: '', date: new Date().toISOString().split('T')[0] });
      setIsUploadOpen(false);
      toast.success('Record uploaded successfully!', { id: 'upload' });
    }, 1000);
  };

  const handleDeleteRecord = (recordId) => {
    toast.loading('Deleting record...', { id: 'delete' });
    setTimeout(() => {
      setRecords((prev) => prev.filter((r) => r.id !== recordId));
      setIsModalOpen(false);
      setSelectedRecord(null);
      toast.success('Record deleted successfully!', { id: 'delete' });
    }, 800);
  };

  const handleDownloadRecord = (record) => {
    toast.success(`Downloading ${record.title}...`, { id: 'download' });
    // In a real app, this would trigger file download
  };

  return (
    <DashboardLayout>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold text-gray-900 dark:text-white">Medical Records</h1>
            <p className="text-gray-600 dark:text-gray-400 mt-2">Access and manage your medical records</p>
          </div>
          <button
            onClick={() => setIsUploadOpen(true)}
            className="btn-primary"
          >
            + Upload Record
          </button>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="card">
            <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Total Records</p>
            <p className="text-3xl font-bold text-gray-900 dark:text-white mt-2">{records.length}</p>
          </div>
          <div className="card">
            <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Lab Results</p>
            <p className="text-3xl font-bold text-blue-600 dark:text-blue-400 mt-2">{records.filter((r) => r.type === 'lab_result').length}</p>
          </div>
          <div className="card">
            <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Active Prescriptions</p>
            <p className="text-3xl font-bold text-green-600 dark:text-green-400 mt-2">{records.filter((r) => r.type === 'prescription' && r.status === 'active').length}</p>
          </div>
          <div className="card">
            <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Imaging Studies</p>
            <p className="text-3xl font-bold text-purple-600 dark:text-purple-400 mt-2">{records.filter((r) => r.type === 'xray' || r.type === 'imaging').length}</p>
          </div>
        </div>

        {/* Filters */}
        <div className="card">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Search Records</label>
              <input
                type="text"
                placeholder="Search by title, provider, or description..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Record Type</label>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white"
              >
                <option value="all">All Records</option>
                {Object.entries(recordTypes).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Records Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredRecords.length > 0 ? (
            filteredRecords.map((record) => {
              const recordType = recordTypes[record.type];
              return (
                <div
                  key={record.id}
                  className="card cursor-pointer hover:shadow-elevation transition"
                  onClick={() => {
                    setSelectedRecord(record);
                    setIsModalOpen(true);
                  }}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="text-4xl">{recordType.icon}</div>
                    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${getStatusColor(record.status)}`}>
                      {record.status.charAt(0).toUpperCase() + record.status.slice(1)}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">{record.title}</h3>
                  <p className="text-gray-600 dark:text-gray-400 text-sm mb-3 line-clamp-2">{record.description}</p>
                  <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400 border-t border-gray-200 dark:border-gray-700 pt-3">
                    <div className="flex justify-between">
                      <span>Provider:</span>
                      <span className="font-medium">{record.provider}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Date:</span>
                      <span className="font-medium">{record.date}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Size:</span>
                      <span className="font-medium">{record.fileSize}</span>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="col-span-full text-center py-12">
              <p className="text-gray-500 dark:text-gray-400 text-lg">No records found</p>
              <p className="text-gray-400 dark:text-gray-500 text-sm mt-1">Try adjusting your search or filters</p>
            </div>
          )}
        </div>
      </div>

      {/* Record Detail Modal */}
      {isModalOpen && selectedRecord && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="sticky top-0 flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-slate-800">
              <div className="flex items-center gap-3">
                <span className="text-4xl">{recordTypes[selectedRecord.type].icon}</span>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{selectedRecord.title}</h2>
              </div>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setSelectedRecord(null);
                }}
                className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 text-2xl"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-6">
              {/* Status Badge */}
              <div>
                <span className={`inline-flex items-center px-4 py-2 rounded-full text-sm font-medium ${getStatusColor(selectedRecord.status)}`}>
                  {selectedRecord.status.charAt(0).toUpperCase() + selectedRecord.status.slice(1)}
                </span>
              </div>

              {/* Record Information */}
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">Record Type</p>
                  <p className="text-lg font-medium text-gray-900 dark:text-white">{recordTypes[selectedRecord.type].label}</p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">Service Date</p>
                    <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedRecord.date}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">Upload Date</p>
                    <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedRecord.uploadDate}</p>
                  </div>
                </div>

                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">Provider</p>
                  <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedRecord.provider}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">Description</p>
                  <p className="text-gray-700 dark:text-gray-300">{selectedRecord.description}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-1">File Size</p>
                  <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedRecord.fileSize}</p>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="sticky bottom-0 flex gap-3 p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-slate-700">
              <button
                onClick={() => handleDownloadRecord(selectedRecord)}
                className="flex-1 btn-primary"
              >
                Download
              </button>
              <button
                onClick={() => handleDeleteRecord(selectedRecord.id)}
                className="flex-1 px-4 py-2 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition"
              >
                Delete
              </button>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setSelectedRecord(null);
                }}
                className="flex-1 btn-outline"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {isUploadOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-xl w-full">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Upload Medical Record</h2>
              <button
                onClick={() => setIsUploadOpen(false)}
                className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 text-2xl"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Record Title *</label>
                <input
                  type="text"
                  value={uploadData.title}
                  onChange={(e) => setUploadData({ ...uploadData, title: e.target.value })}
                  placeholder="e.g., Blood Test Results"
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Record Type *</label>
                <select
                  value={uploadData.type}
                  onChange={(e) => setUploadData({ ...uploadData, type: e.target.value })}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white"
                >
                  {Object.entries(recordTypes).map(([key, val]) => (
                    <option key={key} value={key}>
                      {val.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Date of Record *</label>
                <input
                  type="date"
                  value={uploadData.date}
                  onChange={(e) => setUploadData({ ...uploadData, date: e.target.value })}
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Description</label>
                <textarea
                  value={uploadData.description}
                  onChange={(e) => setUploadData({ ...uploadData, description: e.target.value })}
                  placeholder="Add any additional details about this record..."
                  rows="4"
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 resize-none"
                />
              </div>

              <div className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-6 text-center cursor-pointer hover:border-primary-500 dark:hover:border-primary-400 transition">
                <p className="text-gray-600 dark:text-gray-400">📎 Click to upload file or drag and drop</p>
                <p className="text-sm text-gray-500 dark:text-gray-500 mt-1">PDF, Images, or Documents up to 10MB</p>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex gap-3 p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-slate-700">
              <button
                onClick={() => setIsUploadOpen(false)}
                className="flex-1 btn-outline"
              >
                Cancel
              </button>
              <button
                onClick={handleUploadRecord}
                className="flex-1 btn-primary"
              >
                Upload Record
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
