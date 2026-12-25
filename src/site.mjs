import { glob } from './util.mjs';
export const splitDomains = s => [...new Set(String(s || '').split(/[,，\s]+/).map(d => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:?#].*$/, '').replace(/^www\./, '')).filter(Boolean))];
export const DEFAULT_OPT = { persist: false, humanFromLog: false, dnt: true, cdn: false, keepQuery: [], exclude: [] };
export function siteOf(r) { const opt = { ...DEFAULT_OPT, ...JSON.parse(r.opt) }; return { id: r.id, pid: r.pid, name: r.name, domain: r.domain, domains: splitDomains(r.domain), tz: r.timezone, key: r.key, share: r.share, opt, excl: opt.exclude.map(glob), created: r.created }; }
