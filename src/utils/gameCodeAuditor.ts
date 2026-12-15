export interface GameAuditCheck {
  id: string;
  label: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface GameAuditResult {
  syntaxOk: boolean;
  syntaxError?: string;
  score: number;
  isRealistic: boolean;
  issues: string[];
  checks: GameAuditCheck[];
  scriptCount: number;
  codeLength: number;
}

/**
 * Extracts inline <script> bodies cleanly from a self-contained HTML5 game document.
 */
export function extractInlineScriptsFromHtml(html: string): string[] {
  const src = String(html || '');
  const scripts: string[] = [];
  const regex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(src)) !== null) {
    const attrs = String(match[1] || '');
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const body = String(match[2] || '').trim();
    if (body) scripts.push(body);
  }
  return scripts;
}

/**
 * Client/runtime syntax verification using `new Function` (parse-only; never invoked).
 */
export function verifyJsSyntaxParseOnly(scriptCode: string): { ok: boolean; error?: string } {
  try {
    // Parse syntax without invoking the constructed function body.
    // eslint-disable-next-line no-new-func
    new Function(scriptCode);
    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: String(err?.message || err || 'JavaScript syntax error'),
    };
  }
}

/**
 * Performs genuine static + structural + realism rubric verification on HTML5 game code.
 * A custom syntax validator can be passed (e.g. Node `vm.Script` on server).
 */
export function auditGameHtmlStructure(
  rawHtml: string,
  syntaxValidator: (code: string) => { ok: boolean; error?: string } = verifyJsSyntaxParseOnly
): GameAuditResult {
  const html = String(rawHtml || '');
  const scripts = extractInlineScriptsFromHtml(html);
  const combinedJs = scripts.join('\n\n');

  let syntaxOk = scripts.length > 0;
  let syntaxError: string | undefined = scripts.length === 0 ? 'No inline <script> game loop found.' : undefined;

  if (scripts.length > 0) {
    for (let i = 0; i < scripts.length; i++) {
      const check = syntaxValidator(scripts[i]);
      if (!check.ok) {
        syntaxOk = false;
        syntaxError = `Script #${i + 1}: ${check.error || 'Syntax error'}`;
        break;
      }
    }
  }

  const checks: GameAuditCheck[] = [];
  const issues: string[] = [];

  // 1. Render Surface & Responsive Canvas (+20)
  const hasCanvasTag = /<canvas\b/i.test(html);
  const hasGraphicsCtx = /getContext\s*\(\s*['"](?:2d|webgl2?|experimental-webgl)['"]/i.test(combinedJs);
  const hasResponsiveCanvas = /devicePixelRatio|innerWidth|innerHeight|resize|clientWidth/i.test(combinedJs);
  const renderPts = (hasCanvasTag ? 8 : 0) + (hasGraphicsCtx ? 8 : 0) + (hasResponsiveCanvas ? 4 : 0);
  if (!hasCanvasTag || !hasGraphicsCtx) {
    issues.push('Missing HTML5 <canvas> with active 2D or WebGL2 rendering context.');
  }
  if (!hasResponsiveCanvas) {
    issues.push('Canvas lacks responsive viewport / devicePixelRatio scaling.');
  }
  checks.push({
    id: 'canvas_render',
    label: 'HTML5 Canvas / WebGL Render Surface',
    passed: hasCanvasTag && hasGraphicsCtx && hasResponsiveCanvas,
    points: renderPts,
    maxPoints: 20,
    detail: hasCanvasTag && hasGraphicsCtx ? 'Canvas + graphics context active' : 'Missing active <canvas> context',
  });

  // 2. Smooth 60fps Delta-Time Loop (+15)
  const hasRaf = /\brequestAnimationFrame\b/.test(combinedJs);
  const hasDeltaTime = /\b(?:dt|delta|deltaTime|elapsed)\b/i.test(combinedJs) || /performance\.now|Date\.now/i.test(combinedJs);
  const loopPts = (hasRaf ? 10 : 0) + (hasDeltaTime ? 5 : 0);
  if (!hasRaf) {
    issues.push('Missing requestAnimationFrame smooth render loop.');
  }
  if (!hasDeltaTime) {
    issues.push('Missing delta-time / frame-rate independent physics step.');
  }
  checks.push({
    id: 'game_loop',
    label: 'Smooth Delta-Time Game Loop',
    passed: hasRaf && hasDeltaTime,
    points: loopPts,
    maxPoints: 15,
    detail: hasRaf && hasDeltaTime ? 'requestAnimationFrame + delta-time loop verified' : 'Incomplete animation/delta loop',
  });

  // 3. Lighting, Depth, Gradients & Shadows (+15)
  const hasGradientsOrShaders =
    /createRadialGradient|createLinearGradient|createShader|gl_Position|gl_FragColor|createPattern/i.test(combinedJs);
  const hasShadowsOrGlow =
    /shadowBlur|shadowColor|globalCompositeOperation|perspective|parallax|ambient|specular|fog/i.test(combinedJs);
  const visualPts = (hasGradientsOrShaders ? 8 : 0) + (hasShadowsOrGlow ? 7 : 0);
  if (!hasGradientsOrShaders || !hasShadowsOrGlow) {
    issues.push('Needs richer lighting/shading (radial/linear gradients, shadows, glow, parallax, or 3D depth).');
  }
  checks.push({
    id: 'lighting_depth',
    label: 'Dynamic Lighting, Gradients & Depth',
    passed: hasGradientsOrShaders && hasShadowsOrGlow,
    points: visualPts,
    maxPoints: 15,
    detail:
      hasGradientsOrShaders && hasShadowsOrGlow
        ? 'Dynamic gradients, shadows/glow, or 3D depth shading found'
        : 'Flat shading detected; needs gradients/glow/depth',
  });

  // 4. Physics, Collision & Particle FX (+15)
  const hasCollisionOrPhysics =
    /\b(?:vx|vy|vz|velocity|accel|gravity|friction|speed|collision|intersects|hypot|overlap)\b/i.test(combinedJs);
  const hasParticlesOrFx =
    /\b(?:particle|particles|spark|explosion|trail|smoke|shake|recoil)\b/i.test(combinedJs);
  const physicsPts = (hasCollisionOrPhysics ? 8 : 0) + (hasParticlesOrFx ? 7 : 0);
  if (!hasCollisionOrPhysics) {
    issues.push('Missing velocity/friction/collision physics calculations.');
  }
  if (!hasParticlesOrFx) {
    issues.push('Missing particle explosions, trails, sparks, or camera-shake FX.');
  }
  checks.push({
    id: 'physics_particles',
    label: 'Physics, Collisions & Particle FX',
    passed: hasCollisionOrPhysics && hasParticlesOrFx,
    points: physicsPts,
    maxPoints: 15,
    detail:
      hasCollisionOrPhysics && hasParticlesOrFx
        ? 'Physics kinematics + particle/FX system active'
        : 'Needs physics collisions or particle effects',
  });

  // 5. Procedural Web Audio SFX (+10)
  const hasWebAudio = /\b(?:AudioContext|webkitAudioContext|createOscillator|createGain)\b/.test(combinedJs);
  const audioPts = hasWebAudio ? 10 : 0;
  if (!hasWebAudio) {
    issues.push('Missing procedural Web Audio API sound effects.');
  }
  checks.push({
    id: 'web_audio',
    label: 'Procedural Web Audio SFX',
    passed: hasWebAudio,
    points: audioPts,
    maxPoints: 10,
    detail: hasWebAudio ? 'Synthesized Web Audio SFX included' : 'No Web Audio API SFX detected',
  });

  // 6. Desktop Keyboard + Mobile Touch Controls (+15)
  const hasKeyboard = /\b(?:keydown|keyup|ArrowLeft|ArrowRight|KeyW|KeyA|KeyS|KeyD|Space)\b/i.test(combinedJs);
  const hasTouchOrPointer =
    /\b(?:touchstart|touchmove|touchend|pointerdown|pointermove|pointerup|ontouchstart)\b/i.test(html);
  const ctrlPts = (hasKeyboard ? 7 : 0) + (hasTouchOrPointer ? 8 : 0);
  if (!hasKeyboard) {
    issues.push('Missing keyboard controls (WASD / Arrow keys / Space).');
  }
  if (!hasTouchOrPointer) {
    issues.push('Missing mobile touch/pointer controls for phone playability.');
  }
  checks.push({
    id: 'controls',
    label: 'Keyboard + Mobile Touch Controls',
    passed: hasKeyboard && hasTouchOrPointer,
    points: ctrlPts,
    maxPoints: 15,
    detail:
      hasKeyboard && hasTouchOrPointer
        ? 'Desktop keyboard + mobile touch/pointer controls supported'
        : 'Incomplete desktop/mobile input controls',
  });

  // 7. Complete HUD, Restart Loop & CSP Safety (+10)
  const hasHudAndRestart =
    /\b(?:score|high\s*score|best|level|hp|health|restart|reset|play\s*again|game\s*over|start)\b/i.test(html) &&
    /\b(?:restart|resetGame|startGame|initGame|gameOver)\b/i.test(combinedJs);
  const hasExternalDeps = /<script\b[^>]*\bsrc\s*=|<link\b[^>]*>/i.test(html);
  const hasForbiddenDialogs = /\b(?:alert|confirm|prompt)\s*\(/.test(combinedJs);
  const hasStubMarkers = /\b(?:TODO|FIXME|PLACEHOLDER|not\s+implemented)\b/i.test(combinedJs);
  const hasDepth = combinedJs.length >= 1800;

  let polishPts = 0;
  if (hasHudAndRestart) polishPts += 5;
  else issues.push('Missing interactive Start/HUD/Game Over/Restart game state cycle.');
  if (!hasExternalDeps && !hasForbiddenDialogs && !hasStubMarkers && hasDepth) polishPts += 5;
  if (hasExternalDeps) issues.push('Contains external <script src> or <link> tags incompatible with strict offline CSP.');
  if (hasForbiddenDialogs) issues.push('Contains alert/confirm/prompt dialogs disallowed inside sandboxed preview.');
  if (hasStubMarkers) issues.push('Contains incomplete TODO/placeholder markers.');
  if (!hasDepth) issues.push('Implementation is too brief (<1800 chars JS) for realistic gameplay.');

  checks.push({
    id: 'hud_csp_depth',
    label: 'HUD, Game States & Sandbox CSP Safety',
    passed: hasHudAndRestart && !hasExternalDeps && !hasForbiddenDialogs && !hasStubMarkers && hasDepth,
    points: polishPts,
    maxPoints: 10,
    detail:
      polishPts === 10
        ? 'Self-contained HUD, restart flow, and CSP compliance verified'
        : 'HUD, restart state, or CSP polish incomplete',
  });

  if (!syntaxOk && syntaxError) {
    issues.unshift(`JavaScript Syntax Error: ${syntaxError}`);
  }

  const rawScore = checks.reduce((acc, c) => acc + c.points, 0);
  const score = syntaxOk ? rawScore : Math.min(rawScore, 35);
  const isRealistic = syntaxOk && score >= 80 && issues.length === 0;

  return {
    syntaxOk,
    syntaxError,
    score,
    isRealistic,
    issues,
    checks,
    scriptCount: scripts.length,
    codeLength: combinedJs.length,
  };
}
