// The velvet curtain of the intro, drawn by one fragment shader on its own canvas
// (PLAN.md: "Curtain ripple is a shader, not a cloth simulation"). Two halves with soft folds
// slide apart; while they move, the hem trails behind and a silky ripple runs down the cloth.
// It draws only when told to (on scroll), never in a loop. Colors come from tokens.css.
const MAX_PIXEL_RATIO = 1.5; // soft cloth needs no more; keeps phones light
const FOLD_WIDTH_PX = 60;
const FOLDS = [5, 11];
const COLOR_KEYS = { velvet: "--curtain-velvet", shadow: "--curtain-shadow", sheen: "--curtain-sheen", trim: "--curtain-trim" };

const VERTEX = `
attribute vec2 a_corner;
void main() { gl_Position = vec4(a_corner, 0.0, 1.0); }
`;

const FRAGMENT = `
precision mediump float;
uniform vec2 u_size;
uniform float u_open;
uniform float u_folds;
uniform vec3 u_velvet;
uniform vec3 u_shadow;
uniform vec3 u_sheen;
uniform vec3 u_trim;
const float PI = 3.14159265;

// One half of the curtain. x runs from its outer side (0) to the middle of the screen (0.5),
// y from the floor (0) to the top (1). Returns a premultiplied color.
vec4 drape(float x, float y) {
  float moving = sin(PI * u_open);
  float ripple = 0.012 * moving * sin(y * 9.0 - u_open * 14.0);
  float trail = 0.08 * moving * (1.0 - y);
  float edge = clamp(0.5 * (1.0 - u_open) + trail + ripple, 0.0, 0.5);
  if (edge <= 0.0) return vec4(0.0);
  float pixel = 1.5 / u_size.x;
  float cover = 1.0 - smoothstep(edge, edge + pixel, x); // closed halves overlap: no seam in the middle
  if (cover <= 0.0) return vec4(0.0);

  float cloth = x / max(edge, 0.0001);
  float wave = sin(cloth * u_folds * 2.0 * PI + 0.9 * sin(y * 5.0 + cloth * 4.0) + ripple * 120.0);
  float light = 0.5 + 0.5 * wave;
  vec3 color = mix(u_shadow, u_velvet, smoothstep(0.0, 0.9, light));
  color += u_sheen * pow(light, 10.0) * 0.35;
  color *= mix(0.55, 1.0, smoothstep(0.0, 0.25, y)) * mix(0.7, 1.0, smoothstep(1.0, 0.8, y));
  color *= mix(1.0, 0.6, smoothstep(0.85, 1.0, cloth));
  float hem = smoothstep(0.034, 0.026, y);
  color = mix(color, u_trim * (0.75 + 0.25 * wave), hem * 0.8);
  return vec4(color * cover, cover);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  gl_FragColor = drape(uv.x < 0.5 ? uv.x : 1.0 - uv.x, uv.y);
}
`;

// "#5c1420" or "#abc" → [r, g, b] from 0 to 1, or null.
export function parseHexColor(value) {
  const hex = String(value).trim().replace(/^#/, "");
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return null;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16) / 255);
}

export function readCurtainColors(element = document.documentElement) {
  const style = getComputedStyle(element);
  return Object.fromEntries(Object.entries(COLOR_KEYS).map(([name, token]) => [name, parseHexColor(style.getPropertyValue(token))]));
}

// How many folds each half has: fewer on a narrow phone, so they stay soft.
export function foldsFor(halfWidthPx) {
  return Math.min(FOLDS[1], Math.max(FOLDS[0], Math.round(halfWidthPx / FOLD_WIDTH_PX)));
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

export class Curtain {
  // A curtain on this canvas, or null when WebGL or a color token is missing (the page then
  // shows a plain velvet layer that fades instead).
  static create(canvas, colors = readCurtainColors()) {
    if (Object.values(colors).some((color) => !color)) return null;
    try {
      const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
      return gl ? new Curtain(canvas, gl, colors) : null;
    } catch (error) {
      console.warn("Curtain shader unavailable, using the plain curtain.", error);
      return null;
    }
  }

  constructor(canvas, gl, colors) {
    this.canvas = canvas;
    this.gl = gl;
    this.shaders = [compile(gl, gl.VERTEX_SHADER, VERTEX), compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)];
    this.program = gl.createProgram();
    this.shaders.forEach((shader) => gl.attachShader(this.program, shader));
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.program));
    gl.useProgram(this.program);

    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(this.program, "a_corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    this.uniforms = Object.fromEntries(["size", "open", "folds", "velvet", "shadow", "sheen", "trim"]
      .map((name) => [name, gl.getUniformLocation(this.program, `u_${name}`)]));
    Object.keys(COLOR_KEYS).forEach((name) => gl.uniform3fv(this.uniforms[name], colors[name]));
    gl.clearColor(0, 0, 0, 0);
    this.resize();
  }

  resize() {
    const ratio = Math.min(globalThis.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    if (width === this.canvas.width && height === this.canvas.height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.gl.viewport(0, 0, width, height);
  }

  // open: 0 closed, 1 fully open (nothing left on screen).
  draw(open) {
    const { gl, uniforms } = this;
    gl.uniform2f(uniforms.size, this.canvas.width, this.canvas.height);
    gl.uniform1f(uniforms.open, open);
    gl.uniform1f(uniforms.folds, foldsFor(this.canvas.clientWidth / 2));
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const { gl } = this;
    gl.deleteBuffer(this.buffer);
    this.shaders.forEach((shader) => gl.deleteShader(shader));
    gl.deleteProgram(this.program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
