export type HeroCategoryId = 'motor' | 'mobile' | 'fridge' | 'bike' | 'tv';

export interface HeroCategoryItem {
  id: HeroCategoryId;
  label: string;
}

export const HERO_CATEGORIES: readonly HeroCategoryItem[] = [
  { id: 'motor', label: 'Motor Binding' },
  { id: 'mobile', label: 'Mobile Repair' },
  { id: 'fridge', label: 'Fridge / AC' },
  { id: 'bike', label: 'Bike Repair' },
  { id: 'tv', label: 'TV / Electronics' },
] as const;

export interface HeroMeshBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  halfX: number;
  halfY: number;
  halfZ: number;
  radius: number;
}

export interface HeroMeshData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** (metallic, roughness, emissive) per vertex */
  materials: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  indexCount: number;
  bounds: HeroMeshBounds;
}

type RGB = [number, number, number];
/** (metallic, roughness, emissive) */
type Mat = [number, number, number];

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Mat4 {
  m: Float32Array;
}

interface GeometryTemplate {
  positions: number[];
  normals: number[];
  indices: number[];
}

function identityMat4(): Mat4 {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return { m };
}

function multiplyMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  const am = a.m;
  const bm = b.m;
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        am[0 * 4 + row] * bm[col * 4 + 0] +
        am[1 * 4 + row] * bm[col * 4 + 1] +
        am[2 * 4 + row] * bm[col * 4 + 2] +
        am[3 * 4 + row] * bm[col * 4 + 3];
    }
  }
  return { m: out };
}

function translationMat4(x: number, y: number, z: number): Mat4 {
  const res = identityMat4();
  res.m[12] = x;
  res.m[13] = y;
  res.m[14] = z;
  return res;
}

function scaleMat4(sx: number, sy: number, sz: number): Mat4 {
  const res = identityMat4();
  res.m[0] = sx;
  res.m[5] = sy;
  res.m[10] = sz;
  return res;
}

function rotationXMat4(rad: number): Mat4 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const res = identityMat4();
  res.m[5] = c;
  res.m[6] = s;
  res.m[9] = -s;
  res.m[10] = c;
  return res;
}

function rotationYMat4(rad: number): Mat4 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const res = identityMat4();
  res.m[0] = c;
  res.m[2] = -s;
  res.m[8] = s;
  res.m[10] = c;
  return res;
}

function rotationZMat4(rad: number): Mat4 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const res = identityMat4();
  res.m[0] = c;
  res.m[1] = s;
  res.m[4] = -s;
  res.m[5] = c;
  return res;
}

function transformPoint(mat: Mat4, x: number, y: number, z: number): Vec3 {
  const m = mat.m;
  return {
    x: m[0] * x + m[4] * y + m[8] * z + m[12],
    y: m[1] * x + m[5] * y + m[9] * z + m[13],
    z: m[2] * x + m[6] * y + m[10] * z + m[14],
  };
}

/** Inverse-transpose normal transform for matrices with non-uniform scale */
function transformNormal(mat: Mat4, x: number, y: number, z: number): Vec3 {
  const m = mat.m;
  const c0x = m[0], c0y = m[1], c0z = m[2];
  const c1x = m[4], c1y = m[5], c1z = m[6];
  const c2x = m[8], c2y = m[9], c2z = m[10];

  const invScaleX = 1 / (c0x * c0x + c0y * c0y + c0z * c0z || 1);
  const invScaleY = 1 / (c1x * c1x + c1y * c1y + c1z * c1z || 1);
  const invScaleZ = 1 / (c2x * c2x + c2y * c2y + c2z * c2z || 1);

  const nx = c0x * x * invScaleX + c1x * y * invScaleY + c2x * z * invScaleZ;
  const ny = c0y * x * invScaleX + c1y * y * invScaleY + c2y * z * invScaleZ;
  const nz = c0z * x * invScaleX + c1z * y * invScaleY + c2z * z * invScaleZ;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

function createUnitBoxTemplate(): GeometryTemplate {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const h = 0.5;
  const faces: Array<{ n: [number, number, number]; verts: Array<[number, number, number]> }> = [
    { n: [0, 0, 1], verts: [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]] },
    { n: [0, 0, -1], verts: [[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]] },
    { n: [1, 0, 0], verts: [[h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h]] },
    { n: [-1, 0, 0], verts: [[-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h]] },
    { n: [0, 1, 0], verts: [[-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h]] },
    { n: [0, -1, 0], verts: [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]] },
  ];
  for (const face of faces) {
    const base = positions.length / 3;
    for (const v of face.verts) {
      positions.push(v[0], v[1], v[2]);
      normals.push(face.n[0], face.n[1], face.n[2]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions, normals, indices };
}

function createUnitCylinderTemplate(segments: number): GeometryTemplate {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const hy = 0.5;
  const r = 0.5;

  const sideStart = 0;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    positions.push(r * c, hy, r * s, r * c, -hy, r * s);
    normals.push(c, 0, s, c, 0, s);
  }
  for (let i = 0; i < segments; i++) {
    const a = sideStart + i * 2;
    indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
  }

  const topCenter = positions.length / 3;
  positions.push(0, hy, 0);
  normals.push(0, 1, 0);
  const topStart = positions.length / 3;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    positions.push(r * Math.cos(theta), hy, r * Math.sin(theta));
    normals.push(0, 1, 0);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(topCenter, topStart + i + 1, topStart + i);
  }

  const botCenter = positions.length / 3;
  positions.push(0, -hy, 0);
  normals.push(0, -1, 0);
  const botStart = positions.length / 3;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    positions.push(r * Math.cos(theta), -hy, r * Math.sin(theta));
    normals.push(0, -1, 0);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(botCenter, botStart + i, botStart + i + 1);
  }

  return { positions, normals, indices };
}

// Reusable shared primitive geometry templates (reused across all fins, spokes, bolts, plates)
const SHARED_BOX = createUnitBoxTemplate();
const SHARED_CYL_6 = createUnitCylinderTemplate(6);
const SHARED_CYL_10 = createUnitCylinderTemplate(10);

class MeshBuilder {
  private pos: number[] = [];
  private norm: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private idx: number[] = [];

  private pushVertex(p: Vec3, n: Vec3, color: RGB, material: Mat): number {
    const id = this.pos.length / 3;
    this.pos.push(p.x, p.y, p.z);
    this.norm.push(n.x, n.y, n.z);
    this.col.push(color[0], color[1], color[2]);
    this.mat.push(material[0], material[1], material[2]);
    return id;
  }

  stampTemplate(template: GeometryTemplate, xform: Mat4, color: RGB, material: Mat): void {
    const base = this.pos.length / 3;
    const vCount = template.positions.length / 3;
    for (let i = 0; i < vCount; i++) {
      const k = i * 3;
      const p = transformPoint(
        xform,
        template.positions[k],
        template.positions[k + 1],
        template.positions[k + 2],
      );
      const n = transformNormal(
        xform,
        template.normals[k],
        template.normals[k + 1],
        template.normals[k + 2],
      );
      this.pushVertex(p, n, color, material);
    }
    for (let i = 0; i < template.indices.length; i++) {
      this.idx.push(base + template.indices[i]);
    }
  }

  addBox(
    w: number,
    h: number,
    d: number,
    color: RGB,
    material: Mat,
    xform: Mat4 = identityMat4(),
  ): void {
    this.stampTemplate(SHARED_BOX, multiplyMat4(xform, scaleMat4(w, h, d)), color, material);
  }

  /** Rounded-corner rectangular prism extruded along Z. */
  addRoundedBox(
    w: number,
    h: number,
    d: number,
    radius: number,
    color: RGB,
    material: Mat,
    cornerSegments = 4,
    xform: Mat4 = identityMat4(),
  ): void {
    const r = Math.min(radius, w / 2 - 0.001, h / 2 - 0.001);
    const ix = w / 2 - r;
    const iy = h / 2 - r;
    const hz = d / 2;

    const ring: Array<{ x: number; y: number; nx: number; ny: number }> = [];
    const corners = [
      { cx: ix, cy: iy, start: 0 },
      { cx: -ix, cy: iy, start: Math.PI / 2 },
      { cx: -ix, cy: -iy, start: Math.PI },
      { cx: ix, cy: -iy, start: (3 * Math.PI) / 2 },
    ];
    for (const c of corners) {
      for (let i = 0; i <= cornerSegments; i++) {
        const a = c.start + (i / cornerSegments) * (Math.PI / 2);
        const nx = Math.cos(a);
        const ny = Math.sin(a);
        ring.push({ x: c.cx + nx * r, y: c.cy + ny * r, nx, ny });
      }
    }

    const n = ring.length;
    const fn = transformNormal(xform, 0, 0, 1);
    const frontCenter = this.pushVertex(transformPoint(xform, 0, 0, hz), fn, color, material);
    const frontRingStart = this.pos.length / 3;
    for (const pt of ring) {
      this.pushVertex(transformPoint(xform, pt.x, pt.y, hz), fn, color, material);
    }
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      this.idx.push(frontCenter, frontRingStart + i, frontRingStart + next);
    }

    const bn = transformNormal(xform, 0, 0, -1);
    const backCenter = this.pushVertex(transformPoint(xform, 0, 0, -hz), bn, color, material);
    const backRingStart = this.pos.length / 3;
    for (const pt of ring) {
      this.pushVertex(transformPoint(xform, pt.x, pt.y, -hz), bn, color, material);
    }
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      this.idx.push(backCenter, backRingStart + next, backRingStart + i);
    }

    const sideStart = this.pos.length / 3;
    for (const pt of ring) {
      const wn = transformNormal(xform, pt.nx, pt.ny, 0);
      this.pushVertex(transformPoint(xform, pt.x, pt.y, hz), wn, color, material);
      this.pushVertex(transformPoint(xform, pt.x, pt.y, -hz), wn, color, material);
    }
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const f0 = sideStart + i * 2;
      const b0 = f0 + 1;
      const f1 = sideStart + next * 2;
      const b1 = f1 + 1;
      this.idx.push(f0, b0, b1, f0, b1, f1);
    }
  }

  /** Cylinder aligned along Y axis before transform. */
  addCylinder(
    radiusTop: number,
    radiusBottom: number,
    height: number,
    segments: number,
    color: RGB,
    material: Mat,
    xform: Mat4 = identityMat4(),
    openEnded = false,
  ): void {
    const hy = height / 2;
    const slope = (radiusBottom - radiusTop) / height;

    const sideStart = this.pos.length / 3;
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const nLen = Math.hypot(c, slope, s) || 1;
      const wn = transformNormal(xform, c / nLen, slope / nLen, s / nLen);
      this.pushVertex(transformPoint(xform, radiusTop * c, hy, radiusTop * s), wn, color, material);
      this.pushVertex(
        transformPoint(xform, radiusBottom * c, -hy, radiusBottom * s),
        wn,
        color,
        material,
      );
    }
    for (let i = 0; i < segments; i++) {
      const a = sideStart + i * 2;
      this.idx.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }

    if (!openEnded && radiusTop > 0.0001) {
      const topNormal = transformNormal(xform, 0, 1, 0);
      const topCenter = this.pushVertex(transformPoint(xform, 0, hy, 0), topNormal, color, material);
      const topStart = this.pos.length / 3;
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        this.pushVertex(
          transformPoint(xform, radiusTop * Math.cos(theta), hy, radiusTop * Math.sin(theta)),
          topNormal,
          color,
          material,
        );
      }
      for (let i = 0; i < segments; i++) {
        this.idx.push(topCenter, topStart + i + 1, topStart + i);
      }
    }

    if (!openEnded && radiusBottom > 0.0001) {
      const botNormal = transformNormal(xform, 0, -1, 0);
      const botCenter = this.pushVertex(
        transformPoint(xform, 0, -hy, 0),
        botNormal,
        color,
        material,
      );
      const botStart = this.pos.length / 3;
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        this.pushVertex(
          transformPoint(xform, radiusBottom * Math.cos(theta), -hy, radiusBottom * Math.sin(theta)),
          botNormal,
          color,
          material,
        );
      }
      for (let i = 0; i < segments; i++) {
        this.idx.push(botCenter, botStart + i, botStart + i + 1);
      }
    }
  }

  /** Torus lying in the XY plane before transform. */
  addTorus(
    majorRadius: number,
    minorRadius: number,
    radialSegments: number,
    tubularSegments: number,
    color: RGB,
    material: Mat,
    xform: Mat4 = identityMat4(),
  ): void {
    const start = this.pos.length / 3;
    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      for (let i = 0; i <= tubularSegments; i++) {
        const u = (i / tubularSegments) * Math.PI * 2;
        const cu = Math.cos(u);
        const su = Math.sin(u);
        const x = (majorRadius + minorRadius * cv) * cu;
        const y = (majorRadius + minorRadius * cv) * su;
        const z = minorRadius * sv;
        const nx = cv * cu;
        const ny = cv * su;
        const nz = sv;
        this.pushVertex(
          transformPoint(xform, x, y, z),
          transformNormal(xform, nx, ny, nz),
          color,
          material,
        );
      }
    }
    const stride = tubularSegments + 1;
    for (let j = 0; j < radialSegments; j++) {
      for (let i = 0; i < tubularSegments; i++) {
        const a = start + j * stride + i;
        const b = start + (j + 1) * stride + i;
        const c = start + (j + 1) * stride + (i + 1);
        const d = start + j * stride + (i + 1);
        this.idx.push(a, b, d, b, c, d);
      }
    }
  }

  /** Tube between two 3D points reusing shared cylinder templates. */
  addTubeBetween(
    p1: [number, number, number],
    p2: [number, number, number],
    radius: number,
    template: GeometryTemplate,
    color: RGB,
    material: Mat,
  ): void {
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const dz = p2[2] - p1[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.0001) return;

    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;

    let ax = 0;
    let ay = 0;
    let az = 1;
    if (Math.abs(uz) > 0.9) {
      ax = 1;
      az = 0;
    }
    const t1x = ay * uz - az * uy;
    const t1y = az * ux - ax * uz;
    const t1z = ax * uy - ay * ux;
    const t1Len = Math.hypot(t1x, t1y, t1z) || 1;
    const rx = t1x / t1Len;
    const ry = t1y / t1Len;
    const rz = t1z / t1Len;
    const fx = uy * rz - uz * ry;
    const fy = uz * rx - ux * rz;
    const fz = ux * ry - uy * rx;

    const mx = (p1[0] + p2[0]) / 2;
    const my = (p1[1] + p2[1]) / 2;
    const mz = (p1[2] + p2[2]) / 2;

    const mat: Mat4 = {
      m: new Float32Array([
        rx * (radius * 2), ry * (radius * 2), rz * (radius * 2), 0,
        ux * len, uy * len, uz * len, 0,
        fx * (radius * 2), fy * (radius * 2), fz * (radius * 2), 0,
        mx, my, mz, 1,
      ]),
    };
    this.stampTemplate(template, mat, color, material);
  }

  build(): HeroMeshData {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (let i = 0; i < this.pos.length; i += 3) {
      const x = this.pos[i];
      const y = this.pos[i + 1];
      const z = this.pos[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const centerZ = (minZ + maxZ) / 2;

    // Recenter mesh precisely around origin so every rotation pivots cleanly
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] -= centerX;
      this.pos[i + 1] -= centerY;
      this.pos[i + 2] -= centerZ;
    }

    const halfX = (maxX - minX) / 2;
    const halfY = (maxY - minY) / 2;
    const halfZ = (maxZ - minZ) / 2;
    const radius = Math.hypot(halfX, halfY, halfZ);

    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.norm),
      colors: new Float32Array(this.col),
      materials: new Float32Array(this.mat),
      indices: new Uint16Array(this.idx),
      vertexCount: this.pos.length / 3,
      indexCount: this.idx.length,
      bounds: {
        minX: -halfX,
        maxX: halfX,
        minY: -halfY,
        maxY: halfY,
        minZ: -halfZ,
        maxZ: halfZ,
        centerX: 0,
        centerY: 0,
        centerZ: 0,
        halfX,
        halfY,
        halfZ,
        radius,
      },
    };
  }
}

// Cohesive dark industrial material palette (no rainbow, no flat plastic)
const MATTE_DARK: Mat = [0.22, 0.78, 0.0];
const CAST_METAL: Mat = [0.68, 0.52, 0.0];
const BRUSHED_METAL: Mat = [0.84, 0.34, 0.0];
const MACHINED_EDGE: Mat = [0.92, 0.24, 0.0];
const COPPER_COIL: Mat = [0.88, 0.36, 0.08];
const RUBBER: Mat = [0.08, 0.9, 0.0];
const SCREEN_SURFACE: Mat = [0.28, 0.22, 0.38];
const ACCENT_LED: Mat = [0.25, 0.2, 0.85];

const C_OBSIDIAN: RGB = [0.16, 0.17, 0.21];
const C_GRAPHITE: RGB = [0.25, 0.27, 0.33];
const C_SLATE_METAL: RGB = [0.36, 0.4, 0.48];
const C_STEEL_EDGE: RGB = [0.58, 0.62, 0.71];
const C_COPPER: RGB = [0.88, 0.49, 0.22];
const C_COPPER_DEEP: RGB = [0.68, 0.35, 0.16];
const C_RUBBER: RGB = [0.13, 0.14, 0.17];
const C_SCREEN_BG: RGB = [0.09, 0.13, 0.27];
const C_ACCENT: RGB = [0.42, 0.52, 0.98];

/** Industrial electric induction motor — clean 3/4 view, NO thick neon ring. */
function buildMotor(): HeroMeshData {
  const b = new MeshBuilder();
  const rotToZ = rotationXMat4(Math.PI / 2);

  // Main dark ribbed cylindrical stator barrel (length along Z)
  b.addCylinder(0.56, 0.56, 1.38, 28, C_GRAPHITE, CAST_METAL, rotToZ);

  // Subtle recessed dark stator core slots + warm copper winding accents peeking along barrel
  b.addCylinder(0.58, 0.58, 0.16, 28, C_COPPER_DEEP, COPPER_COIL, multiplyMat4(translationMat4(0, 0, 0.42), rotToZ));
  b.addCylinder(0.58, 0.58, 0.16, 28, C_COPPER_DEEP, COPPER_COIL, multiplyMat4(translationMat4(0, 0, -0.42), rotToZ));
  b.addCylinder(0.59, 0.59, 0.08, 24, C_COPPER, COPPER_COIL, multiplyMat4(translationMat4(0, 0, 0.44), rotToZ));
  b.addCylinder(0.59, 0.59, 0.08, 24, C_COPPER, COPPER_COIL, multiplyMat4(translationMat4(0, 0, -0.44), rotToZ));

  // Center brushed iron clamping band
  b.addCylinder(0.595, 0.595, 0.48, 28, C_SLATE_METAL, BRUSHED_METAL, rotToZ);

  // 16 slim crisp longitudinal cooling fins reusing SHARED_BOX template
  const finCount = 16;
  for (let i = 0; i < finCount; i++) {
    const angle = (i / finCount) * Math.PI * 2;
    // Skip bottom base footprint & top terminal box mounting zone
    const deg = ((angle * 180) / Math.PI + 360) % 360;
    if ((deg > 68 && deg < 112) || (deg > 245 && deg < 295)) continue;
    const xform = multiplyMat4(rotationZMat4(angle), translationMat4(0.61, 0, 0));
    b.addBox(0.11, 0.032, 1.18, C_SLATE_METAL, CAST_METAL, xform);
  }

  // Front cast-iron end bell (stepped solid cap — NO glowing neon donut ring!)
  b.addCylinder(0.60, 0.62, 0.18, 28, C_SLATE_METAL, CAST_METAL, multiplyMat4(translationMat4(0, 0, 0.72), rotToZ));
  b.addCylinder(0.42, 0.58, 0.16, 28, C_GRAPHITE, CAST_METAL, multiplyMat4(translationMat4(0, 0, 0.87), rotToZ));
  b.addCylinder(0.24, 0.28, 0.12, 24, C_STEEL_EDGE, BRUSHED_METAL, multiplyMat4(translationMat4(0, 0, 0.99), rotToZ));

  // Small machined tie-bolt heads around front end bell (reusing SHARED_CYL_6)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const bx = Math.cos(a) * 0.52;
    const by = Math.sin(a) * 0.52;
    b.stampTemplate(
      SHARED_CYL_6,
      multiplyMat4(translationMat4(bx, by, 0.82), multiplyMat4(rotToZ, scaleMat4(0.06, 0.06, 0.06))),
      C_STEEL_EDGE,
      MACHINED_EDGE,
    );
  }

  // Rear fan cowl / end bell (slightly rounded industrial cover)
  b.addCylinder(0.60, 0.60, 0.34, 28, C_OBSIDIAN, CAST_METAL, multiplyMat4(translationMat4(0, 0, -0.82), rotToZ));
  b.addCylinder(0.50, 0.59, 0.14, 28, C_GRAPHITE, CAST_METAL, multiplyMat4(translationMat4(0, 0, -1.03), rotToZ));
  b.addCylinder(0.32, 0.32, 0.05, 20, C_SLATE_METAL, BRUSHED_METAL, multiplyMat4(translationMat4(0, 0, -1.1), rotToZ));

  // Central stepped steel drive shaft with machined keyway
  b.addCylinder(0.115, 0.115, 0.58, 20, C_STEEL_EDGE, MACHINED_EDGE, multiplyMat4(translationMat4(0, 0, 1.32), rotToZ));
  b.addBox(0.045, 0.045, 0.38, C_OBSIDIAN, CAST_METAL, translationMat4(0, 0.105, 1.34));

  // Top terminal junction box with beveled lid, screw dots & side cable gland
  b.addBox(0.52, 0.28, 0.50, C_GRAPHITE, CAST_METAL, translationMat4(0, 0.72, -0.04));
  b.addBox(0.56, 0.055, 0.54, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0, 0.87, -0.04));
  b.addCylinder(0.065, 0.065, 0.14, 12, C_STEEL_EDGE, BRUSHED_METAL, multiplyMat4(translationMat4(0.31, 0.72, -0.04), rotationZMat4(Math.PI / 2)));

  // Copper nameplate badge on side of barrel
  b.addBox(0.03, 0.18, 0.34, C_COPPER, COPPER_COIL, translationMat4(0.60, 0.1, 0.0));

  // Heavy industrial mounting feet & flat base rails
  b.addBox(0.16, 0.22, 0.96, C_OBSIDIAN, CAST_METAL, translationMat4(-0.46, -0.60, 0));
  b.addBox(0.16, 0.22, 0.96, C_OBSIDIAN, CAST_METAL, translationMat4(0.46, -0.60, 0));
  b.addBox(0.34, 0.075, 1.12, C_SLATE_METAL, BRUSHED_METAL, translationMat4(-0.52, -0.71, 0));
  b.addBox(0.34, 0.075, 1.12, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0.52, -0.71, 0));

  return b.build();
}

/** Sleek modern smartphone slab — dark rounded body, soft screen, camera dots, side buttons. */
function buildMobile(): HeroMeshData {
  const b = new MeshBuilder();
  const rotToZ = rotationXMat4(Math.PI / 2);

  // Outer machined titanium edge band
  b.addRoundedBox(1.18, 2.38, 0.17, 0.20, C_SLATE_METAL, BRUSHED_METAL, 5);
  // Dark matte front & back glass body
  b.addRoundedBox(1.10, 2.30, 0.185, 0.16, C_OBSIDIAN, MATTE_DARK, 5);

  // Soft glowing OLED screen inset (+Z)
  b.addRoundedBox(1.02, 2.20, 0.018, 0.13, C_SCREEN_BG, SCREEN_SURFACE, 4, translationMat4(0, 0, 0.092));

  // Subtle restrained UI accents on screen (single brand tone, clean & calm)
  b.addRoundedBox(0.34, 0.06, 0.012, 0.03, [0.06, 0.07, 0.1], MATTE_DARK, 3, translationMat4(0, 0.95, 0.102));
  b.addRoundedBox(0.76, 0.06, 0.01, 0.02, C_ACCENT, ACCENT_LED, 2, translationMat4(0, 0.56, 0.101));
  b.addRoundedBox(0.80, 0.22, 0.01, 0.04, [0.16, 0.22, 0.44], SCREEN_SURFACE, 3, translationMat4(0, 0.22, 0.101));
  b.addRoundedBox(0.80, 0.18, 0.01, 0.04, [0.13, 0.18, 0.36], SCREEN_SURFACE, 3, translationMat4(0, -0.08, 0.101));
  b.addRoundedBox(0.38, 0.035, 0.01, 0.015, C_STEEL_EDGE, ACCENT_LED, 2, translationMat4(0, -0.92, 0.102));

  // Side machined buttons
  b.addBox(0.045, 0.34, 0.055, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(0.60, 0.34, 0));
  b.addBox(0.045, 0.18, 0.055, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(-0.60, 0.50, 0));
  b.addBox(0.045, 0.20, 0.055, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(-0.60, 0.22, 0));
  // Bottom charging port slot & speaker slit
  b.addBox(0.22, 0.025, 0.06, C_OBSIDIAN, MATTE_DARK, translationMat4(0, -1.19, 0));

  // Rear camera island (-Z) with 3 crisp machined lens rings + tiny flash dot
  b.addRoundedBox(0.48, 0.52, 0.055, 0.09, C_GRAPHITE, BRUSHED_METAL, 4, translationMat4(0.23, 0.72, -0.105));
  const lensCoords: Array<[number, number]> = [
    [0.12, 0.84],
    [0.12, 0.60],
    [0.34, 0.72],
  ];
  for (const [lx, ly] of lensCoords) {
    b.addCylinder(0.092, 0.092, 0.045, 16, C_STEEL_EDGE, MACHINED_EDGE, multiplyMat4(translationMat4(lx, ly, -0.13), rotToZ));
    b.addCylinder(0.062, 0.062, 0.05, 14, [0.05, 0.07, 0.12], MATTE_DARK, multiplyMat4(translationMat4(lx, ly, -0.132), rotToZ));
  }
  b.stampTemplate(
    SHARED_CYL_10,
    multiplyMat4(translationMat4(0.34, 0.88, -0.13), multiplyMat4(rotToZ, scaleMat4(0.06, 0.04, 0.06))),
    C_ACCENT,
    ACCENT_LED,
  );

  return b.build();
}

/** Double-door refrigerator — tall brushed dark body, door split line, metallic handles, small status light. */
function buildFridge(): HeroMeshData {
  const b = new MeshBuilder();

  // Main insulated tall cabinet
  b.addBox(1.24, 2.38, 0.98, C_OBSIDIAN, CAST_METAL, translationMat4(0, 0.02, -0.02));

  // Upper freezer door & lower main fridge door (dark brushed steel)
  b.addRoundedBox(1.20, 0.79, 0.085, 0.05, C_GRAPHITE, BRUSHED_METAL, 3, translationMat4(0, 0.80, 0.495));
  b.addRoundedBox(1.20, 1.48, 0.085, 0.05, C_GRAPHITE, BRUSHED_METAL, 3, translationMat4(0, -0.39, 0.495));

  // Crisp dark door split line
  b.addBox(1.23, 0.045, 0.10, [0.05, 0.06, 0.08], MATTE_DARK, translationMat4(0, 0.375, 0.49));

  // Sleek vertical brushed metallic handles mounted on short standoffs
  b.addCylinder(0.036, 0.036, 0.50, 12, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(0.45, 0.80, 0.60));
  b.addBox(0.05, 0.045, 0.09, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0.45, 1.00, 0.55));
  b.addBox(0.05, 0.045, 0.09, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0.45, 0.60, 0.55));

  b.addCylinder(0.036, 0.036, 0.90, 12, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(0.45, -0.22, 0.60));
  b.addBox(0.05, 0.045, 0.09, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0.45, 0.16, 0.55));
  b.addBox(0.05, 0.045, 0.09, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0.45, -0.60, 0.55));

  // Subtle top hinge + small recessed status indicator panel with tiny brand LED
  b.addBox(0.18, 0.055, 0.16, C_SLATE_METAL, BRUSHED_METAL, translationMat4(-0.46, 1.23, 0.41));
  b.addBox(0.24, 0.22, 0.02, C_OBSIDIAN, MATTE_DARK, translationMat4(-0.18, 0.84, 0.538));
  b.addBox(0.10, 0.032, 0.022, C_ACCENT, ACCENT_LED, translationMat4(-0.18, 0.88, 0.548));
  b.addBox(0.12, 0.02, 0.022, C_STEEL_EDGE, BRUSHED_METAL, translationMat4(-0.18, 0.80, 0.548));

  // Bottom vent louver grille & rubber feet
  for (let i = 0; i < 3; i++) {
    b.addBox(1.06, 0.02, 0.04, C_OBSIDIAN, MATTE_DARK, translationMat4(0, -1.03 - i * 0.045, 0.49));
  }
  const feet: Array<[number, number]> = [
    [-0.46, 0.34],
    [0.46, 0.34],
    [-0.46, -0.34],
    [0.46, -0.34],
  ];
  for (const [fx, fz] of feet) {
    b.addBox(0.16, 0.09, 0.18, C_RUBBER, RUBBER, translationMat4(fx, -1.19, fz));
  }

  return b.build();
}

/** Side-profile commuter motorcycle/bike — two wheels, hubs, limited spokes, frame tubes, seat, handlebar, engine block. */
function buildBike(): HeroMeshData {
  const b = new MeshBuilder();
  const rotToZ = rotationXMat4(Math.PI / 2);

  const rearHub: [number, number, number] = [-0.88, -0.26, 0];
  const frontHub: [number, number, number] = [0.92, -0.26, 0];
  const swingPivot: [number, number, number] = [-0.22, -0.22, 0];
  const headBot: [number, number, number] = [0.54, 0.24, 0];
  const headTop: [number, number, number] = [0.46, 0.60, 0];
  const seatFront: [number, number, number] = [-0.08, 0.32, 0];
  const seatRear: [number, number, number] = [-0.82, 0.38, 0];

  // Two dark rubber tyres + metallic rims + hubs + brake disc + 6 slim spokes per wheel
  for (const hub of [rearHub, frontHub]) {
    b.addTorus(0.46, 0.105, 14, 28, C_RUBBER, RUBBER, translationMat4(hub[0], hub[1], 0));
    b.addTorus(0.35, 0.032, 8, 28, C_SLATE_METAL, BRUSHED_METAL, translationMat4(hub[0], hub[1], 0));
    b.addCylinder(0.085, 0.085, 0.19, 14, C_STEEL_EDGE, MACHINED_EDGE, multiplyMat4(translationMat4(hub[0], hub[1], 0), rotToZ));
    // Disc rotor
    b.addCylinder(0.18, 0.18, 0.02, 16, C_SLATE_METAL, BRUSHED_METAL, multiplyMat4(translationMat4(hub[0], hub[1], 0.085), rotToZ));
    // Limited clean spokes reusing SHARED_CYL_6
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sx = hub[0] + Math.cos(a) * 0.34;
      const sy = hub[1] + Math.sin(a) * 0.34;
      b.addTubeBetween(hub, [sx, sy, 0], 0.017, SHARED_CYL_6, C_SLATE_METAL, BRUSHED_METAL);
    }
  }

  // Main tubular steel frame
  b.addTubeBetween(swingPivot, rearHub, 0.042, SHARED_CYL_6, C_GRAPHITE, CAST_METAL);
  b.addTubeBetween(rearHub, [-0.52, 0.34, 0], 0.030, SHARED_CYL_6, C_SLATE_METAL, BRUSHED_METAL);
  b.addTubeBetween(swingPivot, seatFront, 0.042, SHARED_CYL_6, C_GRAPHITE, CAST_METAL);
  b.addTubeBetween(swingPivot, [0.22, -0.20, 0], 0.042, SHARED_CYL_6, C_GRAPHITE, CAST_METAL);
  b.addTubeBetween([0.22, -0.20, 0], headBot, 0.045, SHARED_CYL_6, C_GRAPHITE, CAST_METAL);
  b.addTubeBetween(seatFront, headTop, 0.048, SHARED_CYL_6, C_GRAPHITE, CAST_METAL);
  b.addTubeBetween(headBot, headTop, 0.056, SHARED_CYL_10, C_SLATE_METAL, BRUSHED_METAL);

  // Dual front fork tubes
  b.addTubeBetween([headBot[0], headBot[1], 0.11], [frontHub[0], frontHub[1], 0.11], 0.036, SHARED_CYL_6, C_STEEL_EDGE, MACHINED_EDGE);
  b.addTubeBetween([headBot[0], headBot[1], -0.11], [frontHub[0], frontHub[1], -0.11], 0.036, SHARED_CYL_6, C_STEEL_EDGE, MACHINED_EDGE);

  // Engine block + ribbed cylinder head + clutch cover + exhaust pipe
  b.addRoundedBox(0.46, 0.32, 0.28, 0.06, C_OBSIDIAN, CAST_METAL, 3, translationMat4(0.06, -0.14, 0));
  b.addBox(0.28, 0.28, 0.24, C_GRAPHITE, CAST_METAL, translationMat4(0.18, 0.08, 0));
  // Subtle engine cooling fin plates reusing SHARED_BOX
  for (let i = 0; i < 4; i++) {
    b.addBox(0.32, 0.022, 0.27, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0.18, -0.02 + i * 0.065, 0));
  }
  // Round clutch housing side cover
  b.addCylinder(0.135, 0.135, 0.07, 16, C_SLATE_METAL, BRUSHED_METAL, multiplyMat4(translationMat4(0.02, -0.16, 0.16), rotToZ));
  // Exhaust header & muffler tube
  b.addTubeBetween([0.24, 0.06, 0.13], [0.22, -0.34, 0.18], 0.032, SHARED_CYL_6, C_STEEL_EDGE, BRUSHED_METAL);
  b.addTubeBetween([0.22, -0.34, 0.18], [-0.92, -0.14, 0.22], 0.056, SHARED_CYL_10, C_SLATE_METAL, BRUSHED_METAL);

  // Sculpted dark metallic fuel tank with subtle accent stripe
  b.addRoundedBox(0.68, 0.30, 0.34, 0.12, C_GRAPHITE, BRUSHED_METAL, 4, multiplyMat4(translationMat4(0.18, 0.48, 0), rotationZMat4(0.14)));
  b.addBox(0.46, 0.032, 0.35, C_ACCENT, ACCENT_LED, multiplyMat4(translationMat4(0.19, 0.47, 0), rotationZMat4(0.14)));

  // Long matte saddle seat
  b.addRoundedBox(0.84, 0.14, 0.28, 0.06, C_OBSIDIAN, RUBBER, 3, multiplyMat4(translationMat4(-0.46, 0.36, 0), rotationZMat4(-0.04)));
  // Rear tail cowl & subtle tail indicator
  b.addBox(0.24, 0.11, 0.22, C_GRAPHITE, BRUSHED_METAL, translationMat4(-0.88, 0.36, 0));
  b.addBox(0.05, 0.055, 0.14, C_ACCENT, ACCENT_LED, translationMat4(-1.01, 0.35, 0));
  void seatRear;

  // Handlebar riser + swept cross bar + grips
  b.addTubeBetween(headTop, [0.42, 0.78, 0], 0.036, SHARED_CYL_6, C_STEEL_EDGE, MACHINED_EDGE);
  b.addTubeBetween([0.42, 0.78, -0.36], [0.42, 0.78, 0.36], 0.032, SHARED_CYL_6, C_SLATE_METAL, BRUSHED_METAL);
  b.addTubeBetween([0.42, 0.78, -0.36], [0.30, 0.76, -0.46], 0.038, SHARED_CYL_6, C_RUBBER, RUBBER);
  b.addTubeBetween([0.42, 0.78, 0.36], [0.30, 0.76, 0.46], 0.038, SHARED_CYL_6, C_RUBBER, RUBBER);

  // Compact round headlight housing with soft glowing lens
  b.addCylinder(0.125, 0.10, 0.16, 16, C_GRAPHITE, CAST_METAL, multiplyMat4(translationMat4(0.62, 0.56, 0), rotationZMat4(Math.PI / 2)));
  b.addCylinder(0.095, 0.095, 0.04, 16, C_ACCENT, ACCENT_LED, multiplyMat4(translationMat4(0.70, 0.56, 0), rotationZMat4(Math.PI / 2)));

  return b.build();
}

/** Widescreen flat TV — thin dark metallic frame, soft glowing screen, stand neck and solid base. */
function buildTV(): HeroMeshData {
  const b = new MeshBuilder();

  // Ultra-thin dark brushed metallic outer bezel
  b.addBox(2.58, 1.48, 0.085, C_OBSIDIAN, MATTE_DARK, translationMat4(0, 0.18, -0.02));
  b.addBox(2.62, 0.042, 0.095, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(0, 0.925, 0));
  b.addBox(2.62, 0.052, 0.095, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(0, -0.565, 0));
  b.addBox(0.042, 1.52, 0.095, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(-1.29, 0.18, 0));
  b.addBox(0.042, 1.52, 0.095, C_STEEL_EDGE, MACHINED_EDGE, translationMat4(1.29, 0.18, 0));

  // Soft glowing widescreen display (+Z)
  b.addBox(2.50, 1.40, 0.018, C_SCREEN_BG, SCREEN_SURFACE, translationMat4(0, 0.18, 0.032));

  // Restrained, subtle minimalist screen highlight panels (no loud rainbow bars)
  b.addRoundedBox(1.16, 0.62, 0.01, 0.04, [0.15, 0.21, 0.42], SCREEN_SURFACE, 3, translationMat4(-0.56, 0.28, 0.042));
  b.addRoundedBox(0.96, 0.24, 0.01, 0.03, [0.18, 0.25, 0.48], SCREEN_SURFACE, 3, translationMat4(0.62, 0.45, 0.042));
  b.addRoundedBox(0.96, 0.24, 0.01, 0.03, [0.12, 0.17, 0.36], SCREEN_SURFACE, 3, translationMat4(0.62, 0.12, 0.042));
  b.addRoundedBox(2.14, 0.055, 0.01, 0.02, C_ACCENT, ACCENT_LED, 2, translationMat4(0, -0.32, 0.042));

  // Small centered power indicator dot on bottom bezel
  b.addBox(0.10, 0.02, 0.025, C_ACCENT, ACCENT_LED, translationMat4(0, -0.565, 0.052));

  // Sculpted rear electronics housing (-Z)
  b.addBox(1.66, 0.88, 0.095, C_GRAPHITE, CAST_METAL, translationMat4(0, -0.02, -0.095));

  // Sleek metallic stand neck + wide flat base plate
  b.addBox(0.30, 0.28, 0.13, C_SLATE_METAL, BRUSHED_METAL, translationMat4(0, -0.71, -0.03));
  b.addRoundedBox(1.36, 0.058, 0.56, 0.03, C_SLATE_METAL, BRUSHED_METAL, 3, translationMat4(0, -0.85, 0.02));

  return b.build();
}

export function buildHeroMesh(category: HeroCategoryId): HeroMeshData {
  switch (category) {
    case 'motor':
      return buildMotor();
    case 'mobile':
      return buildMobile();
    case 'fridge':
      return buildFridge();
    case 'bike':
      return buildBike();
    case 'tv':
      return buildTV();
  }
}
