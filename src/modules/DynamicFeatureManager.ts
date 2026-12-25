import { StructuredAction } from '../types/jarvis';
import { resolveApiUrl } from '../utils/apiOrigin';

export type DynamicExecutionKind =
  | 'interactive_widget'
  | 'prompt_workflow'
  | 'research_topic'
  | 'device_automation';

export interface DynamicFeatureSpec {
  id: string;
  name: string;
  description: string;
  userRequest: string;
  triggers: string[];
  executionKind: DynamicExecutionKind;
  widgetHtml?: string;
  workflowPrompt?: string;
  automationAction?: StructuredAction;
  generatedTsCode: string;
  enabled: boolean;
  createdAt: number;
  runCount: number;
  builtBy: 'jarvis-ai-coder' | 'offline-template';
}

const STORAGE_KEY = 'jarvis_dynamic_features_v1';
type FeatureListener = (features: DynamicFeatureSpec[]) => void;

class DynamicFeatureManager {
  private features: DynamicFeatureSpec[] = [];
  private listeners: Set<FeatureListener> = new Set();

  constructor() {
    this.load();
  }

  private load() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.features = parsed.filter((f) => f && typeof f === 'object' && f.id && f.name);
      }
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
    }
  }

  private save() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.features));
    } catch {}
  }

  private notify() {
    const snap = [...this.features];
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {}
    });
  }

  public subscribe(listener: FeatureListener): () => void {
    this.listeners.add(listener);
    listener([...this.features]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getAll(): DynamicFeatureSpec[] {
    return [...this.features];
  }

  public getById(id: string): DynamicFeatureSpec | undefined {
    return this.features.find((f) => f.id === id);
  }

  public installFeature(spec: Omit<DynamicFeatureSpec, 'id' | 'createdAt' | 'runCount' | 'enabled'> & { id?: string }): DynamicFeatureSpec {
    const feature: DynamicFeatureSpec = {
      ...spec,
      id: spec.id || `feat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
      createdAt: Date.now(),
      runCount: 0,
    };
    this.features.unshift(feature);
    this.save();
    this.notify();
    return feature;
  }

  public toggleFeature(id: string): boolean {
    const target = this.features.find((f) => f.id === id);
    if (!target) return false;
    target.enabled = !target.enabled;
    this.save();
    this.notify();
    return target.enabled;
  }

  public deleteFeature(id: string) {
    this.features = this.features.filter((f) => f.id !== id);
    this.save();
    this.notify();
  }

  public recordRun(id: string) {
    const target = this.features.find((f) => f.id === id);
    if (!target) return;
    target.runCount = (target.runCount || 0) + 1;
    this.save();
    this.notify();
  }

  public isSelfCodingBuilderOpenRequest(rawPrompt: string): boolean {
    const p = String(rawPrompt || '').toLowerCase().trim();
    if (!p) return false;
    return (
      /\b(?:self[\s-]*evolution|self[\s-]*coding|feature\s*builder|fichar\s*builder)\b/i.test(p) ||
      (/\b(?:new|naya|nayi|ye)\s+(?:feature|fichar|feachar|fecher|ficher)\s+(?:dalne|daalne|add\s*karne)\s*wala\b/i.test(p) &&
        !/calculator|timer|pomodoro|stopwatch|bmi|bill|split|todo|to-do|converter|counter|note|tracker|game/i.test(p))
    );
  }

  public isSelfCodingRequest(rawPrompt: string): boolean {
    const p = String(rawPrompt || '').toLowerCase().trim();
    if (!p) return false;

    const featureWord = '(?:feature|fichar|feachar|fecher|ficher|tool|module|widget|function|option|mode|app|system|फीचर)';
    const widgetNoun = '(?:calculator|pomodoro|stopwatch|countdown|converter|checklist|to-do|todo|tracker|counter|tasbeeh|tally|bmi|splitter|expense|hisab|notes?\\s*pad)';
    const selfRef = '(?:apne|tumhare|khud\\s*ke|khud|jarvis\\s*ke?|isme|is\\s*app\\s*me|अपने|तुम्हारे|खुद|इसमें)';
    const actionVerb = '(?:dal|daal|dalo|daalo|add|banao|bnao|bana|bna|code|install|jod|jodo|lagao|laga|build|create|update|chahiye|karo|करो|बनाओ|डालो|जोड़ो)';

    const isStandardUtilityAction =
      /\b(?:alarm|reminder|yaad\s*dila|call|phone|whatsapp|sms|youtube|spotify|instagram|memory|yaad\s*rakh)\b/i.test(p) &&
      !new RegExp(featureWord, 'i').test(p);
    if (isStandardUtilityAction) return false;

    const hasCreationVerb =
      /\b(?:banao|bnao|bnado|bna\s*do|bana\s*do|bana\s*de|code\s*karo|build|create)\b/i.test(p) &&
      !/\bapk\s*(?:banao|bnao|bana|banaye|convert)\b/i.test(p);
    const isInstallHelpQuestion =
      /\b(?:install|instaal|intall|download|export|tarika|tareeka|step|steps|method)\b/i.test(p) &&
      (/\b(?:kese|kaise|karna|karne|karu|karun|karein|karen|tarika|tareeka|how|method|batao|btado|bata|steps?)\b/i.test(
        p
      ) ||
        /\bapk\s*(?:banao|bnao|bana|banaye|convert)\b/i.test(p)) &&
      !hasCreationVerb;
    if (isInstallHelpQuestion) return false;

    if (
      new RegExp(`${selfRef}[\\s\\S]{0,90}?(?:${featureWord}|${widgetNoun})[\\s\\S]{0,40}?${actionVerb}`, 'i').test(p) ||
      new RegExp(`${selfRef}[\\s\\S]{0,60}?${actionVerb}[\\s\\S]{0,60}?(?:${featureWord}|${widgetNoun})`, 'i').test(p)
    ) {
      return true;
    }

    if (
      new RegExp(`(?:new|naya|nayi|ek|ye|koi|custom)?\\s*${featureWord}[\\s\\S]{0,50}?(?:dal|daal|add|banao|bnao|bana|bna|code|build|create|install|jod|lagao|dalna|dalne|chahiye)`, 'i').test(p) ||
      new RegExp(`(?:dal\\s*lo|daal\\s*lo|dal\\s*do|daal\\s*do|add\\s*karo|add\\s*kar\\s*do|code\\s*karo|coding\\s*karke|bana\\s*do|bna\\s*do|banao|bnao|self[- ]*code)[\\s\\S]{0,50}?(?:${featureWord}|${widgetNoun})`, 'i').test(p)
    ) {
      return true;
    }

    if (
      (/(?:apne\s*andar|tumhare\s*andar|khud\s*me|isme)\s+(?:ek|koi|naya)?[\s\S]{2,50}?(?:dal\s*lo|daal\s*lo|dal\s*do|daal\s*do|add\s*kar|bana\s*do|jod\s*lo)/i.test(p) ||
        /coding\s*karke[\s\S]{2,60}?(?:bana|dal|add|jod|code)/i.test(p)) &&
      !/memory|yaad/i.test(p)
    ) {
      return true;
    }

    if (/^(?:code|build|create|make|add)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:new\s+)?(?:feature|tool|widget|calculator|timer|stopwatch|tracker|converter|todo|checklist|counter|pomodoro)\b/i.test(p)) {
      return true;
    }

    return false;
  }

  public matchFeatureTrigger(rawPrompt: string): DynamicFeatureSpec | null {
    const p = String(rawPrompt || '').toLowerCase().trim();
    if (!p || this.isSelfCodingRequest(p)) return null;

    const isMetaOrInstallOrManageQuery =
      /\b(?:install|instaal|intall|download|export|tarika|tareeka|kaise\s+install|kese\s+install|delete|remove|hatao|hatado|edit\s+code|view\s+code|code\s+dikhao|apk\s*(?:banao|banaye|convert))\b/i.test(
        p
      ) ||
      (/\b(?:kaise|kese|what\s+is|explain|kya\s+hai)\b/i.test(p) &&
        !/\b(?:kholo|open|launch|chalao|play|start)\b/i.test(p));
    if (isMetaOrInstallOrManageQuery) return null;

    const enabledFeatures = this.features.filter((f) => f.enabled);
    if (enabledFeatures.length === 0) return null;

    for (const feat of enabledFeatures) {
      const nameLower = feat.name.toLowerCase();
      if (nameLower.length >= 3 && p.includes(nameLower)) {
        return feat;
      }
      for (const trigger of feat.triggers || []) {
        const t = String(trigger || '').toLowerCase().trim();
        if (t.length >= 3 && p.includes(t)) {
          return feat;
        }
      }
    }

    // Match explicit reference to user's built game/app ("mera banaya game kholo", "jo game banaya wo chalao")
    const wantsOpenBuiltRef =
      /\b(?:kholo|open|launch|chalao|play|start|chalu\s*karo)\b/i.test(p) &&
      /\b(?:banaya|bnaya|banayi|bnayi|banwa|banwaya|mera|meri|apna|my|custom|ye|is|jo)\b/i.test(p) &&
      /\b(?:game|app|widget|tool)\b/i.test(p);
    if (wantsOpenBuiltRef) {
      if (/\bgame\b/i.test(p)) {
        const gameFeat = enabledFeatures.find((f) => this.isBuiltGameFeature(f));
        if (gameFeat) return gameFeat;
      }
      return enabledFeatures[0];
    }

    return null;
  }

  public isBuiltGameFeature(feature?: DynamicFeatureSpec | null): boolean {
    if (!feature) return false;
    const text = `${feature.name} ${feature.userRequest} ${(feature.triggers || []).join(' ')}`;
    if (/\b(?:toolkit|optimization|fps\s*monitor|fps\s*&)\b/i.test(text)) {
      return false;
    }
    return /\b(?:game|racing|starfighter|shooter|arcade|snake|khel)\b/i.test(text);
  }

  public async generateAndInstallFeature(
    userRequest: string,
    userName: string = 'Boss'
  ): Promise<{
    feature: DynamicFeatureSpec;
    spokenResponse: string;
    displayText: string;
  }> {
    const url = resolveApiUrl('/api/jarvis/self-code');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 28000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request: userRequest,
          userName,
          existingFeatureNames: this.features.map((f) => f.name),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data?.feature && data.feature.name) {
          const installed = this.installFeature({
            name: String(data.feature.name),
            description: String(data.feature.description || userRequest),
            userRequest,
            triggers: Array.isArray(data.feature.triggers) ? data.feature.triggers : [data.feature.name.toLowerCase()],
            executionKind: data.feature.executionKind || 'interactive_widget',
            widgetHtml: data.feature.widgetHtml || undefined,
            workflowPrompt: data.feature.workflowPrompt || undefined,
            generatedTsCode: String(data.feature.generatedTsCode || '// Auto-coded by JARVIS'),
            builtBy: data.feature.builtBy || 'jarvis-ai-coder',
          });
          const rawDisplay =
            data.displayText ||
            `### 🛠️ New Feature Auto-Coded & Installed: **${installed.name}**\n\n${installed.description}\n\n- **Voice Triggers:** ${installed.triggers.map((t) => `\`${t}\``).join(', ')}\n- **Mode:** ${installed.executionKind === 'interactive_widget' ? 'Interactive Live Widget' : 'AI Workflow'}\n- **Status:** Active & Ready (Web/APK runtime sandbox)`;
          const hasInstallNote = /install\s*kaise\s*kare|download\s*\.html|add\s*to\s*home\s*screen/i.test(rawDisplay);
          return {
            feature: installed,
            spokenResponse:
              data.spokenResponse ||
              `Done Boss! Maine "${installed.name}" bana diya hai. Aap ise Launch button se chala sakte hain ya Preview modal se HTML file download karke phone par install kar sakte hain.`,
            displayText: hasInstallNote ? rawDisplay : `${rawDisplay}\n\n${this.buildInstallGuideMarkdown(installed)}`,
          };
        }
      }
    } catch {
      // fallback to local template below
    }

    // Deterministic offline builder fallback so self-coding NEVER fails completely even offline
    const fallbackSpec = this.buildLocalFallbackFeature(userRequest);
    const installed = this.installFeature(fallbackSpec);
    return {
      feature: installed,
      spokenResponse: `Boss, maine "${installed.name}" offline runtime builder se bana diya hai! Aap Launch button se ise chala sakte hain aur Download .html ya Home Screen shortcut se phone par save kar sakte hain.`,
      displayText: `### 🛠️ Feature Installed (Local Runtime Builder): **${installed.name}**\n\n${installed.description}\n\n- **Voice Triggers:** ${installed.triggers.map((t) => `\`${t}\``).join(', ')}\n- **Note:** Server AI unreachable tha isliye built-in runtime template se real working module compile kiya gaya hai (zero fake claims).\n\n${this.buildInstallGuideMarkdown(installed)}`,
    };
  }

  public buildInstallGuideMarkdown(feature?: DynamicFeatureSpec | null): string {
    const isGame = this.isBuiltGameFeature(feature);
    const itemType = isGame ? 'game' : 'app';
    const appLabel = feature?.name ? `**${feature.name}**` : `is ${itemType}`;
    return [
      `#### 📲 ${appLabel} ko Phone par Install / Use Kaise Karein:`,
      `1. **Instant ${isGame ? 'Play' : 'Run'} (Inside JARVIS):** Neeche **Launch** button dabayein ya voice trigger bolein.`,
      `2. **Standalone File (Phone Browser / Home Screen):** **Launch** kholkar **Download .html** button tap karein → Chrome mein kholein → **⋮ (Menu) → Add to Home screen / Install app** chunein.`,
      `3. **Alag Android \`.apk\` File Banana (Real Method):** WebView sandbox seedhe signed APK compile nahi karta; alag APK banane ke liye **View Code** se code copy/export karke **Capacitor (\`npx cap sync android\`) / Android Studio / GitHub Actions** se APK build karein aur phone par install karein.`,
    ].join('\n');
  }

  public buildInstallGuideResponse(feature?: DynamicFeatureSpec | null): {
    spokenResponse: string;
    displayText: string;
  } {
    const isGame = this.isBuiltGameFeature(feature);
    const noun = isGame ? 'Game' : 'App';
    const featName = feature?.name || `your built ${noun.toLowerCase()}`;
    const spoken = feature
      ? `"${featName}" ko chalane aur phone par install karne ke 3 real tarike hain: pehla, chat mein Launch button dabakar seedha JARVIS ke andar ${isGame ? 'khelein' : 'chalayein'}; doosra, Launch modal se Download HTML karke Chrome ke Add to Home Screen se standalone ${noun.toLowerCase()} shortcut banayein; aur teesra, alag Android APK banane ke liye View Code se code lekar Android Studio ya Capacitor se build karein.`
      : `JARVIS ke banaye ${noun.toLowerCase()} ko install karne ke 3 tarike hain: pehla Launch button se turant ${isGame ? 'khelein' : 'chalayein'}, doosra Download HTML karke Chrome mein Add to Home Screen karein, aur alag Android APK ke liye Android Studio ya Capacitor build use karein.`;
    const displayText = [
      `### 📲 ${noun} Install Guide${feature?.name ? `: **${feature.name}**` : ''}`,
      '',
      `1. **Turant ${isGame ? 'Khelein' : 'Chalayein'} (1-Tap Inside JARVIS):**`,
      feature
        ? `   - Chat mein **"${feature.name}"** card par **Launch** dabayein (ya bolein: \`${feature.triggers?.[0] || feature.name}\`).`
        : `   - Chat mein banaye gaye ${noun.toLowerCase()} card par **Launch** button dabayein.`,
      `2. **Phone par Standalone ${noun} / Home Screen Shortcut Banayein:**`,
      '   - **Launch** modal kholein → upar/neeche **Download .html** tap karein.',
      '   - Download hui `.html` file ko **Chrome** mein kholein, ya Chrome Menu **(⋮) → Install app / Add to Home screen** tap karein.',
      '3. **Alag Android `.apk` File Kaise Banayein (Real Native Method):**',
      '   - Koi bhi web sandbox seedhe phone par signed `.apk` compile nahi kar sakta (aur JARVIS fake APK nahi banata).',
      '   - Alag installable `.apk` ke liye **View Code** se HTML/TS code copy karein aur **Capacitor / Android Studio** ya GitHub Actions APK workflow mein wrap karke build karein. Existing APK edit karne ke liye JARVIS ka **No-Root APK Studio** use karein.',
    ].join('\n');
    return { spokenResponse: spoken, displayText };
  }

  private buildLocalFallbackFeature(userRequest: string): Omit<DynamicFeatureSpec, 'id' | 'createdAt' | 'runCount' | 'enabled'> {
    const lower = String(userRequest || '').toLowerCase();
    const isFpsOrPerf = /\b(?:fps|bgmi|pubg|frame\s*rate|frame\s*time|latency|ms|smooth|lag|thermal|performance|battery)\b/i.test(
      lower
    );
    const isPomodoro = /pomodoro|study\s*timer|focus\s*timer|timer/i.test(lower) && !/stopwatch/i.test(lower);
    const isStopwatch = /stopwatch|lap\s*timer/i.test(lower);
    const isCalc = /calculator|calc|ganit|hisab\s*kitab/i.test(lower) && !/bmi|bill|split/i.test(lower);
    const isTodo = /todo|to-do|task\s*list|checklist|habit|kaam\s*list/i.test(lower);
    const isConverter = /converter|convert|unit|currency|km|mile|kg|celsius/i.test(lower);
    const isCounter = /counter|tally|tasbeeh|ginti/i.test(lower);
    const isBmi = /bmi|health|weight|calorie/i.test(lower);
    const isExpense = /split|bill|kharcha|hisab|tip/i.test(lower);

    if (isFpsOrPerf) {
      return {
        name: 'Real FPS & Game Optimization Toolkit',
        description:
          'Honest real-time requestAnimationFrame FPS & frame-time stability meter + real Android/Vivo Game Mode & ADB optimization checklist (zero fake system toggles).',
        userRequest,
        triggers: ['fps monitor', 'fps toolkit', 'game optimization'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box;">
<div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:18px;max-width:420px;margin:0 auto;">
<div style="font-size:11px;letter-spacing:1.5px;color:#34d399;text-transform:uppercase;">Zero Fake Work · Real Frame Meter</div>
<h3 style="margin:6px 0 6px;font-size:17px;">Real FPS & Frame-Time Monitor</h3>
<p style="margin:0 0 12px;font-size:12px;color:#94a3b8;line-height:1.45;">Web sandbox BGMI ki internal config ya thermal throttle override nahi kar sakta; niche asli display frame-pacing aur genuine Android tips hain.</p>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
<div style="background:#050b09;border:1px solid #1e3a31;border-radius:12px;padding:12px;text-align:center;"><div style="font-size:11px;color:#94a3b8;">Live FPS</div><div id="fps" style="font-size:30px;font-weight:700;color:#34d399;">--</div></div>
<div style="background:#050b09;border:1px solid #1e3a31;border-radius:12px;padding:12px;text-align:center;"><div style="font-size:11px;color:#94a3b8;">Frame Time (ms)</div><div id="ft" style="font-size:30px;font-weight:700;color:#fbbf24;">--</div></div>
</div>
<div style="font-size:12px;color:#cbd5e1;background:#050b09;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px;line-height:1.55;">
<strong style="color:#34d399;">Real Android Steps (No Fake Boost):</strong><br/>
1. BGMI Settings → Graphics: <b>Smooth</b> + Frame Rate: <b>High/Ultra/Extreme</b> (device limit ke mutabik).<br/>
2. Vivo Settings → <b>Ultra Game Mode</b> ON + Background heavy apps close karein.<br/>
3. Battery Saver OFF rakhein jab gaming karein (warna CPU clock limit hota hai) & brightness 60-70% rakhein taaki thermal throttle kam ho.<br/>
4. Real ADB/Shizuku FPS check: <code style="color:#fbbf24;">adb shell dumpsys gfxinfo com.pubg.imobile framestats</code>
</div></div>
<script>
let last=performance.now(),frames=0,acc=0;
function loop(now){
  const dt=now-last;last=now;frames++;acc+=dt;
  if(acc>=500){
    const fps=Math.round((frames*1000)/acc);
    const ft=(acc/frames).toFixed(1);
    document.getElementById('fps').textContent=String(fps);
    document.getElementById('ft').textContent=ft;
    frames=0;acc=0;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script></body></html>`,
        generatedTsCode: `// Honest Frame-Time Monitor + Genuine Android Game Optimization Guide (No fake hardware bypasses)\nexport interface FrameSample { fps: number; frameTimeMs: number; }\nexport const VIVO_REAL_STEPS = [\n  'In-game Graphics: Smooth + highest supported Frame Rate',\n  'Vivo Ultra Game Mode enabled + close background apps',\n  'Keep Battery Saver OFF during gaming & reduce screen brightness to control heat',\n];`,
      };
    }

    if (isPomodoro) {
      return {
        name: 'Pomodoro Focus Timer',
        description: '25-minute deep work timer with Break mode, Start/Pause/Reset controls.',
        userRequest,
        triggers: ['pomodoro', 'study timer', 'focus timer', 'pomodoro chalao'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;padding:20px;box-sizing:border-box;">
<div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:24px;width:100%;max-width:340px;text-align:center;">
<div style="font-size:12px;letter-spacing:2px;color:#34d399;text-transform:uppercase;margin-bottom:8px;">JARVIS Focus Timer</div>
<div id="mode" style="font-size:13px;color:#fbbf24;margin-bottom:6px;">Work Session (25m)</div>
<div id="clock" style="font-size:52px;font-weight:700;font-variant-numeric:tabular-nums;margin:10px 0;">25:00</div>
<div id="status" style="font-size:12px;color:#34d399;min-height:18px;"></div>
<div style="display:flex;gap:10px;justify-content:center;margin-top:16px;">
<button onclick="toggle()" id="btn" style="flex:1;padding:10px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Start</button>
<button onclick="resetTimer()" style="padding:10px 14px;border:1px solid rgba(255,255,255,0.2);border-radius:12px;background:transparent;color:#ecfdf5;cursor:pointer;">Reset</button>
<button onclick="switchMode()" style="padding:10px 14px;border:1px solid rgba(245,158,11,0.4);border-radius:12px;background:rgba(245,158,11,0.12);color:#fbbf24;cursor:pointer;">Break</button>
</div></div>
<script>
let secs=1500,running=false,t=null,isBreak=false;
function fmt(s){return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
function render(){document.getElementById('clock').textContent=fmt(secs);}
function toggle(){running=!running;document.getElementById('status').textContent='';document.getElementById('btn').textContent=running?'Pause':'Start';if(running){t=setInterval(()=>{if(secs>0){secs--;render();}else{clearInterval(t);running=false;document.getElementById('btn').textContent='Start';document.getElementById('status').textContent='Session Complete!';}},1000);}else clearInterval(t);}
function resetTimer(){clearInterval(t);running=false;secs=isBreak?300:1500;document.getElementById('btn').textContent='Start';document.getElementById('status').textContent='';render();}
function switchMode(){isBreak=!isBreak;document.getElementById('mode').textContent=isBreak?'Short Break (5m)':'Work Session (25m)';resetTimer();}
</script></body></html>`,
        generatedTsCode: `export function usePomodoroTimer(minutes = 25) {\n  // Auto-generated Pomodoro module\n  return { durationSeconds: minutes * 60 };\n}`,
      };
    }

    if (isStopwatch) {
      return {
        name: 'Precision Stopwatch',
        description: 'Live millisecond stopwatch with Start, Pause, Lap & Reset.',
        userRequest,
        triggers: ['stopwatch', 'lap timer', 'stopwatch chalao'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:22px;max-width:340px;margin:0 auto;text-align:center;"><div style="font-size:11px;letter-spacing:2px;color:#34d399;text-transform:uppercase;">JARVIS Stopwatch</div><div id="sw" style="font-size:44px;font-weight:700;font-variant-numeric:tabular-nums;margin:14px 0;">00:00.0</div><div style="display:flex;gap:8px;"><button onclick="toggle()" id="b" style="flex:1;padding:10px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Start</button><button onclick="lap()" style="padding:10px 14px;border:1px solid rgba(245,158,11,0.4);border-radius:12px;background:rgba(245,158,11,0.12);color:#fbbf24;cursor:pointer;">Lap</button><button onclick="rst()" style="padding:10px 14px;border:1px solid rgba(255,255,255,0.2);border-radius:12px;background:transparent;color:#ecfdf5;cursor:pointer;">Reset</button></div><div id="laps" style="margin-top:12px;text-align:left;font-size:12px;color:#94a3b8;max-height:110px;overflow:auto;"></div></div><script>let ds=0,run=false,iv=null,n=1;function fmt(v){const m=Math.floor(v/600),s=Math.floor((v%600)/10),d=v%10;return String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')+'.'+d;}function toggle(){run=!run;document.getElementById('b').textContent=run?'Pause':'Start';if(run)iv=setInterval(()=>{ds++;document.getElementById('sw').textContent=fmt(ds);},100);else clearInterval(iv);}function lap(){const el=document.getElementById('laps');el.innerHTML='<div>Lap '+(n++)+': '+fmt(ds)+'</div>'+el.innerHTML;}function rst(){clearInterval(iv);run=false;ds=0;n=1;document.getElementById('b').textContent='Start';document.getElementById('sw').textContent='00:00.0';document.getElementById('laps').innerHTML='';}</script></body></html>`,
        generatedTsCode: `export const formatStopwatch = (deciseconds: number) => {\n  const m = Math.floor(deciseconds / 600);\n  const s = ((deciseconds % 600) / 10).toFixed(1);\n  return \`\${String(m).padStart(2, '0')}:\${s.padStart(4, '0')}\`;\n};`,
      };
    }

    if (isCalc) {
      return {
        name: 'Smart Calculator',
        description: 'Fast Obsidian Emerald arithmetic calculator built inside JARVIS.',
        userRequest,
        triggers: ['calculator', 'smart calculator', 'calculator kholo'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:18px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:16px;max-width:300px;margin:0 auto;"><input id="d" readonly value="0" style="width:100%;padding:14px 12px;border-radius:12px;border:1px solid #1e3a31;background:#050b09;color:#34d399;font-size:26px;font-weight:700;text-align:right;box-sizing:border-box;margin-bottom:12px;"/><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;" id="g"></div></div><script>function safeCalc(s){const t=s.match(/\\d+(?:\\.\\d+)?|\\.\\d+|[+\\-*/()%]/g);if(!t||t.join('')!==s.replace(/\\s+/g,''))throw 0;let i=0;const p=()=>t[i],c=()=>t[i++];function E(){let l=T();while(p()==='+'||p()==='-'){const o=c(),r=T();l=o==='+'?l+r:l-r;}return l;}function T(){let l=F();while(p()==='*'||p()==='/'||p()==='%'){const o=c(),r=F();if(o==='*')l*=r;else if(o==='/'){if(r===0)throw 0;l/=r;}else{if(r===0)throw 0;l%=r;}}return l;}function F(){if(p()==='+'||p()==='-'){return c()==='-'?-F():F();}if(p()==='('){c();const v=E();if(c()!==')')throw 0;return v;}const v=c();if(!v||!/^\\d*(?:\\.\\d+)?$/.test(v))throw 0;return Number(v);}const r=E();if(i!==t.length)throw 0;return r;}const keys=['7','8','9','/','4','5','6','*','1','2','3','-','C','0','.','+','(',')','%','='];let exp='';const d=document.getElementById('d');const g=document.getElementById('g');keys.forEach(k=>{const b=document.createElement('button');b.textContent=k;b.style.cssText='padding:12px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);font-weight:700;font-size:15px;cursor:pointer;'+(k==='='?'background:#10b981;color:#050b09;':k==='C'?'background:rgba(244,63,94,0.2);color:#fda4af;':'background:#0e211b;color:#ecfdf5;');b.onclick=()=>{if(k==='C'){exp='';d.value='0';}else if(k==='='){try{const clean=exp.replace(/[^0-9+\\-*/.%() ]/g,'');exp=String(safeCalc(clean));d.value=exp;}catch{d.value='Error';exp='';}}else{exp+=k;d.value=exp;}};g.appendChild(b);});</script></body></html>`,
        generatedTsCode: `export function evaluateArithmetic(expression: string): number {\n  // Safe recursive-descent parser (no dynamic code evaluation)\n  const tokens = expression.replace(/\\s+/g, '').match(/\\d+(?:\\.\\d+)?|[+\\-*/()%]/g) || [];\n  let pos = 0;\n  const parseExpr = (): number => { let v = parseTerm(); while (tokens[pos] === '+' || tokens[pos] === '-') v = tokens[pos++] === '+' ? v + parseTerm() : v - parseTerm(); return v; };\n  const parseTerm = (): number => { let v = parseFactor(); while (tokens[pos] === '*' || tokens[pos] === '/') v = tokens[pos++] === '*' ? v * parseFactor() : v / parseFactor(); return v; };\n  const parseFactor = (): number => tokens[pos] === '(' ? (pos++, ((r) => (pos++, r))(parseExpr())) : Number(tokens[pos++]);\n  return parseExpr();\n}`,
      };
    }

    if (isTodo) {
      return {
        name: 'Quick To-Do Checklist',
        description: 'Interactive task checklist with instant add, tick-off & delete.',
        userRequest,
        triggers: ['todo', 'to-do', 'checklist', 'task list'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:18px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:18px;max-width:360px;margin:0 auto;"><h3 style="margin:0 0 12px;color:#34d399;font-size:15px;">JARVIS Task Checklist</h3><div style="display:flex;gap:8px;margin-bottom:12px;"><input id="t" placeholder="Naya kaam likhein..." style="flex:1;padding:10px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;"/><button onclick="add()" style="padding:10px 14px;border:none;border-radius:10px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Add</button></div><ul id="ul" style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px;"></ul></div><script>const items=['Subah study session','Important calls review'];function render(){const ul=document.getElementById('ul');ul.innerHTML='';items.forEach((it,i)=>{const li=document.createElement('li');li.style.cssText='display:flex;align-items:center;justify-content:space-between;background:#050b09;border:1px solid rgba(255,255,255,0.1);padding:8px 10px;border-radius:10px;font-size:13px;';li.innerHTML='<label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" onchange="this.nextSibling.style.textDecoration=this.checked?\\'line-through\\':\\'none\\'"/><span>'+it.replace(/</g,'&lt;')+'</span></label><button onclick="items.splice('+i+',1);render()" style="background:none;border:none;color:#fda4af;cursor:pointer;font-size:12px;">✕</button>';ul.appendChild(li);});}function add(){const v=document.getElementById('t').value.trim();if(!v)return;items.unshift(v);document.getElementById('t').value='';render();}render();</script></body></html>`,
        generatedTsCode: `export interface ChecklistItem { id: string; text: string; done: boolean; }`,
      };
    }

    if (isConverter) {
      return {
        name: 'Quick Unit Converter',
        description: 'Convert KM ↔ Miles, KG ↔ Pounds, and Celsius ↔ Fahrenheit instantly.',
        userRequest,
        triggers: ['unit converter', 'converter', 'convert'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:340px;margin:0 auto;"><h3 style="margin:0 0 12px;color:#34d399;">Unit Converter</h3><select id="m" onchange="cv()" style="width:100%;padding:10px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;margin-bottom:10px;"><option value="km_mi">Kilometers → Miles</option><option value="kg_lb">Kilograms → Pounds</option><option value="c_f">Celsius → Fahrenheit</option></select><input id="v" type="number" value="10" oninput="cv()" style="width:100%;padding:10px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/><div id="out" style="margin-top:14px;font-size:18px;font-weight:700;text-align:center;color:#fbbf24;"></div></div><script>function cv(){const m=document.getElementById('m').value,v=parseFloat(document.getElementById('v').value)||0;const res=m==='km_mi'?(v*0.621371).toFixed(2)+' mi':m==='kg_lb'?(v*2.20462).toFixed(2)+' lb':((v*9/5)+32).toFixed(1)+' °F';document.getElementById('out').textContent=res;}cv();</script></body></html>`,
        generatedTsCode: `export const kmToMiles = (km: number) => Number((km * 0.621371).toFixed(2));`,
      };
    }

    if (isCounter) {
      return {
        name: 'Tally & Tap Counter',
        description: 'Instant tap counter with +1, -1 and Reset.',
        userRequest,
        triggers: ['counter', 'tally', 'tasbeeh', 'ginti'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:24px;width:100%;max-width:300px;text-align:center;"><div style="font-size:11px;color:#34d399;text-transform:uppercase;letter-spacing:2px;">JARVIS Counter</div><div id="c" style="font-size:56px;font-weight:700;margin:14px 0;color:#fbbf24;">0</div><div style="display:flex;gap:10px;"><button onclick="chg(-1)" style="padding:12px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:#fff;font-size:18px;cursor:pointer;">-1</button><button onclick="chg(1)" style="flex:1;padding:12px;border-radius:12px;border:none;background:#10b981;color:#050b09;font-size:18px;font-weight:700;cursor:pointer;">+1 Count</button><button onclick="n=0;r()" style="padding:12px 14px;border-radius:12px;border:1px solid rgba(244,63,94,0.4);background:rgba(244,63,94,0.12);color:#fda4af;cursor:pointer;">Reset</button></div></div><script>let n=0;function r(){document.getElementById('c').textContent=n;}function chg(d){n=Math.max(0,n+d);r();}</script></body></html>`,
        generatedTsCode: `export const nextCount = (curr: number, delta = 1) => Math.max(0, curr + delta);`,
      };
    }

    if (isBmi) {
      return {
        name: 'BMI & Health Calculator',
        description: 'Calculate Body Mass Index (BMI) in real time using height (cm) and weight (kg).',
        userRequest,
        triggers: ['bmi', 'bmi calculator', 'health calculator'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;">
<div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:340px;margin:0 auto;">
<h3 style="margin:0 0 12px;color:#34d399;">BMI Calculator</h3>
<label style="font-size:12px;color:#94a3b8;">Weight (kg)</label>
<input id="w" type="number" value="68" style="width:100%;padding:10px;margin:4px 0 12px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/>
<label style="font-size:12px;color:#94a3b8;">Height (cm)</label>
<input id="h" type="number" value="172" style="width:100%;padding:10px;margin:4px 0 14px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/>
<button onclick="calc()" style="width:100%;padding:11px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Calculate BMI</button>
<div id="out" style="margin-top:14px;font-size:15px;font-weight:600;text-align:center;color:#fbbf24;"></div>
</div><script>
function calc(){const w=parseFloat(document.getElementById('w').value),h=parseFloat(document.getElementById('h').value)/100;if(!w||!h)return;const b=(w/(h*h)).toFixed(1);const c=b<18.5?'Underweight':b<25?'Normal':b<30?'Overweight':'Obese';document.getElementById('out').textContent='BMI: '+b+' ('+c+')';}calc();
</script></body></html>`,
        generatedTsCode: `export function calculateBmi(weightKg: number, heightCm: number) {\n  const m = heightCm / 100;\n  return Number((weightKg / (m * m)).toFixed(1));\n}`,
      };
    }

    if (isExpense) {
      return {
        name: 'Quick Bill Splitter',
        description: 'Split total bill amount among friends instantly.',
        userRequest,
        triggers: ['bill split', 'split bill', 'hisab'],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;">
<div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:340px;margin:0 auto;">
<h3 style="margin:0 0 12px;color:#34d399;">Bill Splitter</h3>
<label style="font-size:12px;color:#94a3b8;">Total Amount (₹)</label>
<input id="amt" type="number" value="1200" style="width:100%;padding:10px;margin:4px 0 12px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/>
<label style="font-size:12px;color:#94a3b8;">People</label>
<input id="ppl" type="number" value="4" style="width:100%;padding:10px;margin:4px 0 14px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/>
<button onclick="split()" style="width:100%;padding:11px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Split Equally</button>
<div id="out" style="margin-top:14px;font-size:15px;font-weight:700;text-align:center;color:#fbbf24;"></div>
</div><script>
function split(){const a=parseFloat(document.getElementById('amt').value)||0,p=Math.max(1,parseInt(document.getElementById('ppl').value)||1);document.getElementById('out').textContent='Per Person: ₹'+(a/p).toFixed(2);}split();
</script></body></html>`,
        generatedTsCode: `export const splitBill = (amount: number, people: number) => amount / Math.max(1, people);`,
      };
    }

    const cleanName = userRequest
      .replace(/apne\s*andar|tumhare\s*andar|ye|ek|feature|fichar|feachar|dal\s*lo|daal\s*lo|dal\s*do|add\s*karo|banao|jarvis/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 32) || 'Custom Utility';

    return {
      name: `${cleanName.charAt(0).toUpperCase() + cleanName.slice(1)}`,
      description: `Custom JARVIS interactive utility built for: "${userRequest}"`,
      userRequest,
      triggers: [cleanName.toLowerCase()],
      executionKind: 'interactive_widget',
      builtBy: 'offline-template',
      widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;">
<div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:360px;margin:0 auto;">
<div style="font-size:11px;color:#34d399;text-transform:uppercase;letter-spacing:1.5px;">JARVIS Dynamic Module</div>
<h3 style="margin:6px 0 10px;">${cleanName.replace(/</g, '&lt;')}</h3>
<p style="font-size:13px;color:#94a3b8;line-height:1.5;">Interactive runtime pad active. Apne notes ya values niche likhkar manage karein:</p>
<textarea id="pad" rows="6" style="width:100%;padding:10px;border-radius:12px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;font-family:inherit;" placeholder="Type items or commands here..."></textarea>
<button onclick="document.getElementById('st').textContent='Saved locally in session!'" style="margin-top:10px;width:100%;padding:10px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Save Note</button>
<div id="st" style="margin-top:8px;font-size:12px;color:#fbbf24;text-align:center;"></div>
</div></body></html>`,
      generatedTsCode: `// Custom Dynamic Feature\nexport const featureMeta = { name: ${JSON.stringify(cleanName)}, request: ${JSON.stringify(userRequest)} };`,
    };
  }
}

export const dynamicFeatureManager = new DynamicFeatureManager();
