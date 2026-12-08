import {
  getPrefixFromMaskInt,
  isUsableHostIp,
  parseIp,
  sameSubnetInt,
} from "./ip.js";

/**
 * Finds a node by ID in the topology.
 * @param {object} topology
 * @param {string} nodeId
 */
export function getNode(topology, nodeId) {
  return topology.nodes.find((n) => n.id === nodeId) ?? null;
}

/**
 * Checks if a specific port on a node is administratively UP.
 * @param {object} node
 * @param {string} portId
 * @returns {boolean}
 */
export function isNodePortUp(node, portId) {
  if (!node) return false;
  if (node.type === "pc" || node.type === "server") {
    return node.portUp !== false;
  }
  if (node.type === "switch") {
    return node.ports?.[portId] !== false;
  }
  if (node.type === "router") {
    const iface = node.interfaces?.find((i) => i.id === portId);
    return iface ? iface.up !== false : false;
  }
  return false;
}

/**
 * Checks if a link is physically and administratively UP on both ends.
 * @param {object} topology
 * @param {object} link
 * @returns {boolean}
 */
export function isLinkUp(topology, link) {
  if (!link || link.cableOk === false) return false;
  const nodeA = getNode(topology, link.a);
  const nodeB = getNode(topology, link.b);
  return isNodePortUp(nodeA, link.aPort) && isNodePortUp(nodeB, link.bPort);
}

/**
 * Returns all active L2 endpoints reachable from a given node (and optional router interface).
 * Switches bridge L2 frames across all their active ports; routers terminate L2 domains.
 * @param {object} topology
 * @param {string} startNodeId
 * @param {string | null} startPortId
 */
export function getL2BroadcastDomain(topology, startNodeId, startPortId = null) {
  const startNode = getNode(topology, startNodeId);
  const endpoints = [];
  const activeLinkIds = [];
  const activeNodeIds = new Set();

  if (!startNode) {
    return { endpoints, activeLinkIds, activeNodeIds };
  }

  const visitedSwitches = new Set();
  const visitedLinks = new Set();
  const queue = [];

  if (startNode.type === "switch") {
    visitedSwitches.add(startNode.id);
    queue.push({ nodeId: startNode.id, portId: null });
  } else {
    activeNodeIds.add(startNode.id);
    if (startNode.type === "router") {
      const iface = startNode.interfaces?.find((i) => i.id === startPortId);
      if (iface) {
        endpoints.push({
          nodeId: startNode.id,
          portId: iface.id,
          label: `${startNode.label} (${iface.id})`,
          node: startNode,
          iface,
          ip: iface.ip,
          mask: iface.mask,
        });
      }
    } else {
      endpoints.push({
        nodeId: startNode.id,
        portId: startPortId ?? "eth0",
        label: startNode.label,
        node: startNode,
        iface: null,
        ip: startNode.ip,
        mask: startNode.mask,
      });
    }
    queue.push({ nodeId: startNode.id, portId: startPortId });
  }

  while (queue.length > 0) {
    const current = queue.shift();
    for (const link of topology.links) {
      if (visitedLinks.has(link.id)) continue;

      let nextNodeId = null;
      let nextPortId = null;
      if (link.a === current.nodeId && (!current.portId || link.aPort === current.portId)) {
        nextNodeId = link.b;
        nextPortId = link.bPort;
      } else if (link.b === current.nodeId && (!current.portId || link.bPort === current.portId)) {
        nextNodeId = link.a;
        nextPortId = link.aPort;
      }

      if (!nextNodeId) continue;
      if (!isLinkUp(topology, link)) continue;

      visitedLinks.add(link.id);
      activeLinkIds.push(link.id);
      const nextNode = getNode(topology, nextNodeId);
      if (!nextNode) continue;
      activeNodeIds.add(nextNode.id);

      if (nextNode.type === "switch") {
        if (!visitedSwitches.has(nextNode.id)) {
          visitedSwitches.add(nextNode.id);
          queue.push({ nodeId: nextNode.id, portId: null });
        }
      } else if (nextNode.type === "router") {
        const iface = nextNode.interfaces?.find((i) => i.id === nextPortId);
        if (iface) {
          endpoints.push({
            nodeId: nextNode.id,
            portId: iface.id,
            label: `${nextNode.label} (${iface.id})`,
            node: nextNode,
            iface,
            ip: iface.ip,
            mask: iface.mask,
          });
        }
      } else {
        endpoints.push({
          nodeId: nextNode.id,
          portId: nextPortId,
          label: nextNode.label,
          node: nextNode,
          iface: null,
          ip: nextNode.ip,
          mask: nextNode.mask,
        });
      }
    }
  }

  return { endpoints, activeLinkIds, activeNodeIds };
}

function findIpConflicts(endpoints) {
  const byIp = new Map();
  for (const ep of endpoints) {
    const ipInt = parseIp(ep.ip);
    if (ipInt === null) continue;
    if (!byIp.has(ipInt)) byIp.set(ipInt, []);
    byIp.get(ipInt).push(ep);
  }
  const conflicts = new Map();
  for (const [ipInt, list] of byIp.entries()) {
    if (list.length > 1) conflicts.set(ipInt, list);
  }
  return conflicts;
}

function validateEndpointAddressing(ipStr, maskStr) {
  const ip = parseIp(ipStr);
  const mask = parseIp(maskStr);
  if (ip === null) return { ok: false, reason: "Alamat IP tidak valid" };
  if (mask === null) return { ok: false, reason: "Subnet mask tidak valid" };
  const prefix = getPrefixFromMaskInt(mask);
  if (prefix < 1 || prefix > 30) {
    return { ok: false, reason: "Subnet mask tidak valid untuk host" };
  }
  if (!isUsableHostIp(ip, mask)) {
    return {
      ok: false,
      reason: "IP merupakan alamat network/broadcast atau reserved, bukan host yang valid",
    };
  }
  return { ok: true, ip, mask, prefix };
}

function findPhysicalL2PeerByIp(topology, startNodeId, ipInt) {
  const visited = new Set([startNodeId]);
  const queue = [startNodeId];
  while (queue.length > 0) {
    const curId = queue.shift();
    for (const link of topology.links) {
      let nextId = null;
      if (link.a === curId) nextId = link.b;
      else if (link.b === curId) nextId = link.a;
      if (!nextId || visited.has(nextId)) continue;
      visited.add(nextId);
      const nextNode = getNode(topology, nextId);
      if (!nextNode) continue;
      if (nextNode.type === "switch") {
        queue.push(nextId);
      } else if ((nextNode.type === "pc" || nextNode.type === "server") && parseIp(nextNode.ip) === ipInt) {
        return nextNode;
      }
    }
  }
  return null;
}

function isIpAssignedAnywhere(topology, ipInt) {
  for (const node of topology.nodes) {
    if (node.type === "pc" || node.type === "server") {
      if (parseIp(node.ip) === ipInt) return true;
    } else if (node.type === "router") {
      for (const iface of node.interfaces ?? []) {
        if (parseIp(iface.ip) === ipInt) return true;
      }
    }
  }
  return false;
}

function isPrivateIpInt(ipInt) {
  const a = (ipInt >>> 24) & 0xff;
  const b = (ipInt >>> 16) & 0xff;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function validateNatOnExit(router, outIface, sourceNode, srcCheck, terseErrors = false) {
  if (!outIface.isWan && !router.nat) return { ok: true, applied: false };
  if (!outIface.isWan) return { ok: true, applied: false };
  if (!isPrivateIpInt(srcCheck.ip)) return { ok: true, applied: false };

  const nat = router.nat;
  if (!nat || !nat.enabled) {
    return {
      ok: false,
      code: "NAT_DISABLED",
      message: terseErrors
        ? `Request timed out: Paket IP privat menuju jaringan publik gagal mendapat balasan (periksa status NAT).`
        : `Request timed out: Paket IP privat (${sourceNode.ip}) keluar ke jaringan publik tanpa NAT. Aktifkan NAT pada ${router.label}!`,
    };
  }

  if (nat.wanInterface !== outIface.id) {
    return {
      ok: false,
      code: "NAT_WRONG_IFACE",
      message: terseErrors
        ? `Request timed out: Translasi NAT gagal pada jalur keluar WAN (periksa interface NAT).`
        : `Request timed out: Interface keluar NAT pada ${router.label} salah (${nat.wanInterface || "kosong"}, seharusnya ${outIface.id}).`,
    };
  }

  const natSrcIp = parseIp(nat.sourceSubnet ?? "");
  const natSrcMask = parseIp(nat.sourceMask ?? "");
  const natPrefix = natSrcMask !== null ? getPrefixFromMaskInt(natSrcMask) : -1;
  if (natSrcIp === null || natSrcMask === null || natPrefix < 0) {
    return {
      ok: false,
      code: "NAT_INVALID_SUBNET",
      message: terseErrors
        ? `Request timed out: Konfigurasi subnet sumber NAT tidak valid.`
        : `Request timed out: Konfigurasi Source Subnet/Mask NAT pada ${router.label} tidak valid.`,
    };
  }

  if (!sameSubnetInt(srcCheck.ip, natSrcIp, natSrcMask)) {
    return {
      ok: false,
      code: "NAT_SUBNET_MISMATCH",
      message: terseErrors
        ? `Request timed out: Aturan subnet sumber NAT tidak mencakup IP pengirim.`
        : `Request timed out: Aturan NAT pada ${router.label} (${nat.sourceSubnet}/${natPrefix}) tidak mencakup IP ${sourceNode.label} (${sourceNode.ip}).`,
    };
  }

  return { ok: true, applied: true };
}

function findMatchingRoute(router, destIp) {
  let bestRoute = null;
  let bestPrefix = -1;
  for (const r of router.routes ?? []) {
    const rDest = parseIp(r.dest);
    const rMask = parseIp(r.mask);
    if (rDest === null || rMask === null) continue;
    const prefix = getPrefixFromMaskInt(rMask);
    if (prefix < 0) continue;
    if (sameSubnetInt(destIp, rDest, rMask) && prefix > bestPrefix) {
      bestPrefix = prefix;
      bestRoute = r;
    }
  }
  return bestRoute;
}

function forwardThroughRouters({
  topology,
  router,
  sourceNode,
  srcCheck,
  destIp,
  destIpStr,
  visitedRouters,
  accNodeIds,
  accLinkIds,
  natApplied,
  hopsUsed,
  terseErrors = false,
}) {
  if (visitedRouters.has(router.id) || hopsUsed > 5) {
    return {
      ok: false,
      code: "ROUTING_LOOP",
      message: `TTL expired in transit: Terjadi routing loop pada ${router.label}.`,
      ttl: 0,
      pathNodeIds: Array.from(accNodeIds),
      pathLinkIds: accLinkIds,
    };
  }
  visitedRouters.add(router.id);

  // 1. Check directly connected subnets on this router
  const directIfaces = (router.interfaces ?? []).filter((iface) => {
    const check = validateEndpointAddressing(iface.ip, iface.mask);
    return check.ok && sameSubnetInt(check.ip, destIp, check.mask);
  });

  let outIface = null;
  let nextHopIpInt = null;

  if (directIfaces.length > 0) {
    outIface = directIfaces.find((iface) => iface.up !== false) ?? null;
    if (!outIface) {
      return {
        ok: false,
        code: "ROUTER_PORT_DOWN",
        message: terseErrors
          ? `Destination host unreachable: Jalur terhenti karena salah satu interface router sedang DOWN.`
          : `Destination host unreachable: Interface ${directIfaces[0].id} pada ${router.label} dalam kondisi mati (DOWN).`,
        ttl: 0,
        pathNodeIds: Array.from(accNodeIds),
        pathLinkIds: accLinkIds,
      };
    }
  } else {
    // 2. Consult static/default route table
    const route = findMatchingRoute(router, destIp);
    if (!route) {
      return {
        ok: false,
        code: "NO_ROUTE",
        message: `Destination host unreachable: ${router.label} tidak memiliki rute menuju ${destIpStr}.`,
        ttl: 0,
        pathNodeIds: Array.from(accNodeIds),
        pathLinkIds: accLinkIds,
      };
    }
    outIface = (router.interfaces ?? []).find((i) => i.id === route.iface) ?? null;
    if (!outIface) {
      return {
        ok: false,
        code: "NO_ROUTE",
        message: `Destination host unreachable: Interface rute ${route.iface} tidak ditemukan pada ${router.label}.`,
        ttl: 0,
        pathNodeIds: Array.from(accNodeIds),
        pathLinkIds: accLinkIds,
      };
    }
    if (outIface.up === false) {
      return {
        ok: false,
        code: "ROUTER_PORT_DOWN",
        message: terseErrors
          ? `Destination host unreachable: Jalur terhenti karena salah satu interface router sedang DOWN.`
          : `Destination host unreachable: Interface ${outIface.id} pada ${router.label} dalam kondisi mati (DOWN).`,
        ttl: 0,
        pathNodeIds: Array.from(accNodeIds),
        pathLinkIds: accLinkIds,
      };
    }
    nextHopIpInt = parseIp(route.nextHop);
  }

  // If pinging this router's own egress interface
  if (parseIp(outIface.ip) === destIp) {
    const ttl = Math.max(1, 64 - hopsUsed);
    return {
      ok: true,
      code: "OK",
      message: `Reply from ${destIpStr}: bytes=32 time=${hopsUsed + 1}ms TTL=${ttl}`,
      ttl,
      pathNodeIds: Array.from(accNodeIds),
      pathLinkIds: accLinkIds,
    };
  }

  // Validate NAT if exiting a WAN interface
  const natRes = validateNatOnExit(router, outIface, sourceNode, srcCheck, terseErrors);
  if (!natRes.ok) {
    return {
      ok: false,
      code: natRes.code,
      message: natRes.message,
      ttl: 0,
      pathNodeIds: Array.from(accNodeIds),
      pathLinkIds: accLinkIds,
    };
  }
  const nowNatApplied = natApplied || natRes.applied;

  const outDomain = getL2BroadcastDomain(topology, router.id, outIface.id);
  const mergedNodes = new Set([...accNodeIds, ...outDomain.activeNodeIds]);
  const mergedLinks = [...accLinkIds, ...outDomain.activeLinkIds];

  if (outDomain.activeLinkIds.length === 0) {
    return {
      ok: false,
      code: "EGRESS_CABLE_DOWN",
      message: `Destination host unreachable: Kabel dari ${router.label} (${outIface.id}) ke segmen berikutnya terputus/mati.`,
      ttl: 0,
      pathNodeIds: Array.from(mergedNodes),
      pathLinkIds: mergedLinks,
    };
  }

  const outConflicts = findIpConflicts(outDomain.endpoints);
  if (outConflicts.has(parseIp(outIface.ip))) {
    const owners = outConflicts.get(parseIp(outIface.ip)).map((ep) => ep.label);
    return {
      ok: false,
      code: "IP_CONFLICT",
      message: `IP address conflict: IP interface ${outIface.ip} pada ${router.label} bentrok (${owners.join(" & ")}).`,
      ttl: 0,
      pathNodeIds: Array.from(mergedNodes),
      pathLinkIds: mergedLinks,
    };
  }

  if (nextHopIpInt !== null) {
    const nextRouterEp = outDomain.endpoints.find(
      (ep) => ep.node.type === "router" && parseIp(ep.ip) === nextHopIpInt
    );
    if (!nextRouterEp) {
      return {
        ok: false,
        code: "NEXT_HOP_UNREACHABLE",
        message: `Destination host unreachable: Next-hop router dari ${router.label} (${outIface.id}) tidak merespons.`,
        ttl: 0,
        pathNodeIds: Array.from(mergedNodes),
        pathLinkIds: mergedLinks,
      };
    }

    const outCheck = validateEndpointAddressing(outIface.ip, outIface.mask);
    const nhCheck = validateEndpointAddressing(nextRouterEp.ip, nextRouterEp.mask);
    if (!outCheck.ok || !nhCheck.ok || !sameSubnetInt(outCheck.ip, nhCheck.ip, nhCheck.mask)) {
      return {
        ok: false,
        code: "ROUTER_LINK_MISMATCH",
        message: `Request timed out: IP/Mask link antar-router (${router.label} ↔ ${nextRouterEp.label}) tidak cocok.`,
        ttl: 0,
        pathNodeIds: Array.from(mergedNodes),
        pathLinkIds: mergedLinks,
      };
    }

    return forwardThroughRouters({
      topology,
      router: nextRouterEp.node,
      sourceNode,
      srcCheck,
      destIp,
      destIpStr,
      visitedRouters,
      accNodeIds: mergedNodes,
      accLinkIds: mergedLinks,
      natApplied: nowNatApplied,
      hopsUsed: hopsUsed + 1,
      terseErrors,
    });
  }

  // Final hop on directly connected destination segment
  if (outConflicts.has(destIp)) {
    const owners = outConflicts.get(destIp).map((ep) => ep.label);
    return {
      ok: false,
      code: "IP_CONFLICT",
      message: `IP address conflict: Alamat tujuan ${destIpStr} ganda (${owners.join(" & ")}).`,
      ttl: 0,
      pathNodeIds: Array.from(mergedNodes),
      pathLinkIds: mergedLinks,
    };
  }

  const targetEp = outDomain.endpoints.find((ep) => parseIp(ep.ip) === destIp);
  if (!targetEp) {
    return {
      ok: false,
      code: "TIMEOUT",
      message: `Request timed out: Paket diteruskan ${router.label}, tetapi ${destIpStr} tidak merespons (cek kabel/port atau IP tujuan).`,
      ttl: 0,
      pathNodeIds: Array.from(mergedNodes),
      pathLinkIds: mergedLinks,
    };
  }

  const outCheck = validateEndpointAddressing(outIface.ip, outIface.mask);
  const dstCheck = validateEndpointAddressing(targetEp.ip, targetEp.mask);
  if (!dstCheck.ok || !sameSubnetInt(dstCheck.ip, outCheck.ip, dstCheck.mask)) {
    return {
      ok: false,
      code: "TARGET_MASK_MISMATCH",
      message: `Request timed out: Subnet mask pada ${targetEp.label} tidak cocok dengan interface ${router.label} (${outIface.id}).`,
      ttl: 0,
      pathNodeIds: Array.from(mergedNodes),
      pathLinkIds: mergedLinks,
    };
  }

  if (targetEp.node.type === "pc" || targetEp.node.type === "server") {
    if (targetEp.node.isPublic && !nowNatApplied) {
      return {
        ok: false,
        code: "NAT_REQUIRED",
        message: `Request timed out: Server publik (${destIpStr}) tidak dapat membalas ke IP privat tanpa NAT.`,
        ttl: 0,
        pathNodeIds: Array.from(mergedNodes),
        pathLinkIds: mergedLinks,
      };
    }

    const targetGw = parseIp(targetEp.node.gateway ?? "");
    if (targetGw !== outCheck.ip) {
      return {
        ok: false,
        code: "TARGET_GATEWAY_WRONG",
        message: `Request timed out: ${targetEp.label} gagal membalas paket (cek Default Gateway pada ${targetEp.label}).`,
        ttl: 0,
        pathNodeIds: Array.from(mergedNodes),
        pathLinkIds: mergedLinks,
      };
    }
  }

  const ttl = Math.max(1, 64 - hopsUsed);
  return {
    ok: true,
    code: "OK",
    message: `Reply from ${destIpStr}: bytes=32 time=${hopsUsed + 2}ms TTL=${ttl}`,
    ttl,
    pathNodeIds: Array.from(mergedNodes),
    pathLinkIds: mergedLinks,
  };
}

/**
 * Simulates IPv4 reachability (bidirectional ICMP Ping) from a source PC/Server to a target IP.
 * @param {object} topology
 * @param {object} sourceNode
 * @param {string} destIpStr
 */
export function traceIpReachability(topology, sourceNode, destIpStr, options = {}) {
  const terseErrors = Boolean(options.terseErrors);
  if (!sourceNode || (sourceNode.type !== "pc" && sourceNode.type !== "server")) {
    return {
      ok: false,
      code: "INVALID_SOURCE",
      message: "Perangkat sumber tidak valid.",
      ttl: 0,
      pathNodeIds: [],
      pathLinkIds: [],
    };
  }

  const srcCheck = validateEndpointAddressing(sourceNode.ip, sourceNode.mask);
  if (!srcCheck.ok) {
    return {
      ok: false,
      code: "INVALID_SOURCE_IP",
      message: `Destination host unreachable: ${srcCheck.reason} pada ${sourceNode.label}.`,
      ttl: 0,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: [],
    };
  }

  const destIp = parseIp(destIpStr);
  if (destIp === null) {
    return {
      ok: false,
      code: "INVALID_TARGET_IP",
      message: `Ping request could not find host ${destIpStr}.`,
      ttl: 0,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: [],
    };
  }

  const domain = getL2BroadcastDomain(topology, sourceNode.id, "eth0");
  if (domain.activeLinkIds.length === 0) {
    return {
      ok: false,
      code: "CABLE_OR_PORT_DOWN",
      message: `Destination host unreachable: Kabel atau port LAN pada ${sourceNode.label} terputus/mati.`,
      ttl: 0,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: [],
    };
  }

  const srcConflicts = findIpConflicts(domain.endpoints);
  if (srcConflicts.has(srcCheck.ip)) {
    const others = srcConflicts
      .get(srcCheck.ip)
      .filter((ep) => ep.nodeId !== sourceNode.id)
      .map((ep) => ep.label);
    return {
      ok: false,
      code: "IP_CONFLICT",
      message: `IP address conflict: IP ${sourceNode.ip} pada ${sourceNode.label} bentrok dengan ${others.join(", ")}.`,
      ttl: 0,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: domain.activeLinkIds,
    };
  }

  if (destIp === srcCheck.ip) {
    return {
      ok: true,
      code: "OK",
      message: `Reply from ${destIpStr}: bytes=32 time<1ms TTL=64`,
      ttl: 64,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: [],
    };
  }

  // Case A: Local subnet according to source
  if (sameSubnetInt(srcCheck.ip, destIp, srcCheck.mask)) {
    if (srcConflicts.has(destIp)) {
      const owners = srcConflicts.get(destIp).map((ep) => ep.label);
      return {
        ok: false,
        code: "IP_CONFLICT",
        message: `IP address conflict: Alamat tujuan ${destIpStr} ganda (${owners.join(" & ")}).`,
        ttl: 0,
        pathNodeIds: [sourceNode.id],
        pathLinkIds: domain.activeLinkIds,
      };
    }

    const targetEp = domain.endpoints.find(
      (ep) => ep.nodeId !== sourceNode.id && parseIp(ep.ip) === destIp
    );

    if (!targetEp) {
      const physicalPeer = findPhysicalL2PeerByIp(topology, sourceNode.id, destIp);
      if (physicalPeer) {
        const peerMask = parseIp(physicalPeer.mask ?? "");
        if (peerMask !== null && sameSubnetInt(destIp, srcCheck.ip, peerMask)) {
          return {
            ok: false,
            code: "CABLE_OR_PORT_DOWN",
            message: `Destination host unreachable: ${physicalPeer.label} (${destIpStr}) tidak dapat dijangkau (cek kabel atau port perangkat menuju tujuan).`,
            ttl: 0,
            pathNodeIds: Array.from(domain.activeNodeIds),
            pathLinkIds: domain.activeLinkIds,
          };
        }
        return {
          ok: false,
          code: "MASK_MISMATCH",
          message: `Request timed out: Subnet mask ${sourceNode.label} tidak cocok dengan ${physicalPeer.label}.`,
          ttl: 0,
          pathNodeIds: Array.from(domain.activeNodeIds),
          pathLinkIds: domain.activeLinkIds,
        };
      }
      if (isIpAssignedAnywhere(topology, destIp)) {
        return {
          ok: false,
          code: "SUBNET_MISMATCH",
          message: `Destination host unreachable: ${sourceNode.label} menganggap ${destIpStr} satu subnet, padahal berada di jaringan lain (cek IP/Subnet Mask).`,
          ttl: 0,
          pathNodeIds: Array.from(domain.activeNodeIds),
          pathLinkIds: domain.activeLinkIds,
        };
      }
      return {
        ok: false,
        code: "TIMEOUT",
        message: `Request timed out: Host ${destIpStr} tidak merespons di segmen lokal (cek kabel/port atau IP tujuan).`,
        ttl: 0,
        pathNodeIds: Array.from(domain.activeNodeIds),
        pathLinkIds: domain.activeLinkIds,
      };
    }

    const dstCheck = validateEndpointAddressing(targetEp.ip, targetEp.mask);
    if (!dstCheck.ok || !sameSubnetInt(dstCheck.ip, srcCheck.ip, dstCheck.mask)) {
      return {
        ok: false,
        code: "MASK_MISMATCH",
        message: `Request timed out: Subnet mask ${sourceNode.label} tidak cocok dengan ${targetEp.label}.`,
        ttl: 0,
        pathNodeIds: Array.from(domain.activeNodeIds),
        pathLinkIds: domain.activeLinkIds,
      };
    }

    return {
      ok: true,
      code: "OK",
      message: `Reply from ${destIpStr}: bytes=32 time=1ms TTL=64`,
      ttl: 64,
      pathNodeIds: Array.from(new Set([...domain.activeNodeIds, targetEp.nodeId])),
      pathLinkIds: domain.activeLinkIds,
    };
  }

  // Case B: Remote subnet -> forward via Default Gateway
  const gwIp = parseIp(sourceNode.gateway ?? "");
  if (gwIp === null) {
    return {
      ok: false,
      code: "NO_GATEWAY",
      message: `Destination host unreachable: Default gateway pada ${sourceNode.label} belum diisi atau tidak valid.`,
      ttl: 0,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: domain.activeLinkIds,
    };
  }

  if (!sameSubnetInt(srcCheck.ip, gwIp, srcCheck.mask)) {
    return {
      ok: false,
      code: "GATEWAY_WRONG_SUBNET",
      message: `Destination host unreachable: Default gateway (${sourceNode.gateway}) tidak satu subnet dengan ${sourceNode.label}.`,
      ttl: 0,
      pathNodeIds: [sourceNode.id],
      pathLinkIds: domain.activeLinkIds,
    };
  }

  if (srcConflicts.has(gwIp)) {
    const owners = srcConflicts.get(gwIp).map((ep) => ep.label);
    return {
      ok: false,
      code: "IP_CONFLICT",
      message: `IP address conflict: IP gateway ${sourceNode.gateway} bentrok (${owners.join(" & ")}).`,
      ttl: 0,
      pathNodeIds: Array.from(domain.activeNodeIds),
      pathLinkIds: domain.activeLinkIds,
    };
  }

  const routerEp = domain.endpoints.find(
    (ep) => ep.node.type === "router" && parseIp(ep.ip) === gwIp
  );

  if (!routerEp) {
    return {
      ok: false,
      code: "GATEWAY_TIMEOUT",
      message: `Request timed out: Gateway ${sourceNode.gateway} tidak merespons (cek IP Gateway ${sourceNode.label} atau kabel/port Router).`,
      ttl: 0,
      pathNodeIds: Array.from(domain.activeNodeIds),
      pathLinkIds: domain.activeLinkIds,
    };
  }

  const gwCheck = validateEndpointAddressing(routerEp.ip, routerEp.mask);
  if (!gwCheck.ok || !sameSubnetInt(gwCheck.ip, srcCheck.ip, gwCheck.mask)) {
    return {
      ok: false,
      code: "MASK_MISMATCH",
      message: `Request timed out: Subnet mask pada ${sourceNode.label} tidak cocok dengan interface ${routerEp.label}.`,
      ttl: 0,
      pathNodeIds: Array.from(domain.activeNodeIds),
      pathLinkIds: domain.activeLinkIds,
    };
  }

  return forwardThroughRouters({
    topology,
    router: routerEp.node,
    sourceNode,
    srcCheck,
    destIp,
    destIpStr,
    visitedRouters: new Set(),
    accNodeIds: new Set(domain.activeNodeIds),
    accLinkIds: [...domain.activeLinkIds],
    natApplied: false,
    hopsUsed: 1,
    terseErrors,
  });
}

/**
 * Validates QoS bandwidth allocations on routers that have QoS enabled.
 * @param {object} topology
 */
export function evaluateBandwidthQos(topology, options = {}) {
  const terseErrors = Boolean(options.terseErrors);
  for (const node of topology.nodes) {
    if (node.type !== "router" || !node.qos?.enabled) continue;
    const qos = node.qos;
    const totalCap = Number(qos.totalMbps);
    let allocated = 0;

    for (const rule of qos.allocations ?? []) {
      const val = Number(rule.limitMbps);
      if (!Number.isFinite(val) || val <= 0) {
        return {
          ok: false,
          code: "BANDWIDTH_INVALID",
          message: `QoS Error: Limit bandwidth untuk ${rule.label} harus lebih dari 0 Mbps.`,
        };
      }
      allocated += val;
    }

    if (allocated > totalCap) {
      return {
        ok: false,
        code: "BANDWIDTH_OVERLOAD",
        message: terseErrors
          ? `QoS Congestion: Total alokasi bandwidth (${allocated} Mbps) melebihi kapasitas link (${totalCap} Mbps).`
          : `QoS Congestion: Total alokasi bandwidth (${allocated} Mbps) melebihi kapasitas link ${node.label} (${totalCap} Mbps).`,
      };
    }

    for (const rule of qos.allocations ?? []) {
      const val = Number(rule.limitMbps);
      if (rule.minRequiredMbps > 0 && val < rule.minRequiredMbps) {
        return {
          ok: false,
          code: "BANDWIDTH_INSUFFICIENT",
          message: terseErrors
            ? `QoS Drop / Lambat: Bandwidth salah satu perangkat di bawah kebutuhan minimal.`
            : `QoS Drop / Terlalu Lambat: Bandwidth ${rule.label} hanya ${val} Mbps, butuh minimal ${rule.minRequiredMbps} Mbps.`,
        };
      }
    }

    return {
      ok: true,
      summary: `QoS OK: Alokasi terpakai ${allocated}/${totalCap} Mbps (semua kebutuhan terpenuhi).`,
    };
  }

  return { ok: true, summary: null };
}

/**
 * Runs a full diagnostic test (optional DNS resolution + ICMP Ping + QoS check) for a case test target.
 * @param {object} topology
 * @param {{ sourceId: string, targetIp: string, targetHostname?: string | null }} testSpec
 */
export function runConnectionTest(topology, testSpec, options = {}) {
  const terseErrors = Boolean(options.terseErrors);
  const source = getNode(topology, testSpec.sourceId);
  if (!source) {
    return {
      ok: false,
      code: "INVALID_SOURCE",
      lines: ["Error: Perangkat sumber tidak ditemukan."],
      pathNodeIds: [],
      pathLinkIds: [],
    };
  }

  let pingRes;
  const headerLines = [];

  if (testSpec.targetHostname) {
    const dnsIpStr = (source.dns ?? "").trim();
    const dnsIp = parseIp(dnsIpStr);
    if (dnsIp === null) {
      return {
        ok: false,
        code: "DNS_MISSING",
        lines: [
          `> ping ${testSpec.targetHostname}`,
          `DNS resolution failed: Alamat DNS Server pada ${source.label} belum diisi atau tidak valid.`,
        ],
        pathNodeIds: [source.id],
        pathLinkIds: [],
      };
    }

    const dnsReach = traceIpReachability(topology, source, dnsIpStr, { terseErrors });
    if (!dnsReach.ok) {
      const extra =
        dnsReach.code === "TIMEOUT" || dnsReach.code === "NO_ROUTE"
          ? `DNS resolution failed: Server DNS (${dnsIpStr}) tidak dapat dijangkau. (${dnsReach.message})`
          : dnsReach.message;
      return {
        ok: false,
        code: dnsReach.code === "OK" ? "DNS_FAIL" : dnsReach.code,
        lines: [`> nslookup ${testSpec.targetHostname} (${dnsIpStr})`, extra],
        pathNodeIds: dnsReach.pathNodeIds,
        pathLinkIds: dnsReach.pathLinkIds,
      };
    }

    const dnsServerNode = topology.nodes.find(
      (n) => (n.type === "server" || n.type === "pc") && parseIp(n.ip) === dnsIp
    );
    const resolvedIp = dnsServerNode?.services?.dnsRecords?.[testSpec.targetHostname] ?? null;

    if (!resolvedIp) {
      return {
        ok: false,
        code: "DNS_WRONG_SERVER",
        lines: [
          `> nslookup ${testSpec.targetHostname} (${dnsIpStr})`,
          `DNS resolution failed: Host ${dnsIpStr} bukan server DNS aktif untuk ${testSpec.targetHostname}.`,
        ],
        pathNodeIds: dnsReach.pathNodeIds,
        pathLinkIds: dnsReach.pathLinkIds,
      };
    }

    headerLines.push(`> nslookup ${testSpec.targetHostname} -> ${resolvedIp} (via ${dnsIpStr})`);
    headerLines.push(`Pinging ${testSpec.targetHostname} [${resolvedIp}] with 32 bytes of data:`);
    pingRes = traceIpReachability(topology, source, resolvedIp, { terseErrors });
  } else {
    headerLines.push(`> ping ${testSpec.targetIp}`);
    pingRes = traceIpReachability(topology, source, testSpec.targetIp, { terseErrors });
  }

  if (!pingRes.ok) {
    return {
      ok: false,
      code: pingRes.code,
      lines: [...headerLines, pingRes.message],
      pathNodeIds: pingRes.pathNodeIds,
      pathLinkIds: pingRes.pathLinkIds,
    };
  }

  // Evaluate QoS Bandwidth limits if router has QoS enabled
  const qosRes = evaluateBandwidthQos(topology, { terseErrors });
  if (!qosRes.ok) {
    return {
      ok: false,
      code: qosRes.code,
      lines: [
        ...headerLines,
        pingRes.message,
        qosRes.message,
      ],
      pathNodeIds: pingRes.pathNodeIds,
      pathLinkIds: pingRes.pathLinkIds,
    };
  }

  const lines = [
    ...headerLines,
    pingRes.message,
    `Packets: Sent = 4, Received = 4, Lost = 0 (0% loss): Koneksi normal!`,
  ];
  if (qosRes.summary) lines.push(qosRes.summary);

  return {
    ok: true,
    code: "OK",
    lines,
    pathNodeIds: pingRes.pathNodeIds,
    pathLinkIds: pingRes.pathLinkIds,
  };
}
