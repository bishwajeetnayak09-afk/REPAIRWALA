import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildHeroMesh,
  HERO_CATEGORIES,
  type HeroCategoryId,
  type HeroMeshBounds,
  type HeroMeshData,
} from '../lib/heroModels';

interface Hero3DShowcaseProps {
  heroTilt: { x: number; y: number };
  fallbackImg: string;
}

const AUTO_ROTATE_MS = 3000;
const MANUAL_PAUSE_MS = 8000;
const FADE_OUT_MS = 140;
const MAX_PIXEL_RATIO = 1.5;
const FOV_DEG = 36;
const FOV_RAD = (FOV_DEG * Math.PI) / 180;

const VERTEX_SHADER_SRC = `
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute vec3 aMaterial;

uniform mat4 uMVP;
uniform mat4 uModel;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
varying vec3 vMaterial;

void main() {
  vec4 worldPos = uModel * vec4(aPosition, 1.0);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vMaterial = aMaterial;
  gl_Position = uMVP * vec4(aPosition, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
varying vec3 vMaterial;

uniform vec3 uCamPos;

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) {
    N = -N;
  }
  vec3 V = normalize(uCamPos - vWorldPos);

  float metallic = vMaterial.x;
  float roughness = clamp(vMaterial.y, 0.12, 1.0);
  float emissive = vMaterial.z;

  // Clean three-point studio rig: neutral key + soft fill + restrained brand rim
  vec3 LKey = normalize(vec3(-0.55, 0.72, 0.85));
  vec3 keyCol = vec3(0.95, 0.94, 0.98) * 1.15;

  vec3 LFill = normalize(vec3(0.68, -0.25, 0.72));
  vec3 fillCol = vec3(0.42, 0.46, 0.62) * 0.68;

  vec3 LRimL = normalize(vec3(-0.92, 0.25, -0.45));
  vec3 rimLCol = vec3(0.56, 0.30, 0.95) * 0.95;

  vec3 LRimR = normalize(vec3(0.95, 0.18, -0.35));
  vec3 rimRCol = vec3(0.24, 0.56, 0.98) * 0.95;

  float ndlKey = max(dot(N, LKey), 0.0);
  float ndlFill = max(dot(N, LFill), 0.0);
  float ndlRimL = max(dot(N, LRimL), 0.0);
  float ndlRimR = max(dot(N, LRimR), 0.0);

  vec3 HKey = normalize(LKey + V);
  vec3 HFill = normalize(LFill + V);

  float specPow = mix(96.0, 14.0, roughness);
  float specScale = mix(0.18, 0.85, metallic);

  float sKey = pow(max(dot(N, HKey), 0.0), specPow) * specScale * ndlKey;
  float sFill = pow(max(dot(N, HFill), 0.0), specPow * 0.6) * (specScale * 0.45) * ndlFill;

  vec3 ambient = vColor * vec3(0.26, 0.27, 0.32);
  vec3 diffuse = vColor * (1.0 - metallic * 0.38) * (
    ndlKey * keyCol * 0.82 +
    ndlFill * fillCol * 0.58 +
    ndlRimL * rimLCol * 0.28 +
    ndlRimR * rimRCol * 0.28
  );

  vec3 specTint = mix(vec3(1.0), vColor * 1.15 + vec3(0.25), metallic * 0.72);
  vec3 specular = specTint * (sKey * keyCol + sFill * fillCol);

  // Subtle silhouette rim light (kept restrained so no thick neon glow dominates)
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
  vec3 rimTint = mix(vec3(0.54, 0.30, 0.96), vec3(0.22, 0.58, 0.98), smoothstep(-0.65, 0.65, N.x));
  vec3 rim = rimTint * fresnel * mix(0.22, 0.62, metallic);

  vec3 glow = vColor * emissive * 0.85;

  vec3 color = ambient + diffuse + specular + rim + glow;
  color = color / (color + vec3(0.82)) * 1.46;
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

const MODEL_POSE: Record<
  HeroCategoryId,
  { rx: number; ry: number; sway: number; speed: number; floatAmp: number; fillFactor: number }
> = {
  // Classic three-quarter view revealing barrel length, cooling fins, end bells, shaft, top box, base feet
  motor: { rx: 0.26, ry: -0.92, sway: 0.22, speed: 0.52, floatAmp: 0.032, fillFactor: 0.84 },
  mobile: { rx: 0.08, ry: -0.34, sway: 0.36, speed: 0.56, floatAmp: 0.035, fillFactor: 0.84 },
  fridge: { rx: 0.10, ry: -0.46, sway: 0.28, speed: 0.48, floatAmp: 0.03, fillFactor: 0.84 },
  // Side profile keeping both wheels, engine block, tank, seat, handlebar large and legible
  bike: { rx: 0.07, ry: 0.16, sway: 0.18, speed: 0.52, floatAmp: 0.03, fillFactor: 0.84 },
  tv: { rx: 0.07, ry: -0.22, sway: 0.26, speed: 0.5, floatAmp: 0.03, fillFactor: 0.84 },
};

interface UploadedMesh {
  posBuffer: WebGLBuffer;
  normBuffer: WebGLBuffer;
  colBuffer: WebGLBuffer;
  matBuffer: WebGLBuffer;
  idxBuffer: WebGLBuffer;
  indexCount: number;
  bounds: HeroMeshBounds;
}

interface AttribLocations {
  position: number;
  normal: number;
  color: number;
  material: number;
}

interface UniformLocations {
  mvp: WebGLUniformLocation | null;
  model: WebGLUniformLocation | null;
  camPos: WebGLUniformLocation | null;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function uploadMesh(gl: WebGLRenderingContext, mesh: HeroMeshData): UploadedMesh | null {
  const posBuffer = gl.createBuffer();
  const normBuffer = gl.createBuffer();
  const colBuffer = gl.createBuffer();
  const matBuffer = gl.createBuffer();
  const idxBuffer = gl.createBuffer();
  if (!posBuffer || !normBuffer || !colBuffer || !matBuffer || !idxBuffer) {
    if (posBuffer) gl.deleteBuffer(posBuffer);
    if (normBuffer) gl.deleteBuffer(normBuffer);
    if (colBuffer) gl.deleteBuffer(colBuffer);
    if (matBuffer) gl.deleteBuffer(matBuffer);
    if (idxBuffer) gl.deleteBuffer(idxBuffer);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);

  gl.bindBuffer(gl.ARRAY_BUFFER, normBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);

  gl.bindBuffer(gl.ARRAY_BUFFER, colBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.colors, gl.STATIC_DRAW);

  gl.bindBuffer(gl.ARRAY_BUFFER, matBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.materials, gl.STATIC_DRAW);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

  return {
    posBuffer,
    normBuffer,
    colBuffer,
    matBuffer,
    idxBuffer,
    indexCount: mesh.indexCount,
    bounds: mesh.bounds,
  };
}

function disposeUploadedMesh(gl: WebGLRenderingContext, mesh: UploadedMesh | null): void {
  if (!mesh) return;
  gl.deleteBuffer(mesh.posBuffer);
  gl.deleteBuffer(mesh.normBuffer);
  gl.deleteBuffer(mesh.colBuffer);
  gl.deleteBuffer(mesh.matBuffer);
  gl.deleteBuffer(mesh.idxBuffer);
}

function perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function multiplyMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function makeModelMatrix(rx: number, ry: number, ty: number): Float32Array {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  return new Float32Array([
    cy, sx * sy, -cx * sy, 0,
    0, cx, sx, 0,
    sy, -sx * cy, cx * cy, 0,
    0, ty, 0, 1,
  ]);
}

function makeViewMatrix(camY: number, camZ: number): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, -camY, -camZ, 1,
  ]);
}

/**
 * Compute camera distance so the rotated model bounding box fills ~fillFactor (75-85%)
 * of the canvas without clipping on either mobile or desktop aspect ratios.
 */
function computeFittedCamZ(
  bounds: HeroMeshBounds,
  rx: number,
  ry: number,
  aspect: number,
  fillFactor: number,
): number {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);

  const projHalfX =
    Math.abs(cy) * bounds.halfX + Math.abs(sy) * bounds.halfZ;
  const projHalfY =
    Math.abs(sx * sy) * bounds.halfX +
    Math.abs(cx) * bounds.halfY +
    Math.abs(sx * cy) * bounds.halfZ;
  const projHalfZ =
    Math.abs(-cx * sy) * bounds.halfX +
    Math.abs(sx) * bounds.halfY +
    Math.abs(cx * cy) * bounds.halfZ;

  const tanHalfV = Math.tan(FOV_RAD / 2);
  const tanHalfH = tanHalfV * Math.max(aspect, 0.5);

  const distV = projHalfY / (fillFactor * tanHalfV) + projHalfZ * 0.42;
  const distH = projHalfX / (fillFactor * tanHalfH) + projHalfZ * 0.42;
  return Math.max(distV, distH, 1.9);
}

export const Hero3DShowcase: React.FC<Hero3DShowcaseProps> = ({ heroTilt, fallbackImg }) => {
  const [activeCategory, setActiveCategory] = useState<HeroCategoryId>('motor');
  const [displayedCategory, setDisplayedCategory] = useState<HeroCategoryId>('motor');
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const glRef = useRef<WebGLRenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const attribsRef = useRef<AttribLocations | null>(null);
  const uniformsRef = useRef<UniformLocations | null>(null);
  const meshRef = useRef<UploadedMesh | null>(null);
  const categoryRef = useRef<HeroCategoryId>('motor');
  const tiltRef = useRef({ x: 0, y: 0 });
  const targetTiltRef = useRef({ x: 0, y: 0 });
  const elapsedRef = useRef(0);
  const reducedMotionRef = useRef(prefersReducedMotion);
  const pauseUntilRef = useRef(0);
  const isVisibleRef = useRef(true);
  const isTabVisibleRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const swapTimerRef = useRef<number | null>(null);
  const drawSingleFrameRef = useRef<(() => void) | null>(null);
  const startLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    targetTiltRef.current = heroTilt;
    if (reducedMotionRef.current && drawSingleFrameRef.current) {
      drawSingleFrameRef.current();
    }
  }, [heroTilt]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
      reducedMotionRef.current = e.matches;
    };
    setPrefersReducedMotion(mq.matches);
    reducedMotionRef.current = mq.matches;
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Auto-rotate every 3 seconds (paused under reduced-motion or for 8s after manual chip click)
  useEffect(() => {
    if (prefersReducedMotion || webglFailed) return;
    const timer = window.setInterval(() => {
      if (!isVisibleRef.current || !isTabVisibleRef.current) return;
      if (Date.now() < pauseUntilRef.current) return;
      setActiveCategory((prev) => {
        const idx = HERO_CATEGORIES.findIndex((c) => c.id === prev);
        return HERO_CATEGORIES[(idx + 1) % HERO_CATEGORIES.length].id;
      });
    }, AUTO_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, webglFailed]);

  // Quick fade + slight scale swap (no morphing)
  useEffect(() => {
    if (activeCategory === displayedCategory) return;
    if (swapTimerRef.current !== null) {
      window.clearTimeout(swapTimerRef.current);
      swapTimerRef.current = null;
    }

    if (prefersReducedMotion || webglFailed) {
      setDisplayedCategory(activeCategory);
      setIsFadingOut(false);
      return;
    }

    setIsFadingOut(true);
    swapTimerRef.current = window.setTimeout(() => {
      setDisplayedCategory(activeCategory);
      setIsFadingOut(false);
      swapTimerRef.current = null;
    }, FADE_OUT_MS);

    return () => {
      if (swapTimerRef.current !== null) {
        window.clearTimeout(swapTimerRef.current);
        swapTimerRef.current = null;
      }
    };
  }, [activeCategory, displayedCategory, prefersReducedMotion, webglFailed]);

  const showStaticFallback = webglFailed || prefersReducedMotion;

  // WebGL init, resize/visibility observers, pixel ratio cap 1.5, cleanup
  useEffect(() => {
    if (showStaticFallback) return;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: 'default',
      });
    } catch {
      setWebglFailed(true);
      return;
    }
    if (!gl) {
      setWebglFailed(true);
      return;
    }

    const program = createProgram(gl);
    if (!program) {
      setWebglFailed(true);
      return;
    }

    glRef.current = gl;
    programRef.current = program;
    attribsRef.current = {
      position: gl.getAttribLocation(program, 'aPosition'),
      normal: gl.getAttribLocation(program, 'aNormal'),
      color: gl.getAttribLocation(program, 'aColor'),
      material: gl.getAttribLocation(program, 'aMaterial'),
    };
    uniformsRef.current = {
      mvp: gl.getUniformLocation(program, 'uMVP'),
      model: gl.getUniformLocation(program, 'uModel'),
      camPos: gl.getUniformLocation(program, 'uCamPos'),
    };

    let currentAspect = 1.6;
    let projMat = perspective(FOV_RAD, currentAspect, 0.1, 30);

    const resize = () => {
      if (!gl || !canvas || !stage) return;
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      currentAspect = w / h;
      gl.viewport(0, 0, w, h);
      projMat = perspective(FOV_RAD, currentAspect, 0.1, 30);
    };

    const drawFrame = () => {
      if (!gl || !programRef.current || !meshRef.current || !attribsRef.current || !uniformsRef.current) {
        return;
      }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);

      const m = meshRef.current;
      const pose = MODEL_POSE[categoryRef.current];
      const t = elapsedRef.current;

      const swayY = reducedMotionRef.current ? 0 : Math.sin(t * pose.speed) * pose.sway;
      const floatY = reducedMotionRef.current ? 0 : Math.sin(t * 1.05) * pose.floatAmp;

      const tiltX = reducedMotionRef.current ? 0 : tiltRef.current.x;
      const tiltY = reducedMotionRef.current ? 0 : tiltRef.current.y;

      const rx = pose.rx - tiltY * 0.008;
      const ry = pose.ry + swayY + tiltX * 0.012;

      const camZ = computeFittedCamZ(m.bounds, pose.rx, pose.ry, currentAspect, pose.fillFactor);
      const camY = 0.05;
      const viewMat = makeViewMatrix(camY, camZ);
      const modelMat = makeModelMatrix(rx, ry, floatY);
      const mvp = multiplyMat4(multiplyMat4(projMat, viewMat), modelMat);

      gl.useProgram(programRef.current);
      if (uniformsRef.current.mvp) gl.uniformMatrix4fv(uniformsRef.current.mvp, false, mvp);
      if (uniformsRef.current.model) gl.uniformMatrix4fv(uniformsRef.current.model, false, modelMat);
      if (uniformsRef.current.camPos) gl.uniform3f(uniformsRef.current.camPos, 0, camY, camZ);

      const a = attribsRef.current;
      if (a.position >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.posBuffer);
        gl.enableVertexAttribArray(a.position);
        gl.vertexAttribPointer(a.position, 3, gl.FLOAT, false, 0, 0);
      }
      if (a.normal >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.normBuffer);
        gl.enableVertexAttribArray(a.normal);
        gl.vertexAttribPointer(a.normal, 3, gl.FLOAT, false, 0, 0);
      }
      if (a.color >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.colBuffer);
        gl.enableVertexAttribArray(a.color);
        gl.vertexAttribPointer(a.color, 3, gl.FLOAT, false, 0, 0);
      }
      if (a.material >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.matBuffer);
        gl.enableVertexAttribArray(a.material);
        gl.vertexAttribPointer(a.material, 3, gl.FLOAT, false, 0, 0);
      }

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idxBuffer);
      gl.drawElements(gl.TRIANGLES, m.indexCount, gl.UNSIGNED_SHORT, 0);
    };

    drawSingleFrameRef.current = () => {
      resize();
      drawFrame();
    };

    const stopLoop = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = (now: number) => {
      rafRef.current = null;
      if (!isVisibleRef.current || !isTabVisibleRef.current || reducedMotionRef.current) {
        return;
      }
      const dt = lastTimeRef.current ? Math.min((now - lastTimeRef.current) / 1000, 0.05) : 0;
      lastTimeRef.current = now;
      elapsedRef.current += dt;

      tiltRef.current.x += (targetTiltRef.current.x - tiltRef.current.x) * 0.1;
      tiltRef.current.y += (targetTiltRef.current.y - tiltRef.current.y) * 0.1;

      drawFrame();
      rafRef.current = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (reducedMotionRef.current) {
        drawFrame();
        return;
      }
      if (rafRef.current !== null || !isVisibleRef.current || !isTabVisibleRef.current) return;
      lastTimeRef.current = performance.now();
      rafRef.current = window.requestAnimationFrame(tick);
    };
    startLoopRef.current = startLoop;

    try {
      resize();
      const initialMesh = uploadMesh(gl, buildHeroMesh(categoryRef.current));
      if (!initialMesh) {
        setWebglFailed(true);
        gl.deleteProgram(program);
        return;
      }
      meshRef.current = initialMesh;
      drawFrame();
      startLoop();
    } catch {
      setWebglFailed(true);
      disposeUploadedMesh(gl, meshRef.current);
      meshRef.current = null;
      gl.deleteProgram(program);
      return;
    }

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      stopLoop();
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    const handleVisibility = () => {
      isTabVisibleRef.current = document.visibilityState === 'visible';
      if (isTabVisibleRef.current) {
        startLoop();
      } else {
        stopLoop();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        resize();
        drawFrame();
      });
      resizeObserver.observe(stage);
    } else {
      window.addEventListener('resize', resize);
    }

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isVisibleRef.current = entry ? entry.isIntersecting : true;
          if (isVisibleRef.current) {
            startLoop();
          } else {
            stopLoop();
          }
        },
        { threshold: 0.05 },
      );
      intersectionObserver.observe(stage);
    }

    return () => {
      stopLoop();
      drawSingleFrameRef.current = null;
      startLoopRef.current = null;
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener('resize', resize);
      if (intersectionObserver) intersectionObserver.disconnect();

      if (gl) {
        disposeUploadedMesh(gl, meshRef.current);
        meshRef.current = null;
        if (programRef.current) {
          gl.deleteProgram(programRef.current);
          programRef.current = null;
        }
      }
      glRef.current = null;
      attribsRef.current = null;
      uniformsRef.current = null;
    };
  }, [showStaticFallback]);

  // Swap model geometry cleanly and dispose previous GPU buffers immediately
  useEffect(() => {
    categoryRef.current = displayedCategory;
    if (showStaticFallback) return;
    const gl = glRef.current;
    if (!gl) return;

    try {
      const nextUploaded = uploadMesh(gl, buildHeroMesh(displayedCategory));
      if (!nextUploaded) {
        setWebglFailed(true);
        return;
      }
      const prevUploaded = meshRef.current;
      meshRef.current = nextUploaded;
      disposeUploadedMesh(gl, prevUploaded);
      elapsedRef.current = 0;
      if (drawSingleFrameRef.current) {
        drawSingleFrameRef.current();
      }
    } catch {
      setWebglFailed(true);
    }
  }, [displayedCategory, showStaticFallback]);

  useEffect(() => {
    if (showStaticFallback || !drawSingleFrameRef.current) return;
    if (prefersReducedMotion) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      drawSingleFrameRef.current();
    } else if (startLoopRef.current) {
      startLoopRef.current();
    }
  }, [prefersReducedMotion, showStaticFallback]);

  const handleChipClick = useCallback((id: HeroCategoryId) => {
    pauseUntilRef.current = Date.now() + MANUAL_PAUSE_MS;
    setActiveCategory(id);
  }, []);

  const transitionClass = prefersReducedMotion
    ? 'opacity-100 scale-100'
    : isFadingOut
      ? 'opacity-0 scale-[0.94] transition-all duration-150 ease-in'
      : 'opacity-100 scale-100 transition-all duration-200 ease-out';

  const activeLabel =
    HERO_CATEGORIES.find((c) => c.id === activeCategory)?.label ?? 'Motor Binding';

  return (
    <div className="flex flex-col items-center w-full">
      {/* Fixed-height wide visual stage so every model fills 75-85% with zero layout shift */}
      <div
        ref={stageRef}
        className="pointer-events-none -mt-3 sm:-mt-6 lg:-mt-8 relative w-full max-w-[22rem] sm:max-w-[32rem] lg:max-w-[40rem] h-[14.5rem] sm:h-[17.5rem] lg:h-[19.5rem] shrink-0"
      >
        {/* Subtle soft shadow directly under the floating model (no glowing platform) */}
        <div
          aria-hidden="true"
          className="absolute bottom-2 left-1/2 -translate-x-1/2 h-7 w-[58%] rounded-full bg-black/70 blur-xl"
        />
        {showStaticFallback ? (
          <div className={`${prefersReducedMotion ? '' : 'rw-float '}h-full w-full relative`}>
            <img
              src={fallbackImg}
              alt="3D cutaway industrial electric motor with copper windings and purple-blue studio rim light"
              decoding="async"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain mix-blend-lighten rw-motor-mask"
            />
          </div>
        ) : (
          <div className={`relative z-10 h-full w-full will-change-transform ${transitionClass}`}>
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`3D rotating model for ${activeLabel}`}
              className="block h-full w-full"
            />
          </div>
        )}
      </div>

      {/* Category chips row — unchanged design, balanced spacing, horizontal scroll on mobile */}
      <div
        role="group"
        aria-label="Repair shop categories"
        className="relative z-20 mt-1 sm:mt-2 w-full max-w-full flex items-center justify-start sm:justify-center gap-2 overflow-x-auto no-scrollbar px-1 py-1.5 flex-nowrap"
      >
        {HERO_CATEGORIES.map((category) => {
          const isActive = activeCategory === category.id;
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => handleChipClick(category.id)}
              className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
                isActive
                  ? 'border-violet-400/80 bg-gradient-to-r from-violet-600/35 to-blue-600/35 text-white shadow-[0_0_20px_-4px_rgba(124,58,237,0.65)]'
                  : 'border-white/12 bg-white/[0.04] text-[#b4b4c4] hover:text-white hover:border-white/25 hover:bg-white/[0.08]'
              }`}
            >
              {category.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
