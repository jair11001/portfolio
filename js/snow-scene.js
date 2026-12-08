(() => {
      const MAX_DPR = 2.0;
      const HDR_GAIN = 1.56;
      const section = document.getElementById('screenplay');
      if (!section) return;
      const snowCanvas = document.getElementById('snowCanvas');
      const ctx = snowCanvas.getContext('2d', { alpha: true });
      const grainCanvas = document.getElementById('grainCanvas');
      const gctx = grainCanvas.getContext('2d', { alpha: true });
      const darkroomScrim = document.getElementById('darkroomScrim');

      // 严格锁定核心参数与稳态封顶规则：
      // 打开瞬间即有首批零星雪花进入视线，随后以“前段渐密、后段收束至 1060 封顶不再增加”的自然曲线增长（约 7.2s 达到封顶）
      const CONFIG = Object.freeze({
        maxCount: 1060,
        wind: -1.34,
        turbulence: 1.27,
        dof: 1.12,
        initialFlakes: 18,
        rampDuration: 7.2,
        hdrGain: HDR_GAIN
      });

      let width = 0;
      let height = 0;
      let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      const pointer = {
        x: 0.5,
        y: 0.5,
        vx: 0,
        vy: 0,
        active: false,
        lastMoveTime: 0
      };

      // 高动态范围（HDR）亚像素冰晶与大气散射精灵图集
      const FOREGROUND_VARIANTS = 8;
      const MIDGROUND_VARIANTS = 8;
      const BOKEH_VARIANTS = 6;
      const fgSprites = [];
      const mgSprites = [];
      const bokehSprites = [];

      function hdrChannel(v, gain = CONFIG.hdrGain) {
        return Math.min(255, Math.round(v * gain));
      }

      function hdrRgba(r, g, b, a, gain = CONFIG.hdrGain) {
        return `rgba(${hdrChannel(r, gain)}, ${hdrChannel(g, gain)}, ${hdrChannel(b, gain)}, ${Math.max(0, Math.min(1, a)).toFixed(4)})`;
      }

      function buildCrystalAtlas() {
        fgSprites.length = 0;
        mgSprites.length = 0;
        bokehSprites.length = 0;

        // 1. 前景高质感冰晶簇精灵（144x144）：适配最高 2x DPR 亚像素棱面与强化 HDR 散射光晕
        const fgSize = 144;
        const fgHalf = fgSize / 2;
        for (let i = 0; i < FOREGROUND_VARIANTS; i++) {
          const c = document.createElement('canvas');
          c.width = fgSize;
          c.height = fgSize;
          const o = c.getContext('2d');
          const rot0 = i * 0.785 + 0.22;

          // 强化 HDR 外围银盐空气漫散射晕
          const outerGrad = o.createRadialGradient(fgHalf, fgHalf, fgHalf * 0.035, fgHalf, fgHalf, fgHalf * 0.87);
          outerGrad.addColorStop(0.0, hdrRgba(255, 255, 255, 1.0, 1.30));
          outerGrad.addColorStop(0.23, hdrRgba(242, 250, 255, 0.72, 1.26));
          outerGrad.addColorStop(0.55, hdrRgba(198, 224, 254, 0.22, 1.22));
          outerGrad.addColorStop(1.0, hdrRgba(186, 214, 248, 0.0, 1.0));
          o.fillStyle = outerGrad;
          o.beginPath();
          o.arc(fgHalf, fgHalf, fgHalf * 0.87, 0, Math.PI * 2);
          o.fill();

          // 致密不对称主晶核（带有轻微晶面切角与高光对比）
          o.save();
          o.translate(fgHalf, fgHalf);
          o.rotate(rot0);
          const facetCount = 6;
          o.beginPath();
          for (let k = 0; k < facetCount; k++) {
            const a = (k / facetCount) * Math.PI * 2;
            const rFacet = fgHalf * (0.16 + 0.055 * Math.cos(k * 2.3 + i));
            const px = Math.cos(a) * rFacet;
            const py = Math.sin(a) * rFacet;
            if (k === 0) o.moveTo(px, py);
            else o.lineTo(px, py);
          }
          o.closePath();
          const facetGrad = o.createRadialGradient(0, 0, 0, 0, 0, fgHalf * 0.225);
          facetGrad.addColorStop(0.0, hdrRgba(255, 254, 250, 1.0, 1.38));
          facetGrad.addColorStop(0.64, hdrRgba(247, 252, 255, 0.94, 1.26));
          facetGrad.addColorStop(1.0, hdrRgba(218, 236, 255, 0.22, 1.20));
          o.fillStyle = facetGrad;
          o.fill();

          // 围绕晶核的非对称微晶聚团（突出高光絮团立体感）
          const subSeeds = 5 + (i % 3);
          for (let s = 0; s < subSeeds; s++) {
            const ang = (s / subSeeds) * Math.PI * 2 + i * 0.91 + Math.sin(s * 3.1 + i) * 0.35;
            const dist = fgHalf * (0.17 + ((s * 11 + i * 7) % 9) * 0.032);
            const sx = Math.cos(ang) * dist;
            const sy = Math.sin(ang) * dist;
            const sr = fgHalf * (0.062 + ((s + i) % 3) * 0.024);
            const sg = o.createRadialGradient(sx, sy, 0.1, sx, sy, sr);
            sg.addColorStop(0.0, hdrRgba(255, 253, 248, 0.94, 1.32));
            sg.addColorStop(0.55, hdrRgba(226, 242, 255, 0.35, 1.22));
            sg.addColorStop(1.0, hdrRgba(210, 230, 255, 0.0, 1.0));
            o.fillStyle = sg;
            o.beginPath();
            o.arc(sx, sy, sr, 0, Math.PI * 2);
            o.fill();
          }

          // 晶体斜切微光丝（高动态高光反射）
          if (i % 2 === 0) {
            const rays = i % 4 === 0 ? 6 : 4;
            const len = fgHalf * 0.445;
            for (let r = 0; r < rays; r++) {
              o.rotate((Math.PI * 2) / rays);
              const rg = o.createLinearGradient(0, 0, len, 0);
              rg.addColorStop(0.0, hdrRgba(255, 252, 244, 0.48, 1.34));
              rg.addColorStop(0.5, hdrRgba(236, 248, 255, 0.10, 1.16));
              rg.addColorStop(1.0, hdrRgba(236, 248, 255, 0.0, 1.0));
              o.strokeStyle = rg;
              o.lineWidth = 1.15;
              o.beginPath();
              o.moveTo(0, 0);
              o.lineTo(len, 0);
              o.stroke();
            }
          }
          o.restore();

          fgSprites.push(c);
        }

        // 2. 中景精细雪粒精灵（112x112）
        const mgSize = 112;
        const mgHalf = mgSize / 2;
        for (let i = 0; i < MIDGROUND_VARIANTS; i++) {
          const c = document.createElement('canvas');
          c.width = mgSize;
          c.height = mgSize;
          const o = c.getContext('2d');

          const g = o.createRadialGradient(mgHalf, mgHalf, mgHalf * 0.02, mgHalf, mgHalf, mgHalf * 0.735);
          g.addColorStop(0.0, hdrRgba(255, 255, 255, 1.0, 1.34));
          g.addColorStop(0.22, hdrRgba(244, 250, 255, 0.80, 1.26));
          g.addColorStop(0.55, hdrRgba(204, 226, 252, 0.22, 1.20));
          g.addColorStop(1.0, hdrRgba(190, 216, 248, 0.0, 1.0));
          o.fillStyle = g;
          o.beginPath();
          o.arc(mgHalf, mgHalf, mgHalf * 0.735, 0, Math.PI * 2);
          o.fill();

          const ox = mgHalf + Math.cos(i * 1.7) * mgHalf * 0.14;
          const oy = mgHalf + Math.sin(i * 1.7) * mgHalf * 0.14;
          const og = o.createRadialGradient(ox, oy, 0, ox, oy, mgHalf * 0.245);
          og.addColorStop(0.0, hdrRgba(255, 254, 250, 0.84, 1.30));
          og.addColorStop(1.0, hdrRgba(220, 238, 255, 0.0, 1.0));
          o.fillStyle = og;
          o.beginPath();
          o.arc(ox, oy, mgHalf * 0.245, 0, Math.PI * 2);
          o.fill();

          mgSprites.push(c);
        }

        // 3. 离焦/远景光学散射光斑精灵（132x132）
        const bSize = 132;
        const bHalf = bSize / 2;
        for (let i = 0; i < BOKEH_VARIANTS; i++) {
          const c = document.createElement('canvas');
          c.width = bSize;
          c.height = bSize;
          const o = c.getContext('2d');

          const g = o.createRadialGradient(bHalf, bHalf, bHalf * 0.06, bHalf, bHalf, bHalf * 0.89);
          g.addColorStop(0.0, hdrRgba(249, 253, 255, 0.68, 1.30));
          g.addColorStop(0.32, hdrRgba(218, 234, 255, 0.32, 1.24));
          g.addColorStop(0.68, hdrRgba(182, 208, 244, 0.095, 1.16));
          g.addColorStop(1.0, hdrRgba(172, 200, 240, 0.0, 1.0));
          o.fillStyle = g;
          o.beginPath();
          o.arc(bHalf, bHalf, bHalf * 0.89, 0, Math.PI * 2);
          o.fill();

          bokehSprites.push(c);
        }
      }

      // 暗房胶片颗粒纹理生成
      let grainTile = null;
      function buildFilmGrainTile() {
        const tSize = 128;
        const c = document.createElement('canvas');
        c.width = tSize;
        c.height = tSize;
        const o = c.getContext('2d');
        const img = o.createImageData(tSize, tSize);
        const data = img.data;
        const grainBoost = 1.0 + (Math.min(dpr, MAX_DPR) - 1.5) * 0.06;
        for (let p = 0; p < data.length; p += 4) {
          const v = Math.random();
          const lum = v > 0.5 ? 236 : 16;
          const alpha = Math.min(255, Math.floor(Math.abs(v - 0.5) * 46 * grainBoost));
          data[p] = lum;
          data[p + 1] = Math.min(255, lum + 4);
          data[p + 2] = Math.min(255, lum + 10);
          data[p + 3] = alpha;
        }
        o.putImageData(img, 0, 0);
        grainTile = c;
      }

      function renderGrainLayer() {
        if (!grainTile || width <= 0 || height <= 0) return;
        gctx.clearRect(0, 0, width, height);
        const pattern = gctx.createPattern(grainTile, 'repeat');
        if (!pattern) return;
        const ox = Math.floor(Math.random() * 128);
        const oy = Math.floor(Math.random() * 128);
        gctx.save();
        gctx.translate(ox, oy);
        gctx.fillStyle = pattern;
        gctx.fillRect(-ox, -oy, width + ox, height + oy);
        gctx.restore();
      }

      // 2 阶 fBm 势函数求导生成无发散二维旋度涡旋场
      function hash2(x, y, seed = 0) {
        const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
        return h - Math.floor(h);
      }

      function valueNoise(x, y, seed = 0) {
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const fx = x - ix;
        const fy = y - iy;
        const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
        const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

        const a = hash2(ix, iy, seed);
        const b = hash2(ix + 1, iy, seed);
        const c = hash2(ix, iy + 1, seed);
        const d = hash2(ix + 1, iy + 1, seed);

        return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
      }

      function streamPotential(x, y, t, seed) {
        const n1 = valueNoise(x + t * 0.13, y - t * 0.07, seed);
        const n2 = valueNoise(x * 2.07 - t * 0.19, y * 2.07 + t * 0.12, seed + 3.7) * 0.45;
        return n1 + n2;
      }

      function curlVelocity(x, y, time, scale, seed, out) {
        const eps = 0.04;
        const sx = x * scale;
        const sy = y * scale;

        const psiUp = streamPotential(sx, sy + eps, time, seed);
        const psiDn = streamPotential(sx, sy - eps, time, seed);
        const psiRt = streamPotential(sx + eps, sy, time, seed);
        const psiLt = streamPotential(sx - eps, sy, time, seed);

        out.x = (psiUp - psiDn) / (2.0 * eps);
        out.y = -(psiRt - psiLt) / (2.0 * eps) * 0.46;
      }

      // 地面很薄的积雪高度场（基准约 4.5px ~ 11.5px，随雪势渐起极缓铺薄，保持薄层不堆厚）
      let snowField = new Float32Array(256);
      let snowBaseField = new Float32Array(256);

      function rebuildSnowField() {
        const cols = Math.max(128, Math.min(320, Math.floor(width / 5) + 32));
        const nextField = new Float32Array(cols);
        const nextBase = new Float32Array(cols);

        for (let c = 0; c < cols; c++) {
          const u = c / Math.max(1, cols - 1);
          const undulation =
            Math.sin(u * Math.PI * 3.4 + 0.5) * 1.2 +
            Math.cos(u * Math.PI * 7.8 - 0.9) * 0.65 +
            (valueNoise(u * 9.5, 2.3, 11) - 0.5) * 1.45;
          const baseThick = Math.max(4.5, 7.6 + undulation);
          nextBase[c] = baseThick;
          nextField[c] = baseThick * 0.52;
        }

        snowField = nextField;
        snowBaseField = nextBase;
      }

      function sampleGroundYAtX(x, onsetProgress) {
        const cols = snowField.length;
        const clampedX = Math.max(0, Math.min(width, x));
        const pos = (clampedX / Math.max(1, width)) * (cols - 1);
        const i0 = Math.floor(pos);
        const i1 = Math.min(cols - 1, i0 + 1);
        const frac = pos - i0;
        const scaleOnset = 0.48 + 0.52 * onsetProgress;
        const thickness = (snowField[i0] * (1 - frac) + snowField[i1] * frac) * scaleOnset;
        return height - thickness;
      }

      function depositSnowAtX(x, amount, onsetProgress) {
        const cols = snowField.length;
        const clampedX = Math.max(0, Math.min(width, x));
        const center = (clampedX / Math.max(1, width)) * (cols - 1);
        const radiusCols = 3;

        for (let k = -radiusCols; k <= radiusCols; k++) {
          const idx = Math.max(0, Math.min(cols - 1, Math.round(center + k)));
          const weight = Math.exp(-(k * k) / 2.2);
          const targetCap = snowBaseField[idx] * (0.68 + 0.42 * onsetProgress);
          snowField[idx] = Math.min(targetCap, snowField[idx] + amount * weight);
        }
      }

      function relaxSnowField(dt, onsetProgress) {
        const cols = snowField.length;
        const desiredBaseScale = 0.48 + 0.52 * onsetProgress;
        for (let c = 0; c < cols; c++) {
          const left = c > 0 ? snowField[c - 1] : snowField[c];
          const right = c < cols - 1 ? snowField[c + 1] : snowField[c];
          const curr = snowField[c];
          const smoothNeighbor = (left + curr * 2 + right) * 0.25;
          snowField[c] += (smoothNeighbor - curr) * Math.min(1, dt * 1.9);
          const target = snowBaseField[c] * desiredBaseScale;
          snowField[c] += (target - snowField[c]) * Math.min(1, dt * 0.45);
        }
      }

      function drawThinSnowGround(onsetProgress) {
        const cols = snowField.length;
        if (cols < 2) return;

        const scaleOnset = 0.48 + 0.52 * onsetProgress;

        ctx.save();
        ctx.beginPath();
        for (let c = 0; c < cols; c++) {
          const x = (c / (cols - 1)) * width;
          const y = height - snowField[c] * scaleOnset;
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.lineTo(0, height);
        ctx.closePath();

        const maxThick = 14;
        const groundGrad = ctx.createLinearGradient(0, height - maxThick, 0, height);
        groundGrad.addColorStop(0.0, `rgba(234, 245, 255, ${(0.26 + 0.22 * onsetProgress).toFixed(3)})`);
        groundGrad.addColorStop(0.5, `rgba(180, 204, 234, ${(0.13 + 0.11 * onsetProgress).toFixed(3)})`);
        groundGrad.addColorStop(1.0, 'rgba(3, 6, 12, 0.12)');

        ctx.fillStyle = groundGrad;
        ctx.fill();

        ctx.beginPath();
        for (let c = 0; c < cols; c++) {
          const x = (c / (cols - 1)) * width;
          const y = height - snowField[c] * scaleOnset;
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(248, 252, 255, ${(0.24 + 0.26 * onsetProgress).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.restore();
      }

      function createFlake(onsetProgress = 1.0, seedInViewport = false) {
        const depthRaw = Math.pow(Math.random(), 0.72 - onsetProgress * 0.05);
        const depth = depthRaw * 0.88 + 0.12;

        const sizeSkew = Math.pow(Math.random(), 2.25);
        const nearBoost = depth > 0.72 ? (1.0 + ((depth - 0.72) / 0.28) * 0.42) : 1.0;
        const onsetSizeScale = 0.86 + 0.14 * onsetProgress;
        const baseRadius = (1.02 + sizeSkew * 4.35) * (0.42 + depth * 1.04) * nearBoost * onsetSizeScale;

        const terminalVy = (19 + baseRadius * 10.4) * (0.44 + depth * 0.76);

        const spawnX = Math.random() * (width + 180) - 60;
        const spawnY = seedInViewport
          ? (Math.random() * (height * 0.78))
          : (-16 - Math.random() * 110);

        return {
          x: spawnX,
          y: spawnY,
          depth,
          radius: baseRadius,
          vy: terminalVy,
          vx: CONFIG.wind * 58 * (0.45 + depth * 0.75),
          phase: Math.random() * Math.PI * 2,
          flutterFreq: 0.65 + Math.random() * 1.35,
          flutterAmp: (3.8 + Math.random() * 10.0) * (0.40 + depth * 0.75),
          fgIdx: Math.floor(Math.random() * FOREGROUND_VARIANTS),
          mgIdx: Math.floor(Math.random() * MIDGROUND_VARIANTS),
          bokehIdx: Math.floor(Math.random() * BOKEH_VARIANTS),
          spin: Math.random() * Math.PI * 2,
          spinSpeed: (Math.random() - 0.5) * 0.85 * (0.4 + depth * 0.8),
          shimmerFreq: 1.5 + Math.random() * 2.8,
          shimmerPhase: Math.random() * Math.PI * 2,
          seed: Math.floor(Math.random() * 16),
          baseAlpha: (0.30 + Math.random() * 0.62) * (0.40 + depth * 0.70)
        };
      }

      const flakes = [];
      const tmpCurl = { x: 0, y: 0 };
      let spawnCarry = 0;

      function getTargetCount(elapsedSec) {
        const u = Math.max(0, Math.min(1, elapsedSec / CONFIG.rampDuration));
        const eased = u * u * (3 - 2 * u);
        const target = CONFIG.initialFlakes + (CONFIG.maxCount - CONFIG.initialFlakes) * eased;
        return Math.min(CONFIG.maxCount, Math.round(target));
      }

      function seedInitialSnow() {
        flakes.length = 0;
        for (let k = 0; k < CONFIG.initialFlakes; k++) {
          flakes.push(createFlake(0.08, true));
        }
      }

      function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        width = Math.max(1, section.clientWidth);
        height = Math.max(1, section.clientHeight);
        snowCanvas.width = Math.max(1, Math.round(width * dpr));
        snowCanvas.height = Math.max(1, Math.round(height * dpr));
        grainCanvas.width = Math.max(1, Math.round(width * dpr));
        grainCanvas.height = Math.max(1, Math.round(height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        buildCrystalAtlas();
        buildFilmGrainTile();
        rebuildSnowField();
        renderGrainLayer();
      }

      section.addEventListener('pointermove', (e) => {
        const rect = section.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, width);
        const ny = (e.clientY - rect.top) / Math.max(1, height);
        pointer.vx = (nx - pointer.x) * 65;
        pointer.vy = (ny - pointer.y) * 65;
        pointer.x = nx;
        pointer.y = ny;
        pointer.active = true;
        pointer.lastMoveTime = performance.now();
      }, { passive: true });

      section.addEventListener('pointerleave', () => {
        pointer.active = false;
      });

      window.addEventListener('resize', resize);
      if ('ResizeObserver' in window) new ResizeObserver(resize).observe(section);

      let lastTime = performance.now();
      let elapsed = 0;
      let grainTimer = 0;
      let visible = false;
      let inView = false;
      let frameId = 0;

      function step(now) {
        if (!visible) { frameId = 0; return; }
        const rawDt = (now - lastTime) / 1000;
        lastTime = now;
        const dt = Math.min(rawDt, 0.05);
        elapsed += dt;
        grainTimer += dt;

        if (grainTimer >= 0.14) {
          grainTimer = 0;
          renderGrainLayer();
        }

        pointer.vx *= Math.pow(0.04, dt);
        pointer.vy *= Math.pow(0.04, dt);
        if (pointer.active && now - pointer.lastMoveTime > 2400) {
          pointer.active = false;
        }

        ctx.clearRect(0, 0, width, height);

        const onsetProgress = Math.max(0, Math.min(1, elapsed / CONFIG.rampDuration));
        const hdrWave = 1.0 + 0.06 * Math.sin(elapsed * 1.45) * onsetProgress;
        darkroomScrim.style.opacity = String(Math.min(1.0, (0.52 + onsetProgress * 0.48) * (0.97 + 0.03 * hdrWave)).toFixed(3));

        const targetCount = getTargetCount(elapsed);
        if (flakes.length < targetCount) {
          const needed = targetCount - flakes.length;
          const rem = Math.max(0.05, CONFIG.rampDuration - elapsed);
          spawnCarry += (needed / rem) * dt;
          const addNow = Math.min(needed, Math.floor(spawnCarry));
          if (addNow > 0) {
            spawnCarry -= addNow;
            for (let s = 0; s < addNow; s++) {
              flakes.push(createFlake(onsetProgress, false));
            }
          }
        }

        const windPxPerSec = CONFIG.wind * 64;
        const pxX = pointer.x * width;
        const pxY = pointer.y * height;
        const influenceRadius = Math.min(width, height) * 0.24;
        const marginX = 76;

        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];

          const fieldScale = 0.0022 + (1.0 - f.depth) * 0.0013;
          curlVelocity(f.x, f.y, elapsed, fieldScale, f.seed, tmpCurl);

          const flutter = Math.sin(elapsed * f.flutterFreq + f.phase) * f.flutterAmp;
          const depthWindGain = 0.40 + f.depth * 0.80;
          const turbGain = CONFIG.turbulence * 42 * (0.45 + f.depth * 0.72);

          let desiredVx = windPxPerSec * depthWindGain + flutter * 0.42 + tmpCurl.x * turbGain;
          let desiredVy = f.vy + tmpCurl.y * turbGain * 0.58;

          if (pointer.active) {
            const dx = f.x - pxX;
            const dy = f.y - pxY;
            const distSq = dx * dx + dy * dy;
            if (distSq < influenceRadius * influenceRadius && distSq > 1) {
              const dist = Math.sqrt(distSq);
              const falloff = 1.0 - dist / influenceRadius;
              const swirlStrength = falloff * falloff * f.depth * 96;
              desiredVx += (-dy / dist) * swirlStrength + pointer.vx * falloff * 1.45 * f.depth;
              desiredVy += (dx / dist) * swirlStrength * 0.45 + pointer.vy * falloff * 0.85 * f.depth;
            }
          }

          const inertia = 1.0 - Math.exp(-dt * 4.6);
          f.vx += (desiredVx - f.vx) * inertia;
          f.spin += f.spinSpeed * dt;

          f.x += f.vx * dt;
          f.y += desiredVy * dt;

          if (f.x < -marginX) f.x += width + marginX * 2;
          else if (f.x > width + marginX) f.x -= width + marginX * 2;

          const groundY = sampleGroundYAtX(f.x, onsetProgress);
          if (f.y >= groundY - f.radius * 0.35) {
            depositSnowAtX(f.x, 0.042 * (0.35 + f.depth * 0.65), onsetProgress);
            flakes[i] = createFlake(onsetProgress, false);
            continue;
          }

          const defocus = Math.abs(f.depth - 0.68) * CONFIG.dof;
          const glint = 0.89 + 0.12 * Math.sin(elapsed * f.shimmerFreq + f.shimmerPhase);
          const hdrAlphaBoost = 1.0 + Math.max(0, f.depth - 0.55) * 0.25;
          const mainAlpha = Math.max(0.055, Math.min(0.99, f.baseAlpha * (1.0 - defocus * 0.23) * glint * hdrAlphaBoost));

          ctx.save();

          if (f.depth >= 0.66) {
            const fgRadius = f.radius * (1.08 + defocus * 0.20);
            const drawSize = fgRadius * 3.15;
            ctx.globalAlpha = mainAlpha;
            ctx.translate(f.x, f.y);
            ctx.rotate(f.spin);
            ctx.drawImage(fgSprites[f.fgIdx], -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
            ctx.restore();

            if (f.depth > 0.84 && defocus > 0.12) {
              const haloSize = f.radius * (2.95 + defocus * 3.45);
              ctx.save();
              ctx.globalAlpha = Math.min(0.42, defocus * 0.25 * f.baseAlpha);
              ctx.drawImage(bokehSprites[f.bokehIdx], f.x - haloSize * 0.5, f.y - haloSize * 0.5, haloSize, haloSize);
              ctx.restore();
            }
          } else {
            const mgRadius = f.radius * (1.0 + defocus * 0.24);
            const drawSize = mgRadius * 2.85;
            ctx.globalAlpha = mainAlpha;
            ctx.drawImage(mgSprites[f.mgIdx], f.x - drawSize * 0.5, f.y - drawSize * 0.5, drawSize, drawSize);

            if (defocus > 0.16) {
              const haloSize = f.radius * (2.55 + defocus * 2.85);
              ctx.globalAlpha = Math.min(0.37, defocus * 0.20 * f.baseAlpha);
              ctx.drawImage(bokehSprites[f.bokehIdx], f.x - haloSize * 0.5, f.y - haloSize * 0.5, haloSize, haloSize);
            }
            ctx.restore();
          }
        }

        relaxSnowField(dt, onsetProgress);
        drawThinSnowGround(onsetProgress);
      }

      resize();
      seedInitialSnow();
      function syncSnowActivity() {
        const shouldRun = inView && !document.hidden;
        if (shouldRun === visible) return;
        visible = shouldRun;
        if (visible) {
          lastTime = performance.now();
          if (!frameId) { frameId = 1; VisualRuntime.start('snow-scene', step); }
        } else {
          if (frameId) VisualRuntime.stop('snow-scene');
          frameId = 0;
        }
      }
      const snowObserver = new IntersectionObserver((entries) => {
        inView = entries.some(entry => entry.isIntersecting);
        syncSnowActivity();
      }, { rootMargin: '160px 0px', threshold: 0.01 });
      snowObserver.observe(section);
      document.addEventListener('visibilitychange', syncSnowActivity);
    })();
