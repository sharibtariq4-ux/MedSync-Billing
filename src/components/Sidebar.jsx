'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { NAVIGATION_MENUS } from '@/lib/navigation';
import { useState } from 'react';

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const [isCollapsed, setIsCollapsed] = useState(false);

  if (!user) return null;

  const menuItems = NAVIGATION_MENUS[user.role] || [];

  const isActive = (href) => {
    return pathname === href || pathname.startsWith(href + '/');
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col fixed left-0 top-16 h-[calc(100vh-64px)] bg-gray-50 dark:bg-slate-800 border-r border-gray-200 dark:border-slate-700 transition-all duration-300 ${
          isCollapsed ? 'w-20' : 'w-64'
        } overflow-y-auto`}
      >
        {/* Collapse Button */}
        <button
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-4 hover:bg-gray-200 dark:hover:bg-slate-700 transition flex justify-center text-gray-700 dark:text-gray-300"
          title={isCollapsed ? 'Expand' : 'Collapse'}
        >
          {isCollapsed ? '→' : '←'}
        </button>

        {/* Navigation Items */}
        <nav className="flex-1 px-2 py-4 space-y-2">
          {menuItems.map((item, idx) => (
            <Link
              key={idx}
              href={item.href}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${
                isActive(item.href)
                  ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 font-semibold'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-700'
              }`}
              title={isCollapsed ? item.label : ''}
            >
              <span className="text-xl flex-shrink-0">{item.icon}</span>
              {!isCollapsed && (
                <>
                  <span className="flex-1">{item.label}</span>
                  {item.badge && (
                    <span className="badge badge-warning text-xs whitespace-nowrap">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </Link>
          ))}
        </nav>

        {/* Footer Section */}
        <div className="border-t border-gray-200 dark:border-slate-700 p-4 space-y-2">
          <button className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-700 transition">
            <span className="text-xl flex-shrink-0">❓</span>
            {!isCollapsed && <span>Help</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar - Hamburger Menu */}
      <MobileSidebar menuItems={menuItems} />

      {/* Spacer for sidebar width */}
      <div className={`hidden md:block ${isCollapsed ? 'w-20' : 'w-64'} transition-all duration-300`} />
    </>
  );
}

/**
 * Mobile Sidebar Component
 */
function MobileSidebar({ menuItems }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  const isActive = (href) => {
    return pathname === href || pathname.startsWith(href + '/');
  };

  return (
    <>
      {/* Mobile Menu Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="md:hidden fixed bottom-8 right-8 z-40 w-14 h-14 bg-primary-600 text-white rounded-full shadow-elevation flex items-center justify-center hover:bg-primary-700 transition"
        title="Menu"
      >
        <span className="text-2xl">{isOpen ? '✕' : '☰'}</span>
      </button>

      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black bg-opacity-50 z-30 top-16"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Mobile Menu */}
      {isOpen && (
        <div className="md:hidden fixed left-0 top-16 h-[calc(100vh-64px)] w-72 bg-white dark:bg-slate-800 shadow-elevation z-40 overflow-y-auto transition-colors">
          <nav className="p-4 space-y-2">
            {menuItems.map((item, idx) => (
              <Link
                key={idx}
                href={item.href}
                onClick={() => setIsOpen(false)}
                className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${
                  isActive(item.href)
                    ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 font-semibold'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                <span className="text-xl flex-shrink-0">{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {item.badge && (
                  <span className="badge badge-warning text-xs whitespace-nowrap">{item.badge}</span>
                )}
              </Link>
            ))}
          </nav>
        </div>
      )}
    </>
  );
}

