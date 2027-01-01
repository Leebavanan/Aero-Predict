import * as THREE from "three";

/**
 * Procedural geometry, textures and studio lighting used by the illustrative
 * 3D turbofan. Everything here is generated at runtime so the app ships no
 * binary 3D assets; none of it is engineering data.
 */

export const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

export function smooth(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/* ------------------------------------------------------------------------- */
/* Canvas textures                                                           */
/* ------------------------------------------------------------------------- */

export function makeCanvasTexture(width, height, draw, options = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = options.color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = options.anisotropy ?? 4;
  texture.wrapS = options.wrapS ?? THREE.RepeatWrapping;
  texture.wrapT = options.wrapT ?? THREE.RepeatWrapping;
  if (options.repeat) texture.repeat.set(options.repeat[0], options.repeat[1]);
  texture.needsUpdate = true;
  return texture;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fine brushed-metal streaks for roughness maps (spins around lathe UVs). */
export function brushedTexture(seed = 7) {
  return makeCanvasTexture(512, 256, (ctx, w, h) => {
    const rnd = mulberry32(seed);
    ctx.fillStyle = "rgb(198,198,198)";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i += 1) {
      const y = rnd() * h;
      const bh = 4 + rnd() * 22;
      const shade = rnd() > 0.5 ? 255 : 60;
      const grad = ctx.createLinearGradient(0, y, 0, y + bh);
      grad.addColorStop(0, `rgba(${shade},${shade},${shade},0)`);
      grad.addColorStop(0.5, `rgba(${shade},${shade},${shade},${0.05 + rnd() * 0.08})`);
      grad.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, w, bh);
    }
    for (let i = 0; i < 1700; i += 1) {
      const x = rnd() * w;
      const y = rnd() * h;
      const len = 20 + rnd() * 190;
      const shade = rnd() > 0.45 ? 255 : 30;
      ctx.strokeStyle = `rgba(${shade},${shade},${shade},${0.025 + rnd() * 0.085})`;
      ctx.lineWidth = 0.6 + rnd() * 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + (rnd() - 0.5) * 0.8);
      ctx.stroke();
    }
  }, { color: false });
}

/** 2x2 twill carbon-fibre weave for composite fan blades. */
export function carbonTexture() {
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    const cells = 8;
    const cw = w / cells;
    const ch = h / cells;
    ctx.fillStyle = "#171a20";
    ctx.fillRect(0, 0, w, h);
    for (let j = 0; j < cells; j += 1) {
      for (let i = 0; i < cells; i += 1) {
        const warp = (i + j) % 4 < 2;
        const x0 = i * cw;
        const y0 = j * ch;
        const grad = warp
          ? ctx.createLinearGradient(0, y0, 0, y0 + ch)
          : ctx.createLinearGradient(x0, 0, x0 + cw, 0);
        grad.addColorStop(0, "#14171c");
        grad.addColorStop(0.3, "#242932");
        grad.addColorStop(0.5, "#3a4150");
        grad.addColorStop(0.7, "#222730");
        grad.addColorStop(1, "#121419");
        ctx.fillStyle = grad;
        ctx.fillRect(x0, y0, cw, ch);
        ctx.strokeStyle = "rgba(8,9,12,0.4)";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, ch - 1);
        // Fine fibre striations inside each tow.
        ctx.strokeStyle = "rgba(255,255,255,0.045)";
        ctx.lineWidth = 1;
        for (let k = 1; k <= 2; k += 1) {
          ctx.beginPath();
          if (warp) {
            ctx.moveTo(x0 + (k * cw) / 3, y0 + 1);
            ctx.lineTo(x0 + (k * cw) / 3, y0 + ch - 1);
          } else {
            ctx.moveTo(x0 + 1, y0 + (k * ch) / 3);
            ctx.lineTo(x0 + cw - 1, y0 + (k * ch) / 3);
          }
          ctx.stroke();
        }
      }
    }
  }, { color: true, repeat: [4, 3] });
}

/** Spiral "swirl" marking painted on the spinner, tinted to the model accent. */
export function swirlTexture(accentCss = "#2f6fe0") {
  const width = 512;
  const height = 192;
  return makeCanvasTexture(width, height, (ctx, w, h) => {
    const image = ctx.createImageData(w, h);
    const data = image.data;
    const accent = new THREE.Color(accentCss);
    const ar = Math.round(accent.r * 255);
    const ag = Math.round(accent.g * 255);
    const ab = Math.round(accent.b * 255);
    for (let y = 0; y < h; y += 1) {
      const v = y / (h - 1); // 0 tip → 1 base
      for (let x = 0; x < w; x += 1) {
        const u = x / w;
        const idx = (y * w + x) * 4;
        // Satin charcoal base with a soft sheen along the length.
        const base = 26 + v * 22;
        const phase = u * 1.0 + v * 1.18;
        const frac = ((phase % 1) + 1) % 1;
        // White spiral band with a thin accent pinstripe trailing it.
        const main = Math.max(0, 1 - Math.abs(frac - 0.5) / 0.075);
        const stripe = Math.max(0, 1 - Math.abs(frac - 0.63) / 0.028);
        const band = clamp01((main - 0.18) / 0.32);
        const pin = clamp01((stripe - 0.25) / 0.4);
        const r = base + band * (236 - base) + pin * (ar - base) * 0.85;
        const g = base + band * (238 - base) + pin * (ag - base) * 0.85;
        const b = base + band * (241 - base) + pin * (ab - base) * 0.85;
        data[idx] = Math.min(255, Math.max(0, r));
        data[idx + 1] = Math.min(255, Math.max(0, g));
        data[idx + 2] = Math.min(255, Math.max(0, b));
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }, { color: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

/** Heat-tinted Inconel gradient for exhaust / hot-section parts. */
export function heatTexture() {
  return makeCanvasTexture(64, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, "#a9adb6");
    grad.addColorStop(0.16, "#c9a878");
    grad.addColorStop(0.34, "#a4785a");
    grad.addColorStop(0.52, "#76688f");
    grad.addColorStop(0.68, "#6c7896");
    grad.addColorStop(0.84, "#868b94");
    grad.addColorStop(1.0, "#b3b7bf");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const rnd = mulberry32(31);
    for (let i = 0; i < 160; i += 1) {
      const y = rnd() * h;
      ctx.fillStyle = `rgba(255,255,255,${0.02 + rnd() * 0.05})`;
      ctx.fillRect(0, y, w, 1 + rnd() * 2);
    }
  }, { color: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

/** Perforated acoustic / cooling liner pattern. */
export function linerTexture(repeat = [26, 5]) {
  return makeCanvasTexture(64, 64, (ctx, w, h) => {
    ctx.fillStyle = "#232831";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#0d1015";
    for (let j = 0; j < 4; j += 1) {
      for (let i = 0; i < 4; i += 1) {
        const cx = (i + (j % 2 ? 0.5 : 0)) * (w / 4) + w / 8;
        const cy = j * (h / 4) + h / 8;
        ctx.beginPath();
        ctx.arc(cx % w, cy, 3.2, 0, TAU);
        ctx.fill();
      }
    }
    ctx.fillStyle = "rgba(120,140,170,0.10)";
    for (let j = 0; j < 4; j += 1) {
      for (let i = 0; i < 4; i += 1) {
        const cx = (i + (j % 2 ? 0.5 : 0)) * (w / 4) + w / 8;
        const cy = j * (h / 4) + h / 8;
        ctx.fillRect(cx % w, cy - 2, 1.2, 2);
      }
    }
  }, { color: true, repeat });
}

/** Soft elliptical contact shadow (alpha in the canvas). */
export function shadowTexture() {
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    grad.addColorStop(0, "rgba(10,22,48,0.62)");
    grad.addColorStop(0.42, "rgba(10,22,48,0.36)");
    grad.addColorStop(0.75, "rgba(10,22,48,0.10)");
    grad.addColorStop(1, "rgba(10,22,48,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }, { color: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

/** Glowing flame sprite used inside the combustor. */
export function flameTexture() {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    grad.addColorStop(0, "rgba(255,246,220,1)");
    grad.addColorStop(0.22, "rgba(255,196,96,0.95)");
    grad.addColorStop(0.5, "rgba(255,112,38,0.55)");
    grad.addColorStop(0.8, "rgba(210,50,14,0.14)");
    grad.addColorStop(1, "rgba(160,30,10,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }, { color: true, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

/** Small engraved plaque texture naming the illustrative model. */
export function plaqueTexture(title, subtitle, accentCss) {
  const aspect = 1024 / 168;
  const texture = makeCanvasTexture(1024, 168, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(14,19,27,0.94)";
    roundRect(ctx, 4, 4, w - 8, h - 8, 22);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 3;
    roundRect(ctx, 5.5, 5.5, w - 11, h - 11, 21);
    ctx.stroke();
    ctx.fillStyle = accentCss;
    roundRect(ctx, 34, 34, 16, h - 68, 8);
    ctx.fill();
    ctx.fillStyle = "#f2f5fa";
    ctx.font = "700 58px 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(title, 78, 86);
    ctx.fillStyle = "rgba(196,208,226,0.86)";
    ctx.font = "500 29px 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
    ctx.fillText(subtitle, 78, 132);
  }, { color: true, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
  texture.userData = { aspect };
  return texture;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------------- */
/* Studio environment                                                        */
/* ------------------------------------------------------------------------- */

/**
 * Dark HDR-ish studio with hard, bright softboxes. Metals only read as metal
 * when they reflect a few bright shapes against deep surroundings.
 */
export function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x070b12);
  const disposables = [];

  const panel = (width, height, position, rgb, lookAt = [0, 0.5, 0]) => {
    const geo = new THREE.PlaneGeometry(width, height);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgb[0], rgb[1], rgb[2]), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Wide overhead softbox (cool white) — main highlight on cowls and fan blades.
  panel(18, 9, [-1.5, 10.5, 2.5], [5.6, 6.0, 6.6]);
  // Front key softbox, slightly camera-left.
  panel(8.5, 5.5, [-2.5, 3.2, 11.5], [4.8, 5.0, 5.4]);
  // Tall warm strip on the left.
  panel(2.4, 11, [-10.5, 2.2, 4.5], [6.2, 4.1, 2.5]);
  // Cool blue strip on the right / rear.
  panel(2.6, 10, [9.5, 3.2, -5.5], [2.2, 4.3, 7.4]);
  // Small hard kickers for crisp specular glints.
  panel(1.1, 1.1, [4.5, 5.2, 8.5], [16, 15, 13.5], [0, 0, 0]);
  panel(0.9, 4.2, [8.2, 1.8, 6.0], [5.5, 6.2, 7.6], [0, 0, 0]);
  panel(0.8, 3.8, [-7.4, -1.4, 7.2], [4.4, 4.8, 5.4], [0, 0, 0]);
  // Low front bounce so undersides keep detail without going flat.
  panel(9, 3, [0.5, -4.8, 8.5], [0.62, 0.7, 0.86]);
  // Dark cabin floor for contrast in lower reflections.
  const floorGeo = new THREE.PlaneGeometry(60, 60);
  const floorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.115, 0.16) });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -7;
  envScene.add(floor);
  disposables.push(floorGeo, floorMat);

  let texture = null;
  try {
    const target = pmrem.fromScene(envScene, 0.03);
    texture = target.texture;
    texture.userData = { renderTarget: target };
  } catch {
    texture = null;
  } finally {
    disposables.forEach((item) => item.dispose());
    pmrem.dispose();
  }
  return texture;
}

/* ------------------------------------------------------------------------- */
/* Geometry helpers                                                          */
/* ------------------------------------------------------------------------- */

/**
 * Lathe revolved around the engine X axis. Profile points are [radius, axialX].
 * Angle convention after rotation: y = -r sin(phi), z = r cos(phi).
 */
export function latheX(profile, segments = 72, phiStart = 0, phiLength = TAU) {
  const points = profile.map(([r, x]) => new THREE.Vector2(Math.max(r, 0.0002), x));
  const geometry = new THREE.LatheGeometry(points, segments, phiStart, phiLength);
  geometry.rotateZ(-Math.PI / 2);
  return geometry;
}

function stripGeometry(rowA, rowB) {
  const n = rowA.length;
  const count = n * 2;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < n; i += 1) {
    positions.set([rowA[i].x, rowA[i].y, rowA[i].z], i * 3);
    positions.set([rowB[i].x, rowB[i].y, rowB[i].z], (n + i) * 3);
  }
  const indices = [];
  for (let i = 0; i < n - 1; i += 1) {
    const a = i;
    const b = i + 1;
    const c = n + i;
    const d = n + i + 1;
    indices.push(a, c, b, b, c, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A revolved shell with real wall thickness and machined cut faces.
 * profile: [[axialX, radiusOuter, radiusInner], ...] ordered front → rear.
 */
export function thickShell({
  profile,
  phiStart,
  phiLength,
  outerMaterial,
  innerMaterial,
  capMaterial,
  segments = 80,
  capSegments = 28,
  endCaps = true,
  cutSides = true,
}) {
  const group = new THREE.Group();
  const outerGeometry = latheX(profile.map(([x, ro]) => [ro, x]), segments, phiStart, phiLength);
  const outer = new THREE.Mesh(outerGeometry, outerMaterial);
  group.add(outer);

  const innerGeometry = latheX(profile.map(([x, , ri]) => [ri, x]), Math.max(8, Math.round(segments * 0.6)), phiStart, phiLength);
  const inner = new THREE.Mesh(innerGeometry, innerMaterial || outerMaterial);
  group.add(inner);

  if (cutSides && capMaterial) {
    [phiStart, phiStart + phiLength].forEach((phi) => {
      const sin = Math.sin(phi);
      const cos = Math.cos(phi);
      const rowOuter = profile.map(([x, ro]) => new THREE.Vector3(x, -ro * sin, ro * cos));
      const rowInner = profile.map(([x, , ri]) => new THREE.Vector3(x, -ri * sin, ri * cos));
      group.add(new THREE.Mesh(stripGeometry(rowOuter, rowInner), capMaterial));
    });
  }
  if (endCaps && capMaterial) {
    [0, profile.length - 1].forEach((index) => {
      const [x, ro, ri] = profile[index];
      const rowOuter = [];
      const rowInner = [];
      for (let k = 0; k <= capSegments; k += 1) {
        const phi = phiStart + (k / capSegments) * phiLength;
        rowOuter.push(new THREE.Vector3(x, -ro * Math.sin(phi), ro * Math.cos(phi)));
        rowInner.push(new THREE.Vector3(x, -ri * Math.sin(phi), ri * Math.cos(phi)));
      }
      group.add(new THREE.Mesh(stripGeometry(rowOuter, rowInner), capMaterial));
    });
  }
  group.userData.shellMeshes = group.children.slice();
  return group;
}

/**
 * Twisted, cambered, swept blade as an indexed grid.
 * Local frame: X = engine axis, Y = radial span [rootY, rootY + span], Z = tangential.
 */
export function bladeGeometry({
  span,
  rootChord,
  tipChord,
  rootStagger,
  tipStagger,
  thickness = 0.08,
  tipThickness = thickness * 0.6,
  camber = 0.05,
  sweep = 0.02,
  lean = 0,
  rootY = 0,
  radialSegs = 5,
  chordSegs = 5,
  baseX = 0,
}) {
  const ringLen = chordSegs * 2;
  const stations = radialSegs + 1;
  const positions = new Float32Array(stations * ringLen * 3);
  const uvs = new Float32Array(stations * ringLen * 2);
  const indices = [];

  for (let i = 0; i < stations; i += 1) {
    const t = i / radialSegs;
    const chord = lerp(rootChord, tipChord, Math.pow(t, 1.05));
    const stagger = lerp(rootStagger, tipStagger, t);
    const th = lerp(thickness, tipThickness, t);
    const r = rootY + t * span;
    const sweepX = sweep * Math.pow(t, 1.55);
    const leanZ = lean * Math.pow(t, 1.35);
    const cosB = Math.cos(stagger);
    const sinB = Math.sin(stagger);

    for (let j = 0; j < ringLen; j += 1) {
      let k;
      let sign;
      if (j <= chordSegs) {
        k = j;
        sign = 1;
      } else {
        k = chordSegs - (j - chordSegs);
        sign = -1;
      }
      const u = 0.5 - 0.5 * Math.cos((Math.PI * k) / chordSegs);
      const halfThick =
        5 * th * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u * u * u - 0.1036 * u ** 4);
      const yc = camber * 4 * u * (1 - u);
      const v = (yc + sign * Math.max(halfThick, 0)) * chord;
      const q = (u - 0.5) * chord;
      const axial = baseX + sweepX + q * cosB - v * sinB;
      const tangential = leanZ + q * sinB + v * cosB;
      const idx = i * ringLen + j;
      positions[idx * 3] = axial;
      positions[idx * 3 + 1] = r;
      positions[idx * 3 + 2] = tangential;
      uvs[idx * 2] = j / ringLen;
      uvs[idx * 2 + 1] = t;
    }
  }

  for (let i = 0; i < radialSegs; i += 1) {
    for (let j = 0; j < ringLen; j += 1) {
      const j2 = (j + 1) % ringLen;
      const a = i * ringLen + j;
      const b = i * ringLen + j2;
      const c = (i + 1) * ringLen + j;
      const d = (i + 1) * ringLen + j2;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Tube along a smooth 3D curve. Points are [x, y, z]. */
export function tubeMesh(points, radius, material, { tubularSegments = 48, radialSegments = 8 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "catmullrom", 0.4);
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return new THREE.Mesh(geometry, material);
}

/** Torus ring centred on the X axis. */
export function ringX(radius, tube, x, material, { radialSegments = 10, tubularSegments = 72 } = {}) {
  const geometry = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments);
  geometry.rotateY(Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.x = x;
  return mesh;
}

/** Closed cylinder or cone whose axis runs along X. */
export function cylinderX(radiusFront, radiusRear, length, x, material, segments = 36) {
  const geometry = new THREE.CylinderGeometry(radiusRear, radiusFront, length, segments);
  geometry.rotateZ(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.x = x;
  return mesh;
}

export { DEG };
