import { useEffect, useState } from 'react';
import { updateUserPreferences } from '../api';
import { NotesFontMode, ThemeMode, User } from '../types';

const HANDWRITTEN_FONT_ID = 'ng-handwritten-font';

export function useThemePreferences(currentUser: User | null) {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('notesgen_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [notesFont, setNotesFont] = useState<NotesFontMode>(() => {
    const saved = localStorage.getItem('notesgen_font');
    return saved === 'handwritten' ? 'handwritten' : 'standard';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('notesgen_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('notesgen_font', notesFont);
    if (
      notesFont === 'handwritten' &&
      !document.getElementById(HANDWRITTEN_FONT_ID) &&
      !document.querySelector('link[href*="Patrick+Hand"]')
    ) {
      const link = document.createElement('link');
      link.id = HANDWRITTEN_FONT_ID;
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap';
      document.head.appendChild(link);
    }
  }, [notesFont]);

  const applyUserPreferences = (user: User) => {
    if (user.theme_preference) setTheme(user.theme_preference);
    if (user.notes_font_preference) setNotesFont(user.notes_font_preference);
  };

  const toggleTheme = async (nextTheme?: ThemeMode) => {
    const target = nextTheme || (theme === 'dark' ? 'light' : 'dark');
    setTheme(target);
    if (currentUser) {
      updateUserPreferences({ theme_preference: target }).catch(() => {});
    }
  };

  const changeNotesFont = async (font: NotesFontMode) => {
    setNotesFont(font);
    if (currentUser) {
      updateUserPreferences({ notes_font_preference: font }).catch(() => {});
    }
  };

  return {
    theme,
    notesFont,
    applyUserPreferences,
    toggleTheme,
    changeNotesFont,
  };
}
