'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { useState } from 'react';
import toast from 'react-hot-toast';
import Link from 'next/link';

/**
 * Comprehensive Invoices Management Page
 * Supports: View, Search, Filter, Download, Pay, Cancel operations
 */
export default function InvoicesPage() {
  const { user } = useAuth();
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Mock invoice data - Replace with API call
  const [invoices, setInvoices] = useState([
    {
      id: 'INV-2026-001',
      date: '2026-05-10',
      dueDate: '2026-06-10',
      amount: 1250.00,
      status: 'paid',
      patientName: 'John Doe',
      provider: 'Dr. Sarah Johnson',
      description: 'Office Visit + Lab Work',
      paymentDate: '2026-05-15',
    },
    {
      id: 'INV-2026-002',
      date: '2026-05-05',
      dueDate: '2026-06-05',
      amount: 450.50,
      status: 'pending',
      patientName: 'Jane Smith',
      provider: 'Dr. Michael Chen',
      description: 'Consultation + X-Ray',
      paymentDate: null,
    },
    {
      id: 'INV-2026-003',
      date: '2026-04-28',
      dueDate: '2026-05-28',
      amount: 875.00,
      status: 'overdue',
      patientName: 'Robert Johnson',
      provider: 'Dr. Emily Williams',
      description: 'Surgery Consultation',
      paymentDate: null,
    },
    {
      id: 'INV-2026-004',
      date: '2026-04-15',
      dueDate: '2026-05-15',
      amount: 320.75,
      status: 'pending',
      patientName: 'Maria Garcia',
      provider: 'Dr. James Wilson',
      description: 'Physical Therapy Session',
      paymentDate: null,
    },
    {
      id: 'INV-2026-005',
      date: '2026-03-20',
      dueDate: '2026-04-20',
      amount: 2150.00,
      status: 'paid',
      patientName: 'David Lee',
      provider: 'Hospital - Emergency',
      description: 'Emergency Department Visit',
      paymentDate: '2026-04-18',
    },
  ]);

  const filteredInvoices = invoices.filter((invoice) => {
    const matchesStatus = filterStatus === 'all' || invoice.status === filterStatus;
    const matchesSearch =
      invoice.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      invoice.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      invoice.provider.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const getStatusColor = (status) => {
    switch (status) {
      case 'paid':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
      case 'pending':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200';
      case 'overdue':
        return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
      case 'cancelled':
        return 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
    }
  };

  const getStatusLabel = (status) => {
    return status.charAt(0).toUpperCase() + status.slice(1);
  };

  const handlePayInvoice = (invoice) => {
    toast.loading('Processing payment...', { id: 'payment' });
    setTimeout(() => {
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === invoice.id ? { ...inv, status: 'paid', paymentDate: new Date().toISOString().split('T')[0] } : inv
        )
      );
      setSelectedInvoice(null);
      setIsModalOpen(false);
      toast.success(`Invoice ${invoice.id} paid successfully!`, { id: 'payment' });
    }, 1500);
  };

  const handleCancelInvoice = (invoice) => {
    if (invoice.status === 'paid') {
      toast.error('Cannot cancel a paid invoice', { id: 'cancel' });
      return;
    }
    toast.loading('Cancelling invoice...', { id: 'cancel' });
    setTimeout(() => {
      setInvoices((prev) =>
        prev.map((inv) => (inv.id === invoice.id ? { ...inv, status: 'cancelled' } : inv))
      );
      setSelectedInvoice(null);
      setIsModalOpen(false);
      toast.success(`Invoice ${invoice.id} cancelled!`, { id: 'cancel' });
    }, 1000);
  };

  const handleDownloadInvoice = (invoice) => {
    toast.success(`Downloading invoice ${invoice.id}...`, { id: 'download' });
    // In a real app, this would trigger PDF download
  };

  const totalAmount = invoices.reduce((sum, inv) => sum + inv.amount, 0);
  const paidAmount = invoices.filter((inv) => inv.status === 'paid').reduce((sum, inv) => sum + inv.amount, 0);
  const pendingAmount = invoices
    .filter((inv) => inv.status === 'pending' || inv.status === 'overdue')
    .reduce((sum, inv) => sum + inv.amount, 0);

  return (
    <DashboardLayout>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white">Invoices & Billing</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Manage your invoices and payment history</p>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="card">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Total Amount</p>
                <p className="text-3xl font-bold text-gray-900 dark:text-white mt-2">${totalAmount.toFixed(2)}</p>
              </div>
              <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center text-2xl">
                💰
              </div>
            </div>
          </div>

          <div className="card">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Paid</p>
                <p className="text-3xl font-bold text-green-600 dark:text-green-400 mt-2">${paidAmount.toFixed(2)}</p>
              </div>
              <div className="w-12 h-12 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center text-2xl">
                ✓
              </div>
            </div>
          </div>

          <div className="card">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">Pending</p>
                <p className="text-3xl font-bold text-orange-600 dark:text-orange-400 mt-2">${pendingAmount.toFixed(2)}</p>
              </div>
              <div className="w-12 h-12 bg-orange-100 dark:bg-orange-900 rounded-lg flex items-center justify-center text-2xl">
                ⏱️
              </div>
            </div>
          </div>
        </div>

        {/* Filters and Search */}
        <div className="card">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Search Invoices</label>
              <input
                type="text"
                placeholder="Search by ID, patient, or provider..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Status Filter</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white"
              >
                <option value="all">All Invoices</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="overdue">Overdue</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
        </div>

        {/* Invoices Table */}
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700">
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Invoice ID</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Patient</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Provider</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Amount</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Due Date</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Status</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredInvoices.length > 0 ? (
                filteredInvoices.map((invoice) => (
                  <tr
                    key={invoice.id}
                    className="border-b border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-slate-800 transition"
                  >
                    <td className="px-6 py-4 text-sm font-medium text-gray-900 dark:text-white">{invoice.id}</td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">{invoice.patientName}</td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">{invoice.provider}</td>
                    <td className="px-6 py-4 text-sm font-semibold text-gray-900 dark:text-white">
                      ${invoice.amount.toFixed(2)}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">{invoice.dueDate}</td>
                    <td className="px-6 py-4 text-sm">
                      <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${getStatusColor(invoice.status)}`}>
                        {getStatusLabel(invoice.status)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm space-x-2">
                      <button
                        onClick={() => {
                          setSelectedInvoice(invoice);
                          setIsModalOpen(true);
                        }}
                        className="text-primary-600 dark:text-primary-400 hover:underline font-medium"
                      >
                        View
                      </button>
                      <button
                        onClick={() => handleDownloadInvoice(invoice)}
                        className="text-secondary-600 dark:text-secondary-400 hover:underline font-medium"
                      >
                        Download
                      </button>
                      {(invoice.status === 'pending' || invoice.status === 'overdue') && (
                        <button
                          onClick={() => handlePayInvoice(invoice)}
                          className="text-green-600 dark:text-green-400 hover:underline font-medium"
                        >
                          Pay
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    No invoices found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice Detail Modal */}
      {isModalOpen && selectedInvoice && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="sticky top-0 flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-slate-800">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Invoice Details</h2>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setSelectedInvoice(null);
                }}
                className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 text-2xl"
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-6">
              {/* Invoice Header */}
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Invoice #{selectedInvoice.id}</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Issue Date</p>
                    <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedInvoice.date}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Due Date</p>
                    <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedInvoice.dueDate}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Patient</p>
                    <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedInvoice.patientName}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Provider</p>
                    <p className="text-lg font-medium text-gray-900 dark:text-white">{selectedInvoice.provider}</p>
                  </div>
                </div>
              </div>

              {/* Services */}
              <div>
                <h4 className="font-semibold text-gray-900 dark:text-white mb-3">Services</h4>
                <div className="bg-gray-50 dark:bg-slate-700 p-4 rounded-lg">
                  <p className="text-gray-700 dark:text-gray-300">{selectedInvoice.description}</p>
                </div>
              </div>

              {/* Amount Summary */}
              <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-gray-600 dark:text-gray-400">Subtotal:</span>
                  <span className="font-medium text-gray-900 dark:text-white">${selectedInvoice.amount.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-gray-600 dark:text-gray-400">Tax (10%):</span>
                  <span className="font-medium text-gray-900 dark:text-white">${(selectedInvoice.amount * 0.1).toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-gray-200 dark:border-gray-700">
                  <span className="font-semibold text-gray-900 dark:text-white">Total Due:</span>
                  <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">
                    ${(selectedInvoice.amount * 1.1).toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Status */}
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">Current Status</p>
                <div className={`inline-flex items-center px-4 py-2 rounded-full text-sm font-medium ${getStatusColor(selectedInvoice.status)}`}>
                  {getStatusLabel(selectedInvoice.status)}
                </div>
              </div>

              {selectedInvoice.paymentDate && (
                <div>
                  <p className="text-sm text-gray-600 dark:text-gray-400">Payment Date</p>
                  <p className="font-medium text-gray-900 dark:text-white">{selectedInvoice.paymentDate}</p>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="sticky bottom-0 flex gap-3 p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-slate-700">
              {(selectedInvoice.status === 'pending' || selectedInvoice.status === 'overdue') && (
                <button
                  onClick={() => handlePayInvoice(selectedInvoice)}
                  className="flex-1 btn-primary"
                >
                  Pay Invoice
                </button>
              )}
              <button
                onClick={() => handleDownloadInvoice(selectedInvoice)}
                className="flex-1 btn-secondary"
              >
                Download PDF
              </button>
              {(selectedInvoice.status === 'pending' || selectedInvoice.status === 'overdue') && (
                <button
                  onClick={() => handleCancelInvoice(selectedInvoice)}
                  className="flex-1 px-4 py-2 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                >
                  Cancel
                </button>
              )}
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  setSelectedInvoice(null);
                }}
                className="flex-1 btn-outline"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
