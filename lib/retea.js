'use strict';
// ADICĂ! v1 – alegerea adresei IP din rețeaua locală pentru codul QR + numele rețelei Wi-Fi (SSID).
// Reguli: se preferă adaptorul Wi-Fi; se exclud adaptoarele VPN (NordVPN/OpenVPN/TAP/TUN),
// adresele 10.100.x (NordVPN) și adresele 169.254.x (fără rețea).
const os = require('os');
const { execFile } = require('child_process');

const VPN_NAME = /nordvpn|openvpn|\btap\b|\btun\b|tap-|tun-|tap windows|local area connection/i;
const VIRTUAL_NAME = /virtual|vmware|vbox|hyper-v|vethernet|wsl|docker|loopback|bluetooth|tailscale|zerotier|vpn|hamachi|radmin/i;
const WIFI_NAME = /wi-?fi|wlan|wireless|802\.11|^wl[a-z]?\d/i;
const ETH_NAME = /ethernet|^eth\d|^en\d|^en[ospx]/i;

function isV4(a) { return a && (a.family === 'IPv4' || a.family === 4); }

function candidates(nets) {
  nets = nets || os.networkInterfaces();
  const out = [];
  for (const [name, list] of Object.entries(nets || {})) {
    for (const a of list || []) {
      if (!isV4(a) || a.internal) continue;
      const ip = a.address;
      if (/^169\.254\./.test(ip)) continue;
      if (/^10\.100\./.test(ip)) continue;
      if (/nordvpn|openvpn/i.test(name)) continue;
      let score = 0;
      if (/^192\.168\./.test(ip)) score += 30;
      else if (/^10\./.test(ip)) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score += 10;
      if (VIRTUAL_NAME.test(name) || VPN_NAME.test(name)) score -= 50;
      if (WIFI_NAME.test(name)) score += 25;
      else if (ETH_NAME.test(name)) score += 5;
      const kind = WIFI_NAME.test(name) ? 'Wi-Fi' : ETH_NAME.test(name) ? 'cablu' : 'altă rețea';
      out.push({ name, address: ip, score, kind });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function overrideIp(env, argv) {
  env = env || process.env; argv = argv || process.argv;
  let v = (env.HOST_IP || '').trim();
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--ip' && argv[i + 1]) v = String(argv[i + 1]).trim();
    else if (/^--ip=/.test(argv[i])) v = argv[i].slice(5).trim();
  }
  if (!v) v = (env.ADICA_IP || '').trim();
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(v) ? v : null;
}

function defaultExec(cmd, args) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout: 8000, windowsHide: true, maxBuffer: 1 << 20, encoding: 'utf8' }, (err, stdout) => resolve(err ? '' : String(stdout || '')));
    } catch (e) { resolve(''); }
  });
}

const NUME_GOALE = /^(unidentified network|network|identifying\.*|re[tț]ea neidentificat[aă]|re[tț]ea)$/i;
function curata(n) {
  n = String(n == null ? '' : n).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return n && !NUME_GOALE.test(n) ? n.slice(0, 64) : '';
}

function parseNetsh(text) {
  const out = {};
  let iface = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const m = line.match(/^\s*([^:]+?)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim(), val = m[2].trim();
    if (/^(name|nume)$/i.test(key)) { iface = val; continue; }
    if (/^ssid$/i.test(key) && iface) { const s = curata(val); if (s) out[iface] = s; }
  }
  return out;
}

function parseProfiles(text) {
  const out = {};
  let j;
  try { j = JSON.parse(String(text || '').replace(/^\uFEFF/, '').trim() || 'null'); } catch (e) { return out; }
  if (!j) return out;
  for (const p of Array.isArray(j) ? j : [j]) {
    if (p && p.InterfaceAlias) { const s = curata(p.Name); if (s) out[String(p.InterfaceAlias)] = s; }
  }
  return out;
}

function parseNmcli(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^((?:[^:\\]|\\.)+):((?:[^:\\]|\\.)*)$/);
    if (!m) continue;
    const dev = m[1].replace(/\\(.)/g, '$1'), con = curata(m[2].replace(/\\(.)/g, '$1'));
    if (dev && con && con !== '--') out[dev] = con;
  }
  return out;
}

async function readNames(opts) {
  opts = opts || {};
  const exec = opts.exec || defaultExec;
  const platform = opts.platform || process.env.ADICA_PLATFORM || process.platform;
  const out = {};
  if (platform === 'win32') {
    const [profiles, wifi] = await Promise.all([
      exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-NetConnectionProfile | Select-Object InterfaceAlias,Name | ConvertTo-Json -Compress']),
      exec('netsh', ['wlan', 'show', 'interfaces'])
    ]);
    Object.assign(out, parseProfiles(profiles), parseNetsh(wifi));
  } else if (platform === 'darwin') {
    for (const dev of ['en0', 'en1']) {
      const t = await exec('networksetup', ['-getairportnetwork', dev]);
      const m = String(t).match(/:\s*(.+)\s*$/);
      if (m && !/not associated|off/i.test(t)) { const s = curata(m[1]); if (s) out[dev] = s; }
    }
  } else {
    Object.assign(out, parseNmcli(await exec('nmcli', ['-t', '-f', 'DEVICE,CONNECTION', 'device', 'status'])));
    const iw = await exec('iwgetid', []);
    for (const line of String(iw).split(/\r?\n/)) { const m = line.match(/^(\S+)\s+ESSID:"(.*)"/); if (m && !out[m[1]]) { const s = curata(m[2]); if (s) out[m[1]] = s; } }
  }
  return out;
}

function createNames(opts) {
  let map = {};
  let busy = null;
  function refresh() {
    if (busy) return busy;
    busy = readNames(opts).then((m) => {
      const schimbat = JSON.stringify(m) !== JSON.stringify(map);
      map = m; return schimbat;
    }).catch(() => false).then((x) => { busy = null; return x; });
    return busy;
  }
  function get(adaptor) {
    if (!adaptor) return '';
    if (Object.prototype.hasOwnProperty.call(map, adaptor)) return map[adaptor];
    const k = Object.keys(map).find((x) => x.toLowerCase() === String(adaptor).toLowerCase());
    return k ? map[k] : '';
  }
  return { refresh, get, all: () => Object.assign({}, map) };
}

module.exports = { candidates, overrideIp, readNames, createNames, parseNetsh, parseProfiles, parseNmcli };
