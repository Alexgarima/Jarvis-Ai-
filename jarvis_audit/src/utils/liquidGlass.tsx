import React, { useState, useEffect } from 'react';
import { themeManager, ThemeMode } from '../modules/ThemeManager';

/**
 * Centralized Liquid Glass Design Tokens & Reusable Surface System
 * Provides authentic translucent frosted glass with specular edge reflections,
 * subtle depth shadows, and backdrop blur for both Dark/Midnight and Day/Light modes.
 */

export const LIQUID_GLASS_TOKENS = {
  radius: {
    sm: 'rounded-xl',
    md: 'rounded-2xl',
    lg: 'rounded-3xl',
    xl: 'rounded-[28px]',
    pill: 'rounded-full',
  },
  blur: {
    standard: 'backdrop-blur-2xl',
    strong: 'backdrop-blur-3xl',
    floating: 'backdrop-blur-xl',
  },
  dark: {
    surface: 'liquid-glass',
    elevated: 'liquid-glass-elevated',
    card: 'liquid-glass-card',
    subtle: 'liquid-glass-subtle',
    input: 'liquid-glass-input',
    button: 'liquid-circle-btn',
    primaryBtn: 'liquid-send-btn',
    textPrimary: 'text-slate-100',
    textSecondary: 'text-slate-300',
    textMuted: 'text-slate-400',
    accentText: 'text-cyan-300',
  },
  light: {
    surface: 'liquid-glass',
    elevated: 'liquid-glass-elevated',
    card: 'liquid-glass-card',
    subtle: 'liquid-glass-subtle',
    input: 'liquid-glass-input',
    button: 'liquid-circle-btn',
    primaryBtn: 'liquid-send-btn',
    textPrimary: 'text-slate-900',
    textSecondary: 'text-slate-700',
    textMuted: 'text-slate-500',
    accentText: 'text-blue-600',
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
 * Rich multi-layered ambient light orbs behind glass panels.
 * Without visible background gradients/orbs behind a translucent surface,
 * `backdrop-filter: blur(...)` has nothing to refract!
 */
export const LiquidAmbientBackground: React.FC<LiquidAmbientBackgroundProps> = ({
  isDark,
  variant = 'default',
}) => {
  // In Pure Black Night Mode, do not project colored orbs so screen remains 100% OLED black!
  if (isDark) {
    return null;
  }

  if (variant === 'drawer') {
    return (
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div
          className="absolute -top-20 -right-16 w-72 h-72 rounded-full blur-3xl transition-opacity duration-500"
          style={{
            background:
              'radial-gradient(circle, rgba(167, 139, 250, 0.35) 0%, rgba(196, 181, 253, 0.22) 55%, transparent 78%)',
          }}
        />
        <div
          className="absolute top-[38%] -left-20 w-64 h-64 rounded-full blur-3xl transition-opacity duration-500"
          style={{
            background:
              'radial-gradient(circle, rgba(139, 92, 246, 0.24) 0%, rgba(221, 214, 254, 0.2) 60%, transparent 80%)',
          }}
        />
        <div
          className="absolute -bottom-20 right-6 w-64 h-64 rounded-full blur-3xl transition-opacity duration-500"
          style={{
            background:
              'radial-gradient(circle, rgba(196, 181, 253, 0.32) 0%, rgba(129, 140, 248, 0.16) 60%, transparent 80%)',
          }}
        />
      </div>
    );
  }

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
      {/* Top Lavender/Sapphire Crown Aurora */}
      <div
        className="absolute -top-28 left-1/2 -translate-x-1/2 w-[540px] h-[360px] rounded-full blur-3xl transition-all duration-500"
        style={{
          background:
            'radial-gradient(circle, rgba(167, 139, 250, 0.36) 0%, rgba(196, 181, 253, 0.24) 52%, transparent 78%)',
        }}
      />
      {/* Mid-Left Soft Violet/Cyan Refraction Orb */}
      <div
        className="absolute top-[30%] -left-28 w-[360px] h-[360px] rounded-full blur-3xl transition-all duration-500"
        style={{
          background:
            'radial-gradient(circle, rgba(139, 92, 246, 0.22) 0%, rgba(221, 214, 254, 0.24) 58%, transparent 80%)',
        }}
      />
      {/* Lower-Right Lavender & Indigo Ambient Glow */}
      <div
        className="absolute bottom-[8%] -right-24 w-[380px] h-[340px] rounded-full blur-3xl transition-all duration-500"
        style={{
          background:
            'radial-gradient(circle, rgba(167, 139, 250, 0.26) 0%, rgba(199, 210, 254, 0.24) 58%, transparent 80%)',
        }}
      />
    </div>
  );
};
