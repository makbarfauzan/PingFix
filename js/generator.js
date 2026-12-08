import { formatIp, parseIp, prefixToMask } from "./ip.js";
import { runConnectionTest } from "./simulator.js";

const SCENARIO_THEMES = [
  {
    pcNames: ["PC Bu Guru", "PC Wali Kelas", "PC Tamu", "PC Kepsek"],
    switchName: "Switch Ruang Guru",
    switchBName: "Switch Lab B",
    routerName: "Router Sekolah",
    routerBName: "Router Pusat",
    serverName: "Server E-Rapor",
    publicServerName: "Portal Cloud Sekolah",
    hostname: "erapor.sekolah.id",
  },
  {
    pcNames: ["PC Kasir 1", "PC Admin", "PC Pengunjung", "PC Gudang"],
    switchName: "Switch Toko",
    switchBName: "Switch Gudang",
    routerName: "Router Cabang",
    routerBName: "Router Pusat",
    serverName: "Server Kasir",
    publicServerName: "API Payment Cloud",
    hostname: "kasir.tokokita.id",
  },
  {
    pcNames: ["PC Lab Ujian", "PC Asisten", "PC Mahasiswa", "PC Dosen"],
    switchName: "Switch Lab A",
    switchBName: "Switch Dosen",
    routerName: "Router Fakultas",
    routerBName: "Router Rektorat",
    serverName: "Server Portal",
    publicServerName: "Server Ujian Online",
    hostname: "portal.kampus.ac.id",
  },
  {
    pcNames: ["PC Loket 1", "PC Perawat", "PC Ruang Tunggu", "PC Apotek"],
    switchName: "Switch Klinik",
    switchBName: "Switch Farmasi",
    routerName: "Router Klinik",
    routerBName: "Router Gateway",
    serverName: "Server SIMRS",
    publicServerName: "BPJS Cloud Server",
    hostname: "simrs.klinik.id",
  },
  {
    pcNames: ["PC Redaksi", "PC Editor", "PC Tamu", "PC Studio"],
    switchName: "Switch Lantai 1",
    switchBName: "Switch Lantai 2",
    routerName: "Router Studio",
    routerBName: "Router Backbone",
    serverName: "Server Media",
    publicServerName: "CDN Cloud Server",
    hostname: "media.kantor.id",
  },
];

function makeRng(seed) {
  if (seed === undefined || seed === null) return () => Math.random();
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

export function cloneTopology(topology) {
  return JSON.parse(JSON.stringify(topology));
}

function makeLanSubnet(rng, prefix, forceBlock = null, forceOct3 = null) {
  const block = forceBlock ?? pick(rng, ["192.168", "10.10", "172.16"]);
  const oct3 = forceOct3 ?? randInt(rng, 10, 80);
  const base = parseIp(`${block}.${oct3}.0`);
  const size = 1 << (32 - prefix);
  const offset = prefix === 24 ? 0 : size * randInt(rng, 0, Math.floor(255 / size) - 1);
  return {
    netInt: (base + offset) >>> 0,
    mask: prefixToMask(prefix),
    prefix,
    size,
  };
}

function makePublicSubnet(rng) {
  const third = randInt(rng, 10, 90);
  return {
    netInt: parseIp(`203.0.${third}.0`),
    mask: prefixToMask(28),
    prefix: 28,
    size: 16,
  };
}

// ============================================================
// TOPOLOGY BUILDERS (Varied layouts per difficulty)
// ============================================================

function buildEasyLanTopology(rng, variant) {
  const theme = pick(rng, SCENARIO_THEMES);
  const prefix = pick(rng, [24, 25, 26]);
  const lan = makeLanSubnet(rng, prefix);
  const pc1Ip = formatIp((lan.netInt + 10) >>> 0);
  const pc2Ip = formatIp((lan.netInt + 11) >>> 0);
  const srvIp = formatIp((lan.netInt + 5) >>> 0);

  const isStar = variant === "easy_star";
  const coords = isStar
    ? { pc1: [185, 115], pc2: [185, 355], sw1: [450, 235], srv1: [725, 235] }
    : { pc1: [155, 125], pc2: [450, 105], sw1: [450, 295], srv1: [740, 295] };

  const sourceId = pick(rng, ["pc1", "pc2"]);
  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: coords.pc1[0], y: coords.pc1[1], ip: pc1Ip, mask: lan.mask, gateway: "", dns: "", portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: coords.pc2[0], y: coords.pc2[1], ip: pc2Ip, mask: lan.mask, gateway: "", dns: "", portUp: true },
    { id: "sw1", type: "switch", label: theme.switchName, x: coords.sw1[0], y: coords.sw1[1], ports: { "Fa0/1": true, "Fa0/2": true, "Fa0/3": true } },
    { id: "srv1", type: "server", label: theme.serverName, x: coords.srv1[0], y: coords.srv1[1], ip: srvIp, mask: lan.mask, gateway: "", dns: "", portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];
  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "sw1", bPort: "Fa0/1", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "sw1", bPort: "Fa0/2", cableOk: true },
    { id: "l3", a: "sw1", aPort: "Fa0/3", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  const srcNode = nodes.find((n) => n.id === sourceId);
  return {
    layoutName: isStar ? "Topologi Star LAN (Sederhana)" : "Topologi Segitiga LAN",
    topology: { nodes, links },
    testSpec: { sourceId, targetIp: srvIp, targetHostname: null },
    story: `${srcNode.label} tidak bisa terhubung ke ${theme.serverName} di jaringan lokal yang sama.`,
    meta: { theme, lan, wan: null, sourceId, sourceLabel: srcNode.label, srvIp, rLanIp: srvIp, hasRouter: false, hasNat: false, hasQos: false },
  };
}

function buildMediumRouterHubTopology(rng, useHostname) {
  const theme = pick(rng, SCENARIO_THEMES);
  const lan0 = makeLanSubnet(rng, 24, "192.168", randInt(rng, 10, 29));
  const lan1 = makeLanSubnet(rng, 24, "192.168", randInt(rng, 30, 49));
  const lan2 = makeLanSubnet(rng, 24, "192.168", randInt(rng, 50, 69));
  const wan = makePublicSubnet(rng);

  const r0Ip = formatIp((lan0.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lan0.netInt + 10) >>> 0);

  const r1Ip = formatIp((lan1.netInt + 1) >>> 0);
  const pc2Ip = formatIp((lan1.netInt + 10) >>> 0);

  const r2Ip = formatIp((lan2.netInt + 1) >>> 0);
  const pc3Ip = formatIp((lan2.netInt + 10) >>> 0);

  const rWanIp = formatIp((wan.netInt + 1) >>> 0);
  const srvIp = formatIp((wan.netInt + 10) >>> 0);

  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 165, y: 105, ip: pc1Ip, mask: lan0.mask, gateway: r0Ip, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 165, y: 365, ip: pc2Ip, mask: lan1.mask, gateway: r1Ip, dns: srvIp, portUp: true },
    { id: "pc3", type: "pc", label: theme.pcNames[2], x: 735, y: 105, ip: pc3Ip, mask: lan2.mask, gateway: r2Ip, dns: srvIp, portUp: true },
    {
      id: "r1",
      type: "router",
      label: theme.routerName,
      x: 450,
      y: 235,
      interfaces: [
        { id: "eth0", label: "Port PC 1", ip: r0Ip, mask: lan0.mask, up: true, isWan: false },
        { id: "eth1", label: "Port PC 2", ip: r1Ip, mask: lan1.mask, up: true, isWan: false },
        { id: "eth2", label: "Port PC 3", ip: r2Ip, mask: lan2.mask, up: true, isWan: false },
        { id: "wan0", label: "WAN Publik", ip: rWanIp, mask: wan.mask, up: true, isWan: true },
      ],
      nat: {
        enabled: true,
        wanInterface: "wan0",
        sourceSubnet: formatIp(lan0.netInt),
        sourceMask: lan0.mask,
      },
    },
    { id: "srv1", type: "server", label: theme.publicServerName, isPublic: true, x: 735, y: 365, ip: srvIp, mask: wan.mask, gateway: rWanIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];

  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "r1", bPort: "eth0", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "r1", bPort: "eth1", cableOk: true },
    { id: "l3", a: "pc3", aPort: "eth0", b: "r1", bPort: "eth2", cableOk: true },
    { id: "l4", a: "r1", aPort: "wan0", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  return {
    layoutName: "Topologi Router Hub (Dikelilingi PC & Server)",
    topology: { nodes, links },
    testSpec: { sourceId: "pc1", targetIp: srvIp, targetHostname: useHostname ? theme.hostname : null },
    story: useHostname
      ? `${theme.pcNames[0]} tidak bisa membuka ${theme.hostname} melalui ${theme.routerName}.`
      : `${theme.pcNames[0]} gagal menghubungi ${theme.publicServerName} lewat ${theme.routerName}.`,
    meta: { theme, lan: lan0, wan, sourceId: "pc1", sourceLabel: theme.pcNames[0], srvIp, rLanIp: r0Ip, rWanIp, hasRouter: true, hasNat: true, natRouterId: "r1", hasQos: false },
  };
}

function buildMediumNatTopology(rng, useHostname) {
  const theme = pick(rng, SCENARIO_THEMES);
  const prefix = pick(rng, [24, 25]);
  const lan = makeLanSubnet(rng, prefix, "192.168");
  const wan = makePublicSubnet(rng);

  const rLanIp = formatIp((lan.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lan.netInt + 10) >>> 0);
  const pc2Ip = formatIp((lan.netInt + 11) >>> 0);
  const rWanIp = formatIp((wan.netInt + 1) >>> 0);
  const srvIp = formatIp((wan.netInt + 10) >>> 0);

  const sourceId = pick(rng, ["pc1", "pc2"]);
  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 120, y: 120, ip: pc1Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 120, y: 350, ip: pc2Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "sw1", type: "switch", label: theme.switchName, x: 330, y: 235, ports: { "Fa0/1": true, "Fa0/2": true, "Gi0/1": true } },
    {
      id: "r1",
      type: "router",
      label: theme.routerName,
      x: 550,
      y: 235,
      interfaces: [
        { id: "eth0", label: "LAN", ip: rLanIp, mask: lan.mask, up: true, isWan: false },
        { id: "wan0", label: "WAN Publik", ip: rWanIp, mask: wan.mask, up: true, isWan: true },
      ],
      nat: {
        enabled: true,
        wanInterface: "wan0",
        sourceSubnet: formatIp(lan.netInt),
        sourceMask: lan.mask,
      },
    },
    { id: "srv1", type: "server", label: theme.publicServerName, isPublic: true, x: 770, y: 235, ip: srvIp, mask: wan.mask, gateway: rWanIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];
  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "sw1", bPort: "Fa0/1", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "sw1", bPort: "Fa0/2", cableOk: true },
    { id: "l3", a: "sw1", aPort: "Gi0/1", b: "r1", bPort: "eth0", cableOk: true },
    { id: "l4", a: "r1", aPort: "wan0", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  const srcNode = nodes.find((n) => n.id === sourceId);
  return {
    layoutName: "Topologi Gateway + NAT Internet",
    topology: { nodes, links },
    testSpec: { sourceId, targetIp: srvIp, targetHostname: useHostname ? theme.hostname : null },
    story: useHostname
      ? `${srcNode.label} tidak bisa mengakses ${theme.hostname} di Internet publik.`
      : `${srcNode.label} tidak bisa menjangkau ${theme.publicServerName} (${srvIp}).`,
    meta: { theme, lan, wan, sourceId, sourceLabel: srcNode.label, srvIp, rLanIp, rWanIp, hasRouter: true, hasNat: true, natRouterId: "r1", hasQos: false },
  };
}

function buildMediumDualLanTopology(rng, useHostname) {
  const theme = pick(rng, SCENARIO_THEMES);
  const lan = makeLanSubnet(rng, 24, "192.168");
  const lanB = makeLanSubnet(rng, 24, "10.20");

  const rLanIp = formatIp((lan.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lan.netInt + 10) >>> 0);
  const pc2Ip = formatIp((lan.netInt + 11) >>> 0);

  const rLanBIp = formatIp((lanB.netInt + 1) >>> 0);
  const pc3Ip = formatIp((lanB.netInt + 20) >>> 0);
  const srvIp = formatIp((lanB.netInt + 10) >>> 0);

  const sourceId = pick(rng, ["pc1", "pc2"]);
  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 105, y: 115, ip: pc1Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 105, y: 355, ip: pc2Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "sw1", type: "switch", label: theme.switchName, x: 280, y: 235, ports: { "Fa0/1": true, "Fa0/2": true, "Gi0/1": true } },
    {
      id: "r1",
      type: "router",
      label: theme.routerName,
      x: 455,
      y: 235,
      interfaces: [
        { id: "eth0", label: "LAN A", ip: rLanIp, mask: lan.mask, up: true, isWan: false },
        { id: "eth1", label: "LAN B", ip: rLanBIp, mask: lanB.mask, up: true, isWan: false },
      ],
    },
    { id: "sw2", type: "switch", label: theme.switchBName, x: 630, y: 235, ports: { "Gi0/1": true, "Fa0/1": true, "Fa0/2": true } },
    { id: "pc3", type: "pc", label: theme.pcNames[2], x: 795, y: 115, ip: pc3Ip, mask: lanB.mask, gateway: rLanBIp, dns: srvIp, portUp: true },
    { id: "srv1", type: "server", label: theme.serverName, x: 795, y: 355, ip: srvIp, mask: lanB.mask, gateway: rLanBIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];
  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "sw1", bPort: "Fa0/1", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "sw1", bPort: "Fa0/2", cableOk: true },
    { id: "l3", a: "sw1", aPort: "Gi0/1", b: "r1", bPort: "eth0", cableOk: true },
    { id: "l4", a: "r1", aPort: "eth1", b: "sw2", bPort: "Gi0/1", cableOk: true },
    { id: "l5", a: "sw2", aPort: "Fa0/1", b: "pc3", bPort: "eth0", cableOk: true },
    { id: "l6", a: "sw2", aPort: "Fa0/2", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  const srcNode = nodes.find((n) => n.id === sourceId);
  return {
    layoutName: "Topologi Dua Segmen LAN (2 Switch + Router)",
    topology: { nodes, links },
    testSpec: { sourceId, targetIp: srvIp, targetHostname: useHostname ? theme.hostname : null },
    story: useHostname
      ? `${srcNode.label} di LAN A gagal membuka ${theme.hostname} di LAN B.`
      : `${srcNode.label} di LAN A tidak tersambung ke ${theme.serverName} di LAN B.`,
    meta: { theme, lan, wan: lanB, sourceId, sourceLabel: srcNode.label, srvIp, rLanIp, rWanIp: rLanBIp, hasRouter: true, hasNat: false, hasQos: false },
  };
}

function buildMediumQosTopology(rng) {
  const theme = pick(rng, SCENARIO_THEMES);
  const lan = makeLanSubnet(rng, 24, "192.168");
  const wan = makePublicSubnet(rng);

  const rLanIp = formatIp((lan.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lan.netInt + 10) >>> 0);
  const pc2Ip = formatIp((lan.netInt + 11) >>> 0);
  const pc3Ip = formatIp((lan.netInt + 12) >>> 0);
  const rWanIp = formatIp((wan.netInt + 1) >>> 0);
  const srvIp = formatIp((wan.netInt + 10) >>> 0);

  const totalMbps = pick(rng, [50, 60, 100]);
  const req1 = Math.round(totalMbps * 0.4);
  const req2 = Math.round(totalMbps * 0.3);
  const req3 = Math.round(totalMbps * 0.1);

  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 120, y: 90, ip: pc1Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 120, y: 235, ip: pc2Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "pc3", type: "pc", label: theme.pcNames[2], x: 120, y: 380, ip: pc3Ip, mask: lan.mask, gateway: rLanIp, dns: srvIp, portUp: true },
    { id: "sw1", type: "switch", label: theme.switchName, x: 350, y: 235, ports: { "Fa0/1": true, "Fa0/2": true, "Fa0/3": true, "Gi0/1": true } },
    {
      id: "r1",
      type: "router",
      label: theme.routerName,
      x: 565,
      y: 235,
      interfaces: [
        { id: "eth0", label: "LAN", ip: rLanIp, mask: lan.mask, up: true, isWan: false },
        { id: "wan0", label: "ISP WAN", ip: rWanIp, mask: wan.mask, up: true, isWan: true },
      ],
      nat: {
        enabled: true,
        wanInterface: "wan0",
        sourceSubnet: formatIp(lan.netInt),
        sourceMask: lan.mask,
      },
      qos: {
        enabled: true,
        totalMbps,
        allocations: [
          { nodeId: "pc1", label: theme.pcNames[0], limitMbps: req1, minRequiredMbps: req1 },
          { nodeId: "pc2", label: theme.pcNames[1], limitMbps: req2, minRequiredMbps: req2 },
          { nodeId: "pc3", label: theme.pcNames[2], limitMbps: totalMbps - req1 - req2, minRequiredMbps: req3 },
        ],
      },
    },
    { id: "srv1", type: "server", label: theme.publicServerName, isPublic: true, x: 775, y: 235, ip: srvIp, mask: wan.mask, gateway: rWanIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];
  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "sw1", bPort: "Fa0/1", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "sw1", bPort: "Fa0/2", cableOk: true },
    { id: "l3", a: "pc3", aPort: "eth0", b: "sw1", bPort: "Fa0/3", cableOk: true },
    { id: "l4", a: "sw1", aPort: "Gi0/1", b: "r1", bPort: "eth0", cableOk: true },
    { id: "l5", a: "r1", aPort: "wan0", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  return {
    layoutName: "Topologi Manajemen Bandwidth (QoS + NAT)",
    topology: { nodes, links },
    testSpec: { sourceId: "pc1", targetIp: srvIp, targetHostname: theme.hostname },
    story: `Koneksi ${theme.pcNames[0]} ke ${theme.hostname} terhambat! Kapasitas ISP ${totalMbps} Mbps: atur QoS agar ${theme.pcNames[0]} min ${req1} Mbps, ${theme.pcNames[1]} min ${req2} Mbps, dan ${theme.pcNames[2]} min ${req3} Mbps.`,
    meta: { theme, lan, wan, sourceId: "pc1", sourceLabel: theme.pcNames[0], srvIp, rLanIp, rWanIp, hasRouter: true, hasNat: true, natRouterId: "r1", hasQos: true, qosRouterId: "r1" },
  };
}

function buildHardDualRouterTopology(rng, useHostname) {
  const theme = pick(rng, SCENARIO_THEMES);
  const lan = makeLanSubnet(rng, 24, "192.168");
  const p2p = makeLanSubnet(rng, 30, "10.255");
  const wan = makePublicSubnet(rng);

  const r1LanIp = formatIp((lan.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lan.netInt + 10) >>> 0);
  const pc2Ip = formatIp((lan.netInt + 11) >>> 0);

  const r1P2pIp = formatIp((p2p.netInt + 1) >>> 0);
  const r2P2pIp = formatIp((p2p.netInt + 2) >>> 0);
  const r2WanIp = formatIp((wan.netInt + 1) >>> 0);
  const srvIp = formatIp((wan.netInt + 10) >>> 0);

  const totalMbps = 40;
  const sourceId = pick(rng, ["pc1", "pc2"]);

  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 95, y: 115, ip: pc1Ip, mask: lan.mask, gateway: r1LanIp, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 95, y: 355, ip: pc2Ip, mask: lan.mask, gateway: r1LanIp, dns: srvIp, portUp: true },
    { id: "sw1", type: "switch", label: theme.switchName, x: 255, y: 235, ports: { "Fa0/1": true, "Fa0/2": true, "Gi0/1": true } },
    {
      id: "r1",
      type: "router",
      label: theme.routerName,
      x: 425,
      y: 235,
      interfaces: [
        { id: "eth0", label: "LAN", ip: r1LanIp, mask: lan.mask, up: true, isWan: false },
        { id: "wan0", label: "Backbone", ip: r1P2pIp, mask: p2p.mask, up: true, isWan: false },
      ],
      routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: r2P2pIp, iface: "wan0" }],
    },
    {
      id: "r2",
      type: "router",
      label: theme.routerBName,
      x: 610,
      y: 235,
      interfaces: [
        { id: "eth0", label: "Backbone", ip: r2P2pIp, mask: p2p.mask, up: true, isWan: false },
        { id: "wan0", label: "Internet", ip: r2WanIp, mask: wan.mask, up: true, isWan: true },
      ],
      routes: [{ dest: formatIp(lan.netInt), mask: lan.mask, nextHop: r1P2pIp, iface: "eth0" }],
      nat: {
        enabled: true,
        wanInterface: "wan0",
        sourceSubnet: formatIp(lan.netInt),
        sourceMask: lan.mask,
      },
      qos: {
        enabled: true,
        totalMbps,
        allocations: [
          { nodeId: "pc1", label: theme.pcNames[0], limitMbps: 20, minRequiredMbps: 15 },
          { nodeId: "pc2", label: theme.pcNames[1], limitMbps: 20, minRequiredMbps: 10 },
        ],
      },
    },
    { id: "srv1", type: "server", label: theme.publicServerName, isPublic: true, x: 795, y: 235, ip: srvIp, mask: wan.mask, gateway: r2WanIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];

  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "sw1", bPort: "Fa0/1", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "sw1", bPort: "Fa0/2", cableOk: true },
    { id: "l3", a: "sw1", aPort: "Gi0/1", b: "r1", bPort: "eth0", cableOk: true },
    { id: "l4", a: "r1", aPort: "wan0", b: "r2", bPort: "eth0", cableOk: true },
    { id: "l5", a: "r2", aPort: "wan0", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  const srcNode = nodes.find((n) => n.id === sourceId);
  return {
    layoutName: "Topologi 2 Router Backbone (NAT + QoS)",
    topology: { nodes, links },
    testSpec: { sourceId, targetIp: srvIp, targetHostname: useHostname ? theme.hostname : null },
    story: `${srcNode.label} gagal mengakses ${useHostname ? theme.hostname : theme.publicServerName} melalui 2 router. (Kapasitas ISP ${totalMbps} Mbps: ${theme.pcNames[0]} min 15 Mbps, ${theme.pcNames[1]} min 10 Mbps).`,
    meta: { theme, lan, wan, sourceId, sourceLabel: srcNode.label, srvIp, rLanIp: r1LanIp, rWanIp: r2WanIp, hasRouter: true, hasNat: true, natRouterId: "r2", hasQos: true, qosRouterId: "r2", isDualRouter: true, backboneLinkId: "l4" },
  };
}

function buildHardThreeArmTopology(rng, useHostname) {
  const theme = pick(rng, SCENARIO_THEMES);
  const lanA = makeLanSubnet(rng, 24, "192.168");
  const lanB = makeLanSubnet(rng, 24, "172.16");
  const wan = makePublicSubnet(rng);

  const rEth0Ip = formatIp((lanA.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lanA.netInt + 10) >>> 0);
  const pc2Ip = formatIp((lanA.netInt + 11) >>> 0);

  const rEth1Ip = formatIp((lanB.netInt + 1) >>> 0);
  const pc3Ip = formatIp((lanB.netInt + 10) >>> 0);

  const rWanIp = formatIp((wan.netInt + 1) >>> 0);
  const srvIp = formatIp((wan.netInt + 10) >>> 0);
  const totalMbps = 60;

  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 105, y: 80, ip: pc1Ip, mask: lanA.mask, gateway: rEth0Ip, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 105, y: 205, ip: pc2Ip, mask: lanA.mask, gateway: rEth0Ip, dns: srvIp, portUp: true },
    { id: "sw1", type: "switch", label: theme.switchName, x: 280, y: 140, ports: { "Fa0/1": true, "Fa0/2": true, "Gi0/1": true } },
    { id: "pc3", type: "pc", label: theme.pcNames[2], x: 105, y: 365, ip: pc3Ip, mask: lanB.mask, gateway: rEth1Ip, dns: srvIp, portUp: true },
    { id: "sw2", type: "switch", label: theme.switchBName, x: 280, y: 365, ports: { "Fa0/1": true, "Gi0/1": true } },
    {
      id: "r1",
      type: "router",
      label: theme.routerName,
      x: 525,
      y: 235,
      interfaces: [
        { id: "eth0", label: "LAN A", ip: rEth0Ip, mask: lanA.mask, up: true, isWan: false },
        { id: "eth1", label: "LAN B", ip: rEth1Ip, mask: lanB.mask, up: true, isWan: false },
        { id: "wan0", label: "Internet", ip: rWanIp, mask: wan.mask, up: true, isWan: true },
      ],
      nat: {
        enabled: true,
        wanInterface: "wan0",
        sourceSubnet: formatIp(lanA.netInt),
        sourceMask: lanA.mask,
      },
      qos: {
        enabled: true,
        totalMbps,
        allocations: [
          { nodeId: "pc1", label: theme.pcNames[0], limitMbps: 25, minRequiredMbps: 20 },
          { nodeId: "pc2", label: theme.pcNames[1], limitMbps: 20, minRequiredMbps: 15 },
          { nodeId: "pc3", label: theme.pcNames[2], limitMbps: 15, minRequiredMbps: 10 },
        ],
      },
    },
    { id: "srv1", type: "server", label: theme.publicServerName, isPublic: true, x: 780, y: 235, ip: srvIp, mask: wan.mask, gateway: rWanIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];

  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "sw1", bPort: "Fa0/1", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "sw1", bPort: "Fa0/2", cableOk: true },
    { id: "l3", a: "sw1", aPort: "Gi0/1", b: "r1", bPort: "eth0", cableOk: true },
    { id: "l4", a: "pc3", aPort: "eth0", b: "sw2", bPort: "Fa0/1", cableOk: true },
    { id: "l5", a: "sw2", aPort: "Gi0/1", b: "r1", bPort: "eth1", cableOk: true },
    { id: "l6", a: "r1", aPort: "wan0", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  return {
    layoutName: "Topologi Kampus 3-Interface (2 LAN + NAT + QoS)",
    topology: { nodes, links },
    testSpec: { sourceId: "pc1", targetIp: srvIp, targetHostname: useHostname ? theme.hostname : null },
    story: `${theme.pcNames[0]} tidak dapat mengakses ${useHostname ? theme.hostname : theme.publicServerName} secara normal. (Kapasitas ISP ${totalMbps} Mbps: ${theme.pcNames[0]} min 20 Mbps, ${theme.pcNames[1]} min 15 Mbps, ${theme.pcNames[2]} min 10 Mbps).`,
    meta: { theme, lan: lanA, wan, sourceId: "pc1", sourceLabel: theme.pcNames[0], srvIp, rLanIp: rEth0Ip, rWanIp, hasRouter: true, hasNat: true, natRouterId: "r1", hasQos: true, qosRouterId: "r1", isDualRouter: false },
  };
}

/**
 * 5-Router Topology: 3 branch routers on the left (each with its own PC) ->
 * 1 Core Router in the center -> 1 East Router on the right (with PC & Server).
 */
function buildHardFiveRouterTreeTopology(rng, useHostname) {
  const theme = pick(rng, SCENARIO_THEMES);

  const lanTop = makeLanSubnet(rng, 24, "192.168", randInt(rng, 10, 24));
  const lanMid = makeLanSubnet(rng, 24, "192.168", randInt(rng, 25, 39));
  const lanBot = makeLanSubnet(rng, 24, "192.168", randInt(rng, 40, 54));

  const p2pTop = makeLanSubnet(rng, 30, "10.1", 0);
  const p2pMid = makeLanSubnet(rng, 30, "10.2", 0);
  const p2pBot = makeLanSubnet(rng, 30, "10.3", 0);
  const p2pEast = makeLanSubnet(rng, 30, "10.10", 0);

  const lanEast = makeLanSubnet(rng, 24, "172.16", 50);
  const wan = makePublicSubnet(rng);

  const rTopLan = formatIp((lanTop.netInt + 1) >>> 0);
  const pc1Ip = formatIp((lanTop.netInt + 10) >>> 0);
  const rMidLan = formatIp((lanMid.netInt + 1) >>> 0);
  const pc2Ip = formatIp((lanMid.netInt + 10) >>> 0);
  const rBotLan = formatIp((lanBot.netInt + 1) >>> 0);
  const pc3Ip = formatIp((lanBot.netInt + 10) >>> 0);

  const rTopP2p = formatIp((p2pTop.netInt + 1) >>> 0);
  const coreTopP2p = formatIp((p2pTop.netInt + 2) >>> 0);
  const rMidP2p = formatIp((p2pMid.netInt + 1) >>> 0);
  const coreMidP2p = formatIp((p2pMid.netInt + 2) >>> 0);
  const rBotP2p = formatIp((p2pBot.netInt + 1) >>> 0);
  const coreBotP2p = formatIp((p2pBot.netInt + 2) >>> 0);

  const coreEastP2p = formatIp((p2pEast.netInt + 1) >>> 0);
  const eastCoreP2p = formatIp((p2pEast.netInt + 2) >>> 0);

  const eastLanIp = formatIp((lanEast.netInt + 1) >>> 0);
  const pc4Ip = formatIp((lanEast.netInt + 10) >>> 0);

  const eastWanIp = formatIp((wan.netInt + 1) >>> 0);
  const srvIp = formatIp((wan.netInt + 10) >>> 0);

  const branchChoices = [
    { sourceId: "pc1", routerId: "r_top", lan: lanTop, rLanIp: rTopLan, linkToCore: "l4" },
    { sourceId: "pc2", routerId: "r_mid", lan: lanMid, rLanIp: rMidLan, linkToCore: "l5" },
    { sourceId: "pc3", routerId: "r_bot", lan: lanBot, rLanIp: rBotLan, linkToCore: "l6" },
  ];
  const chosen = pick(rng, branchChoices);
  const totalMbps = 60;

  const nodes = [
    { id: "pc1", type: "pc", label: theme.pcNames[0], x: 80, y: 80, ip: pc1Ip, mask: lanTop.mask, gateway: rTopLan, dns: srvIp, portUp: true },
    { id: "pc2", type: "pc", label: theme.pcNames[1], x: 80, y: 240, ip: pc2Ip, mask: lanMid.mask, gateway: rMidLan, dns: srvIp, portUp: true },
    { id: "pc3", type: "pc", label: theme.pcNames[2], x: 80, y: 400, ip: pc3Ip, mask: lanBot.mask, gateway: rBotLan, dns: srvIp, portUp: true },

    {
      id: "r_top",
      type: "router",
      label: "Router Utara",
      x: 255,
      y: 80,
      interfaces: [
        { id: "eth0", label: "LAN Utara", ip: rTopLan, mask: lanTop.mask, up: true, isWan: false },
        { id: "wan0", label: "Ke Core", ip: rTopP2p, mask: p2pTop.mask, up: true, isWan: false },
      ],
      routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: coreTopP2p, iface: "wan0" }],
    },
    {
      id: "r_mid",
      type: "router",
      label: "Router Barat",
      x: 255,
      y: 240,
      interfaces: [
        { id: "eth0", label: "LAN Barat", ip: rMidLan, mask: lanMid.mask, up: true, isWan: false },
        { id: "wan0", label: "Ke Core", ip: rMidP2p, mask: p2pMid.mask, up: true, isWan: false },
      ],
      routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: coreMidP2p, iface: "wan0" }],
    },
    {
      id: "r_bot",
      type: "router",
      label: "Router Selatan",
      x: 255,
      y: 400,
      interfaces: [
        { id: "eth0", label: "LAN Selatan", ip: rBotLan, mask: lanBot.mask, up: true, isWan: false },
        { id: "wan0", label: "Ke Core", ip: rBotP2p, mask: p2pBot.mask, up: true, isWan: false },
      ],
      routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: coreBotP2p, iface: "wan0" }],
    },

    {
      id: "r_core",
      type: "router",
      label: "Router Tengah",
      x: 470,
      y: 240,
      interfaces: [
        { id: "eth0", label: "Utara", ip: coreTopP2p, mask: p2pTop.mask, up: true, isWan: false },
        { id: "eth1", label: "Barat", ip: coreMidP2p, mask: p2pMid.mask, up: true, isWan: false },
        { id: "eth2", label: "Selatan", ip: coreBotP2p, mask: p2pBot.mask, up: true, isWan: false },
        { id: "wan0", label: "Ke Timur", ip: coreEastP2p, mask: p2pEast.mask, up: true, isWan: false },
      ],
      routes: [
        { dest: formatIp(lanTop.netInt), mask: lanTop.mask, nextHop: rTopP2p, iface: "eth0" },
        { dest: formatIp(lanMid.netInt), mask: lanMid.mask, nextHop: rMidP2p, iface: "eth1" },
        { dest: formatIp(lanBot.netInt), mask: lanBot.mask, nextHop: rBotP2p, iface: "eth2" },
        { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: eastCoreP2p, iface: "wan0" },
      ],
    },

    {
      id: "r_east",
      type: "router",
      label: "Router Kanan",
      x: 665,
      y: 240,
      interfaces: [
        { id: "eth0", label: "Dari Core", ip: eastCoreP2p, mask: p2pEast.mask, up: true, isWan: false },
        { id: "eth1", label: "LAN Kanan", ip: eastLanIp, mask: lanEast.mask, up: true, isWan: false },
        { id: "wan0", label: "WAN Publik", ip: eastWanIp, mask: wan.mask, up: true, isWan: true },
      ],
      routes: [
        { dest: formatIp(lanTop.netInt), mask: lanTop.mask, nextHop: coreEastP2p, iface: "eth0" },
        { dest: formatIp(lanMid.netInt), mask: lanMid.mask, nextHop: coreEastP2p, iface: "eth0" },
        { dest: formatIp(lanBot.netInt), mask: lanBot.mask, nextHop: coreEastP2p, iface: "eth0" },
      ],
      nat: {
        enabled: true,
        wanInterface: "wan0",
        sourceSubnet: formatIp(chosen.lan.netInt),
        sourceMask: chosen.lan.mask,
      },
      qos: {
        enabled: true,
        totalMbps,
        allocations: [
          { nodeId: "pc1", label: theme.pcNames[0], limitMbps: 20, minRequiredMbps: 15 },
          { nodeId: "pc2", label: theme.pcNames[1], limitMbps: 20, minRequiredMbps: 15 },
          { nodeId: "pc3", label: theme.pcNames[2], limitMbps: 20, minRequiredMbps: 10 },
        ],
      },
    },

    { id: "pc4", type: "pc", label: theme.pcNames[3], x: 820, y: 115, ip: pc4Ip, mask: lanEast.mask, gateway: eastLanIp, dns: srvIp, portUp: true },
    { id: "srv1", type: "server", label: theme.publicServerName, isPublic: true, x: 820, y: 365, ip: srvIp, mask: wan.mask, gateway: eastWanIp, dns: srvIp, portUp: true, services: { dnsRecords: { [theme.hostname]: srvIp } } },
  ];

  const links = [
    { id: "l1", a: "pc1", aPort: "eth0", b: "r_top", bPort: "eth0", cableOk: true },
    { id: "l2", a: "pc2", aPort: "eth0", b: "r_mid", bPort: "eth0", cableOk: true },
    { id: "l3", a: "pc3", aPort: "eth0", b: "r_bot", bPort: "eth0", cableOk: true },
    { id: "l4", a: "r_top", aPort: "wan0", b: "r_core", bPort: "eth0", cableOk: true },
    { id: "l5", a: "r_mid", aPort: "wan0", b: "r_core", bPort: "eth1", cableOk: true },
    { id: "l6", a: "r_bot", aPort: "wan0", b: "r_core", bPort: "eth2", cableOk: true },
    { id: "l7", a: "r_core", aPort: "wan0", b: "r_east", bPort: "eth0", cableOk: true },
    { id: "l8", a: "r_east", aPort: "eth1", b: "pc4", bPort: "eth0", cableOk: true },
    { id: "l9", a: "r_east", aPort: "wan0", b: "srv1", bPort: "eth0", cableOk: true },
  ];

  const srcNode = nodes.find((n) => n.id === chosen.sourceId);
  return {
    layoutName: "Topologi 5-Router (3 Cabang → Tengah → Kanan)",
    topology: { nodes, links },
    testSpec: { sourceId: chosen.sourceId, targetIp: srvIp, targetHostname: useHostname ? theme.hostname : null },
    story: `${srcNode.label} tidak bisa terhubung ke ${useHostname ? theme.hostname : theme.publicServerName} melewati jalur 3 router kiri → Router Tengah → Router Kanan. (Kapasitas ISP ${totalMbps} Mbps: ${theme.pcNames[0]} min 15 Mbps, ${theme.pcNames[1]} min 15 Mbps, ${theme.pcNames[2]} min 10 Mbps).`,
    meta: {
      theme,
      lan: chosen.lan,
      wan,
      sourceId: chosen.sourceId,
      sourceLabel: srcNode.label,
      srvIp,
      rLanIp: chosen.rLanIp,
      rWanIp: eastWanIp,
      hasRouter: true,
      hasNat: true,
      natRouterId: "r_east",
      hasQos: true,
      qosRouterId: "r_east",
      isDualRouter: true,
      primaryRouterId: chosen.routerId,
      backboneLinkId: chosen.linkToCore,
    },
  };
}

// ============================================================
// FAULT INJECTOR
// ============================================================

function injectSingleFault(faultType, topology, solutionTopology, meta, rng) {
  const src = topology.nodes.find((n) => n.id === meta.sourceId);
  const solSrc = solutionTopology.nodes.find((n) => n.id === meta.sourceId);
  const sw = topology.nodes.find((n) => n.id === "sw1");
  const primaryRouter = topology.nodes.find((n) => n.id === (meta.primaryRouterId ?? "r1"));
  const natRouter = topology.nodes.find((n) => n.id === (meta.natRouterId ?? "r1"));
  const solNatRouter = solutionTopology.nodes.find((n) => n.id === (meta.natRouterId ?? "r1"));
  const qosRouter = topology.nodes.find((n) => n.id === (meta.qosRouterId ?? "r1"));
  const solQosRouter = solutionTopology.nodes.find((n) => n.id === (meta.qosRouterId ?? "r1"));
  const srv = topology.nodes.find((n) => n.id === "srv1");
  const linkToSrc = topology.links.find((l) => l.a === meta.sourceId || l.b === meta.sourceId);

  switch (faultType) {
    case "wrong_subnet_ip": {
      const baseInt = parseIp(solSrc.ip);
      const offset = meta.lan.prefix === 24 ? 256 : meta.lan.size;
      const wrongIp = formatIp((baseInt + offset) >>> 0);
      src.ip = wrongIp;
      return {
        type: "wrong_subnet_ip",
        label: "IP beda subnet",
        hint1: `Periksa alamat IP ${src.label} apakah satu subnet dengan jaringan lokalnya.`,
        hint2: `IP ${src.label} (${wrongIp}) berada di subnet yang salah untuk jaringan ${formatIp(meta.lan.netInt)}/${meta.lan.prefix}.`,
        fixText: `Ubah IP ${src.label} menjadi ${solSrc.ip}.`,
      };
    }

    case "wrong_netmask": {
      const wrongPrefix = pick(rng, [16, 28, 29, 30].filter((p) => p !== meta.lan.prefix));
      const wrongMask = prefixToMask(wrongPrefix);
      src.mask = wrongMask;
      return {
        type: "wrong_netmask",
        label: "Subnet mask salah",
        hint1: `Periksa kesesuaian Subnet Mask pada ${src.label}.`,
        hint2: `Subnet Mask ${src.label} (${wrongMask}) tidak cocok dengan mask jaringan (${meta.lan.mask}).`,
        fixText: `Ubah Subnet Mask ${src.label} menjadi ${solSrc.mask}.`,
      };
    }

    case "wrong_gateway": {
      const wrongGw = pick(rng, [
        "",
        formatIp((meta.lan.netInt + 254) >>> 0),
        formatIp((meta.lan.netInt + 2) >>> 0),
      ].filter((g) => g !== solSrc.gateway));
      src.gateway = wrongGw;
      return {
        type: "wrong_gateway",
        label: "Gateway salah",
        hint1: `Perangkat tidak bisa keluar dari segmen LAN-nya. Cek jalur Default Gateway.`,
        hint2: `Default Gateway ${src.label} (${wrongGw || "kosong"}) tidak mengarah ke IP interface Router (${solSrc.gateway}).`,
        fixText: `Atur Default Gateway ${src.label} ke ${solSrc.gateway}.`,
      };
    }

    case "cable_or_port_down": {
      const modes = ["src_cable", "srv_cable"];
      if (sw) modes.push("sw_port");
      if (primaryRouter) modes.push("primary_router_eth0");
      if (meta.isDualRouter && meta.backboneLinkId) modes.push("backbone_cable");
      const mode = pick(rng, modes);

      if (mode === "src_cable") {
        linkToSrc.cableOk = false;
        const peer = topology.nodes.find((n) => n.id === (linkToSrc.a === src.id ? linkToSrc.b : linkToSrc.a));
        return {
          type: "cable_or_port_down",
          label: "Kabel LAN putus",
          hint1: `Periksa sambungan fisik kabel dari ${src.label}.`,
          hint2: `Kabel antara ${src.label} dan ${peer.label} terputus.`,
          fixText: `Klik kabel merah dari ${src.label} ke ${peer.label}, lalu sambungkan kembali.`,
        };
      }
      if (mode === "sw_port" && sw) {
        sw.ports[linkToSrc.bPort] = false;
        return {
          type: "cable_or_port_down",
          label: "Port switch mati",
          hint1: `Cek status port perangkat perantara (${sw.label}).`,
          hint2: `Port ${linkToSrc.bPort} pada ${sw.label} dalam kondisi mati (DOWN).`,
          fixText: `Buka ${sw.label} dan aktifkan port ${linkToSrc.bPort}.`,
        };
      }
      if (mode === "primary_router_eth0" && primaryRouter) {
        primaryRouter.interfaces[0].up = false;
        return {
          type: "cable_or_port_down",
          label: "Interface router mati",
          hint1: `Cek status interface pada ${primaryRouter.label}.`,
          hint2: `Interface ${primaryRouter.interfaces[0].id} pada ${primaryRouter.label} sedang mati (DOWN).`,
          fixText: `Buka ${primaryRouter.label} dan nyalakan interface ${primaryRouter.interfaces[0].id}.`,
        };
      }
      if (mode === "backbone_cable" && meta.backboneLinkId) {
        const bb = topology.links.find((l) => l.id === meta.backboneLinkId);
        bb.cableOk = false;
        const nodeA = topology.nodes.find((n) => n.id === bb.a);
        const nodeB = topology.nodes.find((n) => n.id === bb.b);
        return {
          type: "cable_or_port_down",
          label: "Kabel backbone router putus",
          hint1: `Cek sambungan fisik antar-router di jalur backbone.`,
          hint2: `Kabel penghubung antara ${nodeA.label} dan ${nodeB.label} terputus.`,
          fixText: `Sambungkan kembali kabel backbone merah antara ${nodeA.label} dan ${nodeB.label}.`,
        };
      }
      const lastLink = topology.links.find((l) => l.b === "srv1" || l.a === "srv1");
      lastLink.cableOk = false;
      return {
        type: "cable_or_port_down",
        label: "Kabel ke server putus",
        hint1: `Cek sambungan fisik menuju ${srv.label}.`,
        hint2: `Kabel menuju ${srv.label} terputus.`,
        fixText: `Klik kabel merah menuju ${srv.label} dan sambungkan kembali.`,
      };
    }

    case "duplicate_ip": {
      const peer = topology.nodes.find((n) => (n.type === "pc" || n.type === "server") && n.id !== src.id && n.ip);
      const solPeer = solutionTopology.nodes.find((n) => n.id === peer.id);
      // In easy LAN or dual-LAN, peer is in the same L2 domain as src; if peer is behind router, use router eth0 IP!
      const sameLanPeer = topology.nodes.find(
        (n) => n.type === "pc" && n.id !== src.id && n.gateway === src.gateway
      );
      if (sameLanPeer) {
        const solSame = solutionTopology.nodes.find((n) => n.id === sameLanPeer.id);
        sameLanPeer.ip = src.ip;
        return {
          type: "duplicate_ip",
          label: "IP ganda",
          hint1: `Ada dua perangkat di segmen LAN yang memakai alamat IP kembar.`,
          hint2: `${src.label} dan ${sameLanPeer.label} sama-sama memakai IP ${src.ip}.`,
          fixText: `Ubah IP ${sameLanPeer.label} kembali ke ${solSame.ip} agar tidak bentrok.`,
        };
      }
      // Fallback: conflict with server in same flat LAN
      peer.ip = src.ip;
      return {
        type: "duplicate_ip",
        label: "IP ganda",
        hint1: `Ada dua perangkat di segmen LAN yang memakai alamat IP kembar.`,
        hint2: `${src.label} dan ${peer.label} sama-sama memakai IP ${src.ip}.`,
        fixText: `Ubah IP ${peer.label} kembali ke ${solPeer.ip}.`,
      };
    }

    case "wrong_dns": {
      const wrongDns = pick(rng, ["", formatIp((meta.lan.netInt + 88) >>> 0)]);
      src.dns = wrongDns;
      return {
        type: "wrong_dns",
        label: "DNS salah",
        hint1: `Penerjemahan nama domain gagal. Cek pengaturan DNS Server.`,
        hint2: `DNS Server pada ${src.label} (${wrongDns || "kosong"}) tidak mengarah ke ${solSrc.dns}.`,
        fixText: `Isi DNS Server ${src.label} dengan ${solSrc.dns}.`,
      };
    }

    case "nat_disabled": {
      natRouter.nat.enabled = false;
      return {
        type: "nat_disabled",
        label: "NAT belum aktif",
        hint1: `IP privat tidak dapat dirutekan langsung di jaringan publik tanpa translasi alamat.`,
        hint2: `Fitur NAT / Masquerade pada ${natRouter.label} dalam kondisi mati (OFF).`,
        fixText: `Buka ${natRouter.label} dan aktifkan NAT (ON).`,
      };
    }

    case "nat_wrong_subnet": {
      const wrongSrcNet = formatIp(parseIp("192.168.250.0"));
      natRouter.nat.sourceSubnet = wrongSrcNet;
      return {
        type: "nat_wrong_subnet",
        label: "Source subnet NAT salah",
        hint1: `NAT aktif, tetapi aturan subnet sumbernya tidak mencakup IP pengirim.`,
        hint2: `Source Subnet NAT pada ${natRouter.label} tertulis ${wrongSrcNet}, bukan ${solNatRouter.nat.sourceSubnet}.`,
        fixText: `Ubah Source Subnet NAT pada ${natRouter.label} menjadi ${solNatRouter.nat.sourceSubnet}.`,
      };
    }

    case "nat_wrong_iface": {
      natRouter.nat.wanInterface = "eth0";
      return {
        type: "nat_wrong_iface",
        label: "Interface WAN NAT salah",
        hint1: `Periksa arah interface keluar (WAN) pada konfigurasi NAT router.`,
        hint2: `Aturan NAT pada ${natRouter.label} diarahkan ke ${natRouter.nat.wanInterface}, seharusnya ${solNatRouter.nat.wanInterface}.`,
        fixText: `Ubah Interface WAN NAT pada ${natRouter.label} ke ${solNatRouter.nat.wanInterface}.`,
      };
    }

    case "bandwidth_overload": {
      const allocs = qosRouter.qos.allocations;
      const last = allocs[allocs.length - 1];
      last.limitMbps = qosRouter.qos.totalMbps;
      return {
        type: "bandwidth_overload",
        label: "Bandwidth overload (QoS)",
        hint1: `Total pembagian bandwidth QoS di router melebihi kapasitas link ISP (${qosRouter.qos.totalMbps} Mbps).`,
        hint2: `Jatah ${last.label} di QoS ${qosRouter.label} terlalu besar sehingga total melebihi ${qosRouter.qos.totalMbps} Mbps.`,
        fixText: `Sesuaikan alokasi QoS di ${qosRouter.label} agar total <= ${qosRouter.qos.totalMbps} Mbps dan setiap PC memenuhi kebutuhan minimalnya.`,
      };
    }

    case "bandwidth_insufficient": {
      const allocs = qosRouter.qos.allocations;
      const targetIdx = allocs.findIndex((a) => a.nodeId === meta.sourceId);
      const idx = targetIdx >= 0 ? targetIdx : 0;
      const otherIdx = (idx + 1) % allocs.length;
      const targetAlloc = allocs[idx];
      const solTarget = solQosRouter.qos.allocations[idx];
      targetAlloc.limitMbps = Math.max(1, Math.floor(targetAlloc.minRequiredMbps / 3));
      allocs[otherIdx].limitMbps = qosRouter.qos.totalMbps - targetAlloc.limitMbps;
      return {
        type: "bandwidth_insufficient",
        label: "Bandwidth PC kritis kurang",
        hint1: `Salah satu perangkat penting mendapat jatah bandwidth di bawah kebutuhan minimal.`,
        hint2: `Jatah QoS untuk ${targetAlloc.label} di ${qosRouter.label} hanya ${targetAlloc.limitMbps} Mbps (butuh min ${targetAlloc.minRequiredMbps} Mbps).`,
        fixText: `Naikkan limit QoS ${targetAlloc.label} minimal ${solTarget.minRequiredMbps} Mbps dan sesuaikan perangkat lain agar total <= ${qosRouter.qos.totalMbps} Mbps.`,
      };
    }

    default:
      return null;
  }
}

function buildLayoutById(layoutId, rng, useHostname) {
  switch (layoutId) {
    case "easy_star":
    case "easy_triangle":
      return buildEasyLanTopology(rng, layoutId);
    case "medium_router_hub":
      return buildMediumRouterHubTopology(rng, useHostname);
    case "medium_nat_wan":
      return buildMediumNatTopology(rng, useHostname);
    case "medium_dual_lan":
      return buildMediumDualLanTopology(rng, useHostname);
    case "medium_qos_bus":
      return buildMediumQosTopology(rng);
    case "hard_dual_router":
      return buildHardDualRouterTopology(rng, useHostname);
    case "hard_three_arm":
      return buildHardThreeArmTopology(rng, useHostname);
    case "hard_five_router_tree":
      return buildHardFiveRouterTreeTopology(rng, useHostname);
    default:
      throw new Error(`Unknown layoutId: ${layoutId}`);
  }
}

function finalizeCaseFromPlan(built, faultPlan, validDiff, rng, overrides = {}) {
  const solutionTopology = cloneTopology(built.topology);
  if (!runConnectionTest(solutionTopology, built.testSpec).ok) return null;

  const faultSeeds = faultPlan.map(() => Math.floor(rng() * 0xffffffff));
  const initialTopology = cloneTopology(solutionTopology);
  const faults = [];
  for (let i = 0; i < faultPlan.length; i++) {
    const info = injectSingleFault(faultPlan[i], initialTopology, solutionTopology, built.meta, makeRng(faultSeeds[i]));
    if (!info) return null;
    faults.push(info);
  }

  if (runConnectionTest(initialTopology, built.testSpec).ok) return null;

  if (faultPlan.length === 2) {
    const onlyA = cloneTopology(solutionTopology);
    injectSingleFault(faultPlan[0], onlyA, solutionTopology, built.meta, makeRng(faultSeeds[0]));
    const onlyB = cloneTopology(solutionTopology);
    injectSingleFault(faultPlan[1], onlyB, solutionTopology, built.meta, makeRng(faultSeeds[1]));
    if (runConnectionTest(onlyA, built.testSpec).ok || runConnectionTest(onlyB, built.testSpec).ok) {
      return null;
    }
  }

  const diffLabel = validDiff === "easy" ? "Mudah" : validDiff === "medium" ? "Sedang" : "Sulit";
  const hints =
    faults.length === 1
      ? [faults[0].hint1, faults[0].hint2, `Solusi: ${faults[0].fixText}`]
      : [
          `Ada 2 kerusakan saling menutupi pada topologi ini. Periksa lapisan fisik, pengalamatan/NAT, hingga manajemen bandwidth.`,
          `Kerusakan 1: ${faults[0].hint2} Kerusakan 2: ${faults[1].hint2}`,
          `Solusi lengkap: (1) ${faults[0].fixText} (2) ${faults[1].fixText}`,
        ];

  return {
    id: overrides.id ?? `pf_${Math.floor(rng() * 1e9).toString(36)}`,
    difficulty: validDiff,
    difficultyLabel: diffLabel,
    layoutName: built.layoutName,
    title: overrides.title ?? `${built.layoutName} (${built.meta.sourceLabel})`,
    story: overrides.storyPrefix ? `${overrides.storyPrefix} ${built.story}` : built.story,
    testSpec: built.testSpec,
    initialTopology,
    solutionTopology,
    faults,
    hints,
  };
}

/**
 * Generates a specific layout + faultPlan case (used by Stage Mode).
 */
export function generateTargetedCase({
  layoutId,
  faultPlan,
  difficulty = "easy",
  useHostname = false,
  title = null,
  storyPrefix = "",
  seed = null,
}) {
  const rng = makeRng(seed);
  const validDiff = ["easy", "medium", "hard"].includes(difficulty) ? difficulty : "easy";

  for (let attempt = 0; attempt < 35; attempt++) {
    const built = buildLayoutById(layoutId, rng, useHostname);
    const finalized = finalizeCaseFromPlan(built, faultPlan, validDiff, rng, { title, storyPrefix });
    if (finalized) return finalized;
  }

  throw new Error(`Failed to generate targeted case (${layoutId}, ${faultPlan.join("+")})`);
}

/**
 * Generates a guaranteed-solvable case whose topology visually & conceptually scales with difficulty.
 */
export function generateCase(difficulty = "easy", options = {}) {
  const rng = makeRng(options.seed);
  const validDiff = ["easy", "medium", "hard"].includes(difficulty) ? difficulty : "easy";

  for (let attempt = 0; attempt < 35; attempt++) {
    let built;
    let faultPlan;

    if (validDiff === "easy") {
      const variant = pick(rng, ["easy_star", "easy_triangle"]);
      built = buildLayoutById(variant, rng, false);
      faultPlan = [pick(rng, ["wrong_subnet_ip", "wrong_netmask", "cable_or_port_down", "duplicate_ip"])];
    } else if (validDiff === "medium") {
      const variant = pick(rng, ["medium_router_hub", "medium_nat_wan", "medium_dual_lan", "medium_qos_bus"]);
      if (variant === "medium_router_hub") {
        const useHost = rng() < 0.5;
        built = buildLayoutById(variant, rng, useHost);
        const pool = ["nat_disabled", "nat_wrong_subnet", "nat_wrong_iface", "wrong_gateway", "wrong_subnet_ip", "cable_or_port_down"];
        if (useHost) pool.push("wrong_dns");
        faultPlan = [pick(rng, pool)];
      } else if (variant === "medium_nat_wan") {
        const useHost = rng() < 0.5;
        built = buildLayoutById(variant, rng, useHost);
        const pool = ["nat_disabled", "nat_wrong_subnet", "nat_wrong_iface", "wrong_gateway", "cable_or_port_down"];
        if (useHost) pool.push("wrong_dns");
        faultPlan = [pick(rng, pool)];
      } else if (variant === "medium_dual_lan") {
        const useHost = rng() < 0.45;
        built = buildLayoutById(variant, rng, useHost);
        const pool = ["wrong_gateway", "cable_or_port_down", "duplicate_ip"];
        if (useHost) pool.push("wrong_dns");
        faultPlan = [pick(rng, pool)];
      } else {
        built = buildLayoutById(variant, rng, true);
        faultPlan = [pick(rng, ["bandwidth_overload", "bandwidth_insufficient"])];
      }
    } else {
      const variant = pick(rng, ["hard_five_router_tree", "hard_dual_router", "hard_three_arm"]);
      const useHost = rng() < 0.55;
      built = buildLayoutById(variant, rng, useHost);

      const combos = [
        ["cable_or_port_down", "nat_disabled"],
        ["wrong_gateway", "nat_wrong_subnet"],
        ["nat_disabled", "bandwidth_overload"],
        ["wrong_subnet_ip", "bandwidth_insufficient"],
        ["wrong_gateway", "bandwidth_insufficient"],
        ["nat_wrong_iface", "bandwidth_overload"],
        ["wrong_netmask", "wrong_gateway"],
      ];
      if (useHost) {
        combos.push(["cable_or_port_down", "wrong_dns"]);
        combos.push(["nat_disabled", "wrong_dns"]);
      }
      faultPlan = pick(rng, combos);
    }

    const finalized = finalizeCaseFromPlan(built, faultPlan, validDiff, rng);
    if (finalized) return finalized;
  }

  throw new Error(`Failed to generate valid case for difficulty "${validDiff}"`);
}
