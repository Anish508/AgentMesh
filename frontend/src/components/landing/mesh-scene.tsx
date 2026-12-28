"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import * as THREE from "three";

interface MeshNodeSpec {
  id: string;
  label: string;
  pos: [number, number, number];
  kind: "hub" | "agent" | "verifier" | "blocked";
}

const NODE_SPECS: MeshNodeSpec[] = [
  { id: "hub", label: "Router", pos: [0, 0, 0], kind: "hub" },
  { id: "research", label: "Research", pos: [-2.15, 0.72, 0.35], kind: "agent" },
  { id: "risk", label: "Risk", pos: [2.05, 0.85, -0.25], kind: "agent" },
  { id: "verifier", label: "Verifier", pos: [0.35, -1.65, 0.45], kind: "verifier" },
  { id: "peer-a", label: "Registry", pos: [-1.45, -1.25, -0.85], kind: "agent" },
  { id: "peer-b", label: "Ledger", pos: [1.85, -0.95, 0.75], kind: "verifier" },
  { id: "peer-c", label: "Policy", pos: [-0.25, 1.72, -0.6], kind: "agent" },
  { id: "rogue", label: "Forged", pos: [-2.35, -0.25, 1.15], kind: "blocked" },
];

const EDGE_SPECS: Array<{ from: number; to: number; blocked?: boolean }> = [
  { from: 0, to: 1 },
  { from: 0, to: 2 },
  { from: 0, to: 3 },
  { from: 0, to: 4 },
  { from: 0, to: 5 },
  { from: 0, to: 6 },
  { from: 1, to: 2 },
  { from: 2, to: 3 },
  { from: 3, to: 5 },
  { from: 1, to: 6 },
  { from: 4, to: 3 },
  { from: 7, to: 0, blocked: true },
];

export function MeshScene() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglError(true);
      return;
    }

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 380;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.15, 7.2);

    const root = new THREE.Group();
    root.position.y = 0.22;
    scene.add(root);

    // Restrained palette synced to active theme
    const palette = isLight
      ? {
          wire: 0xcbd5e1,
          edge: 0x94a3b8,
          hub: 0x111318,
          agent: 0x2563eb,
          verifier: 0x059669,
          blocked: 0xdc2626,
          pulseOk: 0x059669,
          pulseBad: 0xdc2626,
          ring: 0x94a3b8,
        }
      : {
          wire: 0x27272a,
          edge: 0x3f3f46,
          hub: 0xededef,
          agent: 0x3b82f6,
          verifier: 0x10b981,
          blocked: 0xef4444,
          pulseOk: 0x34d399,
          pulseBad: 0xf87171,
          ring: 0x2f2f36,
        };

    // Subtle architectural geodesic cage around the router
    const cageGeo = new THREE.IcosahedronGeometry(2.55, 1);
    const disposables: Array<{ dispose: () => void }> = [cageGeo];
    const cageMat = new THREE.LineBasicMaterial({
      color: palette.wire,
      transparent: true,
      opacity: isLight ? 0.48 : 0.45,
    });
    const cageEdges = new THREE.WireframeGeometry(cageGeo);
    const cageWire = new THREE.LineSegments(cageEdges, cageMat);
    disposables.push(cageEdges, cageMat);
    root.add(cageWire);

    // Thin orbital reference rings
    const ringGeo = new THREE.RingGeometry(1.54, 1.555, 96);
    const ringMat = new THREE.MeshBasicMaterial({
      color: palette.ring,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isLight ? 0.5 : 0.42,
    });
    disposables.push(ringGeo, ringMat);
    const ringA = new THREE.Mesh(ringGeo, ringMat);
    ringA.rotation.x = Math.PI / 2.25;
    ringA.rotation.y = 0.28;
    root.add(ringA);

    const ringB = new THREE.Mesh(ringGeo, ringMat);
    ringB.rotation.x = Math.PI / 3.1;
    ringB.rotation.y = -0.6;
    ringB.scale.setScalar(1.22);
    root.add(ringB);

    // Graph nodes
    const vectors = NODE_SPECS.map((n) => new THREE.Vector3(...n.pos));

    NODE_SPECS.forEach((spec, idx) => {
      const color =
        spec.kind === "hub"
          ? palette.hub
          : spec.kind === "verifier"
            ? palette.verifier
            : spec.kind === "blocked"
              ? palette.blocked
              : palette.agent;

      const radius = spec.kind === "hub" ? 0.19 : spec.kind === "blocked" ? 0.095 : 0.115;
      const geo =
        spec.kind === "hub"
          ? new THREE.OctahedronGeometry(radius, 0)
          : new THREE.SphereGeometry(radius, 20, 20);
      const mat = new THREE.MeshBasicMaterial({ color });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(vectors[idx]);
      root.add(mesh);
      disposables.push(geo, mat);

      // Hairline halo ring around each node
      const haloGeo = new THREE.RingGeometry(radius + 0.075, radius + 0.095, 32);
      const haloMat = new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: spec.kind === "hub" ? 0.55 : 0.35,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.position.copy(vectors[idx]);
      halo.lookAt(camera.position);
      halo.userData.isHalo = true;
      root.add(halo);
      disposables.push(haloGeo, haloMat);
    });

    // Directed edges & traveling verification packet dots
    interface Packet {
      mesh: THREE.Mesh;
      from: THREE.Vector3;
      to: THREE.Vector3;
      speed: number;
      offset: number;
      blocked: boolean;
    }

    const packets: Packet[] = [];
    const packetGeo = new THREE.SphereGeometry(0.042, 12, 12);
    disposables.push(packetGeo);

    EDGE_SPECS.forEach((e, i) => {
      const a = vectors[e.from];
      const b = vectors[e.to];
      const lineGeo = new THREE.BufferGeometry().setFromPoints([a, b]);
      const lineMat = e.blocked
        ? new THREE.LineDashedMaterial({
            color: palette.blocked,
            dashSize: 0.12,
            gapSize: 0.09,
            transparent: true,
            opacity: 0.85,
          })
        : new THREE.LineBasicMaterial({
            color: palette.edge,
            transparent: true,
            opacity: isLight ? 0.72 : 0.75,
          });
      const line = new THREE.Line(lineGeo, lineMat);
      if (e.blocked) line.computeLineDistances();
      root.add(line);
      disposables.push(lineGeo, lineMat);

      if (i % 2 === 0 || e.blocked) {
        const pMat = new THREE.MeshBasicMaterial({
          color: e.blocked ? palette.pulseBad : palette.pulseOk,
        });
        const pMesh = new THREE.Mesh(packetGeo, pMat);
        root.add(pMesh);
        disposables.push(pMat);
        packets.push({
          mesh: pMesh,
          from: a,
          to: b,
          speed: e.blocked ? 0.28 : 0.19 + (i % 3) * 0.045,
          offset: (i * 0.37) % 1,
          blocked: Boolean(e.blocked),
        });
      }
    });

    // Pointer parallax tilt
    let targetRotX = 0.08;
    let targetRotY = -0.22;
    const onPointerMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
      targetRotY = nx * 0.35 - 0.22;
      targetRotX = ny * 0.22 + 0.08;
    };
    const onPointerLeave = () => {
      targetRotX = 0.08;
      targetRotY = -0.22;
    };
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerleave", onPointerLeave);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    resizeObserver.observe(container);

    let frameId = 0;
    const startTime = performance.now();

    const drawFrame = () => {
      const t = (performance.now() - startTime) / 1000;

      if (!prefersReduced) {
        const autoYaw = t * 0.11;
        root.rotation.y += (targetRotY + autoYaw - root.rotation.y) * 0.045;
        root.rotation.x += (targetRotX - root.rotation.x) * 0.045;
        cageWire.rotation.y = -t * 0.035;
      } else {
        root.rotation.set(0.12, -0.28, 0);
      }

      // Billboard halos toward camera
      root.traverse((obj) => {
        if (obj.userData.isHalo) {
          obj.quaternion.copy(camera.quaternion);
          // Compensate parent rotation cleanly by inverting root quaternion
          const inv = root.quaternion.clone().invert();
          obj.quaternion.premultiply(inv);
        }
      });

      // Animate packet dots (blocked packet stops at 55% boundary)
      packets.forEach((p) => {
        const raw = prefersReduced ? 0.42 : (t * p.speed + p.offset) % 1;
        const clamped = p.blocked ? Math.min(raw * 1.15, 0.56) : raw;
        p.mesh.position.lerpVectors(p.from, p.to, clamped);
      });

      renderer.render(scene, camera);
      if (!prefersReduced) {
        frameId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerleave", onPointerLeave);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [isLight]);

  return (
    <div className="relative flex h-[360px] w-full flex-col overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] sm:h-[420px]">
      {webglError ? (
        <div className="flex h-full items-center justify-center p-6 text-center text-sm text-[var(--text-secondary)]">
          Interactive 3D topology preview unavailable on this device. See the 3-agent flow below.
        </div>
      ) : (
        <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      )}

      {/* Subtle architectural corner header */}
      <div className="pointer-events-none absolute top-3.5 left-4 right-4 flex items-center justify-between font-mono text-[11px] text-[var(--text-secondary)]">
        <span className="uppercase tracking-wider">Agent Trust Mesh</span>
        <span className="text-[var(--text-muted)]">move pointer to tilt</span>
      </div>

      {/* Minimal semantic legend */}
      <div className="pointer-events-none absolute right-4 bottom-3.5 left-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-[var(--border-subtle)] pt-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
          Agents
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
          Verified route
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
          Blocked forgery
        </span>
      </div>
    </div>
  );
}
