import React, { useEffect } from 'react';
import { DailyUsage } from '../layout/UsageButton';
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
  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="ng-dialog fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div
        className="elevated-card rounded-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto text-[var(--text-primary)] bg-[var(--bg-card-solid)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b hairline flex items-center justify-between">
          <div>
            <h3 id="settings-title" className="text-base font-display font-bold">
              Workspace Settings
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Customize reading theme, typography, and view usage
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {user.is_owner && <OwnerUsage />}
          <details className="text-xs text-[var(--text-muted)]">
            <summary className="cursor-pointer font-mono">Account ID</summary>
            <code className="select-all break-all text-[var(--text-body)]">{user.id}</code>
          </details>

          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Color Theme
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={theme === 'dark'}
                onClick={() => onChangeTheme('dark')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  theme === 'dark'
                    ? 'border-[var(--accent)] bg-indigo-500/12 font-semibold'
                    : 'hairline bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Moon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <div>
                  <div className="text-xs">Obsidian Dark</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Electric Indigo</div>
                </div>
              </button>
              <button
                type="button"
                aria-pressed={theme === 'light'}
                onClick={() => onChangeTheme('light')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  theme === 'light'
                    ? 'border-[var(--accent)] bg-indigo-500/10 font-semibold'
                    : 'hairline bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Sun className="w-4 h-4 text-[var(--amber)] shrink-0" />
                <div>
                  <div className="text-xs">Warm Editorial</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Paper &amp; Deep Indigo</div>
                </div>
              </button>
            </div>
          </div>

          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Notes Typography
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={notesFont === 'standard'}
                onClick={() => onChangeNotesFont('standard')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  notesFont === 'standard'
                    ? 'border-[var(--accent)] bg-indigo-500/12 font-semibold'
                    : 'hairline bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Type className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <div>
                  <div className="text-xs">Modern Geometric</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Space Grotesk + Inter</div>
                </div>
              </button>
              <button
                type="button"
                aria-pressed={notesFont === 'handwritten'}
                onClick={() => onChangeNotesFont('handwritten')}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                  notesFont === 'handwritten'
                    ? 'border-[var(--accent)] bg-indigo-500/12 font-semibold'
                    : 'hairline bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <PenTool className="w-4 h-4 text-[var(--emerald)] shrink-0" />
                <div>
                  <div className="text-xs">Handwritten</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Patrick Hand</div>
                </div>
              </button>
            </div>
          </div>

          {quota && (
            <div className="rounded-xl border hairline bg-[var(--bg-subtle)] p-4">
              <DailyUsage quota={quota} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
