/* 全站背景：暗房光场与多级 Bloom。 */

    (function () {
      const MAX_DPR = 2.0;
      const canvas = document.getElementById('portfolio-bg');
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance'
      });
      if (!gl) return;

      const extFloat = gl.getExtension('EXT_color_buffer_float');
      const extLinear = gl.getExtension('OES_texture_float_linear');
      const internalFmt = extFloat ? gl.RGBA16F : gl.RGBA8;
      const texType = extFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      const texFilter = (extFloat && !extLinear) ? gl.NEAREST : gl.LINEAR;
      const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;

      const vs = `#version 300 es
        in vec2 aPos;
        out vec2 vUv;
        void main() {
          vUv = aPos * 0.5 + 0.5;
          gl_Position = vec4(aPos, 0.0, 1.0);
        }
      `;

      // 全站 HDR：统一 DPR 2.0 上限；保留完整 HDR 光照、色彩能量与多级 Bloom。
      const fs = `#version 300 es
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;

        uniform vec2 uRes;
        uniform float uDpr;
        uniform float uTime;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.55;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += amp * vnoise(p);
            p = rot * p * 2.03 + vec2(1.7, -2.3);
            amp *= 0.5;
          }
          return v;
        }

        struct FlowSample {
          float flow;
          vec2 r;
        };

        FlowSample sampleField(vec2 p, float t) {
          vec2 q = vec2(
            fbm(p * 1.45 + vec2(t, -t * 0.7)),
            fbm(p * 1.45 + vec2(-t * 0.6, t * 0.8) + vec2(5.2, 1.3))
          );

          vec2 r = vec2(
            fbm(p * 1.85 + 2.2 * q + vec2(1.7, 9.2) + vec2(t * 0.5, 0.0)),
            fbm(p * 1.85 + 2.2 * q + vec2(8.3, 2.8) + vec2(0.0, -t * 0.4))
          );

          FlowSample s;
          s.flow = fbm(p * 1.35 + 2.4 * r);
          s.r = r;
          return s;
        }

        // 高光专属色彩与 HDR 质地增强：拉高高光层次与冷暖色度饱和度，暗部与中低亮度保持稳重
        vec3 enrichHighlightColor(vec3 col, vec3 richTint, float hlMask) {
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          vec3 chroma = col - vec3(lum);
          vec3 boosted = vec3(lum) + chroma * (1.0 + hlMask * 0.38);
          return mix(boosted, boosted * richTint, clamp(hlMask * 0.52, 0.0, 0.52));
        }

        void main() {
          float aspect = uRes.x / max(uRes.y, 1.0);
          vec2 p = vec2((vUv.x - 0.5) * aspect, vUv.y - 0.5);

          // 流动速度较慢约 35%（0.045 * 0.65 = 0.02925）
          float t = uTime * 0.02925;

          float h = 0.011;
          FlowSample c = sampleField(p, t);
          float fx = (-sampleField(p + vec2(2.0 * h, 0.0), t).flow
                    + 8.0 * sampleField(p + vec2(h, 0.0), t).flow
                    - 8.0 * sampleField(p - vec2(h, 0.0), t).flow
                    + sampleField(p - vec2(2.0 * h, 0.0), t).flow) / (12.0 * h);
          float fy = (-sampleField(p + vec2(0.0, 2.0 * h), t).flow
                    + 8.0 * sampleField(p + vec2(0.0, h), t).flow
                    - 8.0 * sampleField(p - vec2(0.0, h), t).flow
                    + sampleField(p - vec2(0.0, 2.0 * h), t).flow) / (12.0 * h);

          float dprSlopeBoost = clamp(1.0 + (max(uDpr, 1.0) - 1.5) * 0.05, 1.0, 1.12);
          vec3 N = normalize(vec3(-fx * 0.015 * dprSlopeBoost, -fy * 0.015 * dprSlopeBoost, 1.0));
          vec3 V = vec3(0.0, 0.0, 1.0);

          vec2 tangent2D = normalize(vec2(-fy, fx) + vec2(1e-5));
          float sheenAxis = abs(dot(normalize(vec2(fx, fy) + vec2(1e-5)), tangent2D));
          float silkSheen = pow(clamp(1.0 - sheenAxis * 0.45, 0.0, 1.0), 2.2) * (0.5 + 0.5 * c.flow);

          vec3 L_warm = normalize(vec3(0.55, 0.40, 0.73));
          float specWarm = pow(max(dot(N, normalize(L_warm + V)), 0.0), 14.0);

          vec3 L_cool = normalize(vec3(-0.58, -0.38, 0.72));
          float specCool = pow(max(dot(N, normalize(L_cool + V)), 0.0), 14.0);

          vec3 baseDark = mix(vec3(0.0168, 0.0196, 0.0276), vec3(0.0362, 0.0328, 0.0298), vUv.y);

          float warmSpot = exp(-length((p - vec2(0.28 * aspect, 0.16)) * vec2(1.15, 1.45)) * 2.15);
          float coolSpot = exp(-length((p - vec2(-0.32 * aspect, -0.14)) * vec2(1.10, 1.30)) * 2.25);

          float ridge = pow(clamp(c.flow, 0.0, 1.0), 2.35);
          float highVeil = pow(clamp(c.r.x * 0.6 + c.r.y * 0.4, 0.0, 1.0), 3.2);

          float warmHl = smoothstep(0.15, 0.78, warmSpot * (0.55 + 0.75 * highVeil) + specWarm * warmSpot * 0.70);
          float coolHl = smoothstep(0.18, 0.82, coolSpot * (0.45 + 0.60 * specCool));

          // 暖金与钢蓝高动态 HDR 光场强化
          vec3 warmBase = vec3(0.96, 0.65, 0.32);
          vec3 warmRich = mix(vec3(1.34, 0.78, 0.23), vec3(1.88, 1.28, 0.62), clamp(highVeil + specWarm * 0.42, 0.0, 1.0));
          vec3 warmFinal = enrichHighlightColor(warmBase, warmRich / max(warmBase, vec3(0.001)), warmHl);

          vec3 coolBase = vec3(0.24, 0.46, 0.84);
          vec3 coolRich = mix(vec3(0.22, 0.56, 1.18), vec3(0.64, 0.98, 1.48), clamp(specCool * 0.88, 0.0, 1.0));
          vec3 coolFinal = enrichHighlightColor(coolBase, coolRich / max(coolBase, vec3(0.001)), coolHl);

          vec3 peakCol = mix(vec3(1.68, 1.26, 0.76), vec3(1.92, 1.24, 0.56), warmHl * 0.65);

          vec3 hdr = baseDark;
          hdr += warmFinal * (warmSpot * 0.69 + ridge * 0.44 + warmSpot * silkSheen * 0.06);
          hdr += coolFinal * (coolSpot * 0.59 + (1.0 - ridge) * 0.18 + coolSpot * specCool * 0.17 + coolSpot * silkSheen * 0.045);
          hdr += peakCol * (highVeil * warmSpot * 1.02 + warmSpot * specWarm * 0.26);

          float mixZone = clamp(warmSpot * coolSpot * 18.0, 0.0, 1.0);
          hdr = mix(hdr, hdr * vec3(1.04, 0.98, 1.06), mixZone * 0.48);

          vec2 vigUv = vUv * (1.0 - vUv.yx);
          float vig = pow(clamp(vigUv.x * vigUv.y * 16.0, 0.0, 1.0), 0.24);
          hdr *= mix(0.47, 1.0, vig);

          fragColor = vec4(max(hdr, vec3(0.0)), 1.0);
        }
      `;

      const blurFS = `#version 300 es
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uTex;
        uniform vec2 uTexel;
        uniform float uRadius;
        uniform float uThresh;

        void main() {
          vec2 d = uTexel * uRadius;
          vec3 c = texture(uTex, vUv).rgb * 4.0;
          c += texture(uTex, vUv + vec2(-d.x, -d.y)).rgb * 2.0;
          c += texture(uTex, vUv + vec2( d.x, -d.y)).rgb * 2.0;
          c += texture(uTex, vUv + vec2(-d.x,  d.y)).rgb * 2.0;
          c += texture(uTex, vUv + vec2( d.x,  d.y)).rgb * 2.0;
          c += texture(uTex, vUv + vec2(-d.x * 2.0, 0.0)).rgb;
          c += texture(uTex, vUv + vec2( d.x * 2.0, 0.0)).rgb;
          c += texture(uTex, vUv + vec2(0.0, -d.y * 2.0)).rgb;
          c += texture(uTex, vUv + vec2(0.0,  d.y * 2.0)).rgb;
          c /= 16.0;

          if (uThresh > 0.0) {
            float br = max(c.r, max(c.g, c.b));
            float m = clamp((br - uThresh) / 0.35, 0.0, 1.0);
            c *= m;
          }
          fragColor = vec4(c, 1.0);
        }
      `;

      // HDR 合成管线：拉高 HDR 增益与散射层次，保留高光色度质感与高 DPR 颗粒比例
      const compFS = `#version 300 es
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uScene;
        uniform sampler2D uBloom1;
        uniform sampler2D uBloom2;
        uniform sampler2D uBloom3;
        uniform float uDpr;
        uniform float uTime;

        vec3 acesHighHdr(vec3 x) {
          vec3 hdrGain = x * 1.38;
          return clamp((hdrGain * (2.51 * hdrGain + 0.03)) / (hdrGain * (2.43 * hdrGain + 0.59) + 0.14), 0.0, 1.0);
        }

        vec3 highlightRichGrade(vec3 col) {
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float hlWeight = smoothstep(0.20, 0.85, lum);

          vec3 shadowCool = vec3(0.96, 0.99, 1.05);
          vec3 highlightAmberGold = vec3(1.09, 0.975, 0.88);
          vec3 graded = mix(col * shadowCool, col * highlightAmberGold, smoothstep(0.14, 0.82, lum));

          float gLum = dot(graded, vec3(0.2126, 0.7152, 0.0722));
          vec3 hlBoosted = mix(vec3(gLum), graded, 1.0 + hlWeight * 0.27);
          return mix(graded, hlBoosted, hlWeight);
        }

        float triGrain(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          float r1 = fract((p3.x + p3.y) * p3.z);
          float r2 = fract((p3.y + p3.z) * p3.x + 0.37);
          return (r1 + r2) - 1.0;
        }

        void main() {
          vec3 hdr = texture(uScene, vUv).rgb;
          vec3 b1 = texture(uBloom1, vUv).rgb;
          vec3 b2 = texture(uBloom2, vUv).rgb;
          vec3 b3 = texture(uBloom3, vUv).rgb;

          float b1Lum = dot(b1, vec3(0.2126, 0.7152, 0.0722));
          b1 = mix(vec3(b1Lum), b1, 1.22);

          hdr += b1 * 0.38;
          hdr += b2 * 0.30;
          hdr += b3 * 0.20;

          vec3 col = acesHighHdr(hdr);
          col = highlightRichGrade(col);
          col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.15));

          float grainStep = max(1.0, floor(uDpr * 0.5 + 0.5));
          vec2 grainCoord = floor(gl_FragCoord.xy / grainStep);
          float grain = triGrain(grainCoord + fract(uTime * 24.0) * 131.0);
          col += grain * 0.011;

          fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `;

      function compile(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      }
      function program(vsrc, fsrc) {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, vsrc));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsrc));
        gl.linkProgram(p);
        return p;
      }

      const pMain = program(vs, fs);
      const pBlur = program(vs, blurFS);
      const pComp = program(vs, compFS);

      // Resolve GPU locations once; repeated lookups inside the frame loop add avoidable CPU overhead.
      const uMain = {
        uRes: gl.getUniformLocation(pMain, 'uRes'),
        uDpr: gl.getUniformLocation(pMain, 'uDpr'),
        uTime: gl.getUniformLocation(pMain, 'uTime')
      };
      const uBlur = {
        uTex: gl.getUniformLocation(pBlur, 'uTex'),
        uTexel: gl.getUniformLocation(pBlur, 'uTexel'),
        uRadius: gl.getUniformLocation(pBlur, 'uRadius'),
        uThresh: gl.getUniformLocation(pBlur, 'uThresh')
      };
      const uComp = {
        uScene: gl.getUniformLocation(pComp, 'uScene'),
        uBloom1: gl.getUniformLocation(pComp, 'uBloom1'),
        uBloom2: gl.getUniformLocation(pComp, 'uBloom2'),
        uBloom3: gl.getUniformLocation(pComp, 'uBloom3'),
        uDpr: gl.getUniformLocation(pComp, 'uDpr'),
        uTime: gl.getUniformLocation(pComp, 'uTime')
      };

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      const quadAttribs = new Map();
      function bindQuad(pr) {
        let loc = quadAttribs.get(pr);
        if (loc === undefined) {
          loc = gl.getAttribLocation(pr, 'aPos');
          quadAttribs.set(pr, loc);
        }
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }

      let currentDpr = 1.0;
      let sceneFBO = null, sceneTex = null;
      let b1FBO = null, b1Tex = null, b1Size = [2, 2];
      let b2FBO = null, b2Tex = null, b2Size = [2, 2];
      let b3FBO = null, b3Tex = null, b3Size = [2, 2];

      function makeRT(w, h) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, gl.RGBA, texType, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, texFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, texFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { fbo, tex };
      }

      function computeClampedSize(cssW, cssH, dprVal) {
        let w = Math.max(2, Math.round(cssW * dprVal));
        let h = Math.max(2, Math.round(cssH * dprVal));
        const limit = Math.min(maxTexSize, 8192);
        const scale = Math.min(1.0, limit / Math.max(w, h, 1));
        if (scale < 1.0) {
          w = Math.max(2, Math.round(w * scale));
          h = Math.max(2, Math.round(h * scale));
        }
        return [w, h];
      }

      function resize() {
        currentDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        const [w, h] = computeClampedSize(window.innerWidth, window.innerHeight, currentDpr);
        canvas.width = w;
        canvas.height = h;

        if (sceneTex) gl.deleteTexture(sceneTex);
        if (sceneFBO) gl.deleteFramebuffer(sceneFBO);
        if (b1Tex) gl.deleteTexture(b1Tex);
        if (b1FBO) gl.deleteFramebuffer(b1FBO);
        if (b2Tex) gl.deleteTexture(b2Tex);
        if (b2FBO) gl.deleteFramebuffer(b2FBO);
        if (b3Tex) gl.deleteTexture(b3Tex);
        if (b3FBO) gl.deleteFramebuffer(b3FBO);

        const s = makeRT(w, h);
        sceneFBO = s.fbo; sceneTex = s.tex;

        b1Size = [Math.max(2, w >> 1), Math.max(2, h >> 1)];
        const m1 = makeRT(b1Size[0], b1Size[1]);
        b1FBO = m1.fbo; b1Tex = m1.tex;

        b2Size = [Math.max(2, w >> 2), Math.max(2, h >> 2)];
        const m2 = makeRT(b2Size[0], b2Size[1]);
        b2FBO = m2.fbo; b2Tex = m2.tex;

        b3Size = [Math.max(2, w >> 3), Math.max(2, h >> 3)];
        const m3 = makeRT(b3Size[0], b3Size[1]);
        b3FBO = m3.fbo; b3Tex = m3.tex;
      }

      const start = performance.now();
      function loop(now) {
        const t = (now - start) * 0.001;

        gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(pMain);
        bindQuad(pMain);
        gl.uniform2f(uMain.uRes, canvas.width, canvas.height);
        gl.uniform1f(uMain.uDpr, currentDpr);
        gl.uniform1f(uMain.uTime, t);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.useProgram(pBlur);
        bindQuad(pBlur);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b1FBO);
        gl.viewport(0, 0, b1Size[0], b1Size[1]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sceneTex);
        gl.uniform1i(uBlur.uTex, 0);
        gl.uniform2f(uBlur.uTexel, 1.0 / canvas.width, 1.0 / canvas.height);
        gl.uniform1f(uBlur.uRadius, 1.6);
        gl.uniform1f(uBlur.uThresh, 0.42);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.bindFramebuffer(gl.FRAMEBUFFER, b2FBO);
        gl.viewport(0, 0, b2Size[0], b2Size[1]);
        gl.bindTexture(gl.TEXTURE_2D, b1Tex);
        gl.uniform1i(uBlur.uTex, 0);
        gl.uniform2f(uBlur.uTexel, 1.0 / b1Size[0], 1.0 / b1Size[1]);
        gl.uniform1f(uBlur.uRadius, 2.2);
        gl.uniform1f(uBlur.uThresh, 0.0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.bindFramebuffer(gl.FRAMEBUFFER, b3FBO);
        gl.viewport(0, 0, b3Size[0], b3Size[1]);
        gl.bindTexture(gl.TEXTURE_2D, b2Tex);
        gl.uniform1i(uBlur.uTex, 0);
        gl.uniform2f(uBlur.uTexel, 1.0 / b2Size[0], 1.0 / b2Size[1]);
        gl.uniform1f(uBlur.uRadius, 2.6);
        gl.uniform1f(uBlur.uThresh, 0.0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(pComp);
        bindQuad(pComp);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sceneTex);
        gl.uniform1i(uComp.uScene, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, b1Tex);
        gl.uniform1i(uComp.uBloom1, 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, b2Tex);
        gl.uniform1i(uComp.uBloom2, 2);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, b3Tex);
        gl.uniform1i(uComp.uBloom3, 3);
        gl.uniform1f(uComp.uDpr, currentDpr);
        gl.uniform1f(uComp.uTime, t);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      }

      resize();
      window.addEventListener('resize', resize);
      VisualRuntime.start('portfolio-bg', loop);
    })();
