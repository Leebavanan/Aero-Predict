import * as THREE from "three";
import {
  TAU,
  DEG,
  lerp,
  brushedTexture,
  carbonTexture,
  swirlTexture,
  heatTexture,
  linerTexture,
  shadowTexture,
  flameTexture,
  plaqueTexture,
  latheX,
  thickShell,
  bladeGeometry,
  tubeMesh,
  ringX,
  cylinderX,
} from "./engineKit";

/**
 * Assembles one illustrative turbofan from a model's visual spec.
 *
 * Returns everything EngineScene needs: the engine root, the display stage,
 * focus-tintable module materials, pickable meshes, selection rings and
 * anchors. Purely presentational — not an engineering model.
 */

// Cutaway angles. Shell coordinates: y = -r sin(phi), z = r cos(phi), so the
// opening between 1.56π and 2.24π faces the camera (+Z, slightly up).
const PHI0 = 0.24 * Math.PI;
const PHI_LEN = 1.32 * Math.PI;
const CORE_PHI0 = 0.52 * Math.PI;
const CORE_LEN = 1.0 * Math.PI;
const CASE_PHI0 = 0.3 * Math.PI;
const CASE_LEN = 1.22 * Math.PI;
const COMB_PHI0 = 0.34 * Math.PI;
const COMB_LEN = 1.18 * Math.PI;

function sampleProfile(profile, x) {
  if (x <= profile[0][0]) return profile[0][1];
  for (let i = 0; i < profile.length - 1; i += 1) {
    const [x0, r0] = profile[i];
    const [x1, r1] = profile[i + 1];
    if (x <= x1) return lerp(r0, r1, (x - x0) / (x1 - x0 || 1));
  }
  return profile[profile.length - 1][1];
}

export function buildEngine({ model, visual, kit }) {
  const { trackGeometry, trackMaterial, trackTexture, pickables } = kit;
  const livery = visual.livery;
  const fan = visual.fan;
  const cowl = visual.cowl;
  const fanX = fan.x;
  const k = cowl.coreScale;

  /* ------------------------------ textures ------------------------------ */
  const textures = {
    brushed: trackTexture(brushedTexture()),
    carbon: trackTexture(carbonTexture()),
    swirl: trackTexture(swirlTexture(model.accent)),
    heat: trackTexture(heatTexture()),
    liner: trackTexture(linerTexture([30, 6])),
    shadow: trackTexture(shadowTexture()),
    flame: trackTexture(flameTexture()),
  };
  const plaqueMap = trackTexture(
    plaqueTexture(`${model.id} · ${model.shortName}`, "Illustrative cutaway · fictional engine model", model.accent),
  );

  /* ----------------------------- primitives ----------------------------- */
  const disposables = kit.disposables;
  const track = (geometry) => {
    disposables.geometries.add(geometry);
    return geometry;
  };
  const trackMat = (material) => {
    disposables.materials.add(material);
    return material;
  };
  const S = (color, roughness, metalness = 1, extra = {}) =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 1.05, ...extra }));
  const P = (color, roughness, metalness = 0.2, extra = {}) =>
    trackMat(new THREE.MeshPhysicalMaterial({ color, roughness, metalness, envMapIntensity: 1.05, ...extra }));
  const DS = { side: THREE.DoubleSide };

  /* --------------------- focus-tintable module registry ------------------ */
  const moduleMaterials = {};
  const glowMaterials = [];
  function moduleMaterial(componentId, material) {
    material.userData.baseColor = material.color.clone();
    (moduleMaterials[componentId] ||= []).push(material);
    return material;
  }
  function M(componentId, color, roughness, extra = {}) {
    return moduleMaterial(componentId, S(color, roughness, 1.0, { ...DS, ...extra }));
  }
  function paint(componentId, color) {
    return moduleMaterial(
      componentId,
      P(color, 0.3, 0.45, { clearcoat: 0.8, clearcoatRoughness: 0.18, side: THREE.DoubleSide }),
    );
  }

  const brushed = { roughnessMap: textures.brushed };
  const fanBladeMaterial =
    fan.material === "carbon"
      ? moduleMaterial(
          "fan",
          P(0xffffff, 0.42, 0.3, {
            map: textures.carbon,
            clearcoat: 0.9,
            clearcoatRoughness: 0.2,
            side: THREE.DoubleSide,
            envMapIntensity: 0.95,
          }),
        )
      : moduleMaterial(
          "fan",
          S(0xc8cfd9, 0.2, 1.0, { side: THREE.DoubleSide, envMapIntensity: 1.15 }),
        );

  const moduleSets = {};
  function setFor(id) {
    if (moduleSets[id]) return moduleSets[id];
    let set;
    switch (id) {
      case "fan":
        set = {
          blade: fanBladeMaterial,
          boosterBlade: M("fan", 0xc3cad4, 0.22),
          hub: M("fan", 0x646c78, 0.34, brushed),
          disc: M("fan", 0x8a919d, 0.28, brushed),
          stator: M("fan", 0x8d96a3, 0.34, brushed),
          gearSteel: M("fan", 0xc4cad3, 0.2),
          gearBronze: M("fan", 0xa17b49, 0.3),
          gearCase: M("fan", 0x6f7782, 0.42, brushed),
          collar: paint("fan", livery.accent),
        };
        break;
      case "lpc": {
        const isIp = visual.key === "three-spool";
        set = {
          blade: M("lpc", 0xc0c8d3, 0.22),
          hub: M("lpc", 0x5b6470, 0.34, brushed),
          disc: M("lpc", 0x7f8896, 0.28, brushed),
          stator: M("lpc", 0x8d96a3, 0.34),
          casing: M("lpc", 0x98a2af, 0.38, brushed),
          collar: paint("lpc", isIp ? 0x14a69c : livery.accent),
        };
        break;
      }
      case "combustor":
        set = {
          casing: M("combustor", 0x7d746a, 0.4, brushed),
          casingInner: M("combustor", 0x4b4038, 0.55),
          liner: M("combustor", 0xc0986c, 0.34, brushed),
          linerHot: M("combustor", 0xd9a266, 0.36),
          nozzle: M("combustor", 0xc7a15b, 0.26),
          collar: paint("combustor", livery.accent),
        };
        break;
      case "hpt":
        set = {
          blade: M("hpt", 0xd0a36e, 0.26, brushed),
          hub: M("hpt", 0x6b5b4f, 0.36, brushed),
          disc: M("hpt", 0x8d7866, 0.3, brushed),
          stator: M("hpt", 0xb08d68, 0.32),
          casing: M("hpt", 0xb0916f, 0.38, brushed),
          collar: paint("hpt", livery.accent2),
        };
        break;
      case "ipt":
        set = {
          blade: M("ipt", 0xc9a67a, 0.26, brushed),
          hub: M("ipt", 0x5c5e68, 0.36, brushed),
          disc: M("ipt", 0x867a70, 0.3, brushed),
          stator: M("ipt", 0xb3916d, 0.32),
          casing: M("ipt", 0xa58c70, 0.38, brushed),
          collar: paint("ipt", 0x14a69c),
        };
        break;
      case "lpt":
        set = {
          blade: M("lpt", 0xb9c2ce, 0.24, brushed),
          hub: M("lpt", 0x555d6a, 0.34, brushed),
          disc: M("lpt", 0x7a8390, 0.28, brushed),
          stator: M("lpt", 0x8a93a0, 0.34),
          casing: M("lpt", 0x96a0ad, 0.38, brushed),
          collar: paint("lpt", livery.accent2),
        };
        break;
      default: // hpc
        set = {
          blade: M("hpc", 0xc4cbd6, 0.21),
          hub: M("hpc", 0x56606c, 0.34, brushed),
          disc: M("hpc", 0x7c8592, 0.28, brushed),
          stator: M("hpc", 0x87909d, 0.34),
          casing: M("hpc", 0x939dab, 0.38, brushed),
          collar: paint("hpc", livery.accent2),
        };
    }
    moduleSets[id] = set;
    return set;
  }

  /* -------------------------- shared materials -------------------------- */
  const cutFaceMat = S(0xc2c8d0, 0.34, 0.9, DS);
  const lipMat = S(0xe6e9ee, 0.09, 1.0, { ...DS, envMapIntensity: 1.3 });
  const chromeMat = S(0xdde1e7, 0.12, 1.0);
  const steelMat = S(0x9fa6b0, 0.32, 1.0, { roughnessMap: textures.brushed });
  const darkSteelMat = S(0x454c57, 0.42, 0.95, DS);
  const brassMat = S(0xc7a15b, 0.26, 1.0);
  const pipeMat = S(0x7e8793, 0.46, 0.8);
  const cowlSkinMat = P(livery.skin, 0.4, 0.06, {
    roughnessMap: textures.brushed,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    side: THREE.DoubleSide,
  });
  const cowlBandMat = P(livery.accent, 0.3, 0.12, {
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    side: THREE.DoubleSide,
  });
  const cowlBand2Mat = P(livery.accent2, 0.32, 0.15, {
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    side: THREE.DoubleSide,
  });
  const cowlInnerMat = S(0x1d222a, 0.52, 0.5, { map: textures.liner, side: THREE.DoubleSide });
  const nozzleMat = S(0x878d97, 0.4, 1.0, { ...brushed, ...DS });
  const nozzleInnerMat = S(0x3a4049, 0.56, 0.9, DS);
  const coreCowlMat = S(0x969ca6, 0.4, 1.0, { ...brushed, ...DS });
  const coreCowlInnerMat = S(0x3f454f, 0.56, 0.88, { map: textures.liner, side: THREE.DoubleSide });
  const standMat = P(0x1a212c, 0.34, 0.86, { clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide });
  const standAccentMat = P(livery.accent, 0.34, 0.4, {
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
    emissive: livery.accent,
    emissiveIntensity: 0.12,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.shadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  trackMat(shadowMat);
  const plaqueMat = new THREE.MeshBasicMaterial({
    map: plaqueMap,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  trackMat(plaqueMat);

  /* ------------------------------ groups -------------------------------- */
  const root = new THREE.Group();
  const statics = new THREE.Group();
  const fanRotor = new THREE.Group();
  const midRotor = new THREE.Group();
  const coreRotor = new THREE.Group();
  root.add(statics, fanRotor, midRotor, coreRotor);
  const stage = new THREE.Group();
  const dummy = new THREE.Object3D();

  function register(mesh, componentId) {
    mesh.userData.componentId = componentId;
    pickables.push(mesh);
    return mesh;
  }
  function registerShell(group, componentId) {
    group.userData.shellMeshes.forEach((mesh) => register(mesh, componentId));
    return group;
  }
  function addShell(parent, options) {
    const shell = thickShell(options);
    shell.userData.shellMeshes.forEach((mesh) => mesh.geometry && track(mesh.geometry));
    parent.add(shell);
    return shell;
  }

  /* ------------------------ cowl, lip and livery ------------------------ */
  const xLip = fanX - 0.66;
  const cowlStart = xLip + 0.1;
  const Rt = cowl.inner + cowl.thickness;
  const nozzleS = cowl.nozzleStart;
  const nozzleE = cowl.nozzleEnd;
  const exitR = cowl.nozzleExit;

  const compositeProfile = [
    [cowlStart, Rt + 0.004, cowl.inner + 0.004],
    [fanX + 0.3, Rt + 0.02, cowl.inner + 0.02],
    [-1.1, Rt + 0.02, cowl.inner + 0.012],
    [nozzleS, Rt - 0.03, cowl.inner - 0.04],
  ];
  const compositeOuter = compositeProfile.map(([x, ro]) => [x, ro]);
  addShell(root, {
    profile: compositeProfile,
    phiStart: PHI0,
    phiLength: PHI_LEN,
    outerMaterial: cowlSkinMat,
    innerMaterial: cowlInnerMat,
    capMaterial: cutFaceMat,
    segments: 96,
  });

  const nozzleProfile = [
    [nozzleS + 0.02, Rt - 0.036, cowl.inner - 0.046],
    [
      lerp(nozzleS, nozzleE, 0.45),
      lerp(Rt - 0.03, exitR + 0.07, 0.4),
      lerp(cowl.inner - 0.04, exitR + 0.005, 0.42),
    ],
    [nozzleE, exitR + 0.06, exitR - 0.012],
  ];
  addShell(root, {
    profile: nozzleProfile,
    phiStart: PHI0,
    phiLength: PHI_LEN,
    outerMaterial: nozzleMat,
    innerMaterial: nozzleInnerMat,
    capMaterial: cutFaceMat,
    segments: 84,
  });

  // Painted livery band + thin pinstripe just outside the composite skin.
  const [band0, band1] = livery.band;
  const bandProfile = [
    [band0, sampleProfile(compositeOuter, band0) + 0.006, sampleProfile(compositeOuter, band0) - 0.012],
    [band1, sampleProfile(compositeOuter, band1) + 0.006, sampleProfile(compositeOuter, band1) - 0.012],
  ];
  addShell(root, {
    profile: bandProfile,
    phiStart: PHI0,
    phiLength: PHI_LEN,
    outerMaterial: cowlBandMat,
    innerMaterial: cowlBandMat,
    capMaterial: cowlBandMat,
    segments: 96,
    endCaps: false,
  });
  const pin0 = band0 - 0.1;
  const pin1 = band0 - 0.055;
  const pinProfile = [
    [pin0, sampleProfile(compositeOuter, pin0) + 0.005, sampleProfile(compositeOuter, pin0) - 0.012],
    [pin1, sampleProfile(compositeOuter, pin1) + 0.005, sampleProfile(compositeOuter, pin1) - 0.012],
  ];
  addShell(root, {
    profile: pinProfile,
    phiStart: PHI0,
    phiLength: PHI_LEN,
    outerMaterial: cowlBand2Mat,
    innerMaterial: cowlBand2Mat,
    capMaterial: cowlBand2Mat,
    segments: 96,
    endCaps: false,
  });

  // Polished inlet lip.
  const lipProfile = [
    [cowl.inner + 0.004, xLip + 0.12],
    [cowl.inner - 0.012, xLip + 0.045],
    [cowl.inner + 0.012, xLip - 0.032],
    [cowl.inner + 0.064, xLip - 0.064],
    [Rt - 0.02, xLip - 0.042],
    [Rt + 0.016, xLip + 0.02],
    [Rt + 0.022, xLip + 0.12],
  ];
  const lip = new THREE.Mesh(track(latheX(lipProfile, 96, PHI0, PHI_LEN)), lipMat);
  root.add(lip);

  // Anti-ice / trim line behind the lip.
  const trim = new THREE.Mesh(track(latheX([[Rt + 0.026, xLip + 0.13], [Rt + 0.026, xLip + 0.17]], 96, PHI0, PHI_LEN)), chromeMat);
  root.add(trim);

  /* ------------------------------- fan ---------------------------------- */
  const spinner = fan.spinner;
  const spinnerX1 = fanX - 0.14;
  const spinnerX0 = spinnerX1 - spinner.length;
  const spinProfile = [];
  for (let i = 0; i <= 18; i += 1) {
    const s = i / 18;
    const r = Math.max(0.012, spinner.base * Math.pow(Math.sin((s * Math.PI) / 2), 0.86));
    spinProfile.push([r, lerp(spinnerX0, spinnerX1, s)]);
  }
  const spinnerMat = moduleMaterial(
    "fan",
    P(0xffffff, 0.24, 0.45, {
      map: textures.swirl,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.2,
    }),
  );
  const spinnerMesh = register(new THREE.Mesh(track(latheX(spinProfile, 64)), spinnerMat), "fan");
  fanRotor.add(spinnerMesh);
  const spinnerRing = ringX(spinner.base + 0.014, 0.022, spinnerX1 + 0.02, chromeMat, { tubularSegments: 64 });
  track(spinnerRing.geometry);
  fanRotor.add(spinnerRing);

  const fanSet = setFor("fan");
  const fanHub = register(cylinderX(spinner.base * 0.98, 0.46, 0.36, fanX + 0.02, fanSet.disc, 40), "fan");
  track(fanHub.geometry);
  fanRotor.add(fanHub);
  const fanHubBand = ringX(0.468, 0.02, fanX + 0.2, fanSet.collar);
  track(fanHubBand.geometry);
  fanRotor.add(fanHubBand);

  const fanHubR = 0.44;
  const fanGeometry = track(
    bladeGeometry({
      span: fan.radius - fanHubR,
      rootChord: fan.chord[0],
      tipChord: fan.chord[1],
      rootStagger: fan.stagger[0] * DEG,
      tipStagger: fan.stagger[1] * DEG,
      thickness: fan.thickness,
      tipThickness: fan.thickness * 0.5,
      camber: 0.055,
      sweep: fan.sweep,
      lean: fan.lean,
      rootY: fanHubR,
      radialSegs: 11,
      chordSegs: 10,
    }),
  );
  const fanBlades = register(new THREE.InstancedMesh(fanGeometry, fanSet.blade, fan.blades), "fan");
  for (let b = 0; b < fan.blades; b += 1) {
    dummy.position.set(fanX, 0, 0);
    dummy.rotation.set((b / fan.blades) * TAU, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fanBlades.setMatrixAt(b, dummy.matrix);
  }
  fanBlades.instanceMatrix.needsUpdate = true;
  fanBlades.computeBoundingSphere();
  fanRotor.add(fanBlades);

  /* --------------------------- core cowl + OGVs ------------------------- */
  const coreStart = cowl.coreStart;
  const coreEnd = cowl.coreEnd;
  const coreProfile = [
    [coreStart, 1.25 * k, 1.17 * k],
    [-1.15, 1.24 * k, 1.16 * k],
    [0.0, 1.16 * k, 1.08 * k],
    [1.2, 1.07 * k, 1.0 * k],
    [2.2, 0.99 * k, 0.93 * k],
    [coreEnd, 0.88 * k, 0.82 * k],
  ];
  addShell(root, {
    profile: coreProfile,
    phiStart: CORE_PHI0,
    phiLength: CORE_LEN,
    outerMaterial: coreCowlMat,
    innerMaterial: coreCowlInnerMat,
    capMaterial: cutFaceMat,
    segments: 76,
  });
  const splitterRing = ringX(1.258 * k, 0.042, coreStart + 0.015, lipMat, { tubularSegments: 84 });
  track(splitterRing.geometry);
  root.add(splitterRing);
  const splitterBand = ringX(1.268 * k, 0.013, coreStart + 0.1, standAccentMat, { tubularSegments: 84 });
  track(splitterBand.geometry);
  root.add(splitterBand);

  const ogvX = coreStart + 0.3;
  const ogvCount = 18;
  const ogvHub = 1.262 * k;
  const ogvTip = cowl.inner - 0.025;
  const ogvGeo = track(
    bladeGeometry({
      span: ogvTip - ogvHub,
      rootChord: 0.36,
      tipChord: 0.3,
      rootStagger: 0.34,
      tipStagger: 0.24,
      thickness: 0.075,
      tipThickness: 0.05,
      camber: 0.06,
      sweep: 0.02,
      lean: 0,
      rootY: ogvHub,
      radialSegs: 4,
      chordSegs: 5,
    }),
  );
  const ogvMat = M("fan", 0x8e97a4, 0.34, brushed);
  const ogvs = register(new THREE.InstancedMesh(ogvGeo, ogvMat, ogvCount), "fan");
  for (let i = 0; i < ogvCount; i += 1) {
    const a = PHI0 + Math.PI / 2 + ((i + 0.5) / ogvCount) * PHI_LEN;
    dummy.position.set(ogvX, 0, 0);
    dummy.rotation.set(a, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ogvs.setMatrixAt(i, dummy.matrix);
  }
  ogvs.instanceMatrix.needsUpdate = true;
  ogvs.computeBoundingSphere();
  statics.add(ogvs);

  /* ------------------------------- shafts ------------------------------- */
  const lpEnd = visual.exhaust.x0 + 0.15;
  const lpStart = fanX + 0.1;
  const lpShaft = cylinderX(0.062, 0.062, lpEnd - lpStart, (lpStart + lpEnd) / 2, darkSteelMat, 20);
  track(lpShaft.geometry);
  root.add(lpShaft);
  const hpStart = visual.hpc.x0 - 0.25;
  const hpEnd = visual.hpt.x1 + 0.1;
  const hpShaft = cylinderX(0.13, 0.13, hpEnd - hpStart, (hpStart + hpEnd) / 2, steelMat, 26);
  track(hpShaft.geometry);
  root.add(hpShaft);
  if (visual.ipt) {
    const ipStart = visual.lpc.x0 - 0.12;
    const ipEnd = visual.ipt.x1 + 0.08;
    const ipShaft = cylinderX(0.095, 0.095, ipEnd - ipStart, (ipStart + ipEnd) / 2, brassMat, 24);
    track(ipShaft.geometry);
    root.add(ipShaft);
  }

  /* -------------------------- bladed modules ---------------------------- */
  function stageTipAt(spec, x) {
    const n = spec.stages;
    if (n <= 1) return spec.tip[1];
    const f = Math.min(1, Math.max(0, (x - spec.x0) / (spec.x1 - spec.x0 || 1)));
    return lerp(spec.tip[0], spec.tip[1], f);
  }

  function addBladedModule({ spec, kind, rotor, componentId }) {
    const compId = componentId || spec.component;
    const set = setFor(compId);
    const n = spec.stages;
    const turbine = kind === "turbine";
    const xs = [];
    for (let i = 0; i < n; i += 1) xs.push(n === 1 ? (spec.x0 + spec.x1) / 2 : lerp(spec.x0, spec.x1, i / (n - 1)));
    const step = n > 1 ? (spec.x1 - spec.x0) / (n - 1) : 0.24;
    const bladeMat = spec.bladeMaterial === "booster" && set.boosterBlade ? set.boosterBlade : set.blade;

    xs.forEach((x, i) => {
      const f = n === 1 ? 0 : i / (n - 1);
      const hubR = lerp(spec.hub[0], spec.hub[1], f);
      const tipR = lerp(spec.tip[0], spec.tip[1], f);
      const chord = lerp(spec.chord[0], spec.chord[1], f);
      const stagger = lerp(spec.stagger[0], spec.stagger[1], f) * DEG;
      const count = Math.round(spec.blades + i * (turbine ? 2 : 1.2));
      const geo = track(
        bladeGeometry({
          span: tipR - hubR,
          rootChord: chord * 1.08,
          tipChord: chord * 0.82,
          rootStagger: stagger,
          tipStagger: stagger + (turbine ? 0.18 : 0.26),
          thickness: turbine ? 0.16 : 0.085,
          tipThickness: turbine ? 0.105 : 0.048,
          camber: turbine ? 0.095 : 0.055,
          sweep: turbine ? 0.012 : 0.018 + 0.02 * f,
          lean: turbine ? 0 : 0.015,
          rootY: hubR,
          radialSegs: turbine ? 5 : 4,
          chordSegs: turbine ? 6 : 5,
        }),
      );
      const inst = register(new THREE.InstancedMesh(geo, bladeMat, count), compId);
      for (let b = 0; b < count; b += 1) {
        dummy.position.set(x, 0, 0);
        dummy.rotation.set((b / count) * TAU + i * 0.31, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(b, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      rotor.add(inst);

      const dw = turbine ? 0.055 : 0.042;
      const rim = hubR + 0.035;
      const discGeo = track(
        latheX(
          [
            [0.145, x - dw],
            [rim - 0.02, x - dw * 0.85],
            [rim, x - dw * 0.45],
            [rim, x + dw * 0.45],
            [rim - 0.02, x + dw * 0.85],
            [0.145, x + dw],
          ],
          26,
        ),
      );
      const disc = register(new THREE.Mesh(discGeo, set.disc), compId);
      rotor.add(disc);
    });

    const drumPts = [];
    const xA = xs[0] - 0.1;
    const xB = xs[n - 1] + 0.1;
    drumPts.push([spec.hub[0] * 0.8, xA]);
    for (let i = 0; i < n; i += 1) {
      const f = n === 1 ? 0 : i / (n - 1);
      drumPts.push([lerp(spec.hub[0], spec.hub[1], f) * 0.86, xs[i]]);
    }
    drumPts.push([spec.hub[1] * 0.8, xB]);
    const drum = register(new THREE.Mesh(track(latheX(drumPts, 30)), set.hub), compId);
    rotor.add(drum);

    const statorXs = [];
    if (turbine) {
      xs.forEach((x) => statorXs.push(x - step * 0.48));
    } else {
      for (let i = 0; i < n - 1; i += 1) statorXs.push((xs[i] + xs[i + 1]) / 2);
    }
    statorXs.forEach((sx, i) => {
      const f = n === 1 ? 0 : Math.min(1, Math.max(0, (sx - spec.x0) / (spec.x1 - spec.x0 || 1)));
      const hubR = lerp(spec.hub[0], spec.hub[1], f);
      const tipR = lerp(spec.tip[0], spec.tip[1], f);
      const chord = lerp(spec.chord[0], spec.chord[1], f) * (turbine ? 0.78 : 0.7);
      const stagger = Math.max(0.15, lerp(spec.stagger[0], spec.stagger[1], f) * DEG - (turbine ? 0.26 : 0.34));
      const count = Math.max(12, Math.round(spec.blades + i * 1.2 + (turbine ? 6 : -3)));
      const geo = track(
        bladeGeometry({
          span: tipR - hubR + 0.01,
          rootChord: chord,
          tipChord: chord * 0.88,
          rootStagger: stagger,
          tipStagger: stagger + (turbine ? 0.2 : 0.16),
          thickness: turbine ? 0.15 : 0.08,
          tipThickness: turbine ? 0.11 : 0.055,
          camber: turbine ? 0.12 : 0.075,
          sweep: 0.01,
          lean: 0,
          rootY: hubR,
          radialSegs: 4,
          chordSegs: turbine ? 5 : 4,
        }),
      );
      const inst = register(new THREE.InstancedMesh(geo, set.stator, count), compId);
      for (let b = 0; b < count; b += 1) {
        dummy.position.set(sx, 0, 0);
        dummy.rotation.set((b / count) * TAU + i * 0.37, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(b, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      statics.add(inst);
    });

    const c0 = xs[0] - 0.075;
    const c1 = xs[n - 1] + 0.075;
    const rAt = (x) => stageTipAt(spec, Math.min(spec.x1, Math.max(spec.x0, x)));
    const midX = lerp(c0, c1, 0.5);
    const caseProfile = [
      [c0, rAt(c0) + 0.082, rAt(c0) + 0.03],
      [midX, rAt(midX) + 0.09, rAt(midX) + 0.034],
      [c1, rAt(c1) + 0.086, rAt(c1) + 0.032],
    ];
    const casing = addShell(statics, {
      profile: caseProfile,
      phiStart: CASE_PHI0,
      phiLength: CASE_LEN,
      outerMaterial: set.casing,
      innerMaterial: set.casing,
      capMaterial: set.casing,
      segments: 64,
      capSegments: 12,
    });
    registerShell(casing, compId);

    [0, 1].forEach((end) => {
      const cx = end === 0 ? c0 : c1;
      const flange = ringX(rAt(cx) + 0.096, 0.021, cx, steelMat, { tubularSegments: 72 });
      track(flange.geometry);
      statics.add(flange);
    });
  }

  /* ------------------------------ combustor ----------------------------- */
  function addCombustor(spec) {
    const compId = "combustor";
    const set = setFor(compId);
    const { x0, x1, outer, inner } = spec;
    const len = x1 - x0;
    const midR = (outer + inner) / 2;
    const caseOuter = outer + 0.085;

    const casingProfile = [
      [x0 - 0.12, caseOuter + 0.005, caseOuter - 0.035],
      [x0 + len * 0.45, caseOuter + 0.02, caseOuter - 0.018],
      [x1 + 0.12, caseOuter - 0.01, caseOuter - 0.05],
    ];
    const casing = addShell(statics, {
      profile: casingProfile,
      phiStart: COMB_PHI0,
      phiLength: COMB_LEN,
      outerMaterial: set.casing,
      innerMaterial: set.casingInner,
      capMaterial: set.casing,
      segments: 72,
      capSegments: 14,
    });
    registerShell(casing, compId);

    const linerOuter = [
      [x0 + 0.075, outer - 0.012, outer - 0.042],
      [x0 + len * 0.5, outer + 0.008, outer - 0.026],
      [x1 - 0.03, outer - 0.035, outer - 0.075],
    ];
    addShell(statics, {
      profile: linerOuter,
      phiStart: COMB_PHI0,
      phiLength: COMB_LEN,
      outerMaterial: set.liner,
      innerMaterial: set.linerHot,
      capMaterial: set.liner,
      segments: 68,
      capSegments: 12,
      endCaps: false,
    });
    const linerInner = [
      [x0 + 0.08, inner + 0.045, inner + 0.008],
      [x0 + len * 0.5, inner + 0.028, inner - 0.008],
      [x1 - 0.04, inner, inner - 0.035],
    ];
    addShell(statics, {
      profile: linerInner,
      phiStart: COMB_PHI0,
      phiLength: COMB_LEN,
      outerMaterial: set.linerHot,
      innerMaterial: set.liner,
      capMaterial: set.liner,
      segments: 64,
      capSegments: 12,
      endCaps: false,
    });

    const domeGeo = track(
      latheX(
        [
          [inner + 0.02, x0 + 0.095],
          [lerp(inner, outer, 0.3), x0 + 0.015],
          [midR + 0.02, x0 - 0.012],
          [lerp(inner, outer, 0.78), x0 + 0.03],
          [outer - 0.03, x0 + 0.1],
        ],
        60,
        COMB_PHI0,
        COMB_LEN,
      ),
    );
    const dome = register(new THREE.Mesh(domeGeo, set.liner), compId);
    statics.add(dome);

    const flameX = x0 + len * 0.52;
    const flameCoreMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffc16a,
        emissive: 0xff7a1f,
        emissiveIntensity: 2.4,
        roughness: 0.45,
        metalness: 0,
        transparent: true,
        opacity: 0.95,
      }),
    );
    flameCoreMat.userData.baseGlow = 2.4;
    flameCoreMat.userData.glowScale = 1.0;
    flameCoreMat.userData.glowGain = 0.6;
    glowMaterials.push(flameCoreMat);
    const f1 = ringX(midR - 0.02, 0.07, flameX, flameCoreMat, { radialSegments: 12, tubularSegments: 88 });
    track(f1.geometry);
    statics.add(f1);
    const f2 = ringX(midR - 0.02, 0.038, x0 + len * 0.32, flameCoreMat, { radialSegments: 10, tubularSegments: 80 });
    track(f2.geometry);
    statics.add(f2);

    const flameGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff8a36,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    flameGlowMat.userData.baseGlow = 0.34;
    flameGlowMat.userData.glowScale = 1.0;
    flameGlowMat.userData.glowGain = 0.5;
    flameGlowMat.userData.isOpacity = true;
    glowMaterials.push(flameGlowMat);
    const glowRing = ringX(midR - 0.02, 0.15, flameX, flameGlowMat, { radialSegments: 14, tubularSegments: 88 });
    track(glowRing.geometry);
    glowRing.renderOrder = 4;
    statics.add(glowRing);

    const spriteMat = trackMat(
      new THREE.SpriteMaterial({
        map: textures.flame,
        color: 0xffb066,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.82,
      }),
    );
    spriteMat.userData.baseGlow = 0.82;
    spriteMat.userData.glowScale = 1.0;
    spriteMat.userData.isOpacity = true;
    glowMaterials.push(spriteMat);
    for (let i = 0; i < 5; i += 1) {
      const phi = -0.36 * Math.PI + (i / 4) * 0.52 * Math.PI;
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.set(flameX + (i % 2 ? 0.05 : -0.035), -Math.sin(phi) * midR, Math.cos(phi) * midR);
      const scale = (0.3 + (i % 3) * 0.06) * spec.flame;
      sprite.scale.set(scale, scale, 1);
      sprite.renderOrder = 5;
      statics.add(sprite);
    }

    const stemGeo = track(new THREE.CylinderGeometry(0.015, 0.022, 0.3, 8).rotateZ(-Math.PI / 2));
    const tipGeo = track(new THREE.CylinderGeometry(0.03, 0.038, 0.085, 10).rotateZ(-Math.PI / 2));
    const stems = register(new THREE.InstancedMesh(stemGeo, set.nozzle, spec.nozzles), compId);
    const tips = register(new THREE.InstancedMesh(tipGeo, set.nozzle, spec.nozzles), compId);
    for (let i = 0; i < spec.nozzles; i += 1) {
      const a = (i / spec.nozzles) * TAU + 0.1;
      dummy.position.set(x0 - 0.1, Math.cos(a) * midR, Math.sin(a) * midR);
      dummy.rotation.set(a, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stems.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x0 + 0.09, Math.cos(a) * midR, Math.sin(a) * midR);
      dummy.updateMatrix();
      tips.setMatrixAt(i, dummy.matrix);
    }
    stems.instanceMatrix.needsUpdate = true;
    tips.instanceMatrix.needsUpdate = true;
    stems.computeBoundingSphere();
    tips.computeBoundingSphere();
    statics.add(stems, tips);

    const manifold = ringX(caseOuter + 0.03, 0.022, x0 - 0.3, chromeMat, { tubularSegments: 84 });
    track(manifold.geometry);
    statics.add(manifold);
    const manifold2 = ringX(caseOuter + 0.01, 0.014, x0 - 0.22, brassMat, { tubularSegments: 84 });
    track(manifold2.geometry);
    statics.add(manifold2);
    const collar = ringX(caseOuter + 0.004, 0.02, x0 - 0.04, set.collar, { tubularSegments: 80 });
    track(collar.geometry);
    statics.add(collar);
    return { midR, caseOuter };
  }

  /* ------------------------ reduction gearbox --------------------------- */
  function addGearbox(g) {
    const set = setFor("fan");
    const x0 = g.x - g.length / 2;
    const x1 = g.x + g.length / 2;
    const R = g.radius;
    const housing = addShell(statics, {
      profile: [
        [x0, R + 0.035, R - 0.025],
        [x1, R + 0.015, R - 0.045],
      ],
      phiStart: 0.26 * Math.PI,
      phiLength: 1.2 * Math.PI,
      outerMaterial: set.gearCase,
      innerMaterial: set.gearCase,
      capMaterial: set.gearCase,
      segments: 64,
      capSegments: 12,
    });
    registerShell(housing, "fan");
    [x0, x1].forEach((fx, idx) => {
      const flange = ringX(idx === 0 ? R + 0.04 : R + 0.02, 0.034, fx, chromeMat, { tubularSegments: 72 });
      track(flange.geometry);
      statics.add(flange);
    });
    const band = ringX(R + 0.03, 0.016, x0 + 0.1, set.collar, { tubularSegments: 72 });
    track(band.geometry);
    statics.add(band);

    const gearX = g.x;
    const sun = register(cylinderX(0.17, 0.17, g.length - 0.04, gearX, set.gearSteel, 26), "fan");
    track(sun.geometry);
    fanRotor.add(sun);
    const sunTeeth = new THREE.InstancedMesh(track(new THREE.BoxGeometry(g.length - 0.08, 0.055, 0.05)), set.gearSteel, 16);
    register(sunTeeth, "fan");
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * TAU;
      dummy.position.set(gearX, Math.cos(a) * 0.185, Math.sin(a) * 0.185);
      dummy.rotation.set(a, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sunTeeth.setMatrixAt(i, dummy.matrix);
    }
    sunTeeth.instanceMatrix.needsUpdate = true;
    sunTeeth.computeBoundingSphere();
    fanRotor.add(sunTeeth);

    const ringGearGeo = track(
      latheX(
        [
          [0.63, gearX - 0.13],
          [0.745, gearX - 0.13],
          [0.745, gearX + 0.13],
          [0.63, gearX + 0.13],
          [0.63, gearX - 0.13],
        ],
        48,
      ),
    );
    const ringGear = register(new THREE.Mesh(ringGearGeo, set.gearBronze), "fan");
    fanRotor.add(ringGear);
    const ringTeeth = new THREE.InstancedMesh(track(new THREE.BoxGeometry(0.24, 0.05, 0.046)), set.gearBronze, 44);
    register(ringTeeth, "fan");
    for (let i = 0; i < 44; i += 1) {
      const a = (i / 44) * TAU;
      dummy.position.set(gearX, Math.cos(a) * 0.625, Math.sin(a) * 0.625);
      dummy.rotation.set(a, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ringTeeth.setMatrixAt(i, dummy.matrix);
    }
    ringTeeth.instanceMatrix.needsUpdate = true;
    ringTeeth.computeBoundingSphere();
    fanRotor.add(ringTeeth);

    const planetCount = g.planets || 4;
    const rc = 0.4;
    for (let p = 0; p < planetCount; p += 1) {
      const ap = (p / planetCount) * TAU + 0.35;
      const planetGroup = new THREE.Group();
      planetGroup.position.set(0, Math.cos(ap) * rc, Math.sin(ap) * rc);
      const body = register(cylinderX(0.175, 0.175, g.length - 0.1, gearX, set.gearSteel, 24), "fan");
      track(body.geometry);
      planetGroup.add(body);
      const pin = new THREE.Mesh(track(new THREE.CylinderGeometry(0.048, 0.048, g.length + 0.03, 14).rotateZ(-Math.PI / 2)), chromeMat);
      pin.position.x = gearX;
      planetGroup.add(pin);
      const teeth = new THREE.InstancedMesh(track(new THREE.BoxGeometry(g.length - 0.14, 0.048, 0.046)), set.gearSteel, 12);
      register(teeth, "fan");
      for (let b = 0; b < 12; b += 1) {
        const a = (b / 12) * TAU;
        dummy.position.set(gearX, Math.cos(a) * 0.19, Math.sin(a) * 0.19);
        dummy.rotation.set(a, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        teeth.setMatrixAt(b, dummy.matrix);
        // Local to the planet carrier; the group offsets it around the sun.
      }
      teeth.instanceMatrix.needsUpdate = true;
      teeth.computeBoundingSphere();
      planetGroup.add(teeth);
      fanRotor.add(planetGroup);
    }
    const carrier = register(cylinderX(0.52, 0.52, 0.035, x1 + 0.035, set.gearBronze, 30), "fan");
    track(carrier.geometry);
    fanRotor.add(carrier);
  }

  /* -------------------------- assemble the core ------------------------- */
  let combInfo = null;
  if (visual.gearbox) {
    addGearbox(visual.gearbox);
  }
  if (visual.booster) {
    addBladedModule({ spec: { ...visual.booster, bladeMaterial: "booster" }, kind: "compressor", rotor: fanRotor });
  }
  if (visual.lpc) {
    addBladedModule({
      spec: visual.lpc,
      kind: "compressor",
      rotor: visual.key === "three-spool" ? midRotor : fanRotor,
    });
  }
  addBladedModule({ spec: visual.hpc, kind: "compressor", rotor: coreRotor });
  combInfo = addCombustor(visual.combustor);
  void combInfo;
  addBladedModule({ spec: visual.hpt, kind: "turbine", rotor: coreRotor });
  if (visual.ipt) {
    addBladedModule({ spec: visual.ipt, kind: "turbine", rotor: midRotor });
  }
  // The LP turbine drives the fan through the LP spool, so it belongs to the fan rotor.
  addBladedModule({ spec: visual.lpt, kind: "turbine", rotor: fanRotor });

  /* ------------------------------- exhaust ------------------------------ */
  const ex = visual.exhaust;
  const lptComp = visual.lpt.component;
  const exhaustMat = moduleMaterial(
    lptComp,
    S(0xffffff, 0.4, 1.0, { map: textures.heat, side: THREE.DoubleSide, envMapIntensity: 1.1 }),
  );
  const exLen = ex.x1 - ex.x0;
  const plugProfile = [
    [ex.radius * 0.72, ex.x0],
    [ex.radius * 0.68, ex.x0 + 0.26 * exLen],
    [ex.radius * 0.5, ex.x0 + 0.6 * exLen],
    [ex.radius * 0.22, ex.x1 - 0.07 * exLen],
    [0.012, ex.x1],
  ];
  const plug = register(new THREE.Mesh(track(latheX(plugProfile, 56)), exhaustMat), lptComp);
  statics.add(plug);
  const plugTrim = ringX(ex.radius * 0.72 + 0.004, 0.02, ex.x0 + 0.014, chromeMat, { tubularSegments: 72 });
  track(plugTrim.geometry);
  statics.add(plugTrim);

  const nzX0 = visual.lpt.x1 + 0.14;
  const nzX1 = ex.x0 + 0.18 * exLen;
  const nzR0 = visual.lpt.tip[1] + 0.085;
  const nzR1 = ex.radius * 0.99;
  const exitProfile = [
    [nzX0, nzR0, nzR0 - 0.05],
    [lerp(nzX0, nzX1, 0.55), lerp(nzR0, nzR1, 0.55), lerp(nzR0, nzR1, 0.55) - 0.052],
    [nzX1, nzR1, nzR1 - 0.055],
  ];
  addShell(statics, {
    profile: exitProfile,
    phiStart: 0,
    phiLength: TAU,
    outerMaterial: nozzleMat,
    innerMaterial: nozzleInnerMat,
    capMaterial: cutFaceMat,
    segments: 84,
    cutSides: false,
  });
  const exBand = ringX(nzR0 + 0.004, 0.013, nzX0 + 0.055, standAccentMat, { tubularSegments: 84 });
  track(exBand.geometry);
  statics.add(exBand);

  if (ex.chevrons) {
    const n = ex.chevronCount || 14;
    const half = (TAU / n) * 0.47;
    const depth = ex.chevronDepth || 0.24;
    const positions = [];
    const indices = [];
    const xb = nzX1 - 0.015;
    for (let i = 0; i < n; i += 1) {
      const a = ((i + 0.5) / n) * TAU;
      const p1 = [xb, Math.cos(a - half) * (nzR1 + 0.004), Math.sin(a - half) * (nzR1 + 0.004)];
      const p2 = [xb, Math.cos(a + half) * (nzR1 + 0.004), Math.sin(a + half) * (nzR1 + 0.004)];
      const p3 = [xb + depth, Math.cos(a) * (nzR1 - 0.075), Math.sin(a) * (nzR1 - 0.075)];
      const base = positions.length / 3;
      positions.push(...p1, ...p2, ...p3);
      indices.push(base, base + 1, base + 2);
    }
    const chevronGeo = track(new THREE.BufferGeometry());
    chevronGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    chevronGeo.setIndex(indices);
    chevronGeo.computeVertexNormals();
    const petals = register(new THREE.Mesh(chevronGeo, exhaustMat), lptComp);
    statics.add(petals);
  }

  // Turbine rear-frame struts inside the exhaust shroud.
  const strutHub = ex.radius * 0.58;
  const strutTip = nzR1 - 0.055;
  const strutGeo = track(
    bladeGeometry({
      span: strutTip - strutHub,
      rootChord: 0.2,
      tipChord: 0.16,
      rootStagger: 0.1,
      tipStagger: 0.14,
      thickness: 0.12,
      tipThickness: 0.09,
      camber: 0.04,
      rootY: strutHub,
      radialSegs: 3,
      chordSegs: 4,
    }),
  );
  const struts = new THREE.InstancedMesh(strutGeo, darkSteelMat, 12);
  for (let i = 0; i < 12; i += 1) {
    dummy.position.set(nzX1 - 0.11, 0, 0);
    dummy.rotation.set((i / 12) * TAU, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    struts.setMatrixAt(i, dummy.matrix);
  }
  struts.instanceMatrix.needsUpdate = true;
  struts.computeBoundingSphere();
  statics.add(struts);

  const exGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff7a2a,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  exGlowMat.userData.baseGlow = 0.2;
  exGlowMat.userData.glowScale = 1.0;
  exGlowMat.userData.glowGain = 0.5;
  exGlowMat.userData.isOpacity = true;
  glowMaterials.push(exGlowMat);
  const exGlow = ringX(visual.lpt.tip[1] * 0.82, 0.06, nzX0 + 0.09, exGlowMat, { radialSegments: 10, tubularSegments: 72 });
  track(exGlow.geometry);
  statics.add(exGlow);

  /* ---------------------------- accessories ----------------------------- */
  const accX = visual.hpc.x0 - 0.24;
  const accR = 1.06 * k;
  const accY = -Math.sin(0.34 * Math.PI) * accR - 0.12;
  const accZ = Math.cos(0.34 * Math.PI) * accR + 0.08;
  const accessoryMat = S(0x8c95a1, 0.36, 1.0, { ...brushed, ...DS });
  const pump1 = cylinderX(0.15, 0.15, 0.46, accX, accessoryMat, 24);
  pump1.position.set(accX, accY, accZ);
  register(pump1, "hpc");
  track(pump1.geometry);
  statics.add(pump1);
  const pump2 = cylinderX(0.1, 0.1, 0.32, accX - 0.34, chromeMat, 20);
  pump2.position.set(accX - 0.34, accY + 0.05, accZ + 0.02);
  track(pump2.geometry);
  statics.add(pump2);
  const pumpBand = ringX(0.158, 0.016, accX + 13 * 0.01, standAccentMat, { tubularSegments: 40 });
  pumpBand.position.y = accY;
  pumpBand.position.z = accZ;
  track(pumpBand.geometry);
  statics.add(pumpBand);

  const comb = visual.combustor;
  const manR = comb.outer + 0.085 + 0.03;
  const fuelPoints = [
    [accX + 0.24, accY + 0.02, accZ],
    [-0.9, -Math.sin(0.34 * Math.PI) * 1.05 * k, Math.cos(0.34 * Math.PI) * 1.05 * k],
    [-0.15, -Math.sin(0.36 * Math.PI) * 1.06 * k, Math.cos(0.36 * Math.PI) * 1.06 * k],
    [comb.x0 - 0.52, -Math.sin(0.45 * Math.PI) * (manR + 0.08), Math.cos(0.45 * Math.PI) * (manR + 0.08)],
    [comb.x0 - 0.3, -Math.sin(0.56 * Math.PI) * manR, Math.cos(0.56 * Math.PI) * manR],
  ];
  const fuelPipe = tubeMesh(fuelPoints, 0.026, brassMat, { tubularSegments: 44, radialSegments: 8 });
  track(fuelPipe.geometry);
  statics.add(fuelPipe);

  const oilEndX = visual.gearbox ? visual.gearbox.x + 0.34 : visual.hpc.x0 - 0.72;
  const oilPoints = [
    [accX + 0.12, accY + 0.09, accZ - 0.08],
    [visual.hpc.x0 - 0.55, -Math.sin(0.3 * Math.PI) * 1.04 * k, Math.cos(0.3 * Math.PI) * 1.04 * k],
    [oilEndX + 0.35, -Math.sin(0.28 * Math.PI) * 1.01 * k, Math.cos(0.28 * Math.PI) * 1.01 * k],
    [oilEndX, -Math.sin(0.28 * Math.PI) * 0.95 * k, Math.cos(0.28 * Math.PI) * 0.95 * k],
  ];
  const oilPipe = tubeMesh(oilPoints, 0.016, pipeMat, { tubularSegments: 36, radialSegments: 8 });
  track(oilPipe.geometry);
  statics.add(oilPipe);

  /* -------------------------------- stand ------------------------------- */
  const cam = visual.camera;
  const baseY = cam.baseY;
  const baseR = cam.baseRadius;
  const standX = 0.24;

  const shadow = new THREE.Mesh(track(new THREE.PlaneGeometry(baseR * 3.1, baseR * 1.75)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(standX, baseY - 0.265, 0.05);
  stage.add(shadow);

  const baseProfile = [
    new THREE.Vector2(0.02, baseY - 0.26),
    new THREE.Vector2(baseR - 0.12, baseY - 0.26),
    new THREE.Vector2(baseR, baseY - 0.17),
    new THREE.Vector2(baseR, baseY - 0.065),
    new THREE.Vector2(baseR - 0.075, baseY),
    new THREE.Vector2(0.02, baseY),
  ];
  const baseMesh = new THREE.Mesh(track(new THREE.LatheGeometry(baseProfile, 96)), standMat);
  baseMesh.position.x = standX;
  stage.add(baseMesh);

  function floorRing(radius, tube, y, material, radialSegments = 8) {
    const geo = track(new THREE.TorusGeometry(radius, tube, radialSegments, 112).rotateX(Math.PI / 2));
    const ring = new THREE.Mesh(geo, material);
    ring.position.set(standX, y, 0);
    stage.add(ring);
    return ring;
  }
  floorRing(baseR - 0.26, 0.016, baseY + 0.006, standAccentMat);
  floorRing(baseR - 0.4, 0.007, baseY + 0.005, chromeMat, 6);
  floorRing(baseR - 0.04, 0.013, baseY - 0.035, chromeMat, 8);

  function casingRadiusAt(x) {
    let r = 0;
    const consider = (spec, margin) => {
      if (!spec) return;
      const sx0 = (spec.x0 ?? spec.x) - 0.14;
      const sx1 = (spec.x1 ?? spec.x) + 0.14;
      if (x < sx0 || x > sx1) return;
      if (spec.stages) r = Math.max(r, stageTipAt(spec, Math.min(spec.x1, Math.max(spec.x0, x))) + margin);
      else r = Math.max(r, spec.outer + margin);
    };
    consider(visual.booster, 0.1);
    consider(visual.lpc, 0.1);
    consider(visual.hpc, 0.1);
    consider(visual.combustor, 0.13);
    consider(visual.hpt, 0.1);
    consider(visual.ipt, 0.1);
    consider(visual.lpt, 0.1);
    if (visual.gearbox) {
      const g = visual.gearbox;
      if (x >= g.x - g.length / 2 && x <= g.x + g.length / 2) r = Math.max(r, g.radius + 0.045);
    }
    return r || 1.02 * k;
  }

  visual.stand.posts.forEach((postX) => {
    const rC = casingRadiusAt(postX) + cam.lift + 0.014;
    const topY = -rC + 0.04;
    const h = Math.max(0.25, topY - baseY);
    const column = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, h, 0.52)), standMat);
    column.position.set(postX, baseY + h / 2, 0);
    stage.add(column);
    const plate = new THREE.Mesh(track(new THREE.BoxGeometry(0.52, 0.055, 0.92)), standMat);
    plate.position.set(postX, baseY + 0.028, 0);
    stage.add(plate);
    const collar = new THREE.Mesh(track(new THREE.BoxGeometry(0.27, 0.035, 0.53)), standAccentMat);
    collar.position.set(postX, baseY + h * 0.52, 0);
    stage.add(collar);
    addShell(stage, {
      profile: [
        [postX - 0.28, rC + 0.04, rC],
        [postX + 0.28, rC + 0.04, rC],
      ],
      phiStart: 0.26 * Math.PI,
      phiLength: 0.48 * Math.PI,
      outerMaterial: standMat,
      innerMaterial: standMat,
      capMaterial: standMat,
      segments: 40,
      capSegments: 8,
    });
  });

  const plaqueW = 1.34;
  const plaqueGeo = track(new THREE.PlaneGeometry(plaqueW, plaqueW / (1024 / 168)));
  const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
  plaque.rotation.x = -Math.PI / 2;
  plaque.position.set(standX + baseR * 0.18, baseY + 0.006, baseR * 0.37);
  plaque.renderOrder = 2;
  stage.add(plaque);

  return { root, stage, fanRotor, midRotor, coreRotor, moduleMaterials, glowMaterials, pickables };
}
