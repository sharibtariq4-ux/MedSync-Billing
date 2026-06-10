'use client';

import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';

/**
 * MedBot AI Chatbot Interface
 * Real-time chat with medical AI assistant
 */
export default function ChatbotPage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState([
    {
      id: 1,
      type: 'bot',
      text: `Hello! 👋 I'm MedBot, your AI medical assistant. I'm here to help answer health-related questions, provide information about your appointments, and assist with general medical inquiries. How can I help you today?`,
      timestamp: new Date(Date.now() - 300000),
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('chat');
  const messagesEndRef = useRef(null);

  // Mock AI responses
  const botResponses = {
    appointment: 'You have an upcoming appointment with Dr. Sarah Johnson on May 15, 2026 at 10:00 AM. Would you like to reschedule or cancel?',
    prescription: 'Your active prescriptions include Amoxicillin 500mg (take twice daily) and Metformin 1000mg (take once daily). Remember to take them with food.',
    billing: 'You have one pending invoice (INV-2026-002) for $450.50 due on June 5, 2026. Would you like me to help you make a payment?',
    symptoms: 'I can provide information about common symptoms, but please consult with a healthcare professional for diagnosis. What symptoms are you experiencing?',
    medication: 'Would you like information about side effects, interactions, or proper usage of a specific medication?',
    default: 'I understand. Let me help you with that. Could you provide more details or specify what you need assistance with?',
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const generateBotResponse = (userMessage) => {
    const lowerMessage = userMessage.toLowerCase();

    if (lowerMessage.includes('appointment')) return botResponses.appointment;
    if (lowerMessage.includes('prescription') || lowerMessage.includes('medication')) return botResponses.prescription;
    if (lowerMessage.includes('bill') || lowerMessage.includes('invoice') || lowerMessage.includes('payment')) return botResponses.billing;
    if (lowerMessage.includes('symptom') || lowerMessage.includes('feel')) return botResponses.symptoms;
    if (lowerMessage.includes('medicine') || lowerMessage.includes('drug')) return botResponses.medication;

    return botResponses.default;
  };

  const handleSendMessage = () => {
    if (!inputValue.trim()) return;

    const userMessage = {
      id: messages.length + 1,
      type: 'user',
      text: inputValue,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);

    // Simulate bot thinking and response
    setTimeout(() => {
      const botResponse = {
        id: messages.length + 2,
        type: 'bot',
        text: generateBotResponse(inputValue),
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, botResponse]);
      setIsLoading(false);
    }, 1200);
  };

  const handleQuickQuestion = (question) => {
    setInputValue(question);
    const userMessage = {
      id: messages.length + 1,
      type: 'user',
      text: question,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setIsLoading(true);

    setTimeout(() => {
      const botResponse = {
        id: messages.length + 2,
        type: 'bot',
        text: generateBotResponse(question),
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, botResponse]);
      setIsLoading(false);
    }, 1200);
  };

  const clearChat = () => {
    if (confirm('Clear all chat history?')) {
      setMessages([
        {
          id: 1,
          type: 'bot',
          text: `Hello again! 👋 I'm MedBot. How can I assist you today?`,
          timestamp: new Date(),
        },
      ]);
      toast.success('Chat cleared');
    }
  };

  const downloadChat = () => {
    const chatText = messages
      .map((msg) => `[${msg.timestamp.toLocaleTimeString()}] ${msg.type === 'user' ? 'You' : 'MedBot'}: ${msg.text}`)
      .join('\n\n');

    const element = document.createElement('a');
    element.setAttribute('href', 'data:text/plain;charset=utf-8,' + encodeURIComponent(chatText));
    element.setAttribute('download', `medbot-chat-${new Date().toISOString().split('T')[0]}.txt`);
    element.style.display = 'none';
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    toast.success('Chat downloaded');
  };

  return (
    <DashboardLayout>
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white">MedBot AI Assistant</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">Get instant answers to your medical questions</p>
        </div>

        {/* Chat Interface */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-h-[600px]">
          {/* Main Chat Area */}
          <div className="lg:col-span-3 card flex flex-col">
            {/* Tab Navigation */}
            <div className="flex gap-4 border-b border-gray-200 dark:border-gray-700 mb-4">
              <button
                onClick={() => setActiveTab('chat')}
                className={`pb-3 px-4 font-medium border-b-2 transition ${
                  activeTab === 'chat'
                    ? 'text-primary-600 dark:text-primary-400 border-primary-600 dark:border-primary-400'
                    : 'text-gray-600 dark:text-gray-400 border-transparent hover:text-gray-900 dark:hover:text-gray-300'
                }`}
              >
                💬 Chat
              </button>
              <button
                onClick={() => setActiveTab('faq')}
                className={`pb-3 px-4 font-medium border-b-2 transition ${
                  activeTab === 'faq'
                    ? 'text-primary-600 dark:text-primary-400 border-primary-600 dark:border-primary-400'
                    : 'text-gray-600 dark:text-gray-400 border-transparent hover:text-gray-900 dark:hover:text-gray-300'
                }`}
              >
                ❓ FAQ
              </button>
            </div>

            {/* Chat Tab */}
            {activeTab === 'chat' && (
              <>
                {/* Messages Container */}
                <div className="flex-1 overflow-y-auto space-y-4 mb-4 px-2">
                  {messages.map((message) => (
                    <div key={message.id} className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-xs lg:max-w-md px-4 py-3 rounded-lg ${
                          message.type === 'user'
                            ? 'bg-primary-600 dark:bg-primary-500 text-white rounded-br-none'
                            : 'bg-gray-100 dark:bg-slate-700 text-gray-900 dark:text-white rounded-bl-none border border-gray-200 dark:border-gray-600'
                        }`}
                      >
                        <p className="text-sm">{message.text}</p>
                        <p className={`text-xs mt-1 ${message.type === 'user' ? 'text-primary-100' : 'text-gray-500 dark:text-gray-400'}`}>
                          {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>
                  ))}

                  {isLoading && (
                    <div className="flex justify-start">
                      <div className="bg-gray-100 dark:bg-slate-700 text-gray-900 dark:text-white px-4 py-3 rounded-lg rounded-bl-none border border-gray-200 dark:border-gray-600">
                        <div className="flex gap-1">
                          <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                          <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                          <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Message Input */}
                <div className="flex gap-2 pt-4 border-t border-gray-200 dark:border-gray-700">
                  <input
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                    placeholder="Type your question..."
                    disabled={isLoading}
                    className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 disabled:opacity-50"
                  />
                  <button
                    onClick={handleSendMessage}
                    disabled={isLoading || !inputValue.trim()}
                    className="btn-primary disabled:opacity-50"
                  >
                    Send
                  </button>
                </div>
              </>
            )}

            {/* FAQ Tab */}
            {activeTab === 'faq' && (
              <div className="space-y-4">
                <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Frequently Asked Questions</h3>
                {[
                  { q: 'How do I reschedule my appointment?', a: 'You can reschedule appointments through the Appointments section or ask me directly.' },
                  { q: 'When can I expect my test results?', a: 'Lab results typically arrive within 24-48 hours. You can check your Medical Records page.' },
                  { q: 'How do I refill my prescription?', a: 'Visit the Prescriptions section or contact your healthcare provider directly.' },
                  { q: 'What if I missed my medication?', a: 'Take it as soon as you remember, unless it\'s almost time for the next dose. Ask me for specific advice.' },
                  { q: 'How do I pay my bill?', a: 'Go to the Invoices section, select the invoice, and click Pay.' },
                  { q: 'Is my data secure?', a: 'Yes! All your medical data is encrypted and protected with industry-standard security.' },
                ].map((item, idx) => (
                  <div key={idx} className="p-4 bg-gray-50 dark:bg-slate-700 rounded-lg cursor-pointer hover:bg-gray-100 dark:hover:bg-slate-600 transition">
                    <p className="font-medium text-gray-900 dark:text-white mb-2">{item.q}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{item.a}</p>
                    <button
                      onClick={() => handleQuickQuestion(item.q)}
                      className="mt-2 text-sm text-primary-600 dark:text-primary-400 hover:underline font-medium"
                    >
                      Ask MedBot →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Quick Questions */}
            <div className="card">
              <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Quick Questions</h3>
              <div className="space-y-2">
                {[
                  'My next appointment?',
                  'Active prescriptions',
                  'Billing status',
                  'Lab results',
                  'Side effects',
                  'Symptoms help',
                ].map((question, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleQuickQuestion(question)}
                    className="w-full text-left px-3 py-2 text-sm bg-gray-50 dark:bg-slate-700 hover:bg-gray-100 dark:hover:bg-slate-600 rounded-lg transition text-gray-900 dark:text-white font-medium"
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>

            {/* Chat Options */}
            <div className="card space-y-3">
              <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Chat Options</h3>
              <button onClick={downloadChat} className="w-full btn-secondary text-sm">
                📥 Download Chat
              </button>
              <button onClick={clearChat} className="w-full btn-outline text-sm">
                🗑️ Clear Chat
              </button>
            </div>

            {/* Info Box */}
            <div className="card bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800">
              <div className="flex gap-3">
                <span className="text-2xl">ℹ️</span>
                <div>
                  <p className="text-sm font-medium text-blue-900 dark:text-blue-200">Note</p>
                  <p className="text-xs text-blue-800 dark:text-blue-300 mt-1">
                    MedBot provides general information. Always consult healthcare professionals for medical advice.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
