window.LIGHTNING_MODE = 'strike';
    
    (function () {
      if (!document.documentElement.classList.contains('opening')) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { document.documentElement.classList.remove('opening'); return; }
      const MODE = window.LIGHTNING_MODE || 'sky'; // 'sky' or 'strike'
      const MAX_DPR = 1.0;
      const openEl = document.getElementById('open');
      const canvas = document.getElementById('gl-stage');
      const txEl = document.getElementById('tx');
      const txSubEl = document.getElementById('txSub');
      const replayBtn = { addEventListener() {} };

      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance'
      });

      if (!gl) { document.documentElement.classList.remove('opening'); return; }

      // 启用 16-bit 浮点 HDR 帧缓冲支持
      const extFloat = gl.getExtension('EXT_color_buffer_float');
      const extLinear = gl.getExtension('OES_texture_float_linear');
      const texInternalFormat = extFloat ? gl.RGBA16F : gl.RGBA8;
      const texType = extFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      const texFilter = (extFloat && !extLinear) ? gl.NEAREST : gl.LINEAR;

      let W = 0, H = 0, dpr = 1;
      let AT = 0, T0 = 0, raf = 0, over = false;
      let EV = [], TS = 0;
      const LEAD = 115, RUN = 155, GO_MS = 1000;
      const EXIT_FADE_MS = 500; // 最后渐灭质感收尾约 0.5 秒 (500ms)
      let hideTimer = null;
      let curtainAnimations = [];


      // 最多支持 112 条放电线段（主通道 + 竞争先导死胡同分支）传入 GPU 计算连续锥度 SDF
      const MAX_SEGS = 112;
      const segDataA = new Float32Array(MAX_SEGS * 4); // x1, y1, x2, y2
      const segDataB = new Float32Array(MAX_SEGS * 4); // wStart, wEnd, arrivalTime, isMain(1/0)
      const segDataC = new Float32Array(MAX_SEGS * 4); // intensity, uStart, uEnd, uMid
      let segCount = 0;
      let cloudEntryPt = [0.5, 0.08];
      let targetPt = [0.5, 0.5];

      // 1. 全屏四边形顶点着色器
      const quadVS = `#version 300 es
        in vec2 aPos;
        out vec2 vUv;
        void main() {
          vUv = aPos * 0.5 + 0.5;
          gl_Position = vec4(aPos, 0.0, 1.0);
        }
      `;

      // 2. 主物理渲染着色器（HDR 浮点输出）：
      //    - 3D FBM + Worley 积雨云体积散射（Henyey-Greenstein 相位函数）
      //    - GPU 逐像素连续线性插值锥度线段 SDF（上微粗、中段渐细、尾尖最细，完整贯穿）
      //    - 多尺度高动态范围等离子体核心 + 洛伦兹鞘层 + 空间渐灭收尾（约 0.5s 质感消散）
      //    - 最亮处较前版再强约 15%（累计 +15% 峰值能量强化），满血 HDR 层次
      const mainFS = `#version 300 es
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;

        uniform vec2 uRes;
        uniform float uDpr;
        uniform float uTime;
        uniform float uAT;        // 当前动画时间 (ms)
        uniform float uTS;        // 接闪回击时刻 (ms)
        uniform float uEnergy;    // 主回击瞬时能量包络
        uniform float uExitFade;  // 末尾渐灭系数 (1.0 -> 0.0, 约 500ms 平滑收尾)
        uniform vec2 uCloudEntry; // 云层穿出点 (aspect 空间)
        uniform vec2 uTarget;     // 目标落点/文字重心 (aspect 空间)
        uniform int uMode;        // 0 = 纯夜空体积云, 1 = 劈中文字聚焦
        uniform int uSegCount;
        uniform vec4 uSegA[${MAX_SEGS}];
        uniform vec4 uSegB[${MAX_SEGS}];
        uniform vec4 uSegC[${MAX_SEGS}];

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
            mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        // 多重域翘曲 FBM 构建真实积雨云内部结构与自阴影深度
        float cloudFbm(vec2 p) {
          float v = 0.0;
          float a = 0.52;
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
          for (int i = 0; i < 6; i++) {
            v += a * noise(p);
            p = rot * p * 2.03 + vec2(1.7, -1.2);
            a *= 0.5;
          }
          return v;
        }

        // 返回 vec2(最短距离 d, 线段局部参数 h ∈ [0, 1])，用于逐像素连续插值半径
        vec2 sdSegmentParam(vec2 p, vec2 a, vec2 b) {
          vec2 pa = p - a, ba = b - a;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
          return vec2(length(pa - ba * h), h);
        }

        // Henyey-Greenstein 前向散射相位函数
        float hgPhase(float cosTheta, float g) {
          float g2 = g * g;
          return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
        }

        void main() {
          // 统一到左上角为原点的宽高比矫正物理空间 (x: 0..aspect, y: 0..1)
          float aspect = uRes.x / max(uRes.y, 1.0);
          vec2 uvTop = vec2(vUv.x, 1.0 - vUv.y);
          vec2 p = vec2(uvTop.x * aspect, uvTop.y);
          float pxSize = 1.0 / max(uRes.y, 1.0);
          float dprScale = clamp(sqrt(max(uDpr, 1.0) / 1.75), 1.0, 1.51);

          // 1. 积雨云密度场与体积光散射
          vec2 cUv = p * 2.35 + vec2(uTime * 0.018, -uTime * 0.012);
          float warp = cloudFbm(cUv * 1.15);
          float detail = cloudFbm(cUv * 2.8 + vec2(warp * 1.45, -warp * 0.9));
          float thickness = smoothstep(0.24, 0.88, warp * 0.65 + detail * 0.35);
          float verticalCloudMask = mix(1.0, 0.28, smoothstep(0.05, 0.88, uvTop.y));
          float cloudDensity = thickness * verticalCloudMask;

          // 云层穿出点的内部高能透射
          vec2 toCloud = p - uCloudEntry;
          float distCloud = length(toCloud);
          float cloudInternal = exp(-distCloud * 2.85) * (0.35 + 1.35 * cloudDensity) * (1.0 - smoothstep(0.32, 0.85, detail) * 0.55);

          // 沿主通道的大气水汽散射（Mie Scattering）
          vec2 toMid = p - uTarget;
          float distMid = length(toMid);
          float cosT = dot(normalize(toMid + 1e-5), vec2(0.0, -1.0));
          float airScatter = exp(-distMid * 2.15) * (0.45 + 0.55 * detail) * (0.7 + 0.45 * hgPhase(cosT, 0.35));

          // 2. 遍历 GPU 电弧拓扑段，计算精确连续锥度 HDR 物理光场
          vec3 hdrArc = vec3(0.0);
          float r0 = uAT - uTS;

          // 冷却色温随时间演变 + 尾段渐灭时的微弱氮氧电离紫蓝余迹
          float coolT = clamp(r0 / 360.0, 0.0, 1.0);
          float fadeProgress = 1.0 - uExitFade;
          vec3 hotCoreCol = mix(vec3(1.0, 0.995, 1.0), vec3(0.78, 0.88, 1.0), coolT);
          vec3 sheathCol  = mix(vec3(0.64, 0.80, 1.0), vec3(0.45, 0.56, 0.92), clamp(coolT + fadeProgress * 0.35, 0.0, 1.0));

          for (int i = 0; i < ${MAX_SEGS}; i++) {
            if (i >= uSegCount) break;
            vec4 sA = uSegA[i];
            vec4 sB = uSegB[i];
            vec4 sC = uSegC[i];

            float wStart = sB.x;
            float wEnd = sB.y;
            float arrival = sB.z;
            float isMain = sB.w;
            float weight = sC.x;
            float uStart = sC.y;
            float uEnd = sC.z;

            if (uAT < arrival) continue;

            vec2 sd = sdSegmentParam(p, sA.xy, sA.zw);
            float d = sd.x;
            float h = sd.y;
            // 逐像素连续线性插值当前位置线宽，使整条主闪从上微粗到下渐细、末端尖锐丝滑过渡
            float w = mix(wStart, wEnd, h);
            float uPos = mix(uStart, uEnd, h);

            // 阶梯先导阶段 vs 接闪回击阶段
            float returnWaveTime = uTS + (1.0 - sA.w) * 32.0;
            float segEnergy = 0.0;

            if (uAT < returnWaveTime) {
              segEnergy = 0.34 * weight;
            } else {
              float branchDecay = isMain > 0.5
                ? uEnergy
                : pow(max(uEnergy, 0.0), 2.65) * exp(-max(r0, 0.0) / 38.0);
              segEnergy = branchDecay * weight;
            }

            // 空间渐灭纹理：在退出渐灭阶段，电弧沿通道产生细腻的高频微起伏消散（空间上先细微破碎再整体柔化），而非整条硬切消失
            float microBreak = 0.84 + 0.16 * sin(uPos * 38.0 + uTime * 22.0) * cos(uPos * 19.0 - uAT * 0.025);
            float spatialFade = isMain > 0.5
              ? mix(1.0, pow(max(uExitFade, 0.0), 1.35) * microBreak, smoothstep(0.0, 1.0, fadeProgress))
              : pow(max(uExitFade, 0.0), 1.85);

            segEnergy *= spatialFade;
            if (segEnergy <= 0.0008) continue;

            // 尾部能量与光晕随 uPos 平滑收尖
            float tailAtten = isMain > 0.5 ? mix(1.0, 0.60, smoothstep(0.68, 1.0, uPos)) : 1.0;

            // 高斯等离子体核心 (Plasma Core, 兼顾高 DPR 亚像素抗锯齿与最亮处再强约 15%: 34.385)
            float coreSigma = max(w * (0.50 + 0.45 * min(segEnergy, 1.0)), pxSize * 0.65 * dprScale);
            float core = exp(-(d * d) / (coreSigma * coreSigma)) * 34.385 * segEnergy * tailAtten;

            // 洛伦兹电离鞘层 (Lorentz Ionization Sheath)
            float sheathR = w * 3.35 + 0.00072 * tailAtten;
            float sheath = (1.0 / (1.0 + pow(d / sheathR, 2.2))) * 1.68 * segEnergy * tailAtten;

            hdrArc += hotCoreCol * core + sheathCol * sheath;
          }

          // 3. 合成高动态范围夜空与体积光场（满血 HDR 光场）
          vec3 nightSky = vec3(0.005, 0.006, 0.010);
          vec3 cloudTint = vec3(0.48, 0.62, 0.89);

          float envBoost = uEnergy * mix(0.22, 1.0, uExitFade);
          vec3 col = nightSky;
          col += cloudTint * (cloudInternal * 2.95 + airScatter * 0.88) * envBoost;

          if (uMode == 1) {
            float impactDist = length(p - uTarget);
            float impactFlash = exp(-impactDist * 9.5) * 5.2 * pow(max(envBoost, 0.0), 1.15);
            col += vec3(0.86, 0.93, 1.0) * impactFlash;
          }

          col += hdrArc;

          // 自然物理暗角
          vec2 vigUv = vUv * (1.0 - vUv.yx);
          float vig = pow(vigUv.x * vigUv.y * 16.0, 0.25);
          col *= mix(0.45, 1.0, vig);

          fragColor = vec4(max(col, vec3(0.0)), 1.0);
        }
      `;

      // 3. Kawase / Gaussian 降采样与升采样 HDR Bloom 着色器
      const blurFS = `#version 300 es
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;
        uniform sampler2D uTex;
        uniform vec2 uTexelSize;
        uniform float uRadius;
        uniform float uThreshold;

        void main() {
          vec2 d = uTexelSize * uRadius;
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

          if (uThreshold > 0.0) {
            float br = max(c.r, max(c.g, c.b));
            float soft = clamp((br - uThreshold) / max(uThreshold * 0.5, 0.001), 0.0, 1.0);
            c *= soft;
          }
          fragColor = vec4(c, 1.0);
        }
      `;

      // 4. 最终胶片色调映射（满血 HDR + 高亮峰值再强约 15% + 500ms 质感渐灭收尾）+ 高 DPR 比例尺化 35mm 卤化银颗粒
      const compositeFS = `#version 300 es
        precision highp float;
        in vec2 vUv;
        out vec4 fragColor;

        uniform sampler2D uScene;
        uniform sampler2D uBloom1;
        uniform sampler2D uBloom2;
        uniform sampler2D uBloom3;
        uniform sampler2D uBloom4;
        uniform float uDpr;
        uniform float uTime;
        uniform float uEnergy;
        uniform float uExitFade;

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        // 满血 HDR 电影级高光滚落曲线，保留锋利白芯与广阔高光动态区间
        vec3 hdrFullTone(vec3 x) {
          vec3 boosted = x * 1.18;
          float a = 2.51;
          float b = 0.03;
          float c = 2.43;
          float d = 0.59;
          float e = 0.14;
          return clamp((boosted * (a * boosted + b)) / (boosted * (c * boosted + d) + e), 0.0, 1.0);
        }

        void main() {
          // 极细微边缘镜头色散
          vec2 offset = (vUv - vec2(0.5)) * 0.002 * min(uEnergy, 1.25) * uExitFade;
          float r = texture(uScene, clamp(vUv + offset, 0.0, 1.0)).r;
          float g = texture(uScene, vUv).g;
          float b = texture(uScene, clamp(vUv - offset * 1.2, 0.0, 1.0)).b;
          vec3 hdr = vec3(r, g, b);

          // 叠加满血 4 级物理光学散射金字塔 (Full HDR Bloom Pyramid)
          vec3 b1 = texture(uBloom1, vUv).rgb;
          vec3 b2 = texture(uBloom2, vUv).rgb;
          vec3 b3 = texture(uBloom3, vUv).rgb;
          vec3 b4 = texture(uBloom4, vUv).rgb;

          vec3 bloom = b1 * 0.38 + b2 * 0.30 + b3 * 0.20 + b4 * 0.12;
          hdr += bloom * vec3(0.86, 0.92, 1.0) * 1.15;

          // HDR 映射 + 最亮处较前版再强约 15%（在峰值区间额外强化 15% 亮度，暗部底色保持深邃不变）
          vec3 col = hdrFullTone(hdr);
          float peakMask = smoothstep(0.50, 1.0, max(col.r, max(col.g, col.b)));
          col = clamp(col * (1.0 + peakMask * 0.15), 0.0, 1.0);
          col = pow(col, vec3(1.0 / 2.15));

          // 退出渐灭阶段（约 500ms）：叠加微妙暗角收拢与余光柔化，使退出具备胶片暗房褪光质感
          float exitSoft = mix(0.76, 1.0, smoothstep(0.0, 1.0, uExitFade));
          col *= exitSoft;

          // 按 DPR 比例尺化的真实 35mm 胶片银盐颗粒（高 DPR 下保持物理晶粒尺寸一致，不变成高频噪点）
          float grainStep = max(1.0, floor(uDpr * 0.5 + 0.5));
          vec2 grainCoord = floor(gl_FragCoord.xy / grainStep);
          float grain = hash12(grainCoord + fract(uTime * 60.0) * 149.0) - 0.5;
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          col += grain * mix(0.024, 0.012, lum);

          fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `;

      function compileShader(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      }

      function createProgram(vs, fs) {
        const p = gl.createProgram();
        gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vs));
        gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fs));
        gl.linkProgram(p);
        return p;
      }

      const mainProg = createProgram(quadVS, mainFS);
      const blurProg = createProgram(quadVS, blurFS);
      const compProg = createProgram(quadVS, compositeFS);

      // Cache shader bindings once; opening frames no longer query uniform locations repeatedly.
      const uMain = Object.fromEntries(['uRes','uDpr','uTime','uAT','uTS','uEnergy','uExitFade','uCloudEntry','uTarget','uMode','uSegCount','uSegA','uSegB','uSegC'].map(name => [name, gl.getUniformLocation(mainProg, name)]));
      const uBlur = Object.fromEntries(['uTex','uTexelSize','uRadius','uThreshold'].map(name => [name, gl.getUniformLocation(blurProg, name)]));
      const uComp = {
        uScene: gl.getUniformLocation(compProg, 'uScene'),
        uBloom: [1,2,3,4].map(i => gl.getUniformLocation(compProg, 'uBloom' + i)),
        uDpr: gl.getUniformLocation(compProg, 'uDpr'),
        uTime: gl.getUniformLocation(compProg, 'uTime'),
        uEnergy: gl.getUniformLocation(compProg, 'uEnergy'),
        uExitFade: gl.getUniformLocation(compProg, 'uExitFade')
      };

      const quadVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      const quadAttribs = new Map();
      function bindQuad(prog) {
        let loc = quadAttribs.get(prog);
        if (loc === undefined) {
          loc = gl.getAttribLocation(prog, 'aPos');
          quadAttribs.set(prog, loc);
        }
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }

      // 帧缓冲管理（HDR 主缓冲 + 4 级金字塔 Bloom 缓冲，动态适配 GPU 最大纹理尺寸与 DPR <= 4）
      let hdrFBO = null, hdrTex = null;
      const bloomFBOs = [], bloomTexs = [], bloomSizes = [];
      const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;

      function createFBO(w, h) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, texInternalFormat, w, h, 0, gl.RGBA, texType, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, texFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, texFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { fbo, tex };
      }

      function computeClampedRenderSize(w, h, targetDpr) {
        let cw = Math.max(1, Math.round(w * targetDpr));
        let ch = Math.max(1, Math.round(h * targetDpr));
        const limit = Math.min(maxTexSize, 8192);
        const scale = Math.min(1.0, limit / Math.max(cw, ch, 1));
        if (scale < 1.0) {
          cw = Math.max(1, Math.round(cw * scale));
          ch = Math.max(1, Math.round(ch * scale));
        }
        return [cw, ch];
      }

      function resizeBuffers() {
        dpr = 1;
        W = Math.max(1, window.innerWidth);
        H = Math.max(1, window.innerHeight);
        const [bufW, bufH] = computeClampedRenderSize(W, H, dpr);
        canvas.width = bufW;
        canvas.height = bufH;

        if (hdrTex) gl.deleteTexture(hdrTex);
        if (hdrFBO) gl.deleteFramebuffer(hdrFBO);
        const mainBuf = createFBO(canvas.width, canvas.height);
        hdrFBO = mainBuf.fbo;
        hdrTex = mainBuf.tex;

        for (let i = 0; i < bloomFBOs.length; i++) {
          gl.deleteTexture(bloomTexs[i]);
          gl.deleteFramebuffer(bloomFBOs[i]);
        }
        bloomFBOs.length = 0;
        bloomTexs.length = 0;
        bloomSizes.length = 0;

        let bw = canvas.width, bh = canvas.height;
        for (let i = 0; i < 4; i++) {
          bw = Math.max(2, bw >> 1);
          bh = Math.max(2, bh >> 1);
          const b = createFBO(bw, bh);
          bloomFBOs.push(b.fbo);
          bloomTexs.push(b.tex);
          bloomSizes.push([bw, bh]);
        }
      }

      // 物理介电击穿与非均匀阶梯先导路径求解器
      function rnd(a, b) { return a + Math.random() * (b - a); }
      function gs() { return (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.73; }
      function logNormalStep(baseScale, sigma) {
        const u1 = Math.max(1e-5, Math.random());
        const u2 = Math.random();
        const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
        return baseScale * Math.exp(Math.max(-1.15, Math.min(1.25, z * sigma)));
      }

      function smoothCornerPolyline(pts, cornerSoftness) {
        if (pts.length <= 2) return pts;
        const out = [pts[0]];
        for (let i = 1; i < pts.length - 1; i++) {
          const prev = pts[i - 1];
          const cur = pts[i];
          const next = pts[i + 1];
          const v1x = prev[0] - cur[0], v1y = prev[1] - cur[1];
          const v2x = next[0] - cur[0], v2y = next[1] - cur[1];
          const l1 = Math.hypot(v1x, v1y);
          const l2 = Math.hypot(v2x, v2y);
          if (l1 < 1e-5 || l2 < 1e-5) {
            out.push(cur);
            continue;
          }
          const dotN = (v1x * v2x + v1y * v2y) / (l1 * l2);
          const sharpness = Math.max(0.0, Math.min(1.0, (dotN + 0.4) / 1.4));
          const cutFrac = cornerSoftness * (0.12 + 0.20 * sharpness);
          const trim1 = Math.min(l1 * cutFrac, l1 * 0.34);
          const trim2 = Math.min(l2 * cutFrac, l2 * 0.34);

          const pA = [cur[0] + (v1x / l1) * trim1, cur[1] + (v1y / l1) * trim1];
          const pB = [cur[0] + (v2x / l2) * trim2, cur[1] + (v2y / l2) * trim2];
          const pMid = [
            0.25 * pA[0] + 0.5 * cur[0] + 0.25 * pB[0],
            0.25 * pA[1] + 0.5 * cur[1] + 0.25 * pB[1]
          ];
          out.push(pA, pMid, pB);
        }
        out.push(pts[pts.length - 1]);
        return out;
      }

      function subdividePhysical(a, b, rough, minSeg) {
        let pts = [a, b];
        let active = true;
        let iter = 0;
        let prevDispSign = Math.random() < 0.5 ? -1 : 1;

        while (active && iter++ < 8) {
          active = false;
          const next = [pts[0]];
          const scaleFactor = iter <= 2 ? 0.90 : 1.04;
          for (let i = 0; i < pts.length - 1; i++) {
            const p = pts[i], q = pts[i + 1];
            const dx = q[0] - p[0], dy = q[1] - p[1];
            const len = Math.hypot(dx, dy);
            const localThreshold = minSeg * logNormalStep(1.08, 0.48);
            if (len > localThreshold) {
              const splitU = Math.max(0.25, Math.min(0.75, 0.5 + gs() * 0.12));
              const bx = p[0] + dx * splitU;
              const by = p[1] + dy * splitU;
              const lenJitter = logNormalStep(1.0, 0.28);

              const rawGauss = gs();
              const dampedGauss = rawGauss * 0.72 + prevDispSign * Math.abs(rawGauss) * 0.28;
              prevDispSign = dampedGauss >= 0 ? 1 : -1;

              const disp = Math.max(-2.15, Math.min(2.15, dampedGauss)) * len * rough * scaleFactor * lenJitter;
              const nx = -dy / Math.max(len, 1e-6);
              const ny = dx / Math.max(len, 1e-6);
              const mx = bx + nx * disp;
              const my = by + ny * disp;
              next.push([mx, my]);
              active = true;
            }
            next.push(q);
          }
          pts = next;
        }

        const irregularPts = [pts[0]];
        let acc = 0;
        let targetJump = minSeg * logNormalStep(1.18, 0.55);
        for (let i = 1; i < pts.length; i++) {
          const prev = irregularPts[irregularPts.length - 1];
          const cur = pts[i];
          const d = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
          acc += d;
          if (acc >= targetJump || i === pts.length - 1) {
            irregularPts.push(cur);
            acc = 0;
            targetJump = minSeg * logNormalStep(1.22, 0.64);
          }
        }
        return smoothCornerPolyline(irregularPts, 0.85);
      }

      // 物理主闪连续锥度半径函数：上微粗、中段渐细、尾巴最细
      function evalMainRadius(u) {
        const topBase = 0.00142;
        const upperSwell = 1.0 + 0.16 * Math.exp(-Math.pow(u / 0.16, 2.0));
        const bodyTaper = Math.pow(Math.max(0.0, 1.0 - 0.62 * u), 0.95);
        const tailNeedle = 1.0 - 0.52 * Math.pow(Math.max(0.0, (u - 0.65) / 0.35), 1.65);
        return Math.max(0.00024, topBase * upperSwell * bodyTaper * tailNeedle);
      }

      function buildPhysicalLightning() {
        const aspect = W / Math.max(H, 1);
        segCount = 0;

        let startX, startY, endX, endY;
        if (MODE === 'strike' && txEl) {
          const r = txEl.getBoundingClientRect();
          const cx = (r.left + r.width * 0.5) / Math.max(W, 1) * aspect;
          const cy = (r.top + r.height * 0.5) / Math.max(H, 1);
          startX = cx + rnd(-0.085, 0.085) * aspect;
          startY = -0.03;
          endX = cx + rnd(-0.012, 0.012) * aspect;
          endY = 1.06;
          cloudEntryPt = [startX, 0.08];
          // 电弧贯穿完整开场画幅；文字受光中心独立保留在标题位置。
          targetPt = [endX, cy];
        } else {
          // 纯夜空云地主闪：完整贯穿整个屏幕上下视野
          startX = (0.5 + rnd(-0.18, 0.18)) * aspect;
          startY = -0.03;
          endX = (0.5 + rnd(-0.15, 0.15)) * aspect;
          endY = 1.06;
          cloudEntryPt = [startX, 0.09];
          targetPt = [(startX + endX) * 0.5, 0.52];
        }

        const mainPts = subdividePhysical([startX, startY], [endX, endY], 0.155, 0.020);
        let totalLen = 0;
        const cumLen = [0];
        for (let i = 1; i < mainPts.length; i++) {
          totalLen += Math.hypot(mainPts[i][0] - mainPts[i - 1][0], mainPts[i][1] - mainPts[i - 1][1]);
          cumLen.push(totalLen);
        }

        function pushSeg(x1, y1, x2, y2, wStart, wEnd, arrival, isMain, intensity, uStart, uEnd, uMid) {
          if (segCount >= MAX_SEGS) return;
          const idx = segCount * 4;
          segDataA[idx] = x1;
          segDataA[idx + 1] = y1;
          segDataA[idx + 2] = x2;
          segDataA[idx + 3] = y2;

          segDataB[idx] = wStart;
          segDataB[idx + 1] = wEnd;
          segDataB[idx + 2] = arrival;
          segDataB[idx + 3] = isMain ? 1.0 : 0.0;

          segDataC[idx] = intensity;
          segDataC[idx + 1] = uStart;
          segDataC[idx + 2] = uEnd;
          segDataC[idx + 3] = uMid;
          segCount++;
        }

        for (let i = 1; i < mainPts.length; i++) {
          const u0 = cumLen[i - 1] / Math.max(totalLen, 1e-4);
          const u1 = cumLen[i] / Math.max(totalLen, 1e-4);
          const uMid = (u0 + u1) * 0.5;
          const w0 = evalMainRadius(u0);
          const w1 = evalMainRadius(u1);
          const arrival = LEAD + u1 * RUN;
          pushSeg(mainPts[i - 1][0], mainPts[i - 1][1], mainPts[i][0], mainPts[i][1], w0, w1, arrival, true, 1.0, u0, u1, uMid);
        }

        TS = LEAD + RUN;

        const branchCount = 5;
        for (let b = 0; b < branchCount; b++) {
          const frac = Math.pow(Math.random(), 1.15) * 0.74 + 0.08;
          const nodeIdx = Math.min(mainPts.length - 3, Math.max(2, Math.floor(frac * mainPts.length)));
          const origin = mainPts[nodeIdx];
          const prev = mainPts[Math.max(0, nodeIdx - 2)];
          const next = mainPts[Math.min(mainPts.length - 1, nodeIdx + 2)];
          const baseAng = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
          const side = (b % 2 === 0 ? 1 : -1) * (Math.random() < 0.75 ? 1 : -1);
          let ang = baseAng + side * rnd(0.32, 0.78);
          if (Math.sin(ang) < 0.25) ang = Math.PI * 0.5 + side * rnd(0.2, 0.55);

          const reach = rnd(0.055, 0.12) * (1.0 - frac * 0.35);
          const bx = origin[0] + Math.cos(ang) * reach;
          const by = origin[1] + Math.sin(ang) * reach;
          const bPts = subdividePhysical(origin, [bx, by], 0.20, 0.025);
          const parentU = cumLen[nodeIdx] / Math.max(totalLen, 1e-4);
          const bStartT = LEAD + parentU * RUN;
          const branchBaseW = evalMainRadius(parentU) * 0.58;

          let bCum = 0;
          const bLens = [0];
          for (let j = 1; j < bPts.length; j++) {
            bCum += Math.hypot(bPts[j][0] - bPts[j - 1][0], bPts[j][1] - bPts[j - 1][1]);
            bLens.push(bCum);
          }

          for (let j = 1; j < bPts.length; j++) {
            const bu0 = bLens[j - 1] / Math.max(bCum, 1e-4);
            const bu1 = bLens[j] / Math.max(bCum, 1e-4);
            const buMid = (bu0 + bu1) * 0.5;
            const bw0 = Math.max(0.00018, branchBaseW * Math.pow(1.0 - bu0 * 0.82, 1.15));
            const bw1 = Math.max(0.00016, branchBaseW * Math.pow(1.0 - bu1 * 0.82, 1.15));
            const bInt = 0.72 * (1.0 - bu1 * 0.65);
            pushSeg(bPts[j - 1][0], bPts[j - 1][1], bPts[j][0], bPts[j][1], bw0, bw1, bStartT + bu1 * 48.0, false, bInt, bu0, bu1, buMid);
          }
        }
      }

      // 物理回击能量时间包络：接闪主回击峰值 + 两次自然高速复燃（Restrike）
      function energyEnvelope(r) {
        if (r < 0) return 0.0;
        const primary = Math.exp(-r / 58.0);
        const restrike1 = r >= 95.0 ? 0.62 * Math.exp(-(r - 95.0) / 46.0) : 0.0;
        const restrike2 = r >= 185.0 ? 0.32 * Math.exp(-(r - 185.0) / 42.0) : 0.0;
        const afterglow = 0.05 * Math.exp(-r / 210.0);
        return Math.min(1.52, (primary + restrike1 + restrike2 + afterglow) * 1.15);
      }

      // 最后 ~500ms（0.5s）物理渐灭包络：采用平滑余弦/五次缓出衰减，避免突然切断
      function computeExitFade(at) {
        const fadeStart = GO_MS - EXIT_FADE_MS;
        if (at <= fadeStart) return 1.0;
        const rawT = Math.max(0.0, Math.min(1.0, (at - fadeStart) / EXIT_FADE_MS));
        const smoothT = rawT * rawT * rawT * (rawT * (rawT * 6.0 - 15.0) + 10.0);
        return Math.max(0.0, 1.0 - smoothT);
      }

      function renderFrame() {
        const r0 = AT - TS;
        const energy = energyEnvelope(r0);
        const exitFade = computeExitFade(AT);

        // Pass 1: 渲染 HDR 物理电场与体积云到 16-bit 浮点 FBO
        gl.bindFramebuffer(gl.FRAMEBUFFER, hdrFBO);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(mainProg);
        bindQuad(mainProg);

        gl.uniform2f(uMain.uRes, canvas.width, canvas.height);
        gl.uniform1f(uMain.uDpr, dpr);
        gl.uniform1f(uMain.uTime, AT * 0.001);
        gl.uniform1f(uMain.uAT, AT);
        gl.uniform1f(uMain.uTS, TS);
        gl.uniform1f(uMain.uEnergy, energy);
        gl.uniform1f(uMain.uExitFade, exitFade);
        gl.uniform2f(uMain.uCloudEntry, cloudEntryPt[0], cloudEntryPt[1]);
        gl.uniform2f(uMain.uTarget, targetPt[0], targetPt[1]);
        gl.uniform1i(uMain.uMode, MODE === 'strike' ? 1 : 0);
        gl.uniform1i(uMain.uSegCount, segCount);
        gl.uniform4fv(uMain.uSegA, segDataA);
        gl.uniform4fv(uMain.uSegB, segDataB);
        gl.uniform4fv(uMain.uSegC, segDataC);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // Pass 2: 4 级 HDR 金字塔降采样光晕提取 (Pyramid Bloom)
        gl.useProgram(blurProg);
        bindQuad(blurProg);
        let srcTex = hdrTex;
        let srcW = canvas.width, srcH = canvas.height;

        for (let i = 0; i < 4; i++) {
          const [bw, bh] = bloomSizes[i];
          gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFBOs[i]);
          gl.viewport(0, 0, bw, bh);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, srcTex);
          gl.uniform1i(uBlur.uTex, 0);
          gl.uniform2f(uBlur.uTexelSize, 1.0 / srcW, 1.0 / srcH);
          gl.uniform1f(uBlur.uRadius, i === 0 ? 1.2 : 1.85);
          gl.uniform1f(uBlur.uThreshold, i === 0 ? 0.85 : 0.0);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

          srcTex = bloomTexs[i];
          srcW = bw;
          srcH = bh;
        }

        // Pass 3: 最终合成、满血 HDR 色调映射、峰值强化与胶片颗粒输出到屏幕
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(compProg);
        bindQuad(compProg);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, hdrTex);
        gl.uniform1i(uComp.uScene, 0);

        for (let i = 0; i < 4; i++) {
          gl.activeTexture(gl.TEXTURE1 + i);
          gl.bindTexture(gl.TEXTURE_2D, bloomTexs[i]);
          gl.uniform1i(uComp.uBloom[i], 1 + i);
        }

        gl.uniform1f(uComp.uDpr, dpr);
        gl.uniform1f(uComp.uTime, AT * 0.001);
        gl.uniform1f(uComp.uEnergy, energy);
        gl.uniform1f(uComp.uExitFade, exitFade);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // 劈中模式：文字实体受光反射耦合
        if (MODE === 'strike' && txEl) {
          const ft = Math.min(1.0, energy * 1.55 * exitFade);
          const cool = r0 >= 0 ? Math.max(0.0, Math.min(1.0, r0 / 360.0)) : 0.0;
          const mix = (a, b, t) => a + (b - a) * t;
          const cr = mix(mix(72, 236, cool), 255, ft);
          const cg = mix(mix(74, 232, cool), 255, ft);
          const cb = mix(mix(80, 224, cool), 255, ft);

          txEl.style.color = `rgb(${Math.round(cr)},${Math.round(cg)},${Math.round(cb)})`;
          txEl.style.textShadow = ft > 0.015
            ? `0 0 10px rgba(6,8,16,${0.9 * ft}), 0 0 ${3 + ft * 10}px rgba(255,255,255,${0.96 * ft}), 0 0 ${22 + ft * 44}px rgba(155,188,248,${0.82 * ft})`
            : 'none';
          if (txSubEl) {
            txSubEl.style.color = `rgba(${Math.round(mix(125, 220, ft))},${Math.round(mix(128, 226, ft))},${Math.round(mix(136, 238, ft))},${(0.28 + 0.58 * ft).toFixed(2)})`;
          }
        }
      }

      function tick(now) {
        if (!T0) T0 = now;
        AT = now - T0;
        while (EV.length && EV[0][0] <= AT) EV.shift()[1]();
        renderFrame();
        // 揭幕时刻由真实渲染时间驱动：必须先完成闪电首轮放电与回击，再启动双幕。
        if (!over && AT >= GO_MS) reveal();
        if (over) { raf = 0; VisualRuntime.stop('opening-lightning'); }
      }

      function finishOpening() {
        if (over) return;
        over = true;
        if (raf) VisualRuntime.stop('opening-lightning');
        raf = 0;
        clearTimeout(hideTimer);
        hideTimer = null;
        curtainAnimations = [];
        document.documentElement.classList.remove('opening');
      }

      function reveal() {
        if (openEl.classList.contains('go')) return;
        // 先让两块幕布在同一帧进入可见状态，再由同一组时间参数驱动反向开启。
        const upper = openEl.querySelector('.h.a');
        const lower = openEl.querySelector('.h.b');
        if (!upper || !lower || typeof upper.animate !== 'function') {
          finishOpening();
          return;
        }
        openEl.classList.add('go');
        upper.style.transform = 'translate3d(0,0,0)';
        lower.style.transform = 'translate3d(0,0,0)';
        // 同步读取布局，确保两块幕布的起始位置均已提交，再同时启动动画。
        upper.getBoundingClientRect();
        lower.getBoundingClientRect();
        const timing = {
          duration: 1020,
          easing: 'cubic-bezier(.76,0,.24,1)',
          fill: 'forwards'
        };
        curtainAnimations = [
          upper.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(0,-102%,0)' }],
            timing
          ),
          lower.animate(
            [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(0,102%,0)' }],
            timing
          )
        ];
        clearTimeout(hideTimer);
        // 正常情况下必须等两块幕布都完成；兜底只处理浏览器中断动画的极端情况。
        hideTimer = setTimeout(finishOpening, 1600);
        Promise.all(curtainAnimations.map(animation => animation.finished))
          .then(() => finishOpening())
          .catch(() => finishOpening());
      }

      function play() {
        if (raf) VisualRuntime.stop('opening-lightning');
        clearTimeout(hideTimer);
        hideTimer = null;
        over = false;
        T0 = 0;
        AT = 0;
        curtainAnimations.forEach(animation => {
          try { animation.cancel(); } catch (_) {}
        });
        curtainAnimations = [];
        openEl.querySelectorAll('.h').forEach(panel => {
          panel.style.transform = 'translate3d(0,0,0)';
        });
        openEl.classList.remove('go');
        openEl.classList.remove('show');
        if (txEl) {
          txEl.style.color = 'rgb(72,74,80)';
          txEl.style.textShadow = 'none';
        }
        resizeBuffers();
        buildPhysicalLightning();
        EV = [
          [60, () => openEl.classList.add('show')]
        ];
        // 每次开场均从纯闪电阶段开始；幕布保持隐藏，待真实渲染时钟抵达 GO_MS 才揭幕。
        openEl.classList.remove('go');
        raf = 1;
        VisualRuntime.start('opening-lightning', tick);
      }

      replayBtn.addEventListener('click', play);
      window.addEventListener('resize', resizeBuffers);
      play();
    })();
