// 启动配置：命令行参数 > 环境变量 > 默认值
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

/** 不带值的选项；-h 与 -v 是简写 */
const FLAGS = new Set(['help', 'version', 'offline', 'debug']), SHORT = { '-h': '--help', '-v': '--version' };
export function parseArgs(argv) {
  const o = { _: [] }; argv = argv.map(a => SHORT[a] || a);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const [k, v] = a.slice(2).split(/=(.*)/s);
    o[k] = v ?? (!FLAGS.has(k) && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
  }
  return o;
}

export function loadConfig(args = {}, env = process.env) {
  for (const k of ['data', 'port', 'host', 'url']) if (args[k] === true) throw new Error(`--${k} 后面需要填写内容`);
  const port = args.port ?? (env.GI_PORT || env.PORT || 8931); if (!/^\d+$/.test(port) || port > 65535) throw new Error(`端口不正确：${port}，需要是 1 到 65535 之间的整数`);
  const dir = path.resolve(String(args.data || env.GI_DATA || path.join(ROOT, 'data')));
  return {
    dir,
    port: Number(port),
    host: String(args.host || env.GI_HOST || (args._?.[0] === 'demo' ? '127.0.0.1' : '0.0.0.0')),
    password: env.GI_PASSWORD || '',
    publicUrl: String(args.url || env.GI_URL || '').replace(/\/+$/, ''),
    allowPrivate: env.GI_ALLOW_PRIVATE === '1',
    offline: args.offline === true || env.GI_OFFLINE === '1',
    // 一次写入最多合并多久；越大写盘越少
    flushMs: Number(env.GI_FLUSH_MS || 1000)
  };
}

export const log = (...a) => console.log(new Date().toISOString().replace('T', ' ').slice(0, 19), ...a);
export const warn = (...a) => console.error(new Date().toISOString().replace('T', ' ').slice(0, 19), '[警告]', ...a);
