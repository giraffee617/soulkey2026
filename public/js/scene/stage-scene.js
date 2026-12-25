// The Three.js side of the stage: renderer, camera, lights, model loading, picking,
// selection glow, camera flights, the intro's camera path, Assemble mode (parts float apart and
// come back step by step, with a sparkle burst when the violin is complete) and Play mode
// (locked player's view, pluck, bow, string shiver, sparkle).
// It knows nothing about the DOM around it except its canvas host.
// Rendering happens only when something changes (Week 3: stop work you don't need); the gold dust
// in the spotlight is the one thing that keeps changing, so it draws at most DUST_FPS frames a second.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildStandinViolin, partIdOf } from "./violin-standin.js";
import { loadViolinModel, PART_HOSTS } from "./violin-model.js";
import { stringLines, playerView } from "./play-view.js";
import { nearestString, alongSegment } from "./string-hits.js";
import { BowGesture } from "./bow-gesture.js";
import { StringVibration } from "./string-vibration.js";
import { insetView } from "./view-inset.js";
import { headPoint, introPose } from "./intro-camera.js";
import { AssemblyMotion, ASSEMBLE_DIRECTION, assemblyView } from "./assembly-motion.js";
import { completesBuild, surfaceSampler, burstSpecks } from "./assembly-burst.js";
import { createBeam } from "./beam-shape.js";
import { LightBeam } from "./light-beam.js";
import { GoldDust } from "./gold-dust.js";
import { PlaySparkle } from "./play-sparkle.js";
import { createGlossEnvironment } from "./gloss-room.js";

const OVERVIEW = { target: new THREE.Vector3(0, 0, 0), distance: 125 };
const FLIGHT_MS = 700;
const INSET_MS = 320; // as long as the bottom sheet's slide (--duration in tokens.css)
const DRAG_THRESHOLD_PX = 5;
const MAX_DISTANCE = 180;
const ROTATE_STEP = THREE.MathUtils.degToRad(10);
const XRAY_PARTS = ["top", "f-holes", "purfling"];
const FRONT = new THREE.Vector3(0, 0, 1);
const STRING_REACH_PX = { mouse: 16, pen: 16, touch: 26 };
const KEY_BOW_ALONG = 0.07; // a bow from the keyboard touches the string this far from the bridge towards the nut
// One spotlight from above and in front, aimed at the violin (PLAN.md, Light and sparkle).
const SPOTLIGHT = createBeam({ apex: [0, 90, 70], target: [0, 0, 0], radius: 24 });
const DUST_MOTES = { phone: 110, desktop: 200 };
const DUST_FPS = 30;
const GLOSS_INTENSITY = 0.6; // how strongly the reflections show (gloss-room.js); the room is mostly black

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;

export class StageScene {
  constructor(host, { palette, reducedMotion, onPick, onHover, onStatus = () => {}, onPluck = () => {}, onBow = () => {} }) {
    this.host = host;
    this.palette = palette;
    this.reducedMotion = reducedMotion;
    this.onPick = onPick;
    this.onHover = onHover;
    this.onStatus = onStatus;
    this.onPluck = onPluck;
    this.onBow = onBow;
    this.life = new AbortController();
    this.frame = 0;
    this.flight = null;
    this.selected = null;
    this.selectedInside = false;
    this.disposed = false;
    this.changed = false; // something asked for a frame (requestRender) since the last one was drawn
    this.lastDraw = 0;
    this.intro = null; // camera progress through the scroll intro (0 to 1), or null when it is not playing
    this.mode = "explore";
    // How many pixels at the bottom of the stage are covered (the phone's bottom sheet), easing to `to`.
    this.inset = { from: 0, to: 0, start: 0, value: 0 };

    // Assemble mode state: how many build steps are in place, and the parts' motion.
    this.built = 0;
    this.stepCount = 0;
    this.burstWaiting = false; // the last step was put in place: burst once its parts have landed
    this.assembly = new AssemblyMotion({ animate: !reducedMotion });

    // Play mode state: which strings can sound, where they run, and what is sounding now.
    this.playing = false;
    this.stringIds = [];
    this.lines = null;
    this.playPointer = null;
    this.bows = new Map();
    this.bowGesture = new BowGesture();
    this.vibration = new StringVibration({ enabled: !reducedMotion });

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.append(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 1000);
    this.camera.position.set(0, 0, OVERVIEW.distance);

    this.addLights();
    this.violin = new THREE.Group();
    this.scene.add(this.violin);
    this.parts = new Map();
    // Play mode sparkle: a shimmer on a pluck, rosin dust under the bow (play-sparkle.js).
    this.sparkle = new PlaySparkle({
      colors: { shimmer: palette.shimmer, rosin: palette.rosin },
      pixelRatio: this.renderer.getPixelRatio(),
      enabled: !reducedMotion,
    });
    if (this.sparkle.object) this.scene.add(this.sparkle.object);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.enablePan = false;
    this.controls.minDistance = 20;
    this.controls.maxDistance = MAX_DISTANCE;
    this.controls.addEventListener("change", () => this.requestRender(), { signal: this.life.signal });
    this.controls.addEventListener("start", () => { this.flight = null; }, { signal: this.life.signal });

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.listen();
    this.resize();
    this.loadModel();
  }

  // One status at a time (Week 6): loading, then ready, or fallback to the stand-in.
  async loadModel() {
    this.onStatus("loading");
    try {
      const model = await loadViolinModel();
      if (this.disposed) return; // the stage was removed while loading: ignore the stale result
      this.setViolin(model);
      this.onStatus("ready");
    } catch (error) {
      if (this.disposed) return;
      console.warn("Violin model failed to load, showing the stand-in.", error);
      this.setViolin(buildStandinViolin(this.palette));
      this.onStatus("fallback");
    }
  }

  setViolin(model) {
    this.vibration.reset();
    this.lines = null;
    this.scene.remove(this.violin);
    disposeTree(this.violin);
    this.violin = model;
    this.scene.add(model);
    this.parts = new Map(model.children.map((child) => [child.userData.partId, child]));
    this.assembly.setParts(this.parts);
    this.assembly.setBuilt(this.mode === "assemble" ? this.built : null, performance.now(), { instant: true });
    this.applySelection();
    if (this.intro !== null) this.applyIntroPose();
  }

  addLights() {
    const hemisphere = new THREE.HemisphereLight(0xfff1d6, 0x120c08, 0.6);
    const spot = new THREE.SpotLight(0xfff0d0, 3.2, 0, Math.PI / 7, 0.65, 0);
    spot.position.copy(SPOTLIGHT.apex);
    spot.target.position.copy(SPOTLIGHT.target);
    const rim = new THREE.DirectionalLight(0xc9a54c, 0.8);
    rim.position.set(-40, 20, -60);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(40, -10, 60);
    this.scene.add(hemisphere, spot, spot.target, rim, fill);

    // What the varnish and the strings reflect: a still, dark theatre made once (gloss-room.js),
    // so the shine glides over them as the violin turns. No frame is drawn for it.
    this.gloss = createGlossEnvironment(this.renderer, { lamp: SPOTLIGHT.apex.toArray(), palette: this.palette });
    this.scene.environment = this.gloss.texture;
    this.scene.environmentIntensity = GLOSS_INTENSITY;

    // What makes the spotlight visible: its soft cone, and gold dust drifting in it.
    const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
    this.beam = new LightBeam(SPOTLIGHT, { color: this.palette.beam });
    this.dust = new GoldDust(SPOTLIGHT, {
      color: this.palette.dust,
      count: phone ? DUST_MOTES.phone : DUST_MOTES.desktop,
      enabled: !this.reducedMotion,
    });
    this.scene.add(this.beam.object);
    if (this.dust.object) this.scene.add(this.dust.object);
  }

  listen() {
    const { signal } = this.life;
    const canvas = this.renderer.domElement;
    let down = null;

    canvas.addEventListener("pointerdown", (event) => {
      down = { x: event.clientX, y: event.clientY };
      if (this.playing) this.startPlayPointer(event);
    }, { signal });
    canvas.addEventListener("pointerup", (event) => {
      if (this.playing) {
        down = null;
        this.endPlayPointer(event);
        return;
      }
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved < DRAG_THRESHOLD_PX) this.onPick(this.pick(event));
    }, { signal });
    canvas.addEventListener("pointercancel", (event) => {
      down = null;
      this.endPlayPointer(event, { cancelled: true });
    }, { signal });
    canvas.addEventListener("pointermove", (event) => {
      if (this.playing) this.movePlayPointer(event);
      else if (event.pointerType === "mouse" && !down) this.onHover(Boolean(this.pick(event)));
    }, { signal });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.cancelFrame();
      else this.requestRender();
    }, { signal });
  }

  pick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.violin, true).filter((hit) => hit.object.visible && hit.object.material.opacity > 0.5);
    return hits.length ? partIdOf(hits[0].object) : null;
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.applyProjection();
    if (this.playing) this.jumpToPlayerView();
    else if (this.mode === "assemble" && !this.selected) this.flyHome();
    this.requestRender();
  }

  // The camera's projection frames the part of the stage the sheet leaves visible (view-inset.js).
  applyProjection() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    const view = insetView(width, height, this.inset.value);
    this.camera.aspect = view.aspect;
    if (view.offset) this.camera.setViewOffset(...view.offset);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const pixelRatio = this.renderer.getPixelRatio();
    this.dust.resize(view.visibleHeight * pixelRatio, this.camera.fov, pixelRatio);
  }

  // The aspect of the visible part once the sheet has finished moving. Views fitted to the
  // screen (Play, the whole of Assemble) use it, so a flight ends where it fits.
  fitAspect() {
    const { clientWidth: width, clientHeight: height } = this.host;
    return width && height ? insetView(width, height, this.inset.to).aspect : this.camera.aspect;
  }

  // px: how many pixels at the bottom of the stage are covered. The framing eases there with the sheet.
  setInsetBottom(px) {
    const to = Math.max(0, Number(px) || 0);
    if (to === this.inset.to) return;
    this.inset = { from: this.inset.value, to, start: performance.now(), value: this.inset.value };
    // Explore keeps its view: the new projection alone re-centres it. Fitted views fit again.
    if (this.playing || (this.mode === "assemble" && !this.selected)) this.flyHome();
    this.requestRender();
  }

  stepInset(now) {
    const { from, to, start, value } = this.inset;
    if (value === to) return false;
    const t = this.reducedMotion ? 1 : Math.min(1, (now - start) / INSET_MS);
    this.inset.value = t === 1 ? to : from + (to - from) * easeOut(t);
    this.applyProjection();
    return t < 1;
  }

  // Selection: gold glow on the chosen part, see-through top for inside parts, camera flight.
  select(partId, { isInside = false } = {}) {
    if (partId === this.selected && isInside === this.selectedInside) return;
    this.selected = partId;
    this.selectedInside = isInside;
    this.applySelection();
  }

  // Parts painted on another part (like the f-holes on the top) light up their host.
  shownPart(partId) {
    if (!partId) return null;
    return this.parts.has(partId) ? partId : PART_HOSTS[partId] ?? null;
  }

  applySelection() {
    const partId = this.shownPart(this.selected);
    const isInside = this.selectedInside;
    this.parts.forEach((object, id) => {
      object.traverse((child) => {
        if (!child.isMesh) return;
        const glow = id === partId;
        child.material.emissive.set(glow ? this.palette.highlight : 0x000000);
        child.material.emissiveIntensity = glow ? 0.35 : 0;
        const xray = isInside && XRAY_PARTS.includes(id);
        child.material.transparent = xray;
        child.material.opacity = xray ? 0.18 : 1;
        child.material.depthWrite = !xray;
      });
    });
    this.flyHome();
    this.requestRender();
  }

  // Where the camera belongs now: the player's view in Play, otherwise the selected part or the whole
  // violin (in Assemble: where the selected part comes to rest, or where all the parts come to rest).
  flyHome({ front = false } = {}) {
    if (this.intro !== null) return; // the intro's scroll holds the camera
    if (this.playing) {
      const view = this.playerView();
      if (view) this.flyToView(view.target, view.position);
      return;
    }
    const partId = this.shownPart(this.selected);
    if (this.mode === "assemble") {
      const view = !partId && this.assemblyView();
      if (view) this.flyToView(view.target, view.position);
      else this.flyTo(this.assembly.restingBox(partId), front ? ASSEMBLE_DIRECTION : null);
      return;
    }
    const object = partId && this.parts.get(partId);
    this.flyTo(object ? new THREE.Box3().setFromObject(object) : null, front ? FRONT : null);
  }

  // The view that fits every part where it comes to rest. Zooming out is allowed that far, but no further.
  assemblyView() {
    const view = assemblyView(this.assembly.restingBounds(), this.fitAspect(), this.camera.fov);
    if (view) this.controls.maxDistance = Math.max(MAX_DISTANCE, view.position.distanceTo(view.target) * 1.2);
    return view;
  }

  flyTo(box, fromDirection = null) {
    const target = new THREE.Vector3();
    let distance = OVERVIEW.distance;
    if (box && !box.isEmpty()) {
      box.getCenter(target);
      const size = box.getSize(new THREE.Vector3()).length();
      distance = THREE.MathUtils.clamp(size * 2.4, 22, 90);
    } else {
      target.copy(OVERVIEW.target);
    }
    const direction = fromDirection?.clone() ?? this.camera.position.clone().sub(this.controls.target).normalize();
    this.flyToView(target, target.clone().add(direction.multiplyScalar(distance)));
  }

  flyToView(target, position) {
    if (this.reducedMotion) {
      this.flight = null;
      this.controls.target.copy(target);
      this.camera.position.copy(position);
      this.controls.update();
      return;
    }
    this.flight = {
      start: performance.now(),
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      fromPosition: this.camera.position.clone(),
      toPosition: position,
    };
  }

  stepFlight(now) {
    if (!this.flight) return false;
    const { start, fromTarget, toTarget, fromPosition, toPosition } = this.flight;
    const t = Math.min(1, (now - start) / FLIGHT_MS);
    const k = easeInOut(t);
    this.controls.target.lerpVectors(fromTarget, toTarget, k);
    this.camera.position.lerpVectors(fromPosition, toPosition, k);
    if (t === 1) this.flight = null;
    return true;
  }

  // ---- Intro ----

  // k 0 to 1 moves the camera from the violin's head (side view) to the overview while the
  // intro plays; null ends the intro and hands the camera back (a short flight if it was skipped).
  setIntro(k) {
    if (k === null || Number.isNaN(k)) {
      if (this.intro === null) return;
      this.intro = null;
      this.controls.enabled = !this.playing;
      this.lines = null;
      this.flyHome({ front: true });
      this.requestRender();
      return;
    }
    this.intro = Math.min(1, Math.max(0, k));
    this.controls.enabled = false;
    this.flight = null;
    this.applyIntroPose();
    this.requestRender();
  }

  applyIntroPose() {
    const { target, position } = introPose(this.intro, headPoint(this.parts) ?? OVERVIEW.target, OVERVIEW);
    this.controls.target.copy(target);
    this.camera.position.copy(position);
  }

  // Keyboard: arrows rotate around the target, plus and minus zoom.
  nudge(key) {
    if (this.playing || this.intro !== null) return false; // the camera is locked in Play and in the intro
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    if (key === "ArrowLeft") spherical.theta -= ROTATE_STEP;
    else if (key === "ArrowRight") spherical.theta += ROTATE_STEP;
    else if (key === "ArrowUp") spherical.phi -= ROTATE_STEP;
    else if (key === "ArrowDown") spherical.phi += ROTATE_STEP;
    else if (key === "+" || key === "=") spherical.radius *= 0.9;
    else if (key === "-" || key === "_") spherical.radius *= 1.1;
    else return false;
    spherical.makeSafe();
    spherical.radius = THREE.MathUtils.clamp(spherical.radius, this.controls.minDistance, this.controls.maxDistance);
    this.flight = null;
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
    this.requestRender();
    return true;
  }

  // Something changed (a part picked, an intro scroll step...): the next frame is drawn, never skipped.
  requestRender() {
    this.changed = true;
    this.scheduleFrame();
  }

  scheduleFrame() {
    if (this.frame || document.hidden || this.asleep) return;
    this.frame = requestAnimationFrame((now) => this.render(now));
  }

  cancelFrame() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  render(now) {
    this.frame = 0;
    const insetting = this.stepInset(now);
    const flying = this.stepFlight(now);
    const damping = this.controls.update();
    const bowing = Boolean(this.playPointer?.bowing);
    if (bowing) this.bow(this.playPointer.id, this.bowGesture.levelAt(now));
    const shivering = this.vibration.step(now);
    const assembling = this.assembly.step(now);
    if (this.burstWaiting && !assembling) this.burst(now);
    const busy = insetting || flying || damping || bowing || shivering || assembling;
    const changed = this.changed;
    this.changed = false;
    const sparkling = this.sparkle.step(now);
    const drifting = this.dust.step(now);
    // When only the dust is moving, skip frames to stay near DUST_FPS (saves phone batteries).
    if (busy || changed || !drifting || now - this.lastDraw >= 1000 / DUST_FPS - 2) {
      this.renderer.render(this.scene, this.camera);
      this.lastDraw = now;
    }
    if (busy || drifting) this.scheduleFrame();
    if (sparkling) this.requestRender(); // shimmer and rosin dust move every frame, none skipped
  }

  // mode: "explore", "assemble" or "play". Play locks the camera to the player's view;
  // Assemble takes the violin apart, and leaving it puts every part back.
  // Asleep (Challenge mode): no frames at all, so the graphics card rests. Waking draws once.
  setAsleep(asleep) {
    this.asleep = asleep;
    if (asleep) this.cancelFrame();
    else this.resize();
  }

  setMode(mode) {
    if (mode === this.mode) return;
    const playing = mode === "play";
    this.mode = mode;
    this.playing = playing;
    this.controls.enabled = !playing;
    this.onHover(false);
    if (!playing) {
      this.playPointer = null;
      this.stopBows();
      this.sparkle.stopBows();
      this.vibration.reset();
    }
    if (mode !== "assemble") this.controls.maxDistance = MAX_DISTANCE;
    this.burstWaiting = false;
    // Play measures the strings where they sit on the violin, so they jump home first.
    this.assembly.setBuilt(mode === "assemble" ? this.built : null, performance.now(), { instant: playing });
    this.flyHome({ front: !playing });
    this.requestRender();
  }

  // ---- Assemble mode ----

  // The build steps from the API, in build order: [{ group, parts: [part ids] }].
  setAssemblySteps(steps) {
    this.assembly.setSteps(steps);
    this.stepCount = steps.length;
    this.requestRender();
  }

  // How many build steps are in place (0 means fully apart). Only shown in Assemble.
  setBuilt(built) {
    if (built === this.built) return;
    const previous = this.built;
    this.built = built;
    if (this.mode !== "assemble") return;
    this.burstWaiting = completesBuild(previous, built, this.stepCount);
    this.assembly.setBuilt(built, performance.now());
    this.flyHome(); // fit the parts where they come to rest, or follow the chosen part there
    this.requestRender();
  }

  // The violin is complete and its last part has landed: gold glints spring from it (assembly-burst.js).
  burst(now) {
    this.burstWaiting = false;
    if (!this.sparkle.enabled) return; // reduced motion: no decoration
    const sample = surfaceSampler(this.violin);
    this.sparkle.burst(burstSpecks(new THREE.Box3().setFromObject(this.violin), sample), now);
  }

  // ---- Play mode ----

  // The part ids of the strings Play can sound, in keyboard order (from the API).
  setStrings(ids) {
    this.stringIds = [...ids];
    this.lines = null;
    if (this.playing) this.flyHome();
  }

  playerView() {
    this.lines ??= stringLines(this.parts, this.stringIds);
    return playerView(this.lines, this.fitAspect(), this.camera.fov);
  }

  jumpToPlayerView() {
    const view = this.playerView();
    if (!view) return;
    this.flight = null;
    this.controls.target.copy(view.target);
    this.camera.position.copy(view.position);
  }

  // Where a string's playing length (nut to bridge) runs in 3D: { id, bridge, nut }, or undefined.
  stringLine(id) {
    this.lines ??= stringLines(this.parts, this.stringIds);
    return this.lines.find((line) => line.id === id);
  }

  // Each string as a line on screen, a at the bridge and b at the nut, and the pointer, in canvas pixels.
  screenLines(event) {
    this.lines ??= stringLines(this.parts, this.stringIds);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const toScreen = (point) => {
      const ndc = point.clone().project(this.camera);
      return { x: ((ndc.x + 1) / 2) * rect.width, y: ((1 - ndc.y) / 2) * rect.height };
    };
    return {
      lines: this.lines.map(({ id, bridge, nut }) => ({ id, a: toScreen(bridge), b: toScreen(nut) })),
      pointer: { x: event.clientX - rect.left, y: event.clientY - rect.top },
    };
  }

  // The string under the pointer, measured on screen, or null.
  stringAt(event) {
    const { lines, pointer } = this.screenLines(event);
    if (!lines.length) return null;
    const reach = STRING_REACH_PX[event.pointerType] ?? STRING_REACH_PX.mouse;
    return nearestString(pointer, lines, reach);
  }

  // How far along a string the pointer is: 0 at the bridge, 1 at the nut (where the bow touches it).
  alongString(id, event) {
    const { lines, pointer } = this.screenLines(event);
    const line = lines.find((item) => item.id === id);
    return line ? alongSegment(pointer, line.a, line.b) : KEY_BOW_ALONG;
  }

  // A press on a string waits: let go without moving to pluck, drag to bow.
  startPlayPointer(event) {
    const id = this.stringAt(event);
    if (!id) return;
    this.playPointer = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, bowing: false };
    try {
      this.renderer.domElement.setPointerCapture(event.pointerId);
    } catch {
      // Capture can fail for a pointer that already ended; the press still works.
    }
  }

  movePlayPointer(event) {
    const press = this.playPointer;
    if (!press) {
      if (event.pointerType === "mouse") this.onHover(Boolean(this.stringAt(event)));
      return;
    }
    if (event.pointerId !== press.pointerId) return;
    if (!press.bowing && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= DRAG_THRESHOLD_PX) {
      press.bowing = true;
      this.bowGesture.start(press.x, press.y, event.timeStamp);
    }
    if (press.bowing) {
      this.bowGesture.move(event.clientX, event.clientY, event.timeStamp);
      press.along = this.alongString(press.id, event);
      this.requestRender();
    }
  }

  endPlayPointer(event, { cancelled = false } = {}) {
    const press = this.playPointer;
    if (!press || event.pointerId !== press.pointerId) return;
    this.playPointer = null;
    if (press.bowing) this.bow(press.id, 0);
    else if (!cancelled) this.pluck(press.id);
  }

  pluck(partId) {
    if (!this.playing || !this.stringIds.includes(partId)) return;
    const now = performance.now();
    this.vibration.pluck(partId, this.parts.get(partId), now);
    this.sparkle.pluck(this.stringLine(partId), now);
    this.onPluck(partId);
    this.requestRender();
  }

  // level 0 to 1 keeps the string bowed; 0 lets it go.
  bow(partId, level) {
    if (level > 0) {
      if (!this.playing || !this.stringIds.includes(partId)) return;
      this.bows.set(partId, level);
    } else if (!this.bows.delete(partId)) {
      return;
    }
    this.vibration.bow(partId, this.parts.get(partId), level);
    const along = this.playPointer?.id === partId ? this.playPointer.along : undefined;
    this.sparkle.bow(partId, level, this.stringLine(partId), along ?? KEY_BOW_ALONG);
    this.onBow(partId, Math.max(0, level));
    this.requestRender();
  }

  stopBows() {
    [...this.bows.keys()].forEach((id) => this.bow(id, 0));
  }

  dispose() {
    this.disposed = true;
    this.cancelFrame();
    this.life.abort();
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.beam.dispose();
    this.dust.dispose();
    this.sparkle.dispose();
    this.gloss.dispose();
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function disposeTree(root) {
  root.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
  });
}
