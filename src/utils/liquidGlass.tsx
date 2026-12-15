import React, { useState, useEffect } from 'react';
import { themeManager, ThemeMode } from '../modules/ThemeManager';

/**
 * Shared Surface & Typography Tokens
 * Aligned with a clean charcoal dark / crisp light conversational AI aesthetic.
 */

export const LIQUID_GLASS_TOKENS = {
  radius: {
    sm: 'rounded-xl',
    md: 'rounded-2xl',
    lg: 'rounded-3xl',
    xl: 'rounded-[26px]',
    pill: 'rounded-full',
  },
  blur: {
    standard: 'backdrop-blur-md',
    strong: 'backdrop-blur-lg',
    floating: 'backdrop-blur-md',
  },
  dark: {
    surface: 'liquid-glass',
    elevated: 'liquid-glass-elevated',
    card: 'liquid-glass-card',
    subtle: 'liquid-glass-subtle',
    input: 'liquid-glass-input',
    button: 'liquid-circle-btn',
    primaryBtn: 'liquid-send-btn',
    textPrimary: 'text-zinc-100',
    textSecondary: 'text-zinc-300',
    textMuted: 'text-zinc-400',
    accentText: 'text-emerald-400',
  },
  light: {
    surface: 'liquid-glass',
    elevated: 'liquid-glass-elevated',
    card: 'liquid-glass-card',
    subtle: 'liquid-glass-subtle',
    input: 'liquid-glass-input',
    button: 'liquid-circle-btn',
    primaryBtn: 'liquid-send-btn',
    textPrimary: 'text-zinc-900',
    textSecondary: 'text-zinc-700',
    textMuted: 'text-zinc-500',
    accentText: 'text-emerald-700',
  },
};

export function useLiquidTheme() {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [themeMode, setThemeMode] = useState<ThemeMode>(themeManager.getMode());

  useEffect(() => {
    return themeManager.subscribe((resolved, mode) => {
      setIsDark(resolved === 'dark');
      setThemeMode(mode);
    });
  }, []);

  return {
    isDark,
    themeMode,
    setThemeMode: (mode: ThemeMode) => themeManager.setThemeMode(mode),
    tokens: isDark ? LIQUID_GLASS_TOKENS.dark : LIQUID_GLASS_TOKENS.light,
  };
}

interface LiquidAmbientBackgroundProps {
  isDark: boolean;
  variant?: 'default' | 'modal' | 'drawer';
}

/**
 * Lightweight zero-blur subtle top gradient scrim (fast on 4 GB RAM Android WebViews).
 */
export const LiquidAmbientBackground: React.FC<LiquidAmbientBackgroundProps> = ({
  isDark,
  variant = 'default',
}) => {
  if (variant === 'drawer') {
    return null;
  }

  return (
    <div
      className="absolute inset-0 overflow-hidden pointer-events-none z-0"
      aria-hidden="true"
      style={{
        background: isDark
          ? 'radial-gradient(ellipse 80% 40% at 50% 0%, rgba(16, 163, 127, 0.045) 0%, transparent 72%)'
          : 'radial-gradient(ellipse 80% 40% at 50% 0%, rgba(16, 163, 127, 0.04) 0%, transparent 72%)',
      }}
    />
  );
};
