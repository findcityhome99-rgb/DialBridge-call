import {
  Clock,
  Layers,
  ListOrdered,
  LogOut,
  MessageCircle,
  MessageSquare,
  Phone,
  QrCode,
  Shield,
  Smartphone,
  Sparkles,
  Webhook,
  X,
} from 'lucide-react';
import type { NavSection, PairedDevice } from '../types/dialbridge';

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  pairedDevice: PairedDevice | null;
  roomLabel: string;
  userName: string;
  userEmail: string;
  queuePendingCount: number;
  hasRingingCall: boolean;
  onOpenPairModal: () => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Phone;
}> = [
  { id: 'dialer', label: 'Dialer', icon: Phone },
  { id: 'queue', label: 'Call Queue', icon: ListOrdered },
  { id: 'ai-agent', label: 'AI Voice Agent', icon: Sparkles },
  { id: 'sms', label: 'SMS', icon: MessageSquare },
  { id: 'wa-otp', label: 'WhatsApp OTP', icon: MessageCircle },
  { id: 'call-log', label: 'Call Log', icon: Clock },
  { id: 'api', label: 'API & Webhooks', icon: Webhook },
  { id: 'apk', label: 'Android APK', icon: Smartphone },
  { id: 'architecture', label: 'Architecture', icon: Layers },
  { id: 'admin', label: 'Admin', icon: Shield },
];

export function Sidebar({
  active,
  onSelect,
  pairedDevice,
  roomLabel,
  userName,
  userEmail,
  queuePendingCount,
  hasRingingCall,
  onOpenPairModal,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (id: NavSection) => {
    onSelect(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#e2e8f0] w-[252px] select-none">
      <div className="px-5 h-16 flex items-center justify-between border-b border-[#f1f5f9]">
        <span className="text-[19px] font-bold tracking-tight text-[#0f172a]">
          DialBridge
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-md text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#182235] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'queue' && queuePendingCount > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-slate-300' : 'text-[#64748b]'
                  }`}
                >
                  {queuePendingCount}
                </span>
              )}
              {item.id === 'dialer' && hasRingingCall && (
                <span
                  className={`text-xs font-medium ${
                    isActive ? 'text-emerald-300' : 'text-[#15803d]'
                  }`}
                >
                  Ring
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#e2e8f0] space-y-3">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-[#0f172a] truncate">
            {pairedDevice ? pairedDevice.name : 'No phone connected'}
          </p>
          <p className="text-xs text-[#64748b] truncate">
            {pairedDevice
              ? `SIM 1 ${pairedDevice.sim1.carrier} · ${pairedDevice.battery}%`
              : 'Private room listening'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenPairModal();
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <QrCode className="w-4 h-4" aria-hidden="true" />
          {pairedDevice ? 'Manage Paired Phone' : 'Pair Android APK'}
        </button>

        <div className="pt-2 border-t border-[#f1f5f9] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#0f172a] truncate">{userName}</p>
            <p className="text-[11px] text-[#64748b] truncate">{userEmail || roomLabel}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] shrink-0 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
