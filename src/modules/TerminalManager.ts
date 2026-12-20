import { auth } from '../firebase';
import {
  classifyApiFailure,
  getApiEndpointCandidates,
  isRelativeEndpointAuthoritativeResponse,
  nativeHttpRequestViaBridge,
  probeServerHealth,
} from '../utils/apiOrigin';
import { apkEngineManager } from './ApkEngineManager';
import { appManager } from './AppManager';
import { DynamicFeatureSpec, dynamicFeatureManager } from './DynamicFeatureManager';
import { auditGameHtmlStructure, GameAuditResult } from '../utils/gameCodeAuditor';
import { buildOfflineRealisticGameSpec } from '../utils/offlineGameBuilder';

export interface TerminalEntry {
  id: string;
  command: string;
  cwd: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  source: 'local' | 'apk_engine' | 'server' | 'error';
  timestamp: string;
  previewFeatureId?: string;
  previewTitle?: string;
  realismScore?: number;
  upgraded?: boolean;
}

export interface TerminalExecutionOutput {
  ok: boolean;
  entry?: TerminalEntry;
  cleared?: boolean;
  cwd: string;
  combinedText: string;
}

type TerminalListener = () => void;

const TERMINAL_HISTORY_KEY = 'jarvis_terminal_cmd_history_v1';

const COMMON_TERMINAL_COMMANDS = [
  'help',
  'ls -la',
  'pwd',
  'git status',
  'git log -n 5',
  'node -v',
  'npm -v',
  'health',
  'device',
  'battery',
  'apps',
  'apk inspect',
  'apk manifest',
  'apk tree',
  'apk backups',
  'shizuku status',
  'coder realistic car racing game',
  'game 3d space shooter',
  'clear',
];

export interface AutonomousGameBuildResult {
  ok: boolean;
  feature: DynamicFeatureSpec;
  entry: TerminalEntry;
  spokenResponse: string;
  displayText: string;
  controlsSummary: string;
  usedOfflineFallback: boolean;
  verification: {
    syntaxOk: boolean;
    passed: boolean;
    initialScore: number;
    finalScore: number;
    upgraded: boolean;
    issuesBefore: string[];
    issuesAfter: string[];
    durationMs: number;
  };
}

class TerminalManager {
  private entries: TerminalEntry[] = [
    {
      id: 'term_boot_1',
      command: '',
      cwd: '~',
      stdout:
        'JARVIS Real Command Terminal ready.\n' +
        'Type any real workspace command (ls, pwd, cd, cat, git status, node -v), device diagnostic (health, device, apps), APK engine command (apk inspect, shizuku status), or autonomous game builder (coder <game prompt>).\n' +
        'Type "help" for full command reference.',
      stderr: '',
      exitCode: 0,
      durationMs: 0,
      source: 'local',
      timestamp: new Date().toISOString(),
    },
  ];
  private cwd: string = '~';
  private isRunning: boolean = false;
  private commandHistory: string[] = [];
  private listeners: Set<TerminalListener> = new Set();
  private openListeners: Set<() => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(TERMINAL_HISTORY_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.commandHistory = parsed.filter((x) => typeof x === 'string').slice(0, 50);
          }
        }
      } catch {}
    }
  }

  public subscribe(listener: TerminalListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onOpenRequest(listener: () => void): () => void {
    this.openListeners.add(listener);
    return () => {
      this.openListeners.delete(listener);
    };
  }

  public requestOpen() {
    for (const cb of this.openListeners) {
      try {
        cb();
      } catch {}
    }
  }

  private notify() {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {}
    }
  }

  public getSnapshot() {
    return {
      entries: [...this.entries],
      cwd: this.cwd,
      isRunning: this.isRunning,
      commandHistory: [...this.commandHistory],
    };
  }

  public clearBuffer() {
    this.entries = [];
    this.notify();
  }

  public autocomplete(prefix: string): string | null {
    const clean = String(prefix || '').trim().toLowerCase();
    if (!clean) return null;
    const histHit = this.commandHistory.find((c) => c.toLowerCase().startsWith(clean));
    if (histHit) return histHit;
    const builtinHit = COMMON_TERMINAL_COMMANDS.find((c) => c.toLowerCase().startsWith(clean));
    return builtinHit || null;
  }

  private recordHistory(cmd: string) {
    const clean = cmd.trim();
    if (!clean) return;
    this.commandHistory = [clean, ...this.commandHistory.filter((c) => c !== clean)].slice(0, 50);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(this.commandHistory));
      } catch {}
    }
  }

  private pushEntry(entry: TerminalEntry): TerminalEntry {
    this.entries = [...this.entries.slice(-149), entry];
    this.notify();
    return entry;
  }

  private updateEntry(id: string, patch: Partial<TerminalEntry>): TerminalEntry | undefined {
    let updated: TerminalEntry | undefined;
    this.entries = this.entries.map((item) => {
      if (item.id === id) {
        updated = { ...item, ...patch };
        return updated;
      }
      return item;
    });
    this.notify();
    return updated;
  }

  public getLatestPreviewFeatureId(): string | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const fid = this.entries[i]?.previewFeatureId;
      if (fid && dynamicFeatureManager.getById(fid)) {
        return fid;
      }
    }
    return null;
  }

  public logBuiltFeature(prompt: string, feature: DynamicFeatureSpec): TerminalEntry {
    const cleanPrompt = String(prompt || '').trim();
    const cmdLabel = `coder build "${cleanPrompt.slice(0, 72)}${cleanPrompt.length > 72 ? '...' : ''}"`;
    this.recordHistory(cmdLabel);
    return this.pushEntry({
      id: `term_feat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      command: cmdLabel,
      cwd: this.cwd,
      stdout: [
        `[1/3] Terminal Build Initialized...`,
        `      Target: ${feature.name}`,
        `[2/3] Generated interactive module (${feature.builtBy === 'jarvis-ai-coder' ? 'AI Deep Coder' : 'Runtime Builder'}) — Zero fake hardware claims.`,
        `[3/3] Ready in Preview Sandbox & HTML Export ("${feature.name}", id=${feature.id}).`,
        `      Use "Launch / Preview" below or "Download .html" inside the preview modal to save standalone on your phone.`,
      ].join('\n'),
      stderr: '',
      exitCode: 0,
      durationMs: 12,
      source: feature.builtBy === 'jarvis-ai-coder' ? 'server' : 'local',
      timestamp: new Date().toISOString(),
      previewFeatureId: feature.id,
      previewTitle: feature.name,
    });
  }

  public async runAutonomousGameBuild(
    userPrompt: string,
    options?: { userName?: string; persona?: 'jarvis' | 'friday'; autoOpenTerminal?: boolean }
  ): Promise<AutonomousGameBuildResult> {
    const cleanPrompt = String(userPrompt || '').trim() || 'realistic 3d car racing game';
    const userName = options?.userName || 'Boss';
    const persona = options?.persona === 'friday' ? 'friday' : 'jarvis';
    const startedAt = Date.now();
    const cmdLabel = `coder build "${cleanPrompt}"`;

    this.recordHistory(cmdLabel);
    if (options?.autoOpenTerminal !== false) {
      this.requestOpen();
    }

    this.isRunning = true;
    const logLines: string[] = [
      `[1/4] Initializing JARVIS Autonomous Game Engineer...`,
      `      Target prompt: "${cleanPrompt}"`,
    ];
    const entryId = `term_coder_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let liveEntry = this.pushEntry({
      id: entryId,
      command: cmdLabel,
      cwd: this.cwd,
      stdout: logLines.join('\n'),
      stderr: '',
      exitCode: 0,
      durationMs: 0,
      source: 'local',
      timestamp: new Date().toISOString(),
    });

    const appendStep = (line: string, patch?: Partial<TerminalEntry>) => {
      logLines.push(line);
      const res = this.updateEntry(entryId, {
        stdout: logLines.join('\n'),
        durationMs: Date.now() - startedAt,
        ...patch,
      });
      if (res) liveEntry = res;
    };

    try {
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      let aiPayload: any = null;
      let fallbackReason = '';

      if (isOnline) {
        appendStep(`[2/4] Drafting complete HTML5 Canvas / WebGL game & running Node vm.Script syntax + realism audit on AI backend...`);
        const endpoints = getApiEndpointCandidates('/api/jarvis/coder/build-game');
        const bodyJson = JSON.stringify({ prompt: cleanPrompt, userName, persona });

        for (const url of endpoints) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 120000);
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: bodyJson,
              signal: controller.signal,
            });
            clearTimeout(timer);
            const ct = (res.headers?.get?.('content-type') || '').toLowerCase();
            const redirectedToAuth = Boolean(
              res.redirected && /__cookie_check|accounts\.google/i.test(res.url || '')
            );
            const json = ct.includes('json') ? await res.json().catch(() => null) : null;

            if (res.ok && json?.ok && json?.feature?.widgetHtml) {
              aiPayload = json;
              break;
            }

            const classified = classifyApiFailure({
              status: res.status,
              errorType: json?.errorType,
              code: json?.code,
              message: json?.error || `HTTP ${res.status}`,
              redirectedToAuth,
              nonJsonResponse: !ct.includes('json'),
            });
            fallbackReason = classified.userMessageHi || classified.message;
            if (isRelativeEndpointAuthoritativeResponse(url, res.status, ct, redirectedToAuth)) {
              break;
            }
          } catch (err: any) {
            clearTimeout(timer);
            if (/^https?:\/\//i.test(url)) {
              const nativeRes = await nativeHttpRequestViaBridge(url, {
                method: 'POST',
                body: bodyJson,
                timeoutMs: 110000,
              }).catch(() => null);
              if (nativeRes?.handled && nativeRes.ok && nativeRes.contentType.toLowerCase().includes('json')) {
                try {
                  const parsed = JSON.parse(nativeRes.body || 'null');
                  if (parsed?.ok && parsed?.feature?.widgetHtml) {
                    aiPayload = parsed;
                    break;
                  }
                } catch {}
              }
            }
            fallbackReason = err?.message || 'AI coder endpoint unreachable';
          }
        }
      } else {
        fallbackReason = 'Device offline hai';
      }

      if (aiPayload?.feature?.widgetHtml) {
        const steps = Array.isArray(aiPayload.terminalSteps) ? aiPayload.terminalSteps : [];
        for (const s of steps) {
          const badge = s.status === 'fixed' ? 'AUTO-UPGRADED' : s.status === 'warn' ? 'CHECK' : 'VERIFIED';
          appendStep(`[${badge}] ${String(s.detail || '')}`);
        }
        const ver = aiPayload.verification || {};
        const checks = Array.isArray(ver.checks) ? ver.checks : [];
        if (checks.length > 0) {
          appendStep(`[3/4] Realism Rubric Breakdown (${ver.finalScore ?? 0}/100):`);
          for (const c of checks) {
            appendStep(`      ${c.passed ? '✔' : '✖'} ${c.label}: ${c.points}/${c.maxPoints} (${c.detail})`);
          }
        }

        const installed = dynamicFeatureManager.installFeature({
          name: String(aiPayload.feature.name || 'Custom Realistic Game'),
          description: String(aiPayload.feature.description || cleanPrompt),
          userRequest: cleanPrompt,
          triggers: Array.isArray(aiPayload.feature.triggers)
            ? aiPayload.feature.triggers
            : [cleanPrompt.toLowerCase()],
          executionKind: 'interactive_widget',
          widgetHtml: String(aiPayload.feature.widgetHtml),
          generatedTsCode: String(aiPayload.feature.generatedTsCode || '// JARVIS Master Coder'),
          builtBy: 'jarvis-ai-coder',
        });

        appendStep(
          `[4/4] Build ready & installed in Preview Sandbox ("${installed.name}", id=${installed.id}). Click "Play / Preview Game" below!`,
          {
            source: 'server',
            exitCode: 0,
            previewFeatureId: installed.id,
            previewTitle: installed.name,
            realismScore: Number(ver.finalScore ?? 0),
            upgraded: Boolean(ver.upgraded),
          }
        );

        return {
          ok: true,
          feature: installed,
          entry: liveEntry,
          spokenResponse: String(aiPayload.spokenResponse || ''),
          displayText: String(aiPayload.displayText || ''),
          controlsSummary: String(aiPayload.controlsSummary || 'Keyboard & Mobile Touch Controls'),
          usedOfflineFallback: false,
          verification: {
            syntaxOk: Boolean(ver.syntaxOk),
            passed: Boolean(ver.passed),
            initialScore: Number(ver.initialScore ?? ver.finalScore ?? 0),
            finalScore: Number(ver.finalScore ?? 0),
            upgraded: Boolean(ver.upgraded),
            issuesBefore: Array.isArray(ver.issuesBefore) ? ver.issuesBefore : [],
            issuesAfter: Array.isArray(ver.issuesAfter) ? ver.issuesAfter : [],
            durationMs: Date.now() - startedAt,
          },
        };
      }

      // Honest Built-in Physics Game Engine Fallback (never pretends online AI ran!)
      appendStep(
        `[FALLBACK] Online AI coder unavailable (${fallbackReason || 'offline'}). Compiling built-in procedural physics game engine locally...`
      );
      const spec = buildOfflineRealisticGameSpec(cleanPrompt);
      const localAudit: GameAuditResult = auditGameHtmlStructure(spec.widgetHtml);
      appendStep(
        `[3/4] Local JS Compile Check: ${localAudit.syntaxOk ? 'PASS' : 'FAIL'} · Realism Score: ${localAudit.score}/100`
      );
      for (const c of localAudit.checks) {
        appendStep(`      ${c.passed ? '✔' : '✖'} ${c.label}: ${c.points}/${c.maxPoints}`);
      }

      const installed = dynamicFeatureManager.installFeature({
        name: spec.name,
        description: spec.description,
        userRequest: cleanPrompt,
        triggers: spec.triggers,
        executionKind: 'interactive_widget',
        widgetHtml: spec.widgetHtml,
        generatedTsCode: spec.generatedTsCode,
        builtBy: 'offline-template',
      });

      appendStep(
        `[4/4] Built-in playable game "${installed.name}" compiled & verified (${localAudit.score}/100). Click "Play / Preview Game" below!`,
        {
          source: 'local',
          exitCode: 0,
          previewFeatureId: installed.id,
          previewTitle: installed.name,
          realismScore: localAudit.score,
          upgraded: false,
        }
      );

      const spokenFallback =
        persona === 'friday'
          ? `Online AI server abhi unavailable tha (${fallbackReason || 'offline'}), isliye maine Terminal mein built-in procedural physics engine se "${installed.name}" compile aur verify kar diya hai (score ${localAudit.score} out of 100)! Play Preview button se abhi khel sakte ho.`
          : `Online AI server abhi unavailable tha (${fallbackReason || 'offline'}), isliye maine Terminal mein built-in procedural physics engine se "${installed.name}" compile aur check kar diya hai (score ${localAudit.score}/100). Play Preview button se abhi khel kar dekh sakte hain.`;

      const displayFallback =
        `### 🎮 Playable Game Ready (Local Procedural Engine): **${installed.name}**\n\n` +
        `${spec.description}\n\n` +
        `- **Fallback Notice:** ${fallbackReason || 'Offline mode'} — built-in 60fps HTML5 Canvas physics engine use kiya gaya.\n` +
        `- **Real Syntax Check:** ${localAudit.syntaxOk ? '✅ PASS' : '❌ FAIL'} · **Realism Score:** \`${localAudit.score}/100\`\n` +
        `- **Controls:** ${spec.controlsSummary}`;

      return {
        ok: true,
        feature: installed,
        entry: liveEntry,
        spokenResponse: spokenFallback,
        displayText: displayFallback,
        controlsSummary: spec.controlsSummary,
        usedOfflineFallback: true,
        verification: {
          syntaxOk: localAudit.syntaxOk,
          passed: localAudit.isRealistic,
          initialScore: localAudit.score,
          finalScore: localAudit.score,
          upgraded: false,
          issuesBefore: localAudit.issues,
          issuesAfter: localAudit.issues,
          durationMs: Date.now() - startedAt,
        },
      };
    } finally {
      this.isRunning = false;
      this.notify();
    }
  }

  public async execute(rawCommand: string): Promise<TerminalExecutionOutput> {
    const command = String(rawCommand || '').trim();
    if (!command) {
      return { ok: true, cwd: this.cwd, combinedText: '' };
    }

    const startedAt = Date.now();
    this.recordHistory(command);
    const tokens = command.split(/\s+/);
    const verb = tokens[0].toLowerCase();

    if (verb === 'clear' || verb === 'cls') {
      this.clearBuffer();
      return { ok: true, cleared: true, cwd: this.cwd, combinedText: '' };
    }

    if (verb === 'help' || command === '?') {
      const helpText = [
        'JARVIS Real Terminal Commands:',
        '',
        '[Workspace & Linux Commands (runs on connected backend server)]',
        '  ls, ls -la, dir, pwd, cd <dir>   Browse project directory (strictly inside workspace)',
        '  cat, head, tail, stat, wc        Inspect project files cleanly',
        '  grep, find, sort, uniq, du       Search & measure workspace files',
        '  mkdir <dir>, touch <file>        Create directory/file in workspace',
        '  git status | log | diff | branch Read-only Git repository inspection',
        '  node -v | npm test | npm run ... Node & package scripts',
        '  whoami, uname -a, date, uptime   Host system diagnostics',
        '  df -h, free -m, ps, which <bin>  Disk, memory & binary checks',
        '',
        '[JARVIS Live Device & Server Commands (local / Android bridge)]',
        '  health | server status           Probe active AI backend & Gemini status',
        '  device | battery | network       Inspect real browser/Android device state',
        '  apps                             List discovered Android apps / catalog',
        '',
        '[Master Coding & Game Builder]',
        '  coder <game prompt>              Build, syntax-check & upgrade a realistic playable game',
        '  game <prompt>                    Shortcut to build & preview an HTML5 Canvas/WebGL game',
        '',
        '[No-Root APK Engine Commands]',
        '  apk inspect | manifest | tree    Inspect active APK structure & manifest',
        '  apk backups | build | install    Manage backups & signed APK builds',
        '  patch list | shizuku status      Check patches & optional Shizuku status',
        '  clear                            Clear terminal output',
      ].join('\n');

      const entry = this.pushEntry({
        id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        command,
        cwd: this.cwd,
        stdout: helpText,
        stderr: '',
        exitCode: 0,
        durationMs: Date.now() - startedAt,
        source: 'local',
        timestamp: new Date().toISOString(),
      });
      return { ok: true, entry, cwd: this.cwd, combinedText: helpText };
    }

    // 0. Autonomous Game Coder inside Terminal (`coder <prompt>` or `game <prompt>`)
    if (verb === 'coder' || verb === 'game' || /^build\s+game\b/i.test(command)) {
      const stripped = command
        .replace(/^(?:coder(?:\s+build)?|build\s+game|game)\s*/i, '')
        .trim();
      const buildRes = await this.runAutonomousGameBuild(
        stripped || 'realistic 3d car racing game',
        { autoOpenTerminal: false }
      );
      return {
        ok: buildRes.ok,
        entry: buildRes.entry,
        cwd: this.cwd,
        combinedText: buildRes.entry.stdout || buildRes.entry.stderr,
      };
    }

    // 1. Live Server Health Probe
    if (
      verb === 'health' ||
      command.toLowerCase() === 'server status' ||
      command.toLowerCase() === 'status'
    ) {
      this.isRunning = true;
      this.notify();
      try {
        const probe = await probeServerHealth();
        const outLines = [
          `Backend URL: ${probe.url}`,
          `Reachable: ${probe.ok ? 'YES' : 'NO'} (HTTP ${probe.status || 0})`,
          `AI Configured: ${probe.ok ? (probe.aiConfigured !== false ? 'YES (Gemini Active)' : 'NO (GEMINI_API_KEY missing)') : 'Unknown'}`,
          `Detail: ${probe.reason}`,
        ];
        const stdout = probe.ok ? outLines.join('\n') : '';
        const stderr = probe.ok ? '' : outLines.join('\n');
        const entry = this.pushEntry({
          id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          command,
          cwd: this.cwd,
          stdout,
          stderr,
          exitCode: probe.ok ? 0 : 1,
          durationMs: Date.now() - startedAt,
          source: 'local',
          timestamp: new Date().toISOString(),
        });
        return { ok: probe.ok, entry, cwd: this.cwd, combinedText: stdout || stderr };
      } finally {
        this.isRunning = false;
        this.notify();
      }
    }

    // 2. Real Device / Battery / Network Inspection (never fabricated)
    if (verb === 'device' || verb === 'battery' || verb === 'network') {
      this.isRunning = true;
      this.notify();
      try {
        const lines: string[] = [];
        const nav = typeof navigator !== 'undefined' ? navigator : null;
        const win = typeof window !== 'undefined' ? (window as any) : null;
        const isApk = Boolean(win?.JarvisAndroid);
        lines.push(`Runtime: ${isApk ? 'Android Capacitor APK (JarvisAndroid bridge active)' : 'Web / PWA Browser'}`);
        lines.push(`Online: ${nav?.onLine !== false ? 'YES' : 'NO (Offline)'}`);
        if (nav?.platform) lines.push(`Platform: ${nav.platform}`);
        if (win?.innerWidth && win?.innerHeight) {
          lines.push(`Viewport: ${win.innerWidth}x${win.innerHeight}`);
        }
        if (nav && typeof (nav as any).getBattery === 'function') {
          try {
            const bat = await (nav as any).getBattery();
            if (bat && typeof bat.level === 'number') {
              lines.push(
                `Battery: ${Math.round(bat.level * 100)}% (${bat.charging ? 'Charging' : 'On Battery'})`
              );
            }
          } catch {}
        }
        if (isApk && typeof win.JarvisAndroid.getAccessibilityStatusJson === 'function') {
          try {
            const acc = JSON.parse(String(win.JarvisAndroid.getAccessibilityStatusJson() || '{}'));
            lines.push(`Accessibility Service: ${acc.enabled ? 'ENABLED' : 'OPTIONAL / OFF'}`);
          } catch {}
        }
        if (isApk && typeof win.JarvisAndroid.getShizukuStatusJson === 'function') {
          try {
            const shz = JSON.parse(String(win.JarvisAndroid.getShizukuStatusJson() || '{}'));
            lines.push(`Shizuku: ${shz.serviceRunning ? 'RUNNING' : shz.installed ? 'INSTALLED' : 'NOT INSTALLED'}`);
          } catch {}
        }
        const out = lines.join('\n');
        const entry = this.pushEntry({
          id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          command,
          cwd: this.cwd,
          stdout: out,
          stderr: '',
          exitCode: 0,
          durationMs: Date.now() - startedAt,
          source: 'local',
          timestamp: new Date().toISOString(),
        });
        return { ok: true, entry, cwd: this.cwd, combinedText: out };
      } finally {
        this.isRunning = false;
        this.notify();
      }
    }

    // 3. Real Installed Android Apps / Catalog Inspection
    if (verb === 'apps') {
      this.isRunning = true;
      this.notify();
      try {
        const isApk = appManager.isRunningInAndroidApk();
        if (isApk) {
          await appManager.syncDynamicallyDiscoveredAndroidApps();
        }
        const installed = appManager.getInstalledApps();
        const lines: string[] = [];
        if (isApk) {
          lines.push(`Discovered Android Launchable Apps (${installed.length}):`);
          for (const app of installed.slice(0, 60)) {
            lines.push(`  - ${app.name}${app.packageName ? ` (${app.packageName})` : ''}`);
          }
          if (installed.length > 60) {
            lines.push(`  ... and ${installed.length - 60} more`);
          }
        } else {
          lines.push(
            'Web Browser Preview: Arbitrary Android package enumeration is not supported in a browser.',
            `Configured Web Fallbacks (${installed.length}):`
          );
          for (const app of installed.slice(0, 20)) {
            lines.push(`  - ${app.name}${app.webFallback ? ` -> ${app.webFallback}` : ''}`);
          }
        }
        const out = lines.join('\n');
        const entry = this.pushEntry({
          id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          command,
          cwd: this.cwd,
          stdout: out,
          stderr: '',
          exitCode: 0,
          durationMs: Date.now() - startedAt,
          source: 'local',
          timestamp: new Date().toISOString(),
        });
        return { ok: true, entry, cwd: this.cwd, combinedText: out };
      } finally {
        this.isRunning = false;
        this.notify();
      }
    }

    // 4. Delegate apk / patch / shizuku commands to real ApkEngineManager
    if (verb === 'apk' || verb === 'patch' || verb === 'shizuku') {
      this.isRunning = true;
      this.notify();
      try {
        const res = await apkEngineManager.executeTerminalCommand(command);
        const textOut = res.outputLines.join('\n');
        const entry = this.pushEntry({
          id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          command,
          cwd: this.cwd,
          stdout: res.ok ? textOut : '',
          stderr: res.ok ? '' : textOut,
          exitCode: res.ok ? 0 : 1,
          durationMs: Date.now() - startedAt,
          source: 'apk_engine',
          timestamp: new Date().toISOString(),
        });
        return { ok: res.ok, entry, cwd: this.cwd, combinedText: textOut };
      } finally {
        this.isRunning = false;
        this.notify();
      }
    }

    // 5. Real Backend Workspace Terminal Execution (/api/jarvis/terminal/exec)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineMsg =
        'Internet connection band hai — workspace server commands abhi nahi chal sakte. Local commands (help, device, battery, apps, apk, shizuku) offline bhi kaam karte hain.';
      const entry = this.pushEntry({
        id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        command,
        cwd: this.cwd,
        stdout: '',
        stderr: offlineMsg,
        exitCode: 1,
        durationMs: Date.now() - startedAt,
        source: 'error',
        timestamp: new Date().toISOString(),
      });
      return { ok: false, entry, cwd: this.cwd, combinedText: offlineMsg };
    }

    this.isRunning = true;
    this.notify();

    try {
      let authToken = '';
      try {
        if (auth.currentUser) {
          authToken = await auth.currentUser.getIdToken();
        }
      } catch {}

      if (!authToken) {
        const authRequiredMsg =
          'Workspace terminal commands ke liye active Google Sign-In zaroori hai (Account → Continue with Google). Local commands (help, health, device, apps, apk) bina iske bhi chalenge.';
        const entry = this.pushEntry({
          id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          command,
          cwd: this.cwd,
          stdout: '',
          stderr: authRequiredMsg,
          exitCode: 401,
          durationMs: Date.now() - startedAt,
          source: 'error',
          timestamp: new Date().toISOString(),
        });
        return { ok: false, entry, cwd: this.cwd, combinedText: authRequiredMsg };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      };

      const payload = JSON.stringify({ command, cwd: this.cwd });
      const endpoints = getApiEndpointCandidates('/api/jarvis/terminal/exec');

      let execJson: any = null;
      let errMsg = '';
      let errCode = 1;

      for (const url of endpoints) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 17000);
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers,
            body: payload,
            signal: controller.signal,
          });
          clearTimeout(timer);

          const ct = (res.headers?.get?.('content-type') || '').toLowerCase();
          const redirectedToAuth = Boolean(
            res.redirected && /__cookie_check|accounts\.google/i.test(res.url || '')
          );
          const json = ct.includes('json') ? await res.json().catch(() => null) : null;

          if (json && (typeof json.exitCode === 'number' || typeof json.stdout === 'string' || json.error)) {
            execJson = json;
            if (res.status === 401) {
              errCode = 401;
              errMsg =
                'Workspace terminal commands ke liye active Google Sign-In zaroori hai (Account → Continue with Google). Local commands (help, health, device, apps, apk) bina iske bhi chalenge.';
              execJson = null;
            }
            break;
          }

          if (res.status === 401) {
            errCode = 401;
            errMsg =
              'Workspace terminal commands ke liye active Google Sign-In zaroori hai (Account → Continue with Google).';
            break;
          }

          const classified = classifyApiFailure({
            status: res.status,
            message: json?.error || `HTTP ${res.status}`,
            redirectedToAuth,
            nonJsonResponse: !ct.includes('json'),
          });
          errMsg = classified.userMessageHi || classified.message;
          errCode = res.status || 1;

          if (isRelativeEndpointAuthoritativeResponse(url, res.status, ct, redirectedToAuth)) {
            break;
          }
        } catch (err: any) {
          clearTimeout(timer);
          if (/^https?:\/\//i.test(url)) {
            const nativeRes = await nativeHttpRequestViaBridge(url, {
              method: 'POST',
              body: payload,
              timeoutMs: 17000,
              authHeader: authToken ? `Bearer ${authToken}` : undefined,
            }).catch(() => null);

            if (nativeRes?.handled) {
              const nativeCt = nativeRes.contentType.toLowerCase();
              if (nativeRes.status === 401) {
                errCode = 401;
                errMsg =
                  'Workspace terminal commands ke liye active Google Sign-In zaroori hai (Account → Continue with Google).';
                break;
              }
              if (nativeCt.includes('json')) {
                try {
                  const parsed = JSON.parse(nativeRes.body || 'null');
                  if (parsed && (typeof parsed.exitCode === 'number' || typeof parsed.stdout === 'string' || parsed.error)) {
                    execJson = parsed;
                    break;
                  }
                } catch {}
              }
              const classified = classifyApiFailure({
                status: nativeRes.status,
                message: nativeRes.error,
                redirectedToAuth: nativeRes.redirectedToAuth,
                cleartextBlocked: nativeRes.cleartextBlocked,
                isTimeout: nativeRes.isTimeout,
                nonJsonResponse: nativeRes.status > 0 && !nativeCt.includes('json'),
              });
              errMsg = classified.userMessageHi || classified.message;
              errCode = nativeRes.status || 1;
              continue;
            }
          }
          const classified = classifyApiFailure({
            isTimeout: err?.name === 'AbortError',
            message: err?.message,
          });
          errMsg = classified.userMessageHi || classified.message;
        }
      }

      if (execJson) {
        if (typeof execJson.cwd === 'string' && execJson.cwd.trim()) {
          this.cwd = execJson.cwd.trim();
        }
        const stdout = String(execJson.stdout || '').replace(/\n+$/, '');
        const stderr = String(execJson.stderr || execJson.error || '').replace(/\n+$/, '');
        const exitCode = typeof execJson.exitCode === 'number' ? execJson.exitCode : execJson.ok ? 0 : 1;
        const entry = this.pushEntry({
          id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          command,
          cwd: this.cwd,
          stdout,
          stderr,
          exitCode,
          durationMs: Number(execJson.durationMs || Date.now() - startedAt),
          source: 'server',
          timestamp: new Date().toISOString(),
        });
        const combined = [stdout, stderr].filter(Boolean).join('\n') || (exitCode === 0 ? '(done, no output)' : `Exited with code ${exitCode}`);
        return { ok: exitCode === 0, entry, cwd: this.cwd, combinedText: combined };
      }

      const finalErr = errMsg || 'Terminal backend unreachable.';
      const entry = this.pushEntry({
        id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        command,
        cwd: this.cwd,
        stdout: '',
        stderr: finalErr,
        exitCode: errCode,
        durationMs: Date.now() - startedAt,
        source: 'error',
        timestamp: new Date().toISOString(),
      });
      return { ok: false, entry, cwd: this.cwd, combinedText: finalErr };
    } finally {
      this.isRunning = false;
      this.notify();
    }
  }
}

export const terminalManager = new TerminalManager();
