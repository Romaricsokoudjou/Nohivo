import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

type Window = { start: number; count: number; over: boolean };
type Minute = { start: number; total: number; rejected: number; errors: number; gps: number; byTier: Record<string, number> };

const WINDOW_MS = 60_000;
/** Three times over the limit within ten minutes: blocked fifteen minutes. */
const STRIKES_TO_BLOCK = 3;
const STRIKE_SPAN_MS = 10 * 60_000;
const AUTO_BLOCK_MS = 15 * 60_000;
const ACTIVE_MS = 5 * 60_000;

export type HitResult = {
  ok: boolean;
  retryAfter: number;
  key?: string;
  limit?: number;
  /** First refusal of this key in the current minute: worth a line in the security journal. */
  firstOver?: boolean;
  /** The key has just been blocked for fifteen minutes. */
  autoBlocked?: boolean;
  /** Refused because of a block, not only the minute limit. */
  blocked?: boolean;
};

/**
 * Request counters, inherited by SignalHub so that no new Durable Object class (and no class migration) is needed:
 * the shards are SignalHub objects named "rate-shard-0" … "rate-shard-7", apart from the users' own hubs.
 * One shard of the request counters. Every request of the same account (or IP address) goes to the same shard, so all
 * Worker instances share one count. Counters live in memory (they only matter for the current minute); temporary
 * blocks are also written to storage so they survive a restart. Each shard also keeps the last hour of traffic for
 * ADMIN › Sécurité.
 */
export class RateGuard extends DurableObject<Env> {
  private blocksLoaded = false;
  private windows = new Map<string, Window>();
  private strikes = new Map<string, number[]>();
  private blocks = new Map<string, number>();
  private minutes: Minute[] = [];
  private lastSeen = new Map<string, { at: number; tier: string; gpsAt: number }>();
  private topKeys = new Map<string, number>();
  private topStart = 0;

  /** Temporary blocks survive a restart: read once from storage, on the first count. */
  private async loadBlocks() {
    if (this.blocksLoaded) return;
    this.blocksLoaded = true;
    const stored = await this.ctx.storage.get<Record<string, number>>("blocks");
    const now = Date.now();
    for (const [k, until] of Object.entries(stored ?? {})) if (until > now) this.blocks.set(k, until);
  }

  private minute(now: number): Minute {
    const start = now - (now % WINDOW_MS);
    let m = this.minutes[this.minutes.length - 1];
    if (!m || m.start !== start) {
      m = { start, total: 0, rejected: 0, errors: 0, gps: 0, byTier: {} };
      this.minutes.push(m);
      while (this.minutes.length && this.minutes[0].start < start - 60 * WINDOW_MS) this.minutes.shift();
    }
    return m;
  }

  private async saveBlocks() {
    const now = Date.now();
    for (const [k, until] of this.blocks) if (until <= now) this.blocks.delete(k);
    await this.ctx.storage.put("blocks", Object.fromEntries(this.blocks));
  }

  async hit(req: { principal: string; tier: string; bucket: string | null; checks: { key: string; limit: number }[]; autoBlock?: boolean }): Promise<HitResult> {
    await this.loadBlocks();
    const now = Date.now();
    const m = this.minute(now);
    m.total++;
    m.byTier[req.tier] = (m.byTier[req.tier] ?? 0) + 1;
    if (req.bucket === "gps") m.gps++;
    const seen = this.lastSeen.get(req.principal);
    this.lastSeen.set(req.principal, { at: now, tier: req.tier, gpsAt: req.bucket === "gps" ? now : seen?.gpsAt ?? 0 });
    if (this.lastSeen.size > 20_000) for (const [k, v] of this.lastSeen) if (now - v.at > ACTIVE_MS * 3) this.lastSeen.delete(k);
    if (now - this.topStart > WINDOW_MS) {
      this.topKeys.clear();
      this.topStart = now - (now % WINDOW_MS);
    }
    this.topKeys.set(req.principal, (this.topKeys.get(req.principal) ?? 0) + 1);

    for (const k of [req.principal, ...req.checks.map((c) => c.key)]) {
      const until = this.blocks.get(k);
      if (until && until > now) {
        m.rejected++;
        return { ok: false, retryAfter: (until - now) / 1000, key: k, blocked: true };
      }
    }

    for (const check of req.checks) {
      let w = this.windows.get(check.key);
      if (!w || now - w.start >= WINDOW_MS) {
        w = { start: now, count: 0, over: false };
        this.windows.set(check.key, w);
      }
      if (w.count >= check.limit) {
        m.rejected++;
        const firstOver = !w.over;
        w.over = true;
        let autoBlocked = false;
        if (firstOver) {
          const list = (this.strikes.get(check.key) ?? []).filter((t) => now - t < STRIKE_SPAN_MS);
          list.push(now);
          this.strikes.set(check.key, list);
          if (req.autoBlock !== false && list.length >= STRIKES_TO_BLOCK) {
            this.blocks.set(req.principal, now + AUTO_BLOCK_MS);
            this.strikes.delete(check.key);
            await this.saveBlocks();
            autoBlocked = true;
          }
        }
        const retryAfter = autoBlocked ? AUTO_BLOCK_MS / 1000 : (w.start + WINDOW_MS - now) / 1000;
        return { ok: false, retryAfter, key: check.key, limit: check.limit, firstOver, autoBlocked, blocked: autoBlocked };
      }
    }
    for (const check of req.checks) this.windows.get(check.key)!.count++;
    if (this.windows.size > 50_000) for (const [k, w] of this.windows) if (now - w.start >= WINDOW_MS) this.windows.delete(k);
    return { ok: true, retryAfter: 0 };
  }

  /** A request of this shard ended with a server error. */
  async error() {
    this.minute(Date.now()).errors++;
  }

  async block(principal: string, until: number) {
    await this.loadBlocks();
    this.blocks.set(principal, until);
    await this.saveBlocks();
  }

  async unblock(principal: string) {
    await this.loadBlocks();
    this.blocks.delete(principal);
    for (const k of this.strikes.keys()) if (k.endsWith(principal)) this.strikes.delete(k);
    await this.saveBlocks();
  }

  /** Last hour of traffic of this shard, the busiest accounts or addresses of the current minute and the blocks. */
  async stats() {
    await this.loadBlocks();
    const now = Date.now();
    this.minute(now);
    let active = 0;
    let drivers = 0;
    let gpsSenders = 0;
    for (const v of this.lastSeen.values()) {
      if (now - v.at > ACTIVE_MS) continue;
      active++;
      if (v.tier === "driver") drivers++;
      if (now - v.gpsAt < ACTIVE_MS) gpsSenders++;
    }
    const top: [string, number][] = [...this.topKeys.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const blocks = [...this.blocks.entries()].filter(([, until]) => until > now).map(([principal, until]) => ({ principal, until }));
    return { minutes: this.minutes, active, drivers, gpsSenders, top, blocks };
  }
}
