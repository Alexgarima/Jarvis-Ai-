export type ThemeMode = 'system' | 'dark' | 'light';
export type ResolvedTheme = 'dark' | 'light';

type ThemeChangeListener = (resolved: ResolvedTheme, mode: ThemeMode) => void;

class ThemeManager {
  private mode: ThemeMode = 'dark';
  private resolved: ResolvedTheme = 'dark';
  private listeners: Set<ThemeChangeListener> = new Set();
  private darkMediaQuery: MediaQueryList | null = null;
  private lightMediaQuery: MediaQueryList | null = null;
  private checkInterval: any = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('jarvis_theme_mode');
        if (saved === 'dark' || saved === 'light' || saved === 'system') {
          this.mode = saved;
        } else {
          this.mode = 'dark';
        }
      } catch {}

      if (window.matchMedia) {
        this.darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
        this.lightMediaQuery = window.matchMedia('(prefers-color-scheme: light)');

        const listener = () => {
          if (this.mode === 'system') {
            this.recomputeTheme();
          }
        };

        if (this.darkMediaQuery.addEventListener) {
          this.darkMediaQuery.addEventListener('change', listener);
          this.lightMediaQuery?.addEventListener('change', listener);
        } else if ((this.darkMediaQuery as any).addListener) {
          (this.darkMediaQuery as any).addListener(listener);
          (this.lightMediaQuery as any)?.addListener(listener);
        }
      }

      this.recomputeTheme();

      // Check every 60 seconds for smooth daytime/nighttime automatic transition in system mode
      this.checkInterval = setInterval(() => {
        if (this.mode === 'system') {
          const currentResolved = this.resolved;
          this.recomputeTheme();
          if (currentResolved !== this.resolved) {
            console.log(`[JARVIS Theme] Auto-switched to ${this.resolved} based on system schedule`);
          }
        }
      }, 60000);
    }
  }

  private recomputeTheme() {
    if (this.mode === 'dark') {
      this.resolved = 'dark';
    } else if (this.mode === 'light') {
      this.resolved = 'light';
    } else {
      // System mode: First check mobile system / OS preference
      const prefersDark = this.darkMediaQuery ? this.darkMediaQuery.matches : false;
      const prefersLight = this.lightMediaQuery ? this.lightMediaQuery.matches : false;

      if (prefersDark) {
        this.resolved = 'dark';
      } else if (prefersLight) {
        this.resolved = 'light';
      } else {
        // Fallback: Local daytime schedule (6:00 AM to 6:30 PM is Day/White, else Night/Black)
        const hour = new Date().getHours();
        const minute = new Date().getMinutes();
        const decimalTime = hour + minute / 60;
        this.resolved = decimalTime >= 6.0 && decimalTime < 18.5 ? 'light' : 'dark';
      }
    }

    this.applyToDOM();
    this.notify();
  }

  private applyToDOM() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (this.resolved === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
      root.setAttribute('data-theme', 'light');
      root.style.colorScheme = 'light';
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
      root.style.colorScheme = 'dark';
    }
  }

  public getMode(): ThemeMode {
    return this.mode;
  }

  public getResolvedTheme(): ResolvedTheme {
    return this.resolved;
  }

  public isDark(): boolean {
    return this.resolved === 'dark';
  }

  public isNightMode(): boolean {
    return this.resolved === 'dark';
  }

  public setNightMode(enabled: boolean) {
    this.setThemeMode(enabled ? 'dark' : 'light');
  }

  public toggleNightMode(): boolean {
    const nextDark = this.resolved !== 'dark';
    this.setNightMode(nextDark);
    return nextDark;
  }

  public setThemeMode(mode: ThemeMode) {
    this.mode = mode;
    try {
      localStorage.setItem('jarvis_theme_mode', mode);
    } catch {}
    this.recomputeTheme();
  }

  public subscribe(listener: ThemeChangeListener): () => void {
    this.listeners.add(listener);
    listener(this.resolved, this.mode);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    for (const listener of this.listeners) {
      try {
        listener(this.resolved, this.mode);
      } catch (err) {
        console.error('Error notifying theme listener:', err);
      }
    }
  }
}

export const themeManager = new ThemeManager();
