"""
Cross-checks PingFix's JS IPv4/subnet bitwise math against Python's standard `ipaddress` library
across 500 random IPv4 addresses and subnet masks.
"""

import ipaddress
import json
import random
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IP_JS_URL = (ROOT / "js" / "ip.js").as_uri()


def main():
    rng = random.Random(20261207)
    cases = []
    for _ in range(500):
        prefix = rng.randint(8, 30)
        # Generate random private or general unicast IPv4
        first_octet = rng.choice([10, 172, 192, rng.randint(1, 223)])
        if first_octet == 127:
            first_octet = 192
        a = first_octet
        b = 168 if a == 192 else rng.randint(0, 255)
        c = rng.randint(0, 255)
        d = rng.randint(0, 255)
        ip1 = f"{a}.{b}.{c}.{d}"

        # Half the time pick a second IP near the first one, half completely random
        if rng.random() < 0.6:
            d2 = rng.randint(0, 255)
            ip2 = f"{a}.{b}.{c}.{d2}"
        else:
            ip2 = f"{a}.{b}.{rng.randint(0, 255)}.{rng.randint(0, 255)}"

        net = ipaddress.IPv4Network(f"{ip1}/{prefix}", strict=False)
        ip1_obj = ipaddress.IPv4Address(ip1)
        ip2_obj = ipaddress.IPv4Address(ip2)

        expected = {
            "ip1": ip1,
            "ip2": ip2,
            "prefix": prefix,
            "mask": str(net.netmask),
            "network": str(net.network_address),
            "broadcast": str(net.broadcast_address),
            "sameSubnet": ip2_obj in net,
            "usable1": (ip1_obj != net.network_address) and (ip1_obj != net.broadcast_address),
        }
        cases.append(expected)

    node_script = f"""
import assert from "node:assert/strict";
import {{
  broadcastAddress,
  formatIp,
  isUsableHostIp,
  networkAddress,
  parseIp,
  prefixToMask,
  sameSubnetInt,
}} from {json.dumps(IP_JS_URL)};

const cases = JSON.parse(await new Promise((resolve) => {{
  let buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => (buf += d));
  process.stdin.on("end", () => resolve(buf));
}}));

for (const c of cases) {{
  const ip1 = parseIp(c.ip1);
  const ip2 = parseIp(c.ip2);
  const mask = parseIp(prefixToMask(c.prefix));
  assert.equal(prefixToMask(c.prefix), c.mask);
  assert.equal(formatIp(networkAddress(ip1, mask)), c.network);
  assert.equal(formatIp(broadcastAddress(ip1, mask)), c.broadcast);
  assert.equal(sameSubnetInt(ip1, ip2, mask), c.sameSubnet);
  assert.equal(isUsableHostIp(ip1, mask), c.usable1);
}}
console.log(`Python ipaddress cross-check: ${{cases.length}}/${{cases.length}} PASS`);
"""

    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        input=json.dumps(cases),
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        print(proc.stdout)
        print(proc.stderr)
        raise SystemExit(proc.returncode)
    print(proc.stdout.strip())


if __name__ == "__main__":
    main()
