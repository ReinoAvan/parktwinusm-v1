import { Injectable } from '@nestjs/common';
import {
  BlockId,
  ParkingSnapshot,
  SlotState,
  SlotStatus,
  TelemetryPayload,
  TimestampSource,
} from './parking.types';

@Injectable()
export class ParkingService {
  private readonly blocks: BlockId[] = ['A', 'B', 'C', 'D'];
  private readonly slotsMap = new Map<string, SlotState>();
  private lastProcessedAt: string | null = null;
  private lastCapturedAt: string | null = null;
  private lastReceivedAt: string | null = null;
  private lastTimestampSource: TimestampSource | null = null;

  constructor() {
    this.initDefaultSlots();
  }

  private initDefaultSlots(): void {
    const range = (a: number, b: number) =>
      Array.from({ length: b - a + 1 }, (_, i) => a + i);

    const stdBottom = range(0, 35);
    const stdTop = range(0, 35).reverse();

    const layout: Record<BlockId, { bottomCount: number; topCount: number }> = {
      A: { bottomCount: range(-3, 35).length, topCount: range(-3, 35).length },
      B: { bottomCount: stdBottom.length, topCount: stdTop.length },
      C: { bottomCount: stdBottom.length, topCount: stdTop.length },
      D: {
        bottomCount: [...range(0, 31), ...range(36, 38)].length,
        topCount: [...range(36, 38).reverse(), ...range(0, 31).reverse()].length,
      },
    };

    const now = new Date().toISOString();
    for (const block of this.blocks) {
      const totalInBlock = layout[block].bottomCount + layout[block].topCount;
      for (let i = 1; i <= totalInBlock; i++) {
        const id = `${block}${i}`;
        this.slotsMap.set(id, {
          id,
          block,
          status: 'Available',
          updatedAt: now,
        });
      }
    }
  }

  applyTelemetry(payload: TelemetryPayload): {
    changed: SlotState[];
    snapshot: ParkingSnapshot;
  } {
    const items = Array.isArray(payload.slots)
      ? payload.slots
      : payload.id && payload.status
        ? [{ id: payload.id, status: payload.status }]
        : [];

    const now = new Date().toISOString();
    const changed: SlotState[] = [];

    const hasValidIso = (value: unknown): value is string =>
      typeof value === 'string' &&
      value.trim().length > 0 &&
      !Number.isNaN(Date.parse(value));

    this.lastReceivedAt = now;

    if (hasValidIso(payload.capturedAt)) {
      this.lastCapturedAt = payload.capturedAt;
      this.lastProcessedAt = payload.capturedAt;
      this.lastTimestampSource =
        payload.timestampSource && payload.timestampSource !== 'backend_received'
          ? payload.timestampSource
          : 'camera_osd';
    } else if (
      hasValidIso(payload.processedAt) &&
      payload.timestampSource &&
      payload.timestampSource !== 'backend_received'
    ) {
      this.lastCapturedAt = payload.processedAt;
      this.lastProcessedAt = payload.processedAt;
      this.lastTimestampSource = payload.timestampSource;
    } else {
      // Original camera timestamp unavailable; record authoritative backend receipt time.
      this.lastCapturedAt = null;
      this.lastProcessedAt = now;
      this.lastTimestampSource = 'backend_received';
    }

    for (const item of items) {
      const current = this.slotsMap.get(item.id);
      const nextStatus: SlotStatus | undefined =
        item.status === 'Occupied' || item.status === 'Available'
          ? item.status
          : undefined;

      if (current && nextStatus && current.status !== nextStatus) {
        current.status = nextStatus;
        current.updatedAt = now;
        changed.push({ ...current });
      }
    }

    return {
      changed,
      snapshot: this.getSnapshot(),
    };
  }

  getSnapshot(): ParkingSnapshot {
    const allSlots = Array.from(this.slotsMap.values());
    const total = allSlots.length;
    const occupied = allSlots.filter((s) => s.status === 'Occupied').length;
    const available = total - occupied;
    const occupancyRate = total ? (occupied / total) * 100 : 0;

    const blocks = this.blocks.map((block) => {
      const list = allSlots.filter((s) => s.block === block);
      const occ = list.filter((s) => s.status === 'Occupied').length;
      const bTotal = list.length;
      return {
        block,
        total: bTotal,
        occupied: occ,
        available: bTotal - occ,
        occupancyRate: bTotal ? (occ / bTotal) * 100 : 0,
      };
    });

    return {
      total,
      occupied,
      available,
      occupancyRate,
      blocks,
      slots: allSlots,
      timestamp: new Date().toISOString(),
      lastProcessedAt: this.lastProcessedAt,
      lastCapturedAt: this.lastCapturedAt,
      lastReceivedAt: this.lastReceivedAt,
      lastTimestampSource: this.lastTimestampSource,
    };
  }
}
