import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MousePointer2, RotateCcw } from "lucide-react";
import { DEFAULT_ENGINE_MODEL, engineVisualFor } from "../lib/engineModels";
import { buildEngine } from "./engine/buildEngine";
import { createStudioEnvironment } from "./engine/engineKit";
import { cx } from "./ui";

/**
 * Illustrative, data-driven turbofan cutaway.
 *
 * Each engine is shown with a fictional, illustrative engine model from
 * engineModels.js (four architectures with their own modules and geometry).
 * All shapes, materials and textures are procedural Three.js; this is a
 * presentation model, not an engineering drawing or airworthiness evidence.
 * Colour and glow on each module come from componentFocus.js (sensor
 * evidence), and the spools only turn during digital-twin playback. The scene
 * renders on demand (resize, orbit, step change) and only runs a rAF loop
 * while playing.
 */

const PIN_COLORS = {
  look: "#f26a3d",
  watch: "#e39a16",
  selected: "#1f78f0",
};

function pinStateFor(focus, selectedId) {
  if (!focus) return null;
  const topId = focus.topId;
  const hasClear = Boolean(focus.hasClear);
  const activeSelected = selectedId || (!hasClear ? null : topId);
  if (focus.level === "low" && !selectedId) return null;
  if (selectedId && selectedId !== topId) {
    const selected = focus.components.find((item) => item.id === selectedId);
    return {
      id: selectedId,
      label: `${selected?.short || "Area"} · ${Math.round(selected?.share || 0)}%`,
      kind: "selected",
      color: PIN_COLORS.selected,
    };
  }
  if (hasClear) {
    const top = focus.components.find((item) => item.id === topId);
    return {
      id: topId,
      label: `${focus.level === "strong" ? "Look here" : "Worth watching"} · ${top?.short || "Area"}`,
      kind: focus.level === "strong" ? "look" : "watch",
      color: focus.level === "strong" ? PIN_COLORS.look : PIN_COLORS.watch,
    };
  }
  const byId = focus.components.find((item) => item.id === activeSelected);
  const selected = byId || focus.top || focus.components[0];
  if (!selected) return null;
  return {
    id: selected.id,
    label: `${selected.short} · ${Math.round(selected.share || 0)}%`,
    kind: "selected",
    color: PIN_COLORS.selected,
  };
}

export default function EngineScene({
  focus,
  selectedId = null,
  onSelect,
  playing = false,
  speed = 1,
  step = 1,
  className = "",
}) {
  const hostRef = useRef(null);
  const engineRef = useRef(null);
  const pinRefs = useRef({});
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const liveRef = useRef({ focus, selectedId, playing, speed, step });
  liveRef.current = { focus, selectedId, playing, speed, step };
  const [failed, setFailed] = useState(false);

  const model = focus?.model || DEFAULT_ENGINE_MODEL;
  const modelId = model.id;
  const components = model.components || [];
  const pin = useMemo(() => pinStateFor(focus, selectedId), [focus, selectedId]);
  const top = focus?.components?.find((item) => item.id === focus.topId);

  const sceneLabel = focus
    ? `Interactive 3D cutaway of the illustrative ${model.name}. ${
        pin ? `${pin.label}. ` : ""
      }A data-driven clue, not a physical diagnosis.`
    : "Interactive 3D engine cutaway.";

  // (Re)build the scene whenever the illustrative engine model changes.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const currentFocus = liveRef.current.focus;
    const buildModel = currentFocus?.model || DEFAULT_ENGINE_MODEL;
    const visual = engineVisualFor(buildModel.id);
    const camSpec = visual.camera;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setFailed(true);
      return undefined;
    }
    if (!renderer.getContext()) {
      setFailed(true);
      return undefined;
    }
    setFailed(false);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1.42, 0.1, 110);
    // Frame the model from its visual spec, stepped back for breathing room.
    // Narrow (portrait) stages get extra distance and a slight upward look so
    // the cutaway fits width-wise and sits below the overlay chips.
    function computeHome(aspect) {
      const a = Math.max(0.6, Number(aspect) || 1.42);
      const narrowBoost = Math.max(1, 1.24 / a);
      const scale = 1.24 * narrowBoost;
      const target = new THREE.Vector3(
        camSpec.target[0],
        camSpec.target[1] - 0.14 + (narrowBoost - 1) * 1.05,
        camSpec.target[2],
      );
      const position = new THREE.Vector3(
        target.x + (camSpec.pos[0] - camSpec.target[0]) * scale,
        target.y + (camSpec.pos[1] - camSpec.target[1]) * scale,
        target.z + (camSpec.pos[2] - camSpec.target[2]) * scale,
      );
      return { position, target, distance: position.distanceTo(target) };
    }
    const homePosition = new THREE.Vector3();
    const homeTarget = new THREE.Vector3();
    const initialAspect =
      host.clientWidth > 0 && host.clientHeight > 0 ? host.clientWidth / host.clientHeight : 1.42;
    const initialHome = computeHome(initialAspect);
    homePosition.copy(initialHome.position);
    homeTarget.copy(initialHome.target);
    camera.aspect = initialAspect;
    camera.position.copy(homePosition);
    camera.updateProjectionMatrix();

    let envTexture = null;
    try {
      envTexture = createStudioEnvironment(renderer);
    } catch {
      envTexture = null;
    }
    if (envTexture) {
      scene.environment = envTexture;
      scene.environmentIntensity = 1.0;
    }

    const hemi = new THREE.HemisphereLight(0xdfeaff, 0x1c2534, 0.5);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    keyLight.position.set(-4, 7, 8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xa9c8ff, 1.15);
    rimLight.position.set(6, 3, -6);
    scene.add(rimLight);
    const warmLight = new THREE.PointLight(0xffb27a, 14, 16, 2);
    warmLight.position.set(2.4, 0.4, 4.2);
    scene.add(warmLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(homeTarget);
    controls.enableDamping = false;
    controls.enablePan = false;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.7;
    controls.minDistance = Math.min(7.2, initialHome.distance * 0.45);
    controls.maxDistance = Math.max(22, initialHome.distance * 1.35);
    controls.minPolarAngle = Math.PI * 0.17;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.update();
    let userMoved = false;
    let framedOnce = false;
    controls.addEventListener("start", () => {
      userMoved = true;
    });

    const disposables = { geometries: new Set(), materials: new Set(), textures: new Set() };
    const trackGeometry = (geometry) => {
      disposables.geometries.add(geometry);
      return geometry;
    };
    const trackMaterial = (material) => {
      disposables.materials.add(material);
      return material;
    };
    const trackTexture = (texture) => {
      disposables.textures.add(texture);
      return texture;
    };
    const pickables = [];

    const built = buildEngine({
      model: buildModel,
      visual,
      kit: { trackGeometry, trackMaterial, trackTexture, pickables, disposables },
    });
    const { root, stage, fanRotor, midRotor, coreRotor, moduleMaterials, glowMaterials } = built;
    root.position.y = camSpec.lift;
    scene.add(root, stage);

    /* --------------------------- selection rings -------------------------- */
    const ringMaterial = trackMaterial(
      new THREE.MeshBasicMaterial({
        color: PIN_COLORS.selected,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const ringSoftMaterial = trackMaterial(
      new THREE.MeshBasicMaterial({
        color: PIN_COLORS.selected,
        transparent: true,
        opacity: 0.4,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const rings = {};
    const anchors = {};
    buildModel.components.forEach((component) => {
      const anchor = component.anchor;
      if (!anchor) return;
      anchors[component.id] = anchor;
      const group = new THREE.Group();
      const main = new THREE.Mesh(
        trackGeometry(new THREE.TorusGeometry(anchor.radius, 0.022, 10, 108)),
        ringMaterial,
      );
      main.rotation.y = Math.PI / 2;
      main.renderOrder = 8;
      const halo = new THREE.Mesh(
        trackGeometry(new THREE.TorusGeometry(anchor.radius + 0.075, 0.008, 8, 108)),
        ringSoftMaterial,
      );
      halo.rotation.y = Math.PI / 2;
      halo.renderOrder = 8;
      group.add(main, halo);
      group.position.x = anchor.x;
      group.visible = false;
      root.add(group);
      rings[component.id] = group;
    });

    /* ------------------------------ rendering ----------------------------- */
    const amber = new THREE.Color(0xffa53d);
    const coral = new THREE.Color(0xff4e2f);
    const warmTint = new THREE.Color(0xffb067);
    const tempColor = new THREE.Color();
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pinVector = new THREE.Vector3();
    let frameId = 0;
    let lastTime = 0;
    let angle = 0.4;
    let width = 0;
    let height = 0;

    function applyPose() {
      fanRotor.rotation.x = angle * 0.42;
      midRotor.rotation.x = angle * 0.7;
      coreRotor.rotation.x = angle;
    }

    function applyFocus() {
      const { focus: activeFocus, selectedId: activeSelected } = liveRef.current;
      if (!activeFocus || activeFocus.model?.id !== buildModel.id) return;
      const level = activeFocus.level;
      const selected = activeSelected || activeFocus.topId;
      activeFocus.components.forEach((component) => {
        const heat = THREE.MathUtils.clamp(Number(component.heat) || 0, 0, 1);
        const isLead = component.id === activeFocus.topId || component.id === selected;
        // The leading area (and any user pick) carries the warm clue glow;
        // other modules keep a faint wash so the PBR metals stay readable.
        const gain = isLead ? 1 : 0.42;
        const strength = (level === "low" ? Math.min(heat, 0.16) : heat) * gain;
        tempColor.copy(amber).lerp(coral, strength);
        (moduleMaterials[component.id] || []).forEach((material) => {
          material.color.copy(material.userData.baseColor).lerp(warmTint, strength * 0.09);
          if (material.emissive) {
            material.emissive.copy(tempColor);
            material.emissiveIntensity = 0.004 + strength * 0.24;
          }
        });
        if (rings[component.id]) rings[component.id].visible = component.id === selected;
      });
      const activePin = pinStateFor(activeFocus, activeSelected);
      const ringColor = activePin?.color || PIN_COLORS.selected;
      ringMaterial.color.set(ringColor);
      ringSoftMaterial.color.set(ringColor);
      const evidenceBoost = 1 + THREE.MathUtils.clamp(activeFocus.evidence / 100, 0, 1) * 0.4;
      glowMaterials.forEach((material) => {
        const scaled = material.userData.baseGlow * evidenceBoost;
        if (material.userData.isOpacity) material.opacity = Math.min(1, scaled);
        else material.emissiveIntensity = Math.min(4.8, scaled);
      });
    }

    function updatePins() {
      const hostWidth = width;
      const hostHeight = height;
      Object.entries(anchors).forEach(([id, anchor]) => {
        const node = pinRefs.current[id];
        if (!node) return;
        pinVector.set(anchor.x, anchor.pinY + camSpec.lift, 0.22);
        pinVector.project(camera);
        const onScreen = pinVector.z > -1 && pinVector.z < 1 && hostWidth > 0 && hostHeight > 0;
        const x = (pinVector.x * 0.5 + 0.5) * hostWidth;
        const y = (-pinVector.y * 0.5 + 0.5) * hostHeight;
        node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        node.style.opacity = onScreen && node.dataset.active === "true" ? "1" : "0";
      });
    }

    let syncingControls = false;

    function paint() {
      renderer.render(scene, camera);
      updatePins();
    }

    function renderFrame() {
      if (width === 0 || height === 0) return;
      syncingControls = true;
      controls.update();
      syncingControls = false;
      paint();
    }

    // OrbitControls fires "change" before it records the new camera pose, so
    // calling controls.update() from this handler would recurse. Draw directly.
    function handleControlsChange() {
      if (syncingControls || width === 0 || height === 0) return;
      paint();
    }

    function syncPose() {
      const { playing: isPlaying, step: currentStep } = liveRef.current;
      if (!isPlaying) {
        angle = Math.max(0, Number(currentStep) || 1) * 0.34;
        applyPose();
      }
      applyFocus();
      renderFrame();
    }

    function loop(time) {
      const { playing: isPlaying, speed: currentSpeed } = liveRef.current;
      if (!isPlaying) {
        frameId = 0;
        return;
      }
      const delta = Math.min((time - lastTime) / 1000 || 0, 0.06);
      lastTime = time;
      angle += delta * 3.5 * Math.max(Number(currentSpeed) || 1, 0.25);
      applyPose();
      renderFrame();
      frameId = window.requestAnimationFrame(loop);
    }

    function startOrStopLoop() {
      const shouldPlay = Boolean(liveRef.current.playing);
      if (shouldPlay && !frameId) {
        lastTime = performance.now();
        frameId = window.requestAnimationFrame(loop);
      } else if (!shouldPlay && frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
    }

    function applyHome() {
      const framing = computeHome(width > 0 && height > 0 ? width / height : camera.aspect);
      homePosition.copy(framing.position);
      homeTarget.copy(framing.target);
      camera.position.copy(homePosition);
      controls.target.copy(homeTarget);
      controls.minDistance = Math.min(7.2, framing.distance * 0.45);
      controls.maxDistance = Math.max(22, framing.distance * 1.35);
      controls.update();
    }

    function resize() {
      const nextWidth = host.clientWidth;
      const nextHeight = host.clientHeight;
      if (!nextWidth || !nextHeight) return;
      width = nextWidth;
      height = nextHeight;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
      renderer.setSize(width, height, false);
      const nextAspect = width / height;
      const aspectChanged = Math.abs(nextAspect - camera.aspect) > 0.002;
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      // Re-frame on first measure / layout changes unless the viewer has
      // already orbited the model, so their view is never yanked away.
      if (!userMoved && (aspectChanged || !framedOnce)) applyHome();
      framedOnce = true;
      renderFrame();
    }

    function resetView() {
      userMoved = false;
      applyHome();
      renderFrame();
    }

    /* --------------------------- pointer picking -------------------------- */
    let pointerDown = null;
    const canvas = renderer.domElement;

    function onPointerDown(event) {
      pointerDown = { x: event.clientX, y: event.clientY };
    }
    function onPointerUp(event) {
      if (!pointerDown) return;
      const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
      pointerDown = null;
      if (moved > 6) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length && hits[0].object?.userData?.componentId) {
        onSelectRef.current?.(hits[0].object.userData.componentId);
      }
    }

    controls.addEventListener("change", handleControlsChange);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    window.addEventListener("resize", resize);
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
    resizeObserver?.observe(host);

    engineRef.current = {
      modelId: buildModel.id,
      renderFrame,
      syncPose,
      startOrStopLoop,
      resetView,
      dispose() {
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
        controls.removeEventListener("change", handleControlsChange);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("resize", resize);
        resizeObserver?.disconnect();
        controls.dispose();
        disposables.geometries.forEach((geometry) => geometry.dispose());
        disposables.materials.forEach((material) => material.dispose());
        disposables.textures.forEach((texture) => texture.dispose());
        if (envTexture) {
          envTexture.userData?.renderTarget?.dispose?.();
          envTexture.dispose?.();
        }
        renderer.dispose();
        renderer.forceContextLoss?.();
        if (canvas.parentNode === host) host.removeChild(canvas);
      },
    };

    resize();
    syncPose();
    startOrStopLoop();

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [modelId]);

  // Keep materials, pose and loop in sync with props.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.syncPose();
    engine.startOrStopLoop();
  }, [focus, selectedId, playing, speed]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!playing) engine.syncPose();
  }, [step, playing]);

  return (
    <div className={cx("engine-scene", failed && "is-fallback", className)} data-model={model.id}>
      <div className="engine-canvas-host" ref={hostRef} role="img" aria-label={sceneLabel} />

      {!failed && (
        <>
          <div className="engine-view-actions">
            <span className="scene-model-pill" style={{ "--model-accent": model.accent }} title={model.name}>
              <i aria-hidden="true" />
              <b>{model.id}</b>
              <span>{model.shortName}</span>
            </span>
            <button
              type="button"
              className="scene-btn"
              onClick={() => engineRef.current?.resetView()}
              aria-label="Reset 3D view"
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset view
            </button>
          </div>

          <div className="engine-markers" aria-hidden="true">
            {components.map((component) => {
              const ref = (node) => {
                if (node) pinRefs.current[component.id] = node;
                else delete pinRefs.current[component.id];
              };
              const active = pin && pin.id === component.id;
              return (
                <div
                  key={component.id}
                  ref={ref}
                  data-active={active ? "true" : "false"}
                  className={cx(
                    "scene-pin",
                    active && "is-visible",
                    pin?.kind === "look" && "is-look",
                    pin?.kind === "watch" && "is-watch",
                    pin?.kind === "selected" && "is-selected",
                  )}
                >
                  <span className="scene-pin-label">
                    <i style={{ background: active ? pin.color : PIN_COLORS.selected }} />
                    {active ? pin.label : ""}
                  </span>
                  <span className="scene-pin-stem" />
                  <span className="scene-pin-dot" style={{ background: active ? pin.color : undefined }} />
                </div>
              );
            })}
          </div>

          <p className="engine-scene-hint">
            <MousePointer2 size={12} aria-hidden="true" /> Drag to turn · scroll to zoom · click a part
          </p>
        </>
      )}

      {failed && (
        <div className="engine-fallback">
          <strong>3D view is not available in this browser.</strong>
          <p>The same clue scores are shown alongside this panel, so nothing is missing from the analysis.</p>
          {top && (
            <span>
              {top.name} · {top.share}% of the clues
            </span>
          )}
        </div>
      )}
    </div>
  );
}
