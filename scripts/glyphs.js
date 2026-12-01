/* ─────────────────────────────────────────────────────────────
   SONARIS — glyph field
   The comparison section's backdrop: a grid of monospace glyphs whose
   ink drifts as a slow cloud, with expanding rings thrown by a click.
   A WebGL port of the GlyphBackground component to plain DOM — same
   shader and same numbers, no React, no motion library, no build.

   The field is decorative. It never takes the pointer itself; the
   section above it forwards moves and clicks.
   ───────────────────────────────────────────────────────────── */

(() => {
  const section = document.querySelector('[data-glyph-field]');
  if (!section) return;
  const canvas = section.querySelector('.cmp-sec__field');
  if (!canvas) return;

  const CHARACTERS =
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const MAX_WAVES = 12;
  const TRAIL = 12;
  const TRAIL_LIFE = 700;
  const WAVE_LIFE = 4;
  const WAVE_GAP = 0.3;
  const WAVE_SPEED = 560;
  const WAVE_SLOWDOWN = 0.66;
  const WAVE_EDGE = 10;
  const WAVE_TAIL = 30;
  const DRIFT = [-30, 12];
  const ACTIVITY_DECAY = 900;

  const REST = 0.12;
  const HAZE = 0.46;
  const HOVER_INK = 0.55;
  const FONT_SIZE = 11;
  const FRAME_MS = 1000 / 30;

  const VERTEX = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  const FRAGMENT = `
precision highp float;
uniform sampler2D atlas;
uniform vec2 size;
uniform vec2 cell;
uniform float dpr;
uniform float count;
uniform float time;
uniform float rest;
uniform float haze;
uniform float hoverInk;
uniform float activity;
uniform vec2 drift;
uniform vec3 color;
uniform vec3 accent;
uniform vec4 waves[${MAX_WAVES * 2}];
uniform vec4 trail[${TRAIL}];

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float outline(float kind, float angle, float phase) {
  if (kind < 0.5) return 1.0;
  if (kind < 1.5) {
    float s = sin(angle);
    float c = cos(angle);
    return (2.0 - 2.0 * s + s * sqrt(abs(c)) / (s + 1.4)) * 0.42;
  }
  return 1.0 + 0.14 * sin(3.0 * angle + phase) + 0.08 * sin(5.0 * angle - phase * 1.3);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 index = floor(pixel / cell);
  vec2 point = (index + 0.5) * cell / dpr;

  float ring = 0.0;
  for (int i = 0; i < ${MAX_WAVES}; i++) {
    vec4 a = waves[i * 2];
    vec4 b = waves[i * 2 + 1];
    if (a.w <= 0.0) continue;
    vec2 v = point - a.xy;
    float angle = atan(-v.y, v.x);
    float shape = mix(1.0, outline(b.x, angle, b.z), b.y);
    shape *= 1.0 + 0.07 * sin(3.0 * angle + b.z + b.w) + 0.05 * sin(5.0 * angle - b.z * 1.7 - b.w * 1.3) + 0.03 * sin(9.0 * angle + b.w * 2.1);
    float d = length(v) - a.z * shape;
    float k = d > 0.0 ? d / ${WAVE_EDGE.toFixed(1)} : d / ${WAVE_TAIL.toFixed(1)};
    ring = max(ring, exp(-k * k) * a.w);
  }

  float hover = 0.0;
  for (int i = 0; i < ${TRAIL}; i++) {
    vec4 t = trail[i];
    if (t.w <= 0.0) continue;
    vec2 v = point - t.xy;
    hover += t.w * exp(-dot(v, v) / (2.0 * t.z * t.z));
  }
  hover = min(hover, 1.0);

  mat2 turn = mat2(0.82, 0.57, -0.57, 0.82);
  vec2 q = turn * (point - drift);
  float blob = smoothNoise(vec2(q.x / 140.0, q.y / 80.0) + vec2(time * 0.04, 0.0)) * 0.62
    + smoothNoise(vec2(q.x / 62.0, q.y / 36.0) + vec2(3.7, time * 0.06)) * 0.38;
  float grain = smoothNoise(vec2(q.x / 30.0, q.y / 14.0) + vec2(time * 0.2, 7.3));
  float cloud = blob * (0.82 + 0.24 * grain);
  float mask = pow(smoothstep(0.47 - 0.2 * activity, 0.84, cloud), 2.6);

  float seed = hash(index);
  float epoch = floor(time * 0.08 * (0.4 + seed) + seed * 97.0);
  float character = floor(hash(index + epoch * 0.137) * count);
  vec2 local = fract(pixel / cell);
  float ink = pow(texture2D(atlas, vec2((character + local.x) / count, local.y)).a, 1.7);

  float grey = ink * clamp(rest + haze * mask * (1.0 + 0.3 * activity) + hoverInk * hover * (0.6 + 0.4 * mask), 0.0, 1.0);
  float blue = ink * ring * 0.72;
  float alpha = grey + blue - grey * blue;
  vec3 tint = color * grey * (1.0 - blue) + accent * blue;
  gl_FragColor = vec4(tint, alpha);
}
`;

  const compile = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  };

  const toRgb = (color) => {
    const probe = document.createElement('canvas').getContext('2d');
    if (!probe) return [0.55, 0.55, 0.52];
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    const data = probe.getImageData(0, 0, 1, 1).data;
    return [data[0] / 255, data[1] / 255, data[2] / 255];
  };

  const drawAtlas = (cellWidth, cellHeight, font) => {
    const atlas = document.createElement('canvas');
    atlas.width = Math.ceil(cellWidth * CHARACTERS.length);
    atlas.height = Math.ceil(cellHeight);
    const context = atlas.getContext('2d');
    if (!context) return atlas;
    context.font = font;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#fff';
    for (let i = 0; i < CHARACTERS.length; i++)
      context.fillText(CHARACTERS[i], (i + 0.5) * cellWidth, cellHeight / 2);
    return atlas;
  };

  const createRenderer = (gl) => {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const at = (name) => gl.getUniformLocation(program, name);
    const uniforms = {
      atlas: at('atlas'),
      size: at('size'),
      cell: at('cell'),
      dpr: at('dpr'),
      count: at('count'),
      time: at('time'),
      rest: at('rest'),
      haze: at('haze'),
      hoverInk: at('hoverInk'),
      activity: at('activity'),
      drift: at('drift'),
      color: at('color'),
      accent: at('accent'),
      waves: at('waves'),
      trail: at('trail'),
    };
    gl.uniform1i(uniforms.atlas, 0);
    gl.uniform1f(uniforms.count, CHARACTERS.length);
    gl.uniform1f(uniforms.rest, REST);
    gl.uniform1f(uniforms.haze, HAZE);
    gl.uniform1f(uniforms.hoverInk, HOVER_INK);

    return {
      atlas(image) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          image
        );
      },
      draw(frame) {
        gl.viewport(0, 0, frame.width, frame.height);
        gl.uniform2f(uniforms.size, frame.width, frame.height);
        gl.uniform2f(uniforms.cell, frame.cell[0], frame.cell[1]);
        gl.uniform1f(uniforms.dpr, frame.dpr);
        gl.uniform1f(uniforms.time, frame.time);
        gl.uniform1f(uniforms.activity, frame.activity);
        gl.uniform2f(uniforms.drift, frame.drift[0], frame.drift[1]);
        gl.uniform3f(
          uniforms.color,
          frame.color[0],
          frame.color[1],
          frame.color[2]
        );
        gl.uniform3f(
          uniforms.accent,
          frame.accent[0],
          frame.accent[1],
          frame.accent[2]
        );
        gl.uniform4fv(uniforms.waves, frame.waves);
        gl.uniform4fv(uniforms.trail, frame.trail);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  };

  const gl = canvas.getContext('webgl', {
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    antialias: false,
  });
  const renderer = gl ? createRenderer(gl) : null;
  /* no WebGL: the section simply has a flat surface behind it */
  if (!renderer) {
    canvas.remove();
    return;
  }

  const reduced = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';

  let width = 0;
  let height = 0;
  let dpr = 1;
  let cell = [7, 13];
  let color = toRgb('#8c8c84');
  let accent = toRgb('#6d9f80');
  const waves = [];
  const trail = [];
  const waveBuffer = new Float32Array(MAX_WAVES * 8);
  const trailBuffer = new Float32Array(TRAIL * 4);
  const activity = { value: 0, at: 0 };
  let time = 0;
  let inView = false;
  let pageVisible = !document.hidden;

  const readColor = () => {
    const style = getComputedStyle(canvas);
    color = toRgb(style.color || '#8c8c84');
    const tint = style.getPropertyValue('--glyph-accent').trim();
    accent = toRgb(tint || '#6d9f80');
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    const family = getComputedStyle(canvas).fontFamily;
    const font = `${FONT_SIZE * dpr}px ${family}`;
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) return;
    measure.font = font;
    cell = [
      Math.max(2, Math.round(measure.measureText('0').width)),
      Math.round(FONT_SIZE * 1.25 * dpr),
    ];
    renderer.atlas(drawAtlas(cell[0], cell[1], font));
  };

  const fade = (age) =>
    Math.min(1, age / 0.05) *
    Math.exp(-Math.max(0, age - 0.4) / 1.3) *
    Math.min(1, (WAVE_LIFE - age) / 0.5);

  const activityNow = () =>
    activity.value * Math.exp(-Math.max(0, time - activity.at) / ACTIVITY_DECAY);

  const draw = () => {
    if (width === 0 || height === 0) return;
    const now = performance.now();

    waveBuffer.fill(0);
    let slot = 0;
    for (let i = waves.length - 1; i >= 0 && slot < MAX_WAVES; i--) {
      const wave = waves[i];
      const age = (now - wave.start) / 1000;
      if (age < 0 || age >= WAVE_LIFE) continue;
      const radius = (WAVE_SPEED * age) / (1 + WAVE_SLOWDOWN * age);
      waveBuffer[slot * 8] = wave.x;
      waveBuffer[slot * 8 + 1] = wave.y;
      waveBuffer[slot * 8 + 2] = radius;
      waveBuffer[slot * 8 + 3] = fade(age) * wave.strength;
      waveBuffer[slot * 8 + 4] = wave.kind;
      waveBuffer[slot * 8 + 5] = 0.12 + 0.5 * Math.min(1, age / 2.2);
      waveBuffer[slot * 8 + 6] = wave.phase;
      waveBuffer[slot * 8 + 7] = age * 3;
      slot++;
    }

    trailBuffer.fill(0);
    for (let i = trail.length - 1, j = 0; i >= 0 && j < TRAIL; i--, j++) {
      const point = trail[i];
      const age = (time - point.t) / TRAIL_LIFE;
      if (age < 0 || age >= 1) continue;
      trailBuffer[j * 4] = point.x;
      trailBuffer[j * 4 + 1] = point.y;
      trailBuffer[j * 4 + 2] = 40 + 25 * age;
      trailBuffer[j * 4 + 3] = 0.3 * (1 - age) * (1 - age);
    }

    const seconds = time / 1000;
    renderer.draw({
      width: canvas.width,
      height: canvas.height,
      dpr,
      cell,
      time: seconds,
      activity: activityNow(),
      drift: [DRIFT[0] * seconds, DRIFT[1] * seconds],
      color,
      accent,
      waves: waveBuffer,
      trail: trailBuffer,
    });
  };

  let raf = 0;
  let last = 0;
  let lastDraw = 0;
  const tick = (stamp) => {
    const delta = last ? stamp - last : 16;
    last = stamp;
    time += Math.min(Math.max(0, delta), 64);
    if (stamp - lastDraw >= FRAME_MS) {
      draw();
      lastDraw = stamp;
    }
    raf = requestAnimationFrame(tick);
  };
  const play = () => {
    if (raf || !inView || !pageVisible || reduced()) return;
    last = 0;
    lastDraw = 0;
    raf = requestAnimationFrame(tick);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const spawn = (x, y) => {
    const kind = 1 + Math.floor(Math.random() * 2);
    const phase = Math.random() * Math.PI * 2;
    const now = performance.now();
    for (const [delay, strength] of [
      [0, 1],
      [WAVE_GAP, 0.55],
    ]) {
      waves.push({
        x,
        y,
        kind,
        phase,
        strength,
        start: now + delay * 1000,
      });
    }
    while (waves.length > MAX_WAVES) waves.shift();
  };

  const local = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  /* the canvas never takes the pointer, so the section forwards it */
  section.addEventListener('pointermove', (event) => {
    if (reduced()) return;
    const { x, y } = local(event);
    const lastPoint = trail[trail.length - 1];
    const step = lastPoint ? Math.hypot(x - lastPoint.x, y - lastPoint.y) : 0;
    activity.value = Math.min(1, activityNow() + step / 600);
    activity.at = time;
    if (lastPoint && step < 18) return;
    trail.push({ x, y, t: time });
    while (trail.length > TRAIL) trail.shift();
  });

  section.addEventListener('pointerdown', (event) => {
    if (reduced()) return;
    const { x, y } = local(event);
    spawn(x, y);
  });

  /* the field only needs to run while the section is on screen */
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      if (inView) play();
      else pause();
    }).observe(section);
  } else {
    inView = true;
  }

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      draw();
    }, 120);
  });

  document.addEventListener('visibilitychange', () => {
    pageVisible = !document.hidden;
    if (pageVisible) play();
    else pause();
  });

  document.addEventListener('motionchange', () => {
    if (reduced()) {
      pause();
      draw();
    } else play();
  });

  /* the field takes its colour from the section, so a theme flip is a
     repaint in the new ink — same rule as the nodal hero field */
  document.addEventListener('themechange', () => {
    readColor();
    draw();
  });

  document.fonts.ready.then(() => {
    readColor();
    resize();
    draw();
    if (reduced()) return;
    play();
  });
})();
