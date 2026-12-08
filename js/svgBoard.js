import { getPrefixFromMaskInt, parseIp } from "./ip.js";
import { getNode, isLinkUp } from "./simulator.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (typeof child === "string") {
      node.appendChild(document.createTextNode(child));
    } else if (child) {
      node.appendChild(child);
    }
  }
  return node;
}

function formatCompactCidr(ip, mask) {
  const mInt = parseIp(mask ?? "");
  const prefix = mInt !== null ? getPrefixFromMaskInt(mInt) : -1;
  if (!ip) return "IP kosong";
  return prefix >= 0 ? `${ip}/${prefix}` : ip;
}

function getDeviceStatus(topology, node) {
  if (node.type === "pc" || node.type === "server") {
    if (node.portUp === false) return "fault";
    const linked = topology.links.some(
      (l) => (l.a === node.id || l.b === node.id) && isLinkUp(topology, l)
    );
    return linked ? "ok" : "fault";
  }
  if (node.type === "switch") {
    const anyDown = Object.values(node.ports ?? {}).some((up) => up === false);
    return anyDown ? "warn" : "ok";
  }
  if (node.type === "router") {
    const anyDown = (node.interfaces ?? []).some((i) => i.up === false);
    if (anyDown) return "fault";
    if (node.nat && !node.nat.enabled) return "warn";
    if (node.qos?.enabled) {
      const totalUsed = (node.qos.allocations ?? []).reduce((s, a) => s + Number(a.limitMbps || 0), 0);
      const anyStarved = (node.qos.allocations ?? []).some(
        (a) => a.minRequiredMbps > 0 && Number(a.limitMbps || 0) < a.minRequiredMbps
      );
      if (totalUsed > node.qos.totalMbps || anyStarved) return "warn";
    }
    return "ok";
  }
  return "ok";
}

function buildDeviceIcon(type) {
  const g = el("g", { class: "svg-icon" });
  if (type === "pc") {
    g.appendChild(el("rect", { x: -22, y: -20, width: 44, height: 28, rx: 4, class: "icon-body" }));
    g.appendChild(el("rect", { x: -17, y: -15, width: 34, height: 18, rx: 2, class: "icon-screen" }));
    g.appendChild(el("rect", { x: -6, y: 8, width: 12, height: 5, class: "icon-stand" }));
    g.appendChild(el("rect", { x: -14, y: 13, width: 28, height: 4, rx: 2, class: "icon-stand" }));
  } else if (type === "switch") {
    g.appendChild(el("rect", { x: -28, y: -14, width: 56, height: 26, rx: 5, class: "icon-body" }));
    for (let i = 0; i < 4; i++) {
      g.appendChild(el("rect", { x: -20 + i * 11, y: -5, width: 7, height: 7, rx: 1, class: "icon-port" }));
    }
  } else if (type === "router") {
    g.appendChild(el("ellipse", { cx: 0, cy: 5, rx: 27, ry: 12, class: "icon-body" }));
    g.appendChild(el("rect", { x: -27, y: -9, width: 54, height: 14, class: "icon-body" }));
    g.appendChild(el("ellipse", { cx: 0, cy: -9, rx: 27, ry: 12, class: "icon-top" }));
    g.appendChild(el("path", { d: "M-12,-9 L12,-9 M0,-14 L0,-4", class: "icon-arrows" }));
  } else if (type === "server") {
    g.appendChild(el("rect", { x: -20, y: -24, width: 40, height: 46, rx: 5, class: "icon-body" }));
    g.appendChild(el("line", { x1: -13, y1: -12, x2: 13, y2: -12, class: "icon-slot" }));
    g.appendChild(el("line", { x1: -13, y1: -2, x2: 13, y2: -2, class: "icon-slot" }));
    g.appendChild(el("line", { x1: -13, y1: 8, x2: 13, y2: 8, class: "icon-slot" }));
    g.appendChild(el("circle", { cx: 10, cy: 15, r: 2.5, class: "icon-screen" }));
  }
  return g;
}

/**
 * Renders the interactive 2D SVG topology inside the target <svg> element.
 */
export function renderTopologySvg(svgEl, topology, options = {}) {
  const {
    selected = null,
    sourceId = null,
    targetId = "srv1",
    highlightLinkIds = [],
    onSelectNode = () => {},
    onSelectLink = () => {},
  } = options;

  const highlightSet = new Set(highlightLinkIds);
  svgEl.innerHTML = "";

  // Schematic corner registration marks (clean drafting frame, no background dot grid)
  const frameGroup = el("g", { class: "svg-frame-marks", "aria-hidden": "true" });
  const corners = [
    "M14,28 L14,14 L28,14",
    "M872,14 L886,14 L886,28",
    "M14,452 L14,466 L28,466",
    "M872,466 L886,466 L886,452",
  ];
  for (const d of corners) {
    frameGroup.appendChild(el("path", { d, class: "svg-frame-tick" }));
  }
  svgEl.appendChild(frameGroup);

  // 1. Links layer
  const linksGroup = el("g", { class: "links-layer" });
  for (const link of topology.links) {
    const a = getNode(topology, link.a);
    const b = getNode(topology, link.b);
    if (!a || !b) continue;

    const up = isLinkUp(topology, link);
    const isSel = selected?.kind === "link" && selected.id === link.id;
    const isHighlighted = highlightSet.has(link.id);

    const g = el("g", {
      class: [
        "link-item",
        up ? "is-up" : "is-down",
        isSel ? "is-selected" : "",
        isHighlighted ? "is-highlighted" : "",
      ].filter(Boolean).join(" "),
      tabindex: "0",
      role: "button",
      "aria-label": `Kabel ${a.label} ke ${b.label}, ${up ? "tersambung" : "terputus"}`,
    });

    // Wide invisible hit area for mobile touch friendliness
    g.appendChild(el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "link-hit" }));
    g.appendChild(el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "link-line" }));

    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;

    if (!up) {
      g.appendChild(el("circle", { cx: mx, cy: my, r: 11, class: "link-fault-badge" }));
      g.appendChild(el("text", { x: mx, y: my + 4, "text-anchor": "middle", class: "link-fault-x" }, ["×"]));
    } else if (isSel) {
      g.appendChild(el("circle", { cx: mx, cy: my, r: 6, class: "link-ok-dot" }));
    }

    // Port tags positioned at a fixed offset outside node halos and away from bottom labels
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    // Perpendicular vector pointing generally upward/sideways
    let nx = -uy;
    let ny = ux;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }

    const placePortTag = (node, fromNodeX, fromNodeY, dirSign, labelText) => {
      const offsetDist = Math.min(54, dist * 0.34);
      let px = fromNodeX + ux * dirSign * offsetDist + nx * 13;
      let py = fromNodeY + uy * dirSign * offsetDist + ny * 13;
      // Avoid bottom label boxes of all nodes (approx. +/-88px horizontally, +18..+86px vertically)
      const hitsAnyLabel = (x, y) =>
        topology.nodes.some(
          (n) => Math.abs(x - n.x) < 88 && y > n.y + 16 && y < n.y + 86
        );
      if (hitsAnyLabel(px, py)) {
        const altX = fromNodeX + ux * dirSign * offsetDist - nx * 13;
        const altY = fromNodeY + uy * dirSign * offsetDist - ny * 13;
        if (!hitsAnyLabel(altX, altY)) {
          px = altX;
          py = altY;
        } else {
          py = node.y + 12;
          px = node.x + (px >= node.x ? 1 : -1) * 56;
        }
      }
      g.appendChild(el("text", { x: px, y: py, "text-anchor": "middle", class: "port-tag" }, [labelText]));
    };

    if (a.type === "switch" || a.type === "router") {
      placePortTag(a, a.x, a.y, 1, link.aPort);
    }
    if (b.type === "switch" || b.type === "router") {
      placePortTag(b, b.x, b.y, -1, link.bPort);
    }

    g.addEventListener("click", () => onSelectLink(link.id));
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelectLink(link.id);
      }
    });

    linksGroup.appendChild(g);
  }
  svgEl.appendChild(linksGroup);

  // 2. Packet animation layer (populated dynamically on Tes Ping)
  svgEl.appendChild(el("g", { id: "packet-layer" }));

  // 3. Nodes layer
  const nodesGroup = el("g", { class: "nodes-layer" });
  for (const node of topology.nodes) {
    const isSel = selected?.kind === "node" && selected.id === node.id;
    const status = getDeviceStatus(topology, node);
    const isSource = node.id === sourceId;
    const isTarget = node.id === targetId;

    const g = el("g", {
      transform: `translate(${node.x}, ${node.y})`,
      class: [
        "node-item",
        `type-${node.type}`,
        `status-${status}`,
        isSel ? "is-selected" : "",
      ].filter(Boolean).join(" "),
      tabindex: "0",
      role: "button",
      "aria-label": `${node.label} (${node.type})`,
    });

    // Halo ring
    g.appendChild(el("circle", { cx: 0, cy: 0, r: 36, class: "node-halo" }));
    g.appendChild(buildDeviceIcon(node.type));

    // Status LED
    g.appendChild(el("circle", { cx: 24, cy: -22, r: 5.5, class: "node-led" }));

    // Source / Target / Public role tag above device
    if (isSource) {
      g.appendChild(el("rect", { x: -32, y: -48, width: 64, height: 16, rx: 3, class: "role-pill role-source" }));
      g.appendChild(el("text", { x: 0, y: -37, "text-anchor": "middle", class: "role-pill-text" }, ["SUMBER"]));
    } else if (isTarget) {
      const labelTxt = node.isPublic ? "PUBLIK" : "TUJUAN";
      g.appendChild(el("rect", { x: -32, y: -48, width: 64, height: 16, rx: 3, class: "role-pill role-target" }));
      g.appendChild(el("text", { x: 0, y: -37, "text-anchor": "middle", class: "role-pill-text" }, [labelTxt]));
    }

    // Label + IP badge underneath (clear of r=36 halo)
    g.appendChild(el("text", { x: 0, y: 51, "text-anchor": "middle", class: "node-label" }, [node.label]));

    if (node.type === "pc" || node.type === "server") {
      g.appendChild(
        el("text", { x: 0, y: 66, "text-anchor": "middle", class: "node-sub" }, [
          formatCompactCidr(node.ip, node.mask),
        ])
      );
    } else if (node.type === "router") {
      const ifaces = node.interfaces ?? [];
      let nextY = 66;
      if (ifaces.length <= 2) {
        for (const iface of ifaces) {
          g.appendChild(
            el("text", { x: 0, y: nextY, "text-anchor": "middle", class: "node-sub" }, [
              `${iface.id}: ${iface.ip}`,
            ])
          );
          nextY += 13;
        }
      } else {
        g.appendChild(
          el("text", { x: 0, y: nextY, "text-anchor": "middle", class: "node-sub" }, [
            `${ifaces.length} Interface`,
          ])
        );
        nextY += 13;
      }
      const tags = [];
      if (node.nat) tags.push(`NAT:${node.nat.enabled ? "ON" : "OFF"}`);
      if (node.qos?.enabled) {
        const used = (node.qos.allocations ?? []).reduce((s, a) => s + Number(a.limitMbps || 0), 0);
        tags.push(`QoS:${used}/${node.qos.totalMbps}M`);
      }
      if (tags.length > 0) {
        g.appendChild(el("text", { x: 0, y: nextY, "text-anchor": "middle", class: "node-sub node-sub-accent" }, [tags.join(" • ")]));
      }
    } else if (node.type === "switch") {
      g.appendChild(el("text", { x: 0, y: 66, "text-anchor": "middle", class: "node-sub" }, ["Layer 2 Switch"]));
    }

    g.addEventListener("click", () => onSelectNode(node.id));
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelectNode(node.id);
      }
    });

    nodesGroup.appendChild(g);
  }
  svgEl.appendChild(nodesGroup);
}

/**
 * Plays a lightweight SVG dot animation across links involved in the ping test.
 */
export function playPacketAnimation(svgEl, topology, pathLinkIds, success) {
  const layer = svgEl.querySelector("#packet-layer");
  if (!layer) return;
  layer.innerHTML = "";
  if (!pathLinkIds || pathLinkIds.length === 0) return;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  const links = pathLinkIds
    .map((id) => topology.links.find((l) => l.id === id))
    .filter(Boolean);

  for (const link of links) {
    const a = getNode(topology, link.a);
    const b = getNode(topology, link.b);
    if (!a || !b) continue;

    const dot = el("circle", {
      r: 5,
      cx: a.x,
      cy: a.y,
      class: success ? "packet-dot is-ok" : "packet-dot is-fail",
    });
    layer.appendChild(dot);

    const start = performance.now();
    const duration = 520;
    function step(now) {
      const t = Math.min(1, (now - start) / duration);
      dot.setAttribute("cx", String(a.x + (b.x - a.x) * t));
      dot.setAttribute("cy", String(a.y + (b.y - a.y) * t));
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        dot.remove();
      }
    }
    requestAnimationFrame(step);
  }
}
