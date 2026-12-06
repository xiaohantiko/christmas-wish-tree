const cameraDistance = 8;
const ground = -1.48;
const crown = 1.57;
const tau = Math.PI * 2;

const vertexShader = `
attribute vec3 aTree;
attribute vec3 aGalaxy;
attribute vec3 aColor;
attribute vec3 aDetail;
uniform vec2 uViewport;
uniform vec2 uCenter;
uniform vec2 uSpin;
uniform vec2 uTilt;
uniform float uScale;
uniform float uPixelRatio;
uniform float uTime;
uniform float uSpread;
uniform float uFlash;
varying vec3 vColor;
varying float vLight;
varying float vSpark;

void main() {
  float seed = aDetail.z;
  float spread = uSpread;
  vec3 origin = aTree;
  origin.x += sin(uTime * 0.9 + seed * 28.0) * 0.016;
  origin.y += cos(uTime * 1.1 + seed * 41.0) * 0.016;

  vec3 destination = aGalaxy;
  float curl = uTime * 0.028 + length(destination.xy) * 0.07;
  float c = cos(curl);
  float s = sin(curl);
  destination.xy = mat2(c, s, -s, c) * destination.xy;
  destination.x += sin(uTime * 0.62 + seed * 45.0) * 0.11;
  destination.y += cos(uTime * 0.81 + seed * 31.0) * 0.11;
  destination.z += cos(uTime * 0.46 + seed * 38.0) * 0.12;

  vec3 position = mix(origin, destination, spread);
  float pulse = sin(spread * 3.141593);
  position.x += sin(seed * 61.0) * pulse * 0.31;
  position.y += cos(seed * 58.0) * pulse * 0.31;
  position.z += sin(seed * 17.0) * pulse * 0.39;
  vec3 turned = vec3(
    position.x * uSpin.x + position.z * uSpin.y,
    position.y,
    position.z * uSpin.x - position.x * uSpin.y
  );
  vec3 view = vec3(
    turned.x,
    turned.y * uTilt.x - turned.z * uTilt.y,
    turned.y * uTilt.y + turned.z * uTilt.x
  );
  float perspective = 8.0 / (8.0 - view.z);
  vec2 screen = uCenter + vec2(view.x, -view.y) * uScale * perspective;
  gl_Position = vec4(screen.x * 2.0 / uViewport.x - 1.0, 1.0 - screen.y * 2.0 / uViewport.y, 0.0, 1.0);

  float twinkle = pow(0.5 + 0.5 * sin(uTime * (1.3 + seed * 3.6) + seed * 100.0), 9.0);
  float cluster = exp(-dot(destination.xy, destination.xy) * 2.8) * spread;
  float size = aDetail.x * mix(1.29, 1.59, twinkle);
  float distantEmber = step(0.94, seed) * spread;
  size *= (1.0 + cluster * 0.69 + uFlash * 0.35 + distantEmber * 0.48) *
    clamp(uScale / 194.0, 0.88, 1.34);
  gl_PointSize = clamp(size * perspective * uPixelRatio, 1.0, 23.0);
  vLight = min(1.0, aDetail.y * (0.68 + twinkle * 1.09 + cluster * 0.75 + uFlash * 0.34));
  vColor = mix(aColor, vec3(0.86, 0.76, 1.0), cluster * 0.36);
  vSpark = step(5.7, aDetail.x);
}
`;

const fragmentShader = `
precision mediump float;
varying vec3 vColor;
varying float vLight;
varying float vSpark;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float dist = length(p);
  if (dist > 1.0) discard;
  float halo = exp(-dist * dist * 3.9) * (1.0 - smoothstep(0.64, 1.0, dist));
  float core = 1.0 - smoothstep(0.10, 0.57, dist);
  float spike = (exp(-abs(p.x) * 23.0) + exp(-abs(p.y) * 23.0)) *
    pow(1.0 - dist, 1.5) * vSpark * 0.31;
  float opacity = (halo * 0.42 + core * 0.62 + spike) * vLight;
  gl_FragColor = vec4(vColor * opacity, opacity);
}
`;

function createRandom() {
  let seed = 487233;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function createPointData() {
  const random = createRandom();
  const gaussian = () => (random() + random() + random() + random() - 2) * 1.72;
  const ellipse = (u) => 1.075 * Math.pow(1 - u, 0.91);
  const whites = [
    [1, 0.97, 0.89], [1, 0.92, 0.82], [0.92, 0.89, 1],
    [0.79, 0.72, 1], [0.97, 0.77, 0.94], [0.67, 0.77, 1],
  ];
  const ornaments = [
    [1, 0.64, 0.8], [1, 0.79, 0.5], [0.7, 0.72, 1],
    [0.66, 0.84, 1], [1, 0.85, 0.88], [1, 0.93, 0.78],
  ];
  const points = [];

  function galaxy() {
    const group = random();
    if (group < 0.23) {
      const radius = Math.pow(random(), 1.7) * 1.56;
      const angle = random() * tau;
      return [
        Math.cos(angle) * radius + gaussian() * 0.13,
        Math.sin(angle) * radius * 0.83 + gaussian() * 0.13,
        gaussian() * (0.24 + radius * 0.37),
      ];
    }
    if (group < 0.89) {
      const arm = Math.floor(random() * 7);
      const armStarts = [0.08, 0.99, 1.77, 2.84, 3.69, 4.61, 5.61];
      const radius = 0.17 + Math.pow(random(), 1.33) * (3.32 + arm % 3 * 0.26);
      const angle = armStarts[arm] + radius * (0.20 + arm % 3 * 0.095) + gaussian() * (0.074 + radius * 0.063);
      return [
        Math.cos(angle) * radius * 1.22 + gaussian() * 0.15,
        Math.sin(angle) * radius * 0.85 + gaussian() * 0.15,
        Math.sin(angle * 1.15 + arm) * radius * 0.45 + gaussian() * 0.49,
      ];
    }
    const angle = random() * tau;
    const radius = 1.15 + Math.pow(random(), 0.66) * 3.55;
    return [
      Math.cos(angle) * radius * 1.29,
      Math.sin(angle) * radius * 0.83,
      gaussian() * 1.55,
    ];
  }

  function add(x, y, z, size, light, color, destination = galaxy()) {
    points.push(x, y, z, ...destination, ...color, size, light, random());
  }

  for (let index = 0; index < 23500; index++) {
    const height = Math.pow(random(), 1.34);
    const angle = random() * tau;
    const tier = (height * 13.5 + Math.sin(angle * 4 + height * 16) * 0.16) % 1;
    const branchTip = 1 - 0.235 * tier;
    const branchFan = 0.92 + 0.095 * Math.cos(angle * (7 + Math.floor(height * 12)) + height * 29);
    const radius = ellipse(height) * branchTip * branchFan * (0.26 + 0.74 * Math.pow(random(), 0.27));
    const y = ground + height * 3.015 + gaussian() * (0.024 + radius * 0.023);
    const size = 1.22 + 2.1 * Math.pow(random(), 2.3);
    const paletteIndex = random() < 0.72 ? Math.floor(random() * 3) : 3 + Math.floor(random() * 3);
    add(Math.cos(angle) * radius, y, Math.sin(angle) * radius, size, 0.21 + random() * 0.32, whites[paletteIndex]);
  }

  for (let index = 0; index < 3800; index++) {
    const height = (index / 3800) * 0.89 + 0.032;
    const angle = height * tau * 8.0 + gaussian() * 0.045;
    const radius = ellipse(height) * (1.04 + gaussian() * 0.055);
    const y = ground + height * 3.015 + gaussian() * 0.016;
    const paletteIndex = Math.floor(random() * 3);
    add(Math.cos(angle) * radius, y, Math.sin(angle) * radius, 1.92 + Math.pow(random(), 2) * 2.25, 0.47 + random() * 0.30, whites[paletteIndex]);
  }

  for (let index = 0; index < 5500; index++) {
    const height = Math.pow(random(), 1.25);
    const angle = random() * tau;
    const radius = ellipse(height) + Math.pow(random(), 1.8) * (0.28 + (1 - height) * 0.22);
    const y = ground + height * 3.17 + gaussian() * 0.093;
    const color = whites[Math.floor(random() * whites.length)];
    add(Math.cos(angle) * radius, y, Math.sin(angle) * radius, 0.95 + Math.pow(random(), 2.7) * 2.95, 0.12 + random() * 0.32, color);
  }

  for (let index = 0; index < 220; index++) {
    const height = Math.pow(random(), 1.44);
    const angle = random() * tau;
    const radius = ellipse(height) * (0.83 + random() * 0.27);
    const color = ornaments[Math.floor(random() * ornaments.length)];
    add(Math.cos(angle) * radius, ground + height * 3.015, Math.sin(angle) * radius, 3.7 + random() * 5.1, 0.60 + random() * 0.35, color);
  }

  for (let index = 0; index < 270; index++) {
    const angle = random() * tau;
    const radius = Math.pow(random(), 2) * 0.117;
    const y = crown + gaussian() * 0.107;
    add(Math.cos(angle) * radius, y, Math.sin(angle) * radius, 1.45 + random() * 2.9, 0.32 + random() * 0.40, whites[Math.floor(random() * 3)]);
  }

  const filaments = [0.13, 1.56, 2.86, 4.32, 5.66];
  for (let index = 0; index < 4650; index++) {
    const height = Math.pow(random(), 1.28);
    const angle = random() * tau;
    const radius = ellipse(height) * (0.48 + random() * 0.56);
    const arm = index % filaments.length;
    const length = 0.16 + Math.pow(random(), 1.48) * (2.71 - (arm % 3) * 0.45);
    const curve = filaments[arm] + length * (0.14 - 0.022 * arm) +
      gaussian() * (0.045 + length * 0.081);
    const destination = [
      Math.cos(curve) * length * 1.23 + gaussian() * 0.086,
      Math.sin(curve) * length * 0.94 + gaussian() * 0.09,
      Math.sin(curve + arm) * length * 0.48 + gaussian() * 0.20,
    ];
    const paletteIndex = arm % 3 ? Math.floor(random() * 3) : 3 + Math.floor(random() * 3);
    add(
      Math.cos(angle) * radius, ground + height * 3.015, Math.sin(angle) * radius,
      1.24 + Math.pow(random(), 2.15) * 2.4, 0.30 + random() * 0.47,
      whites[paletteIndex], destination,
    );
  }
  return new Float32Array(points);
}

function createParticleLayer(canvas, data) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
  });
  if (!gl) return null;

  function compile(kind, source) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  const program = gl.createProgram();
  try {
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexShader));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentShader));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
  } catch (error) {
    console.warn("Particle renderer switched to Canvas.", error);
    return null;
  }

  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const attributes = ["aTree", "aGalaxy", "aColor", "aDetail"];
  attributes.forEach((attribute, index) => {
    const location = gl.getAttribLocation(program, attribute);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 48, index * 12);
  });

  const uniforms = Object.fromEntries(
    ["Viewport", "Center", "Spin", "Tilt", "Scale", "PixelRatio", "Time", "Spread", "Flash"].map(
      (name) => [name, gl.getUniformLocation(program, "u" + name)],
    ),
  );
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);

  return (state) => {
    if (gl.isContextLost()) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uniforms.Viewport, state.width, state.height);
    gl.uniform2f(uniforms.Center, state.centerX, state.centerY);
    gl.uniform2f(uniforms.Spin, state.spinCos, state.spinSin);
    gl.uniform2f(uniforms.Tilt, state.tiltCos, state.tiltSin);
    gl.uniform1f(uniforms.Scale, state.scale);
    gl.uniform1f(uniforms.PixelRatio, canvas.width / state.width);
    gl.uniform1f(uniforms.Time, state.time);
    gl.uniform1f(uniforms.Spread, state.spread);
    gl.uniform1f(uniforms.Flash, state.flash);
    gl.drawArrays(gl.POINTS, 0, data.length / 12);
    return true;
  };
}

const starColors = ["178, 167, 226", "235, 223, 251", "233, 214, 222", "137, 168, 238"];
const giftColors = [
  ["#db9fbb", "#9b668f", "#f2c6dd", "#ffe1ed"],
  ["#d7b488", "#87634e", "#f2d6b0", "#fff4d5"],
  ["#b5a3ca", "#74638e", "#d9c9e8", "#faf0ff"],
  ["#ddd1bd", "#92817d", "#f5e9d6", "#fff7e5"],
];
const giftLayout = [
  [0.85, 0.38, 0.18], [0.67, 0.95, 0.23], [0.76, 1.53, 0.20],
  [0.82, 2.11, 0.16], [0.96, 2.55, 0.20], [0.93, 3.03, 0.15],
  [0.68, 3.70, 0.18], [0.83, 4.27, 0.22], [0.87, 4.79, 0.15],
  [0.79, 5.42, 0.23], [0.93, 5.78, 0.17], [1.02, 1.38, 0.12],
];

const mix = (start, end, amount) => start + (end - start) * amount;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function projectPhoto(card, index, count, scene, { width, height, time, spin, spread, still = false }) {
  const compact = width < 650 && height > width;
  const radius = compact ? 0.83 : 1;
  const easedSpread = spread * spread * (3 - 2 * spread);
  const mobileGalaxy = compact ? 0.81 : 1;
  const [tx, ty, tz] = card.tree;
  const [gx, gy, gz] = card.galaxy;
  const drift = still ? 0 : Math.sin(time * 1.35 + index * 1.17);
  const x = mix(tx, gx * mobileGalaxy, easedSpread) * radius;
  const y = mix(ty, gy * mobileGalaxy, easedSpread) + drift * (0.018 + spread * 0.035);
  const z = mix(tz, gz, easedSpread);
  const p = scene.project(x, y, z);
  const size = clamp(p.scale * mix(count > 12 ? 0.24 : 0.3, 0.37, easedSpread), 28, 112);
  const behind = clamp((p.depth + 0.64) / 0.7, 0.32, 1);
  const opacity = mix(behind, Math.max(0.48, behind), easedSpread);
  const angle = Math.sin(index * 9 + spin * 0.75) * 15 + drift * 1.9;
  const horizontal = 0.59 + Math.abs(Math.cos(spin + index * 0.65)) * 0.41;
  return {
    x: p.x, y: p.y, size, angle, horizontal, opacity,
    depth: Math.round(clamp(40 + p.depth * 10, 1, 88)),
    visible: p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height && opacity > 0.25,
  };
}

export function createScene(canvas, effectsCanvas) {
  const ctx = effectsCanvas.getContext("2d");
  const data = createPointData();
  let drawParticles;
  try {
    drawParticles = createParticleLayer(canvas, data);
  } catch (error) {
    console.warn("Particle renderer switched to Canvas.", error);
  }
  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => {
    drawParticles = createParticleLayer(canvas, data);
  });

  const stars = [];
  const random = createRandom();
  for (let index = 0; index < 248; index++) {
    stars.push([random(), random(), random(), random(), starColors[index % starColors.length]]);
  }

  const state = {
    width: 1, height: 1, centerX: 0.5, centerY: 0.5,
    scale: 1, spinCos: 1, spinSin: 0, tiltCos: 1, tiltSin: 0,
    time: 0, spread: 0, flash: 0, pixelRatio: 1,
  };

  function resize(width, height, centerX = width * 0.52, centerY = height * 0.47, pixelRatio = Math.min(window.devicePixelRatio || 1, width < 640 ? 1.75 : 2)) {
    state.width = Math.max(1, width);
    state.height = Math.max(1, height);
    state.centerX = centerX;
    state.centerY = centerY;
    state.scale = Math.min(height * 0.237, width * 0.447);
    state.pixelRatio = pixelRatio;
    for (const surface of [canvas, effectsCanvas]) {
      surface.width = Math.max(1, Math.round(width * state.pixelRatio));
      surface.height = Math.max(1, Math.round(height * state.pixelRatio));
    }
  }

  function project(x, y, z) {
    const turnedX = x * state.spinCos + z * state.spinSin;
    const turnedZ = z * state.spinCos - x * state.spinSin;
    const viewY = y * state.tiltCos - turnedZ * state.tiltSin;
    const depth = y * state.tiltSin + turnedZ * state.tiltCos;
    const scale = state.scale * cameraDistance / (cameraDistance - depth);
    return { x: state.centerX + turnedX * scale, y: state.centerY - viewY * scale, depth, scale };
  }

  function glow(x, y, width, height, color, opacity) {
    if (opacity < 0.007 || width < 0.5 || height < 0.5) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width, height);
    const radial = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    radial.addColorStop(0, `rgba(${color}, ${opacity})`);
    radial.addColorStop(0.28, `rgba(${color}, ${opacity * 0.42})`);
    radial.addColorStop(0.67, `rgba(${color}, ${opacity * 0.13})`);
    radial.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = radial;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function ray(x, y, length, angle, alpha, thickness = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const gradient = ctx.createLinearGradient(-length, 0, length, 0);
    gradient.addColorStop(0, "rgba(220,210,255,0)");
    gradient.addColorStop(0.34, `rgba(210,196,255,${alpha * 0.22})`);
    gradient.addColorStop(0.5, `rgba(255,247,244,${alpha})`);
    gradient.addColorStop(0.66, `rgba(210,196,255,${alpha * 0.22})`);
    gradient.addColorStop(1, "rgba(220,210,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(-length, -thickness / 2, length * 2, thickness);
    ctx.restore();
  }

  function drawSky() {
    const { width, height, time, spread } = state;
    for (const [u, v, seed, drift, color] of stars) {
      const jitter = Math.sin(time * (0.8 + seed) + seed * 64);
      const x = u * width + Math.sin(time * 0.21 + v * 30) * 6;
      const y = (v * height + time * (0.9 + drift * 2.2)) % height;
      const radius = 0.39 + seed * seed * 1.37;
      const alpha = (0.12 + seed * 0.49) * (0.72 + jitter * 0.27) * (1 - spread * 0.12);
      ctx.fillStyle = `rgba(${color}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, tau);
      ctx.fill();
      if (seed > 0.96) {
        ray(x, y, radius * 5.5, 0, alpha * 0.42);
        ray(x, y, radius * 3.2, Math.PI / 2, alpha * 0.35);
      }
    }

    const sequence = Math.floor((time + 1.7) / 5.6);
    const age = (time + 1.7) % 5.6;
    if (age > 1.72) return;
    const direction = sequence % 2 === 0 ? 1 : -1;
    const startX = width * (direction === 1 ? 0.12 : 0.85);
    const x = startX + width * age * 0.31 * direction;
    const y = height * (0.12 + sequence % 3 * 0.047 + age * 0.155);
    const tailX = x - width * 0.13 * direction;
    const tailY = y - height * 0.070;
    const opacity = Math.sin(age / 1.72 * Math.PI) * 0.54;
    const trail = ctx.createLinearGradient(tailX, tailY, x, y);
    trail.addColorStop(0, "rgba(182,165,255,0)");
    trail.addColorStop(0.72, `rgba(184,172,231,${opacity * 0.52})`);
    trail.addColorStop(1, `rgba(255,244,249,${opacity})`);
    ctx.strokeStyle = trail;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(x, y);
    ctx.stroke();
    glow(x, y, 7, 7, "215, 199, 255", opacity);
  }

  function drawFloor(opacity) {
    if (opacity < 0.02) return;
    const foot = project(0, ground, 0);
    glow(foot.x, foot.y + 2, foot.scale * 1.68, foot.scale * 0.23, "179, 136, 227", 0.26 * opacity);
    glow(foot.x, foot.y - 6, foot.scale * 0.92, foot.scale * 0.17, "241, 179, 189", 0.21 * opacity);
    for (const [index, radius] of [1.15, 1.46, 1.72].entries()) {
      const count = 150 + index * 50;
      for (let step = 0; step < count; step++) {
        const angle = step / count * tau;
        const waviness = Math.sin(step * 3.578 + index * 2) * 0.012;
        const point = project(Math.sin(angle) * (radius + waviness), ground - index * 0.015, Math.cos(angle) * (radius + waviness));
        const shimmer = 0.48 + 0.48 * Math.sin(step * 5.662 + state.time * 1.8) ** 2;
        const light = opacity * shimmer * (0.30 + (2 - index) * 0.18);
        ctx.fillStyle = `rgba(${index === 0 ? "255, 219, 192" : "205, 182, 241"}, ${light})`;
        const size = (index === 0 ? 1.4 : 1.1) * (0.68 + shimmer * 0.42);
        ctx.beginPath();
        ctx.ellipse(point.x, point.y, size, size * 0.55, 0, 0, tau);
        ctx.fill();
      }
    }
  }

  function polygon(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.fill();
  }

  function drawGifts(opacity) {
    if (opacity < 0.02) return;
    const boxes = giftLayout.map(([radius, angle, width], index) => {
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const front = project(x, ground, z);
      return { x, z, angle, width, index, depth: front.depth };
    });
    boxes.sort((first, second) => first.depth - second.depth);
    ctx.save();
    for (const { x, z, angle, width, index, depth } of boxes) {
      const palette = giftColors[index % giftColors.length];
      const height = width * (0.73 + index % 4 * 0.15);
      const roll = angle * 0.63;
      const gift = (u, v, y) => project(
        x + Math.cos(roll) * u - Math.sin(roll) * v,
        ground + y,
        z + Math.sin(roll) * u + Math.cos(roll) * v,
      );
      const half = width * 0.5;
      const thick = half * 0.83;
      const corners = [[-half, -thick], [half, -thick], [half, thick], [-half, thick]];
      const faces = corners.map(([u, v], corner) => {
        const [nextU, nextV] = corners[(corner + 1) % corners.length];
        return { u, v, nextU, nextV, depth: gift((u + nextU) / 2, (v + nextV) / 2, height / 2).depth, color: palette[corner % 2] };
      });
      faces.sort((first, second) => first.depth - second.depth);
      ctx.globalAlpha = opacity * (depth > 0 ? 0.92 : 0.55);
      for (const face of faces.slice(2)) {
        const { u, v, nextU, nextV, color } = face;
        polygon([gift(u, v, 0), gift(nextU, nextV, 0), gift(nextU, nextV, height), gift(u, v, height)], color);
        const leftU = u + (nextU - u) * 0.44;
        const leftV = v + (nextV - v) * 0.44;
        const rightU = u + (nextU - u) * 0.58;
        const rightV = v + (nextV - v) * 0.58;
        polygon([gift(leftU, leftV, 0), gift(rightU, rightV, 0), gift(rightU, rightV, height), gift(leftU, leftV, height)], palette[3]);
      }
      polygon(corners.map(([u, v]) => gift(u, v, height)), palette[2]);
      polygon([gift(-half, -thick * 0.14, height), gift(half, -thick * 0.14, height), gift(half, thick * 0.14, height), gift(-half, thick * 0.14, height)], palette[3]);
      polygon([gift(-half * 0.14, -thick, height), gift(half * 0.14, -thick, height), gift(half * 0.14, thick, height), gift(-half * 0.14, thick, height)], palette[3]);
      const bow = gift(0, 0, height);
      const size = width * bow.scale * 0.17;
      ctx.strokeStyle = palette[3];
      ctx.lineWidth = Math.max(1, size * 0.23);
      ctx.beginPath();
      ctx.ellipse(bow.x - size * 0.58, bow.y - size * 0.38, size * 0.77, size * 0.32, 0.52, 0, tau);
      ctx.ellipse(bow.x + size * 0.58, bow.y - size * 0.38, size * 0.77, size * 0.32, -0.52, 0, tau);
      ctx.stroke();
      glow(bow.x, bow.y + size, size * 3.3, size * 3.1, index % 3 ? "246, 194, 224" : "255, 215, 168", 0.25);
    }
    ctx.restore();
  }

  function drawFallback() {
    const spread = state.spread;
    const curl = state.time * 0.028;
    ctx.globalCompositeOperation = "lighter";
    for (let index = 0; index < data.length; index += 36) {
      const order = index + 11;
      const seed = data[order];
      const angle = curl + Math.hypot(data[index + 3], data[index + 4]) * 0.07;
      const destX = data[index + 3] * Math.cos(angle) - data[index + 4] * Math.sin(angle);
      const destY = data[index + 3] * Math.sin(angle) + data[index + 4] * Math.cos(angle);
      const x = data[index] * (1 - spread) + destX * spread;
      const y = data[index + 1] * (1 - spread) + destY * spread;
      const z = data[index + 2] * (1 - spread) + data[index + 5] * spread;
      const point = project(x, y, z);
      const pulse = Math.pow(0.5 + Math.sin(state.time * (1.4 + seed * 2.2) + seed * 90) * 0.5, 7);
      const alpha = Math.min(1, data[index + 10] * (0.86 + pulse * 0.79 + state.flash * 0.8 + spread * 0.19));
      const size = Math.max(0.6, data[index + 9] * point.scale / 179 * (0.71 + pulse * 0.45));
      ctx.fillStyle = `rgba(${Math.round(data[index + 6] * 255)}, ${Math.round(data[index + 7] * 255)}, ${Math.round(data[index + 8] * 255)}, ${alpha})`;
      if (size > 2.3) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, size * 0.44, 0, tau);
        ctx.fill();
      } else {
        ctx.fillRect(point.x - size * 0.5, point.y - size * 0.5, size, size);
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  function render({ time = 0, spin = 0, tilt = 0, spread = 0, flash = 0 }) {
    Object.assign(state, {
      time, spread, flash,
      spinCos: Math.cos(spin), spinSin: Math.sin(spin),
      tiltCos: Math.cos(tilt), tiltSin: Math.sin(tilt),
    });
    const renderedParticles = drawParticles?.(state);
    if (!ctx) return;
    ctx.setTransform(state.pixelRatio, 0, 0, state.pixelRatio, 0, 0);
    ctx.clearRect(0, 0, state.width, state.height);
    drawSky();

    const treeOpacity = (1 - spread) ** 1.7;
    const top = project(0, crown, 0);
    const center = project(0, 0.14, 0);
    const foot = project(0, ground, 0);
    glow(center.x, center.y, state.scale * 1.71, state.scale * 1.95, "125, 102, 203", 0.18 * treeOpacity);
    glow(top.x, top.y + state.scale * 0.45, state.scale * 0.93, state.scale * 1.33, "173, 151, 234", 0.17 * treeOpacity);
    glow(foot.x, foot.y - state.scale * 0.22, state.scale * 1.11, state.scale * 0.43, "229, 174, 196", 0.15 * treeOpacity);
    drawFloor(treeOpacity);
    if (!renderedParticles) drawFallback();
    drawGifts(treeOpacity);

    if (treeOpacity > 0.02) {
      const star = (0.90 + Math.sin(time * 3.0) * 0.10) * treeOpacity;
      glow(top.x, top.y, state.scale * 0.49, state.scale * 0.49, "170, 143, 255", 0.68 * star);
      glow(top.x, top.y, state.scale * 0.20, state.scale * 0.234, "228, 205, 255", 0.84 * star);
      glow(top.x, top.y, state.scale * 0.086, state.scale * 0.085, "255, 248, 252", 0.99 * star);
      ray(top.x, top.y, state.scale * 2.08, 0, 0.80 * star, 1.7);
      ray(top.x, top.y, state.scale * 0.55, Math.PI / 2, 0.81 * star, 1.6);
      ray(top.x, top.y, state.scale * 0.18, Math.PI / 4, 0.52 * star);
      ray(top.x, top.y, state.scale * 0.18, -Math.PI / 4, 0.52 * star);
      ctx.fillStyle = `rgba(255, 254, 250, ${star})`;
      ctx.beginPath();
      ctx.arc(top.x, top.y, 2.05, 0, tau);
      ctx.fill();
    }

    if (spread > 0.01 || flash > 0.01) {
      const kernel = 0.43 * spread + 0.36 * flash;
      glow(center.x, center.y, state.scale * 2.22, state.scale * 1.29, "132, 109, 219", 0.25 * spread);
      glow(center.x - state.scale * 0.46, center.y - state.scale * 0.22, state.scale * 1.45, state.scale * 0.78, "220, 145, 221", 0.105 * spread);
      glow(center.x, center.y, state.scale * 0.76, state.scale * 0.62, "210, 195, 255", kernel);
      glow(center.x, center.y, state.scale * 0.34, state.scale * 0.37, "251, 226, 240", kernel * 0.91);
      glow(center.x, center.y, state.scale * 0.15, state.scale * 0.13, "255, 241, 246", kernel * 0.71);
      ray(center.x, center.y, state.scale * (1 + flash * 0.73), 0, kernel * 0.75, 1.2);
    }
  }

  return { resize, render, project };
}
