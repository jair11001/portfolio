/* 古建 HDR：移入纪录片版块，统一 DPR-2，保留高动态光照与形制细节。 */

    (() => {
      const MAX_DPR = 2.0;
      const HDR_EXPOSURE = 1.46;
      const HDR_RIM_GAIN = 1.42;
      const HDR_STREAM_GAIN = 1.48;
      const HDR_GLOW_GAIN = 1.38;

      const section = document.getElementById('documentary');
      const canvas = document.getElementById('architecture-gl-canvas');
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
      if (!gl) return;

      const vSrc = `
        attribute vec2 aPos;
        void main() {
          gl_Position = vec4(aPos, 0.0, 1.0);
        }
      `;

      const fSrc = `
        precision highp float;
        uniform vec2 uResolution;
        uniform float uTime;
        uniform float uScrollX;
        uniform float uDpr;
        uniform float uHdrExposure;
        uniform float uHdrRimGain;
        uniform float uHdrStreamGain;
        uniform float uHdrGlowGain;

        float hash11(float p) {
          p = fract(p * 0.1031);
          p *= p + 33.33;
          p *= p + p;
          return fract(p);
        }

        float easeOutCubic(float x) {
          float c = clamp(x, 0.0, 1.0);
          return 1.0 - pow(1.0 - c, 3.0);
        }

        float easeInOutQuint(float x) {
          float c = clamp(x, 0.0, 1.0);
          return c < 0.5
            ? 16.0 * c * c * c * c * c
            : 1.0 - pow(-2.0 * c + 2.0, 5.0) / 2.0;
        }

        // 工业级平滑缓出曲线（C2 连续零加速度突变，用于 2.0s 熄灭渐灭）
        float industrialFadeOut(float u) {
          float x = clamp(u, 0.0, 1.0);
          float inv = 1.0 - x;
          float inv3 = inv * inv * inv;
          return inv3 * inv * (1.0 + 4.0 * x + 10.0 * x * x);
        }

        // --- 基础 SDF 算子 ---
        float sdBox(vec2 p, vec2 center, vec2 halfSize) {
          vec2 q = abs(p - center) - halfSize;
          return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        }

        float sdSegment(vec2 p, vec2 a, vec2 b, float r) {
          vec2 pa = p - a;
          vec2 ba = b - a;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
          return length(pa - ba * h) - r;
        }

        // 反宇飞檐下缘曲线：中部微凹、翼角向上优雅反翘
        float eaveCurveY(float dx, float halfSpan, float liftCorner, float sagMid, float archMid) {
          float u = clamp(dx / max(halfSpan, 0.0001), -1.0, 1.0);
          float au = abs(u);
          float sag = (1.0 - pow(au, 2.2)) * sagMid;
          float crown = exp(-u * u * 18.0) * archMid;
          float lift = pow(max(0.0, (au - 0.45) / 0.55), 2.05) * liftCorner;
          return sag - crown - lift;
        }

        // 立体反宇屋顶坡面剪影 SDF
        float sdCurvedRoof(
          vec2 p,
          float cx,
          float yEaveBase,
          float halfSpan,
          float roofH,
          float liftCorner,
          float sagMid,
          float archMid
        ) {
          float dx = p.x - cx;
          if (abs(dx) > halfSpan * 1.18) {
            return abs(dx) - halfSpan;
          }
          float yBot = yEaveBase + eaveCurveY(dx, halfSpan, liftCorner, sagMid, archMid);
          float au = clamp(abs(dx) / max(halfSpan, 0.0001), 0.0, 1.0);
          float ridgeLift = mix(roofH, roofH * 0.22, pow(au, 1.3));
          float yTop = yBot - ridgeLift;

          float overTop = yTop - p.y;
          float belowBot = p.y - yBot;
          float sideDist = abs(dx) - halfSpan;
          return max(sideDist, max(overTop, belowBot));
        }

        // --- 八类古建形制组合器（亭、台、楼、阁、塔、殿、坊、廊） ---
        vec2 evalArchetype(vec2 p, float cx, float groundY, float s, int archType, float r1, float r2, float r3, float r4) {
          float d = 10.0;
          float topY = groundY - 0.10 * s;

          if (archType == 0) {
            float w = (0.14 + r1 * 0.03) * s;
            float plinthH = (0.010 + r2 * 0.004) * s;
            float postH = (0.064 + r3 * 0.018) * s;
            float eaveY = groundY - plinthH - postH;
            topY = eaveY - 0.056 * s;

            float dStep = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.68, plinthH * 0.5));
            float dPostL = sdSegment(p, vec2(cx - w * 0.34, groundY - plinthH), vec2(cx - w * 0.30, eaveY), 0.0022 * s);
            float dPostR = sdSegment(p, vec2(cx + w * 0.34, groundY - plinthH), vec2(cx + w * 0.30, eaveY), 0.0022 * s);
            float dRoof = sdCurvedRoof(p, cx, eaveY, w * 0.76, 0.034 * s, (0.026 + r4 * 0.007) * s, 0.005 * s, 0.004 * s);
            float dSpireL = sdSegment(p, vec2(cx, eaveY - 0.044 * s), vec2(cx - w * 0.32, eaveY - 0.016 * s), 0.0014 * s);
            float dSpireR = sdSegment(p, vec2(cx, eaveY - 0.044 * s), vec2(cx + w * 0.32, eaveY - 0.016 * s), 0.0014 * s);
            float dFinial = sdSegment(p, vec2(cx, eaveY - 0.044 * s), vec2(cx, topY), 0.0012 * s);

            d = min(dStep, min(dPostL, min(dPostR, min(dRoof, min(dSpireL, min(dSpireR, dFinial))))));
          } else if (archType == 1) {
            float w = (0.30 + r1 * 0.05) * s;
            float tier1H = (0.026 + r2 * 0.008) * s;
            float tier2H = (0.022 + r3 * 0.007) * s;
            float hallH = (0.044 + r4 * 0.012) * s;

            float yTier1Top = groundY - tier1H;
            float yTier2Top = yTier1Top - tier2H;
            float eaveY = yTier2Top - hallH;
            topY = eaveY - 0.028 * s;

            float dTier1 = sdBox(p, vec2(cx, groundY - tier1H * 0.5), vec2(w * 0.62, tier1H * 0.5));
            float dTier2 = sdBox(p, vec2(cx, yTier1Top - tier2H * 0.5), vec2(w * 0.50, tier2H * 0.5));
            float dHall = sdBox(p, vec2(cx, yTier2Top - hallH * 0.5), vec2(w * 0.30, hallH * 0.5));
            float dRoof = sdCurvedRoof(p, cx, eaveY, w * 0.40, 0.028 * s, 0.015 * s, 0.005 * s, 0.002 * s);

            d = min(dTier1, min(dTier2, min(dHall, dRoof)));
          } else if (archType == 2) {
            float w = (0.23 + r1 * 0.04) * s;
            float plinthH = 0.015 * s;
            float f1H = (0.048 + r2 * 0.010) * s;
            float f2H = (0.044 + r3 * 0.010) * s;
            float f3H = (0.040 + r4 * 0.010) * s;

            float y0 = groundY - plinthH;
            float y1 = y0 - f1H;
            float y2 = y1 - f2H;
            float y3 = y2 - f3H;
            topY = y3 - 0.032 * s;

            float dBase = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.54, plinthH * 0.5));
            float dB1 = sdBox(p, vec2(cx, y0 - f1H * 0.5), vec2(w * 0.42, f1H * 0.5));
            float dB2 = sdBox(p, vec2(cx, y1 - f2H * 0.5), vec2(w * 0.33, f2H * 0.5));
            float dB3 = sdBox(p, vec2(cx, y2 - f3H * 0.5), vec2(w * 0.25, f3H * 0.5));

            float dE1 = sdCurvedRoof(p, cx, y1, w * 0.50, 0.016 * s, 0.016 * s, 0.005 * s, 0.002 * s);
            float dE2 = sdCurvedRoof(p, cx, y2, w * 0.41, 0.016 * s, 0.018 * s, 0.005 * s, 0.002 * s);
            float dE3 = sdCurvedRoof(p, cx, y3, w * 0.34, 0.032 * s, 0.022 * s, 0.006 * s, 0.003 * s);

            d = min(dBase, min(dB1, min(dB2, min(dB3, min(dE1, min(dE2, dE3))))));
          } else if (archType == 3) {
            float w = (0.28 + r1 * 0.05) * s;
            float plinthH = (0.024 + r2 * 0.008) * s;
            float hallH = (0.076 + r3 * 0.018) * s;
            float baseTop = groundY - plinthH;
            float eave1Y = baseTop - hallH;
            float eave2Y = eave1Y - 0.038 * s;
            topY = eave2Y - 0.036 * s;

            float dPlinth = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.52, plinthH * 0.5));
            float dHall = sdBox(p, vec2(cx, baseTop - hallH * 0.5), vec2(w * 0.34, hallH * 0.5));
            float dUpper = sdBox(p, vec2(cx, eave1Y - 0.019 * s), vec2(w * 0.22, 0.019 * s));
            float dR1 = sdCurvedRoof(p, cx, eave1Y, w * 0.56, 0.030 * s, (0.024 + r4 * 0.006) * s, 0.007 * s, 0.003 * s);
            float dR2 = sdCurvedRoof(p, cx, eave2Y, w * 0.40, 0.036 * s, 0.026 * s, 0.006 * s, 0.004 * s);

            d = min(dPlinth, min(dHall, min(dUpper, min(dR1, dR2))));
          } else if (archType == 4) {
            float w = (0.16 + r1 * 0.03) * s;
            float plinthH = 0.014 * s;
            float tierH = (0.034 + r2 * 0.006) * s;
            float curY = groundY - plinthH;

            d = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.58, plinthH * 0.5));

            for (int lvl = 0; lvl < 5; lvl++) {
              float fl = float(lvl);
              float shrink = pow(0.82, fl);
              float nextY = curY - tierH * (0.86 + 0.14 * shrink);
              float dBody = sdBox(p, vec2(cx, (curY + nextY) * 0.5), vec2(w * 0.34 * shrink, abs(curY - nextY) * 0.5));
              float dEave = sdCurvedRoof(p, cx, nextY, w * 0.48 * shrink, 0.015 * s * shrink, 0.012 * s * shrink, 0.004 * s * shrink, 0.002 * s);
              d = min(d, min(dBody, dEave));
              curY = nextY - 0.010 * s * shrink;
            }

            float spireTop = curY - 0.042 * s;
            float dMast = sdSegment(p, vec2(cx, curY), vec2(cx, spireTop), 0.0014 * s);
            float dRing1 = sdSegment(p, vec2(cx - 0.012 * s, curY - 0.012 * s), vec2(cx + 0.012 * s, curY - 0.012 * s), 0.0014 * s);
            float dRing2 = sdSegment(p, vec2(cx - 0.008 * s, curY - 0.022 * s), vec2(cx + 0.008 * s, curY - 0.022 * s), 0.0014 * s);
            d = min(d, min(dMast, min(dRing1, dRing2)));
            topY = spireTop;
          } else if (archType == 5) {
            float w = (0.38 + r1 * 0.07) * s;
            float plinthH = 0.018 * s;
            float hallH = (0.066 + r2 * 0.016) * s;
            float baseTop = groundY - plinthH;
            float eave1Y = baseTop - hallH;
            float eave2Y = eave1Y - 0.040 * s;
            topY = eave2Y - 0.036 * s;

            float dPlinth = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.55, plinthH * 0.5));
            float dHall = sdBox(p, vec2(cx, baseTop - hallH * 0.5), vec2(w * 0.38, hallH * 0.5));
            float dUpper = sdBox(p, vec2(cx, eave1Y - 0.020 * s), vec2(w * 0.25, 0.020 * s));
            float dR1 = sdCurvedRoof(p, cx, eave1Y, w * 0.57, 0.034 * s, (0.020 + r3 * 0.006) * s, 0.008 * s, 0.003 * s);
            float dR2 = sdCurvedRoof(p, cx, eave2Y, w * 0.42, 0.038 * s, (0.022 + r4 * 0.006) * s, 0.007 * s, 0.004 * s);

            d = min(dPlinth, min(dHall, min(dUpper, min(dR1, dR2))));
          } else if (archType == 6) {
            float w = (0.27 + r1 * 0.05) * s;
            float plinthH = 0.010 * s;
            float sideH = (0.062 + r2 * 0.012) * s;
            float mainH = (0.096 + r3 * 0.016) * s;
            float sideEaveY = groundY - plinthH - sideH;
            float mainEaveY = groundY - plinthH - mainH;
            topY = mainEaveY - 0.032 * s;

            float dBase = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.52, plinthH * 0.5));
            float x1 = cx - w * 0.40;
            float x2 = cx - w * 0.16;
            float x3 = cx + w * 0.16;
            float x4 = cx + w * 0.40;
            float cw = 0.0038 * s;

            float dP1 = sdBox(p, vec2(x1, (groundY + sideEaveY) * 0.5), vec2(cw, (groundY - sideEaveY) * 0.5));
            float dP2 = sdBox(p, vec2(x2, (groundY + mainEaveY) * 0.5), vec2(cw, (groundY - mainEaveY) * 0.5));
            float dP3 = sdBox(p, vec2(x3, (groundY + mainEaveY) * 0.5), vec2(cw, (groundY - mainEaveY) * 0.5));
            float dP4 = sdBox(p, vec2(x4, (groundY + sideEaveY) * 0.5), vec2(cw, (groundY - sideEaveY) * 0.5));

            float dSideL = sdCurvedRoof(p, (x1 + x2) * 0.5, sideEaveY, w * 0.17, 0.020 * s, 0.015 * s, 0.004 * s, 0.002 * s);
            float dSideR = sdCurvedRoof(p, (x3 + x4) * 0.5, sideEaveY, w * 0.17, 0.020 * s, 0.015 * s, 0.004 * s, 0.002 * s);
            float dMain = sdCurvedRoof(p, cx, mainEaveY, w * 0.24, 0.032 * s, (0.022 + r4 * 0.006) * s, 0.006 * s, 0.003 * s);

            d = min(dBase, min(dP1, min(dP2, min(dP3, min(dP4, min(dSideL, min(dSideR, dMain)))))));
          } else {
            float w = (0.32 + r1 * 0.06) * s;
            float plinthH = 0.009 * s;
            float colH = (0.038 + r2 * 0.008) * s;
            float eaveY = groundY - plinthH - colH;
            topY = eaveY - 0.020 * s;

            float dBase = sdBox(p, vec2(cx, groundY - plinthH * 0.5), vec2(w * 0.52, plinthH * 0.5));
            float dBeam = sdBox(p, vec2(cx, eaveY + 0.003 * s), vec2(w * 0.48, 0.003 * s));
            float dRoof = sdCurvedRoof(p, cx, eaveY, w * 0.52, 0.018 * s, 0.011 * s, 0.004 * s, 0.002 * s);

            float dPosts = 10.0;
            for (int i = 0; i < 5; i++) {
              float t = float(i) / 4.0;
              float px = cx - w * 0.42 + t * (w * 0.84);
              float dOne = sdBox(p, vec2(px, (groundY + eaveY) * 0.5), vec2(0.0024 * s, colH * 0.5));
              dPosts = min(dPosts, dOne);
            }

            d = min(dBase, min(dBeam, min(dRoof, dPosts)));
          }

          return vec2(d, topY);
        }

        // 高 DPR 亚像素抗锯齿宽度随 uDpr 精细收敛
        vec2 evalDepthLayer(vec2 uv, float depthIdx, float aspect) {
          float parallax = depthIdx == 0.0 ? 0.22 : (depthIdx == 1.0 ? 0.65 : 1.18);
          float scale = depthIdx == 0.0 ? 0.72 : (depthIdx == 1.0 ? 1.02 : 1.32);
          float groundY = depthIdx == 0.0 ? 0.76 : (depthIdx == 1.0 ? 0.80 : 0.86);

          float worldX = uv.x * aspect + uScrollX * parallax;
          float cellW = 0.42 * scale;
          float baseId = floor(worldX / cellW);

          float bestD = 10.0;
          float bestTopY = groundY;
          float bestSeed = 0.0;

          for (int k = -1; k <= 1; k++) {
            float id = baseId + float(k);
            float r1 = hash11(id * 17.3 + depthIdx * 11.1 + 2.1);
            float r2 = hash11(id * 31.7 + depthIdx * 19.3 + 5.9);
            float r3 = hash11(id * 47.1 + depthIdx * 29.7 + 9.4);
            float r4 = hash11(id * 61.9 + depthIdx * 37.9 + 1.7);

            float rawType = mod(floor(abs(id) * 3.0 + floor(r1 * 8.0) + depthIdx * 2.0), 8.0);
            int archType = int(rawType);

            float jitter = (r2 - 0.5) * 0.09 * scale;
            float cx = (id + 0.5) * cellW + jitter;

            vec2 res = evalArchetype(vec2(worldX, uv.y), cx, groundY, scale, archType, r1, r2, r3, r4);
            if (res.x < bestD) {
              bestD = res.x;
              bestTopY = res.y;
              bestSeed = r3;
            }
          }

          float aaWidth = (0.0022 * scale) / mix(1.0, max(1.0, uDpr), 0.35);
          float silMask = 1.0 - smoothstep(-aaWidth * 0.75, aaWidth * 1.05, bestD);
          float edgeMask = 1.0 - smoothstep(0.0, aaWidth * 1.65, abs(bestD));
          float topBias = smoothstep(0.04 * scale, -0.05 * scale, uv.y - bestTopY);
          float rim = edgeMask * (0.44 + 0.58 * topBias) * (0.76 + 0.26 * bestSeed);

          return vec2(silMask, rim);
        }

        // 三根琥珀纯金线：景深建筑现身后 2.0s 施工业级 quintic 缓出渐灭直至完全熄灭
        float goldLightStream(vec2 uv, float aspect, float idx, float t, float extinctionFactor) {
          if (extinctionFactor <= 0.00001) {
            return 0.0;
          }

          float phase = idx * 1.35;
          float baseY = idx == 0.0 ? 0.45 : (idx == 1.0 ? 0.58 : 0.72);
          float amp = idx == 0.0 ? 0.036 : (idx == 1.0 ? 0.022 : 0.012);

          float xCoord = uv.x * aspect + uScrollX * (0.55 + idx * 0.16);
          float wave = sin(xCoord * 4.4 - t * 0.55 + phase) * amp;

          float startDelay = idx * 0.08;
          float localT = max(0.0, t - startDelay);
          float leadX = mix(-0.08, 1.45, easeOutCubic(min(1.0, localT / 0.85))) + localT * 0.06;

          float spanCycle = 1.75;
          float prog = fract((uv.x + uScrollX * 0.16 + idx * 0.24) / spanCycle);
          float headFade = smoothstep(1.0, 0.80, prog);
          float tailFade = smoothstep(0.0, 0.14, prog);
          float env = headFade * tailFade;

          float growthMask = smoothstep(leadX + 0.10, leadX - 0.10, uv.x);
          float fadeIn = easeOutCubic(min(1.0, localT / 0.28));

          float distY = abs(uv.y - (baseY + wave));
          float core = exp(-pow(distY / 0.00145, 2.0)) * 1.32;
          float halo = exp(-pow(distY / 0.0135, 2.0)) * 0.42;
          return (core + halo) * env * growthMask * fadeIn * extinctionFactor * (0.82 + 0.12 * idx) * uHdrStreamGain;
        }

        void main() {
          vec2 res = max(uResolution, vec2(1.0));
          float aspect = res.x / res.y;
          vec2 uv = gl_FragCoord.xy / res;
          uv.y = 1.0 - uv.y;

          float t = uTime;

          // 景深建筑显现进度（t=0.55 起渐显，至 t=3.95 完成显现）
          float silReveal = easeInOutQuint((t - 0.55) / 3.4);
          float rimReveal = easeInOutQuint((t - 1.15) / 3.6);
          float waveFrontX = mix(-0.20, 1.35, easeInOutQuint((t - 0.35) / 4.2));
          float spatialMask = smoothstep(waveFrontX + 0.30, waveFrontX - 0.24, uv.x);

          // 建筑现身后用整整 2.0 秒施工业级渐灭（t: 3.95s -> 5.95s）
          float archEmergence = clamp(silReveal * mix(0.22, 1.0, spatialMask), 0.0, 1.0);
          float fadeStartTime = t >= 3.95 ? 3.95 : mix(3.95, 5.20, 1.0 - archEmergence);
          float fadeProgress = clamp((t - fadeStartTime) / 2.0, 0.0, 1.0);
          float streamExtinction = t >= 3.95 ? industrialFadeOut(fadeProgress) : 1.0;

          // 1. 绝对纯净的深黑底色与平滑静态暖琥珀光散射
          vec3 col = vec3(0.008, 0.009, 0.013);
          float softCenterGlow = exp(-pow(length((uv - vec2(0.56, 0.54)) * vec2(0.95, 1.35)), 2.0) * 1.45);
          float softHorizonGlow = exp(-pow((uv.y - 0.78) * 6.5, 2.0));
          float glowEnv = easeOutCubic(t / 1.4);
          col += vec3(1.05, 0.56, 0.10) * (softCenterGlow * 0.12 + softHorizonGlow * 0.09) * glowEnv * uHdrGlowGain;

          // 2. 远景多形制剪影与 HDR 轮廓辉光
          vec2 farLayer = evalDepthLayer(uv, 0.0, aspect);
          float farEff = silReveal * mix(0.18, 1.0, spatialMask);
          vec3 farSilCol = mix(vec3(0.020, 0.014, 0.008), vec3(0.14, 0.082, 0.018), 0.22);
          col = mix(col, farSilCol, farLayer.x * 0.74 * farEff);
          col += vec3(1.25, 0.80, 0.22) * farLayer.y * 0.32 * uHdrRimGain * rimReveal * mix(0.15, 1.0, spatialMask);

          // 3. 中景主剪影层与高动态金边
          vec2 midLayer = evalDepthLayer(uv, 1.0, aspect);
          float midEff = silReveal * mix(0.15, 1.0, spatialMask);
          vec3 midSilCol = vec3(0.011, 0.008, 0.006);
          col = mix(col, midSilCol, midLayer.x * 0.92 * midEff);
          col += vec3(1.38, 0.94, 0.28) * midLayer.y * 0.98 * uHdrRimGain * rimReveal * mix(0.15, 1.0, spatialMask);

          // 4. 三根琥珀纯金线（建筑现身后 2.0s 工业级渐灭至完全熄灭）
          float s0 = goldLightStream(uv, aspect, 0.0, t, streamExtinction);
          float s1 = goldLightStream(uv, aspect, 1.0, t, streamExtinction);
          float s2 = goldLightStream(uv, aspect, 2.0, t, streamExtinction);
          float streams = s0 + s1 + s2;
          col += vec3(1.36, 0.90, 0.24) * streams * 0.92;
          col += vec3(1.55, 1.32, 0.88) * pow(clamp(streams, 0.0, 1.6), 2.05) * 0.56 * streamExtinction;

          // 5. 近景虚化剪影渐显
          vec2 nearLayer = evalDepthLayer(uv, 2.0, aspect);
          float nearEff = silReveal * mix(0.12, 1.0, spatialMask);
          col = mix(col, vec3(0.006, 0.005, 0.004), nearLayer.x * 0.36 * nearEff);
          col += vec3(1.22, 0.78, 0.20) * nearLayer.y * 0.20 * uHdrRimGain * rimReveal * mix(0.12, 1.0, spatialMask);

          // 6. 平滑暗角与 HDR 曝光 + ACES 曲线色调映射
          vec2 q = uv * 2.0 - 1.0;
          float vig = clamp(1.0 - dot(q * vec2(0.72, 0.88), q * vec2(0.72, 0.88)) * 0.56, 0.14, 1.0);
          col *= vig;

          col *= uHdrExposure;
          col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
          col = clamp(col, 0.0, 1.0);

          gl_FragColor = vec4(col, 1.0);
        }
      `;

      function compile(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      }

      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, vSrc));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fSrc));
      gl.linkProgram(prog);
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      const uResolution = gl.getUniformLocation(prog, 'uResolution');
      const uTime = gl.getUniformLocation(prog, 'uTime');
      const uScrollX = gl.getUniformLocation(prog, 'uScrollX');
      const uDpr = gl.getUniformLocation(prog, 'uDpr');
      const uHdrExposure = gl.getUniformLocation(prog, 'uHdrExposure');
      const uHdrRimGain = gl.getUniformLocation(prog, 'uHdrRimGain');
      const uHdrStreamGain = gl.getUniformLocation(prog, 'uHdrStreamGain');
      const uHdrGlowGain = gl.getUniformLocation(prog, 'uHdrGlowGain');

      let width = 0;
      let height = 0;
      let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        const rect = section.getBoundingClientRect();
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
        canvas.width = Math.max(1, Math.round(width * dpr));
        canvas.height = Math.max(1, Math.round(height * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height);
      }

      const cam = {
        scrollX: 0,
        baseSpeed: 0.06,
        wheelBoost: 0,
        dragging: false,
        lastX: 0,
        velX: 0
      };

      canvas.addEventListener('pointerdown', (e) => {
        cam.dragging = true;
        if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
        cam.lastX = e.clientX;
        cam.velX = 0;
      });

      window.addEventListener('pointermove', (e) => {
        if (cam.dragging) {
          const dx = e.clientX - cam.lastX;
          cam.lastX = e.clientX;
          const normDelta = (-dx / Math.max(1, width)) * 1.4;
          cam.scrollX += normDelta;
          cam.velX = normDelta * 14;
        }
      }, { passive: true });

      window.addEventListener('pointerup', () => {
        cam.dragging = false;
      });

      canvas.addEventListener('wheel', (e) => {
        cam.wheelBoost = Math.max(-0.08, Math.min(0.16, cam.wheelBoost + e.deltaY * 0.00012));
      }, { passive: true });

      window.addEventListener('resize', resize);
      if ('ResizeObserver' in window) new ResizeObserver(resize).observe(section);

      let last = performance.now();
      let elapsed = 0;

      let frameId = 0;
      let active = false;
      let inView = false;
      function frame(now) {
        if (!active) { frameId = 0; return; }
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        elapsed += dt;

        cam.wheelBoost *= Math.pow(0.25, dt);
        if (!cam.dragging) {
          cam.velX *= Math.pow(0.06, dt);
          cam.scrollX += (cam.baseSpeed * (0.88 + 0.12 * Math.sin(elapsed * 0.7)) + cam.wheelBoost) * dt + cam.velX * dt;
        }

        gl.useProgram(prog);
        gl.uniform2f(uResolution, canvas.width, canvas.height);
        gl.uniform1f(uTime, elapsed);
        gl.uniform1f(uScrollX, cam.scrollX);
        gl.uniform1f(uDpr, dpr);
        gl.uniform1f(uHdrExposure, HDR_EXPOSURE);
        gl.uniform1f(uHdrRimGain, HDR_RIM_GAIN);
        gl.uniform1f(uHdrStreamGain, HDR_STREAM_GAIN);
        gl.uniform1f(uHdrGlowGain, HDR_GLOW_GAIN);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      resize();
      function syncActivity() {
        const shouldRun = inView && !document.hidden;
        if (shouldRun === active) return;
        active = shouldRun;
        if (active) {
          last = performance.now();
          if (!frameId) { frameId = 1; VisualRuntime.start('architecture-hdr', frame); }
        } else {
          if (frameId) VisualRuntime.stop('architecture-hdr');
          frameId = 0;
        }
      }
      if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
          inView = entries.some(entry => entry.isIntersecting);
          syncActivity();
        }, { rootMargin: '160px 0px', threshold: 0.01 });
        observer.observe(section);
      } else {
        inView = true;
        syncActivity();
      }
      document.addEventListener('visibilitychange', syncActivity);
    })();
