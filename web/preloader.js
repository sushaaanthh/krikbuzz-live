(() => {
  const overlay = document.getElementById('matchIntro');
  if (!overlay) {
    document.body.classList.remove('preloading');
    return;
  }

  const canvas = document.getElementById('introCanvas');
  const skipBtn = document.getElementById('introSkip');
  const wordmark = document.getElementById('introWordmark');
  const liveTag = document.getElementById('introLiveTag');
  const caption = document.getElementById('introCaption');
  const progressBar = document.getElementById('introProgressBar');
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const STATES = {
    IDLE: 'IDLE',
    ATMOSPHERE: 'ATMOSPHERE',
    SWING_IMPACT: 'SWING_IMPACT',
    REVEAL: 'REVEAL',
    EXIT: 'EXIT',
    DONE: 'DONE',
  };

  let currentState = STATES.IDLE;
  let rafId = 0;
  let fallbackTimer = 0;
  let startTime = 0;
  let hasExited = false;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let ctx = null;

  const particles = Array.from({ length: 42 }, (_, idx) => ({
    x: ((idx * 73) % 100) / 100,
    y: ((idx * 41) % 100) / 100,
    r: 0.8 + (idx % 3) * 0.65,
    vx: (((idx % 7) - 3) * 0.008),
    vy: -0.008 - (idx % 4) * 0.004,
    alpha: 0.14 + (idx % 5) * 0.08,
  }));

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeInQuad(t) {
    return t * t;
  }

  function resizeCanvas() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function transitionState(next) {
    if (currentState === next || hasExited) return;
    currentState = next;
    overlay.dataset.stage = next;
    if (next === STATES.REVEAL) {
      wordmark?.classList.add('is-revealed');
      liveTag?.classList.add('is-revealed');
      caption?.classList.add('is-revealed');
    }
  }

  function finishIntro() {
    if (hasExited) return;
    hasExited = true;
    transitionState(STATES.EXIT);
    window.clearTimeout(fallbackTimer);
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resizeCanvas);

    overlay.classList.add('intro-exit');
    document.body.classList.remove('preloading');
    document.body.classList.add('intro-complete');

    window.setTimeout(() => {
      currentState = STATES.DONE;
      overlay.remove();
    }, 680);
  }

  function drawStadiumBackdrop(elapsed) {
    if (!ctx) return;
    const atmosProgress = clamp(elapsed / 950, 0, 1);
    const fadeOutReveal = elapsed > 2350 ? clamp(1 - (elapsed - 2350) / 700, 0.25, 1) : 1;

    ctx.fillStyle = '#090A09';
    ctx.fillRect(0, 0, width, height);

    // Subtle desaturated turf horizon glow
    const turfGlow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.85,
      width * 0.05,
      width * 0.5,
      height * 0.82,
      width * 0.72,
    );
    turfGlow.addColorStop(0, `rgba(22, 34, 24, ${0.42 * atmosProgress * fadeOutReveal})`);
    turfGlow.addColorStop(0.55, `rgba(12, 18, 13, ${0.28 * atmosProgress})`);
    turfGlow.addColorStop(1, 'rgba(9, 10, 9, 0)');
    ctx.fillStyle = turfGlow;
    ctx.fillRect(0, 0, width, height);

    // Stadium floodlight cones from top corners
    const towerPositions = [width * 0.18, width * 0.82];
    for (const tx of towerPositions) {
      const beam = ctx.createRadialGradient(tx, -height * 0.08, 4, width * 0.5, height * 0.54, Math.max(width, height) * 0.75);
      beam.addColorStop(0, `rgba(245, 245, 240, ${0.14 * atmosProgress * fadeOutReveal})`);
      beam.addColorStop(0.35, `rgba(245, 245, 240, ${0.045 * atmosProgress * fadeOutReveal})`);
      beam.addColorStop(1, 'rgba(9, 10, 9, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, width, height);
    }

    // Subtle pitch strip perspective lines
    ctx.save();
    ctx.strokeStyle = `rgba(245, 245, 240, ${0.055 * atmosProgress * fadeOutReveal})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(width * 0.44, height * 0.62);
    ctx.lineTo(width * 0.34, height);
    ctx.moveTo(width * 0.56, height * 0.62);
    ctx.lineTo(width * 0.66, height);
    ctx.moveTo(width * 0.39, height * 0.76);
    ctx.lineTo(width * 0.61, height * 0.76);
    ctx.stroke();
    ctx.restore();

    // Faint floating stadium dust particles
    for (const p of particles) {
      const px = ((p.x + p.vx * (elapsed / 1000)) % 1 + 1) % 1 * width;
      const py = ((p.y + p.vy * (elapsed / 1000)) % 1 + 1) % 1 * height;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(245, 245, 240, ${p.alpha * atmosProgress * fadeOutReveal})`;
      ctx.fill();
    }
  }

  function drawCricketBat(cx, cy, angleRad, scale, alpha) {
    if (!ctx || alpha <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    // Handle grip
    const gripGrad = ctx.createLinearGradient(-8, -118, 8, -118);
    gripGrad.addColorStop(0, '#1B1D1B');
    gripGrad.addColorStop(0.5, '#3A3E3A');
    gripGrad.addColorStop(1, '#121512');
    ctx.fillStyle = gripGrad;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(-6, -124, 12, 48, 4);
    } else {
      ctx.rect(-6, -124, 12, 48);
    }
    ctx.fill();

    // Orange handle binding ring
    ctx.fillStyle = '#FF7138';
    ctx.fillRect(-6.5, -84, 13, 5);

    // Willow blade
    const bladeGrad = ctx.createLinearGradient(-22, -76, 22, 86);
    bladeGrad.addColorStop(0, '#E8DFCF');
    bladeGrad.addColorStop(0.45, '#CFC3AE');
    bladeGrad.addColorStop(0.85, '#9E907B');
    bladeGrad.addColorStop(1, '#756856');

    ctx.fillStyle = bladeGrad;
    ctx.beginPath();
    ctx.moveTo(-8, -76);
    ctx.lineTo(8, -76);
    ctx.lineTo(22, -52);
    ctx.lineTo(21, 74);
    ctx.quadraticCurveTo(21, 88, 0, 90);
    ctx.quadraticCurveTo(-21, 88, -21, 74);
    ctx.lineTo(-22, -52);
    ctx.closePath();
    ctx.fill();

    // Center spine ridge highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -72);
    ctx.lineTo(0, 76);
    ctx.stroke();

    // Edge outline
    ctx.strokeStyle = 'rgba(9, 10, 9, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
  }

  function drawCricketBall(x, y, radius, seamAngle, motionAlpha) {
    if (!ctx || radius <= 0.5 || motionAlpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = motionAlpha;

    // Grounded ambient rim glow
    const glow = ctx.createRadialGradient(x, y, radius * 0.4, x, y, radius * 1.9);
    glow.addColorStop(0, 'rgba(255, 113, 56, 0.28)');
    glow.addColorStop(1, 'rgba(255, 113, 56, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Clip to sphere
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();

    // 3D leather sphere shading (orange-burnt red cricket ball)
    const sphereGrad = ctx.createRadialGradient(
      x - radius * 0.34,
      y - radius * 0.34,
      radius * 0.08,
      x + radius * 0.14,
      y + radius * 0.18,
      radius * 1.15,
    );
    sphereGrad.addColorStop(0, '#FFA072');
    sphereGrad.addColorStop(0.24, '#FF7138');
    sphereGrad.addColorStop(0.62, '#B94B24');
    sphereGrad.addColorStop(0.88, '#5E1E0B');
    sphereGrad.addColorStop(1, '#260A03');
    ctx.fillStyle = sphereGrad;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

    // Subtle leather sheen band
    ctx.strokeStyle = 'rgba(245, 245, 240, 0.14)';
    ctx.lineWidth = Math.max(1, radius * 0.08);
    ctx.beginPath();
    ctx.arc(x - radius * 0.25, y - radius * 0.25, radius * 0.52, Math.PI * 0.9, Math.PI * 1.65);
    ctx.stroke();

    // Stitched seam rotating across sphere
    ctx.translate(x, y);
    ctx.rotate(seamAngle);
    ctx.strokeStyle = 'rgba(245, 245, 240, 0.88)';
    ctx.lineWidth = Math.max(1.2, radius * 0.055);
    ctx.setLineDash([Math.max(2, radius * 0.14), Math.max(2, radius * 0.11)]);

    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.28, radius * 0.96, 0, -Math.PI * 0.48, Math.PI * 0.48);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(-radius * 0.07, 0, radius * 0.28, radius * 0.96, 0, -Math.PI * 0.48, Math.PI * 0.48);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.restore();

    // Crisp rim highlight
    ctx.save();
    ctx.globalAlpha = motionAlpha * 0.4;
    ctx.strokeStyle = '#FF9C72';
    ctx.lineWidth = Math.max(1, radius * 0.025);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function frame(now) {
    if (hasExited) return;
    const elapsed = now - startTime;
    const totalDuration = 3750;

    if (progressBar) {
      progressBar.style.width = `${clamp((elapsed / totalDuration) * 100, 0, 100)}%`;
    }

    if (elapsed < 720) {
      transitionState(STATES.ATMOSPHERE);
    } else if (elapsed < 2250) {
      transitionState(STATES.SWING_IMPACT);
    } else if (elapsed < 3450) {
      transitionState(STATES.REVEAL);
    } else {
      finishIntro();
      return;
    }

    // Impact micro-shake window (1320ms - 1520ms)
    let shakeX = 0;
    let shakeY = 0;
    if (elapsed >= 1320 && elapsed <= 1520) {
      const decay = 1 - (elapsed - 1320) / 200;
      shakeX = Math.sin((elapsed - 1320) * 0.19) * 6 * decay;
      shakeY = Math.cos((elapsed - 1320) * 0.23) * 4 * decay;
    }

    if (ctx) {
      ctx.save();
      ctx.translate(shakeX, shakeY);
      drawStadiumBackdrop(elapsed);

      const impactTime = 1320;
      const baseScale = Math.min(width, height) < 640 ? 0.8 : 1;

      // Scene 2: Bat enters, swings, strikes ball
      if (elapsed >= 650 && elapsed <= 2200) {
        let batAngle = -0.95;
        let batX = width * 0.34;
        let batY = height * 0.56;
        let batAlpha = 1;

        if (elapsed < 1060) {
          // Anticipation backlift
          const t = easeOutCubic((elapsed - 650) / 410);
          batX = width * (0.24 + 0.11 * t);
          batY = height * (0.64 - 0.07 * t);
          batAngle = -1.15 + 0.22 * t;
          batAlpha = t;
        } else if (elapsed < impactTime) {
          // Downswing to contact
          const t = easeInQuad((elapsed - 1060) / (impactTime - 1060));
          batX = width * (0.35 + 0.11 * t);
          batY = height * (0.57 - 0.04 * t);
          batAngle = -0.93 + 1.05 * t;
        } else {
          // Follow-through and exit
          const t = easeOutCubic(clamp((elapsed - impactTime) / 560, 0, 1));
          batX = width * (0.46 + 0.08 * t);
          batY = height * (0.53 - 0.08 * t);
          batAngle = 0.12 + 0.95 * t;
          batAlpha = clamp(1 - (elapsed - 1550) / 450, 0, 1);
        }

        drawCricketBat(batX, batY, batAngle, 1.1 * baseScale, batAlpha);
      }

      // Ball trajectory: approaches bat, strikes at 1320ms, rockets toward camera
      if (elapsed >= 580 && elapsed <= 2550) {
        let bx = width * 0.72;
        let by = height * 0.42;
        let br = 12 * baseScale;
        let seam = elapsed * 0.008;
        let bAlpha = 1;

        if (elapsed < impactTime) {
          const t = easeInOutCubic(clamp((elapsed - 580) / (impactTime - 580), 0, 1));
          bx = width * (0.76 - 0.27 * t);
          by = height * (0.4 + 0.12 * t);
          br = (10 + 9 * t) * baseScale;
          bAlpha = clamp((elapsed - 580) / 180, 0, 1);
        } else {
          const t = clamp((elapsed - impactTime) / 1080, 0, 1);
          const zoom = easeInQuad(t);
          bx = width * (0.49 + 0.01 * zoom);
          by = height * (0.52 - 0.02 * zoom);
          br = (19 + zoom * Math.max(width, height) * 0.95) * baseScale;
          seam += t * 7;

          // Subtle motion-blur ghost trail right after impact
          if (t < 0.72) {
            drawCricketBall(
              bx - 10 * (1 - t),
              by + 6 * (1 - t),
              br * 0.86,
              seam - 0.6,
              0.24 * (1 - t),
            );
          }

          if (elapsed > 2180) {
            bAlpha = clamp(1 - (elapsed - 2180) / 340, 0, 1);
          }
        }

        drawCricketBall(bx, by, br, seam, bAlpha);
      }

      // Impact flash & shockwave ring at moment of strike
      if (elapsed >= impactTime && elapsed <= 1850) {
        const t = clamp((elapsed - impactTime) / 530, 0, 1);
        const ringR = 14 + easeOutCubic(t) * 190 * baseScale;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 113, 56, ${(1 - t) * 0.85})`;
        ctx.lineWidth = Math.max(1.5, 4 * (1 - t));
        ctx.beginPath();
        ctx.arc(width * 0.49, height * 0.52, ringR, 0, Math.PI * 2);
        ctx.stroke();

        if (t < 0.35) {
          const flashAlpha = (1 - t / 0.35) * 0.42;
          const flash = ctx.createRadialGradient(width * 0.49, height * 0.52, 2, width * 0.49, height * 0.52, 160 * baseScale);
          flash.addColorStop(0, `rgba(245, 245, 240, ${flashAlpha})`);
          flash.addColorStop(0.5, `rgba(255, 113, 56, ${flashAlpha * 0.7})`);
          flash.addColorStop(1, 'rgba(9, 10, 9, 0)');
          ctx.fillStyle = flash;
          ctx.fillRect(0, 0, width, height);
        }
        ctx.restore();
      }

      // Optical transition flash as ball fills viewport into Scene 3 wordmark
      if (elapsed >= 2050 && elapsed <= 2550) {
        const t = (elapsed - 2050) / 500;
        const alpha = t < 0.4 ? (t / 0.4) * 0.24 : (1 - (t - 0.4) / 0.6) * 0.24;
        ctx.fillStyle = `rgba(255, 113, 56, ${clamp(alpha, 0, 0.24)})`;
        ctx.fillRect(0, 0, width, height);
      }

      ctx.restore();
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (currentState !== STATES.IDLE) return;

    if (prefersReduced) {
      transitionState(STATES.REVEAL);
      window.setTimeout(finishIntro, 420);
      return;
    }

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas, { passive: true });
    skipBtn?.addEventListener('click', finishIntro, { once: true });

    window.setTimeout(() => {
      skipBtn?.classList.add('is-visible');
    }, 550);

    startTime = performance.now();
    transitionState(STATES.ATMOSPHERE);
    rafId = window.requestAnimationFrame(frame);

    // Hard safety fallback so slow devices or tab throttling never trap the preloader
    fallbackTimer = window.setTimeout(finishIntro, 4800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
