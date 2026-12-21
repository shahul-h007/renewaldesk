// Read a single provider snapshot. Store only four cumulative CPU values/ratios, never raw output.
export function parseMetrics(data) {
  const memory = new Map(),
    mounts = new Map(),
    cores = new Map();
  const fields = new Set(['idle', 'system', 'user', 'nice', 'steal', 'iowait', 'irq', 'softirq']);
  for (const line of data.split('\n')) {
    if (!line.startsWith('node_')) continue;
    const match = /^(node_[A-Za-z0-9_]+)(?:\{([^}]*)\})?\s+(\S+)/.exec(line);
    if (!match) continue;
    const [, name, labels = '', raw] = match,
      value = Number(raw);
    if (!Number.isFinite(value) || value < 0) continue;
    const field = (key) => new RegExp('(?:^|,\\s*)' + key + '="([^"]*)"').exec(labels)?.[1];
    if (name === 'node_cpu_seconds_total') {
      const cpu = field('cpu'),
        mode = field('mode');
      if (!cpu || !fields.has(mode)) continue;
      const entry = cores.get(cpu) || new Map();
      entry.set(mode, value);
      cores.set(cpu, entry);
    } else if (/^node_memory_Mem(Total|Available)_bytes$/.test(name)) {
      memory.set(name, value);
    } else if (/^node_filesystem_(size|avail)_bytes$/.test(name)) {
      const m = field('mountpoint');
      if (!['/data', '/var/lib/postgresql', '/'].includes(m)) continue;
      const entry = mounts.get(m) || {};
      entry[name.includes('_size_') ? 'size' : 'avail'] = value;
      mounts.set(m, entry);
    }
  }
  const usage = (total, available) =>
    total > 0 && available >= 0 && available <= total
      ? Math.round(1000 * (1 - available / total)) / 10
      : null;
  const ram = usage(memory.get('node_memory_MemTotal_bytes'), memory.get('node_memory_MemAvailable_bytes'));
  let disk = null,
    mount = null;
  for (const path of ['/data', '/var/lib/postgresql', '/']) {
    const fs = mounts.get(path);
    if (fs && usage(fs.size, fs.avail) != null) {
      disk = usage(fs.size, fs.avail);
      mount = path;
      break;
    }
  }
  let total = 0,
    idle = 0;
  for (const entry of cores.values()) {
    if (!entry.has('idle') || !entry.has('user') || !entry.has('system')) {
      total = 0;
      break;
    }
    for (const n of entry.values()) total += n;
    idle += entry.get('idle');
  }
  return {
    counters: {
      memory: ram,
      disk,
      total: total || null,
      idle: total ? idle : null,
      cores: total ? cores.size : null,
    },
    mount,
  };
}
