'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { ROLES } from '@/lib/constants';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Calendar, FileText, MessageSquare, User, LogOut, CreditCard, Clock, CheckCircle2, AlertCircle, Download } from 'lucide-react';
import Link from 'next/link';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

export default function PatientDashboardPage() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [appointments, setAppointments] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [chatHistory, setChatHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showChatbot, setShowChatbot] = useState(false);
  const [chatMessage, setChatMessage] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);

  // Fetch appointments
  const fetchAppointments = async () => {
    try {
      const response = await axios.get(`/api/appointments?patientId=${user?.id}`);
      setAppointments(response.data.data || []);
    } catch (error) {
      console.error('Failed to fetch appointments', error);
      // Use mock data on error
      const mockAppointments = JSON.parse(localStorage.getItem('appointmentHistory') || '[]');
      setAppointments(mockAppointments);
    }
  };

  // Fetch invoices
  const fetchInvoices = async () => {
    try {
      const response = await axios.get(`/api/invoices?patientId=${user?.id}`);
      setInvoices(response.data.data || []);
    } catch (error) {
      console.error('Failed to fetch invoices', error);
    }
  };

  // Fetch chat history
  const fetchChatHistory = async () => {
    try {
      const response = await axios.get(`/api/chat?userId=${user?.id}&userRole=patient&limit=10`);
      setChatHistory(response.data.data || []);
    } catch (error) {
      console.error('Failed to fetch chat history', error);
    }
  };

  useEffect(() => {
    if (user?.id) {
      fetchAppointments();
      fetchInvoices();
      fetchChatHistory();
    }
  }, [user]);

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!chatMessage.trim()) return;

    setIsSendingChat(true);
    try {
      const response = await axios.post('/api/chat', {
        userId: user?.id,
        userRole: 'patient',
        message: chatMessage,
      });

      if (response.data.success) {
        setChatHistory([response.data.data, ...chatHistory]);
        setChatMessage('');
        toast.success('Message sent!');
      }
    } catch (error) {
      toast.error('Failed to send message');
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleDownloadInvoice = async (invoice) => {
    try {
      const element = document.createElement('div');
      element.innerHTML = `
        <div style="font-family: Arial, sans-serif; padding: 20px; max-width: 800px;">
          <h2 style="text-align: center; margin-bottom: 30px;">INVOICE</h2>
          <div style="display: grid; grid-template-columns: 1fr 1fr; margin-bottom: 30px;">
            <div>
              <p><strong>Invoice Number:</strong> ${invoice.invoiceNumber}</p>
              <p><strong>Date:</strong> ${invoice.createdAt}</p>
              <p><strong>Due Date:</strong> ${invoice.dueDate}</p>
            </div>
            <div style="text-align: right;">
              <p><strong>Status:</strong> <span style="color: ${invoice.status === 'paid' ? 'green' : 'orange'}">${invoice.status.toUpperCase()}</span></p>
            </div>
          </div>
          
          <div style="margin-bottom: 30px; border-top: 1px solid #ddd; padding-top: 20px;">
            <h3>Bill To:</h3>
            <p><strong>${invoice.patientName}</strong></p>
          </div>
          
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 30px;">
            <thead>
              <tr style="background-color: #f0f0f0; border-bottom: 2px solid #333;">
                <th style="text-align: left; padding: 10px;">Description</th>
                <th style="text-align: right; padding: 10px;">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom: 1px solid #ddd;">
                <td style="padding: 10px;">${invoice.description}</td>
                <td style="text-align: right; padding: 10px;">$${invoice.amount.toFixed(2)}</td>
              </tr>
              <tr style="background-color: #f9f9f9; font-weight: bold; border-top: 2px solid #333;">
                <td style="padding: 10px;">Total</td>
                <td style="text-align: right; padding: 10px;">$${invoice.amount.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          
          <div style="border-top: 1px solid #ddd; padding-top: 20px; text-align: center; color: #666; font-size: 12px;">
            <p>Thank you for your business. If you have any questions, please contact our billing team.</p>
            <p>Phone: (555) 456-7890 | Email: billing@medsync.com</p>
          </div>
        </div>
      `;

      const canvas = await html2canvas(element, { scale: 2 });
      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgData = canvas.toDataURL('image/png');
      pdf.addImage(imgData, 'PNG', 10, 10, 190, 277);
      pdf.save(`invoice-${invoice.invoiceNumber}.pdf`);
      toast.success('Invoice downloaded successfully!');
    } catch (error) {
      toast.error('Failed to download invoice');
    }
  };

  const handleLogout = () => {
    logout();
    router.push('/login');
  };

  const stats = [
    { label: 'Total Appointments', value: appointments.length, icon: Calendar, color: 'blue' },
    { label: 'Outstanding Balance', value: `$${invoices.filter(inv => inv.status === 'pending').reduce((sum, inv) => sum + inv.amount, 0).toFixed(2)}`, icon: CreditCard, color: 'orange' },
    { label: 'Paid Invoices', value: invoices.filter(inv => inv.status === 'paid').length, icon: CheckCircle2, color: 'green' },
    { label: 'Chat Messages', value: chatHistory.length, icon: MessageSquare, color: 'purple' },
  ];

  const tabContent = {
    overview: (
      <div className="space-y-8">
        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {stats.map((stat, idx) => {
            const Icon = stat.icon;
            const colorClasses = {
              blue: 'bg-blue-100 text-blue-600',
              orange: 'bg-orange-100 text-orange-600',
              green: 'bg-green-100 text-green-600',
              purple: 'bg-purple-100 text-purple-600',
            };
            return (
              <div key={idx} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 hover:shadow-lg transition-shadow">
                <div className={`w-12 h-12 ${colorClasses[stat.color]} rounded-lg flex items-center justify-center mb-4`}>
                  <Icon className="w-6 h-6" />
                </div>
                <p className="text-gray-600 dark:text-gray-400 text-sm font-medium">{stat.label}</p>
                <p className="text-3xl font-bold text-gray-900 dark:text-white mt-2">{stat.value}</p>
              </div>
            );
          })}
        </div>

        {/* Upcoming Appointments */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white">Upcoming Appointments</h3>
            <Link href="/appointments/book" className="text-indigo-600 hover:text-indigo-700 font-medium">+ New</Link>
          </div>
          {appointments.filter(apt => apt.status === 'scheduled').length > 0 ? (
            <div className="space-y-3">
              {appointments.filter(apt => apt.status === 'scheduled').slice(0, 3).map((apt) => (
                <div key={apt.id} className="border-l-4 border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20 p-4 rounded">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-semibold text-gray-900 dark:text-white">{apt.doctorName}</p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{apt.reasonForVisit}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-gray-900 dark:text-white">{apt.date}</p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{apt.time}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-600 dark:text-gray-400">No upcoming appointments. <Link href="/appointments/book" className="text-indigo-600 hover:underline">Book one now</Link></p>
          )}
        </div>

        {/* Recent Invoices */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white">Recent Invoices</h3>
            <Link href="#invoices-tab" onClick={() => setActiveTab('invoices')} className="text-indigo-600 hover:text-indigo-700 font-medium">View All</Link>
          </div>
          {invoices.length > 0 ? (
            <div className="space-y-3">
              {invoices.slice(0, 3).map((invoice) => (
                <div key={invoice.id} className="flex justify-between items-center p-4 border border-gray-200 dark:border-gray-700 rounded hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">{invoice.invoiceNumber}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{invoice.createdAt}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-gray-900 dark:text-white">${invoice.amount.toFixed(2)}</p>
                    <span className={`text-xs px-2 py-1 rounded-full ${invoice.status === 'paid' ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100' : 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-100'}`}>
                      {invoice.status.toUpperCase()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-600 dark:text-gray-400">No invoices yet.</p>
          )}
        </div>
      </div>
    ),

    appointments: (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h3 className="text-2xl font-bold text-gray-900 dark:text-white">My Appointments</h3>
          <Link href="/appointments/book" className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition-colors">+ Book Appointment</Link>
        </div>

        {appointments.length > 0 ? (
          <div className="space-y-4">
            {appointments.map((apt) => (
              <div key={apt.id} className="bg-white dark:bg-gray-800 rounded-lg shadow p-6 border-l-4" style={{ borderColor: apt.status === 'completed' ? '#10b981' : apt.status === 'scheduled' ? '#3b82f6' : '#ef4444' }}>
                <div className="grid md:grid-cols-4 gap-4">
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Doctor</p>
                    <p className="font-semibold text-gray-900 dark:text-white">{apt.doctorName}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Date & Time</p>
                    <p className="font-semibold text-gray-900 dark:text-white">{apt.date} {apt.time}</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Reason</p>
                    <p className="font-semibold text-gray-900 dark:text-white text-sm">{apt.reasonForVisit}</p>
                  </div>
                  <div className="text-right">
                    <span className={`px-3 py-1 rounded-full text-sm font-semibold ${
                      apt.status === 'completed' ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100' :
                      apt.status === 'scheduled' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100' :
                      'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100'
                    }`}>
                      {apt.status.charAt(0).toUpperCase() + apt.status.slice(1)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-12 text-center">
            <Calendar className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-600 dark:text-gray-400 mb-4">No appointments booked yet</p>
            <Link href="/appointments/book" className="inline-block bg-indigo-600 text-white px-6 py-2 rounded-lg hover:bg-indigo-700 transition-colors">Book Your First Appointment</Link>
          </div>
        )}
      </div>
    ),

    invoices: (
      <div className="space-y-6">
        <h3 className="text-2xl font-bold text-gray-900 dark:text-white">My Invoices</h3>

        {invoices.length > 0 ? (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-600">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Invoice #</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Date</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Amount</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Status</th>
                  <th className="px-6 py-4 text-right text-sm font-semibold text-gray-900 dark:text-white">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <td className="px-6 py-4 text-sm font-semibold text-gray-900 dark:text-white">{invoice.invoiceNumber}</td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400">{invoice.createdAt}</td>
                    <td className="px-6 py-4 text-sm font-semibold text-gray-900 dark:text-white">${invoice.amount.toFixed(2)}</td>
                    <td className="px-6 py-4">
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold ${invoice.status === 'paid' ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100' : 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-100'}`}>
                        {invoice.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button onClick={() => handleDownloadInvoice(invoice)} className="text-indigo-600 hover:text-indigo-700 font-medium flex items-center justify-end gap-1">
                        <Download className="w-4 h-4" /> Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-12 text-center">
            <FileText className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-600 dark:text-gray-400">No invoices yet</p>
          </div>
        )}
      </div>
    ),

    account: (
      <div className="space-y-6">
        <h3 className="text-2xl font-bold text-gray-900 dark:text-white">Account Information</h3>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
          <div className="space-y-4">
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-medium text-gray-600 dark:text-gray-400">First Name</label>
                <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">{user?.firstName}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600 dark:text-gray-400">Last Name</label>
                <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">{user?.lastName || 'N/A'}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600 dark:text-gray-400">Email</label>
                <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">{user?.email}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600 dark:text-gray-400">Phone</label>
                <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">{user?.phone || 'Not set'}</p>
              </div>
            </div>
            <div className="pt-6 border-t border-gray-200 dark:border-gray-700">
              <Link href="/patient/manage" className="text-indigo-600 hover:text-indigo-700 font-medium">Edit Profile &rarr;</Link>
            </div>
          </div>
        </div>
      </div>
    ),

    support: (
      <div className="space-y-6">
        <h3 className="text-2xl font-bold text-gray-900 dark:text-white">Support Information</h3>
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900 rounded-lg flex items-center justify-center">
                <Phone className="w-6 h-6 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <h4 className="font-semibold text-gray-900 dark:text-white mb-2">Receptionist Contact</h4>
                <p className="text-gray-600 dark:text-gray-400 text-sm">For appointment confirmation or rescheduling</p>
                <p className="text-lg font-bold text-blue-600 dark:text-blue-400 mt-2">(555) 345-6789</p>
              </div>
            </div>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-green-100 dark:bg-green-900 rounded-lg flex items-center justify-center">
                <MessageSquare className="w-6 h-6 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <h4 className="font-semibold text-gray-900 dark:text-white mb-2">Healthcare Chatbot</h4>
                <p className="text-gray-600 dark:text-gray-400 text-sm">Get health guidance and support</p>
                <button onClick={() => setShowChatbot(!showChatbot)} className="text-lg font-bold text-green-600 dark:text-green-400 mt-2 hover:underline">Chat Now &rarr;</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
  };

  return (
    <DashboardLayout requiredRoles={[ROLES.PATIENT]}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-4xl font-bold text-gray-900 dark:text-white">Patient Dashboard</h1>
            <p className="text-gray-600 dark:text-gray-400 mt-2">Welcome back, {user?.firstName}!</p>
          </div>
          <button onClick={handleLogout} className="flex items-center gap-2 px-4 py-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors">
            <LogOut className="w-5 h-5" />
            <span>Logout</span>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-gray-200 dark:border-gray-700 overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview', icon: '📊' },
            { id: 'appointments', label: 'Appointments', icon: '📅' },
            { id: 'invoices', label: 'Invoices', icon: '📄' },
            { id: 'account', label: 'Account', icon: '👤' },
            { id: 'support', label: 'Support', icon: '💬' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-3 font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <span className="mr-2">{tab.icon}</span>{tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {tabContent[activeTab]}

        {/* Chatbot Modal */}
        {showChatbot && (
          <div className="fixed bottom-8 right-8 w-96 bg-white dark:bg-gray-800 rounded-lg shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col h-96 z-50">
            <div className="bg-indigo-600 text-white p-4 rounded-t-lg flex justify-between items-center">
              <h3 className="font-bold">Healthcare Support Assistant</h3>
              <button onClick={() => setShowChatbot(false)} className="text-white hover:text-gray-200">✕</button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {chatHistory.map((msg) => (
                <div key={msg.id}>
                  <div className="mb-2">
                    <p className="text-xs font-semibold text-indigo-600">You:</p>
                    <p className="text-sm text-gray-900 dark:text-white bg-gray-100 dark:bg-gray-700 p-2 rounded">{msg.message}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-400">Assistant:</p>
                    <p className="text-sm text-gray-900 dark:text-white bg-indigo-100 dark:bg-indigo-900/30 p-2 rounded">{msg.response}</p>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleSendChat} className="border-t border-gray-200 dark:border-gray-700 p-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={chatMessage}
                  onChange={(e) => setChatMessage(e.target.value)}
                  placeholder="Type your question..."
                  className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button type="submit" disabled={isSendingChat} className="bg-indigo-600 text-white px-3 py-2 rounded hover:bg-indigo-700 disabled:opacity-50 text-sm font-medium">
                  Send
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Upcoming Appointments */}
          <div className="lg:col-span-2 card">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-gray-900">Upcoming Appointments</h2>
              <button className="btn-primary text-sm">+ Book Appointment</button>
            </div>
            {upcomingAppointments.length > 0 ? (
              <div className="space-y-4">
                {upcomingAppointments.map((apt) => (
                  <div key={apt.id} className="p-4 bg-gray-50 rounded-lg hover:bg-gray-100 transition">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-semibold text-gray-900">{apt.doctor}</p>
                        <p className="text-sm text-gray-600">{apt.type}</p>
                        <div className="flex gap-4 mt-2 text-sm text-gray-500">
                          <span>📅 {apt.date}</span>
                          <span>🕐 {apt.time}</span>
                        </div>
                      </div>
                      <button className="btn-outline text-sm py-1 px-3">View Details</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-gray-600">No upcoming appointments</p>
                <button className="btn-primary mt-4">Book Appointment</button>
              </div>
            )}
          </div>

          {/* Quick Actions */}
          <div className="card">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Quick Actions</h2>
            <div className="space-y-3">
              <button className="w-full btn-primary justify-start text-left">
                📅 Book Appointment
              </button>
              <button className="w-full btn-outline justify-start text-left">
                📋 View Medical Records
              </button>
              <button className="w-full btn-outline justify-start text-left">
                💊 Active Prescriptions
              </button>
              <button className="w-full btn-outline justify-start text-left">
                💬 Ask MedBot
              </button>
            </div>
          </div>
        </div>

        {/* Recent Invoices */}
        <div className="card">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-bold text-gray-900">Recent Invoices</h2>
            <a href="#" className="text-primary-600 hover:text-primary-700 text-sm font-semibold">View All</a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">Date</th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">Amount</th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">Status</th>
                  <th className="text-left py-3 px-4 text-sm font-semibold text-gray-600">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentInvoices.map((invoice) => (
                  <tr key={invoice.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-4 px-4 text-sm text-gray-900">{invoice.date}</td>
                    <td className="py-4 px-4 text-sm font-semibold text-gray-900">{invoice.amount}</td>
                    <td className="py-4 px-4 text-sm">
                      <span
                        className={`badge ${
                          invoice.status === 'Paid' ? 'badge-success' : 'badge-warning'
                        }`}
                      >
                        {invoice.status}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-sm">
                      <button className="text-primary-600 hover:text-primary-700 font-medium">View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Health Tips */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { icon: '💧', title: 'Stay Hydrated', desc: 'Drink at least 8 glasses of water daily' },
            { icon: '🏃', title: 'Daily Exercise', desc: 'Aim for 30 minutes of moderate activity' },
            { icon: '😴', title: 'Good Sleep', desc: 'Get 7-9 hours of quality sleep each night' },
          ].map((tip, idx) => (
            <div key={idx} className="card text-center">
              <div className="text-4xl mb-4">{tip.icon}</div>
              <h3 className="font-semibold text-gray-900 mb-2">{tip.title}</h3>
              <p className="text-sm text-gray-600">{tip.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
