import React from 'react';
import { OwnerUsage } from './OwnerUsage';
import type { User } from '../../types';
import { Moon, PenTool, Sun, Type, X } from 'lucide-react';
import { NotesFontMode, ThemeMode, UserQuota } from '../../types';

interface ThemeSettingsProps {
  user: User;
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeMode;
  notesFont: NotesFontMode;
  quota?: UserQuota | null;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeNotesFont: (font: NotesFontMode) => void;
}

export const ThemeSettings: React.FC<ThemeSettingsProps> = ({
  user,
  isOpen,
  onClose,
  theme,
  notesFont,
  quota,
  onChangeTheme,
  onChangeNotesFont,
}) => {
  if (!isOpen) return null;

  return (
    <div className="ng-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div className="bg-[var(--ng-surface)] border border-[var(--ng-border)] rounded-2xl w-full max-w-lg shadow-2xl max-h-[90dvh] overflow-y-auto text-[var(--ng-text)]">
        <div className="px-6 py-4 border-b border-[var(--ng-border)] flex items-center justify-between">
          <div>
            <h3 className="text-base font-serif font-bold">Workspace Settings</h3>
            <p className="text-xs text-[var(--ng-muted)]">Customize reading theme, typography, and view usage</p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-[var(--ng-muted)] hover:bg-[var(--ng-surface-alt)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {user.is_owner && <OwnerUsage />}
          <details className="text-xs text-[var(--ng-muted)]">
            <summary className="cursor-pointer">Account ID</summary>
            <code className="select-all break-all">{user.id}</code>
          </details>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--ng-muted)] mb-2">
              Color Theme
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  theme === 'light'
                    ? 'border-[var(--ng-accent)] bg-[var(--ng-accent)]/8 font-semibold'
                    : 'border-[var(--ng-border)] hover:bg-[var(--ng-surface-alt)]'
                }`}
              >
                <Sun className="w-4 h-4 text-[var(--ng-accent)]" />
                <div>
                  <div className="text-xs">Cool White</div>
                  <div className="text-[10px] text-[var(--ng-muted)]">Slate and blue</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  theme === 'dark'
                    ? 'border-[var(--ng-accent)] bg-[var(--ng-accent)]/12 font-semibold'
                    : 'border-[var(--ng-border)] hover:bg-[var(--ng-surface-alt)]'
                }`}
              >
                <Moon className="w-4 h-4 text-blue-400" />
                <div>
                  <div className="text-xs">Midnight Blue</div>
                  <div className="text-[10px] text-[var(--ng-muted)]">Dark focus</div>
                </div>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--ng-muted)] mb-2">
              Notes Typography
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onChangeNotesFont('standard')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  notesFont === 'standard'
                    ? 'border-[var(--ng-accent)] bg-[var(--ng-accent)]/8 font-semibold'
                    : 'border-[var(--ng-border)] hover:bg-[var(--ng-surface-alt)]'
                }`}
              >
                <Type className="w-4 h-4 text-[var(--ng-accent)]" />
                <div>
                  <div className="text-xs">Standard Editorial</div>
                  <div className="text-[10px] text-[var(--ng-muted)]">Fraunces + Inter</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onChangeNotesFont('handwritten')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  notesFont === 'handwritten'
                    ? 'border-[var(--ng-accent)] bg-[var(--ng-accent)]/8 font-semibold'
                    : 'border-[var(--ng-border)] hover:bg-[var(--ng-surface-alt)]'
                }`}
              >
                <PenTool className="w-4 h-4 text-[var(--ng-learning)]" />
                <div>
                  <div className="text-xs">Handwritten</div>
                  <div className="text-[10px] text-[var(--ng-muted)]">Patrick Hand</div>
                </div>
              </button>
            </div>
          </div>

          {quota && (
            <div className="rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface-alt)] p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ng-muted)]">
                Daily Usage Allowance
              </div>
              <div className="flex justify-between text-xs">
                <span>Lecture generations today</span>
                <span className="font-mono font-semibold">
                  {quota.daily_generation_used} / {quota.daily_generation_limit}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span>Doubt tutor questions today</span>
                <span className="font-mono font-semibold">
                  {quota.daily_chat_used} / {quota.daily_chat_limit}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
