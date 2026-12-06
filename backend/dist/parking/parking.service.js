"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParkingService = void 0;
const common_1 = require("@nestjs/common");
let ParkingService = class ParkingService {
    constructor() {
        this.blocks = ['A', 'B', 'C', 'D'];
        this.slotsMap = new Map();
        this.lastProcessedAt = null;
        this.lastCapturedAt = null;
        this.lastReceivedAt = null;
        this.lastTimestampSource = null;
        this.initDefaultSlots();
    }
    initDefaultSlots() {
        const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
        const stdBottom = range(0, 35);
        const stdTop = range(0, 35).reverse();
        const layout = {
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
    applyTelemetry(payload) {
        const items = Array.isArray(payload.slots)
            ? payload.slots
            : payload.id && payload.status
                ? [{ id: payload.id, status: payload.status }]
                : [];
        const now = new Date().toISOString();
        const changed = [];
        const hasValidIso = (value) => typeof value === 'string' &&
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
        }
        else if (hasValidIso(payload.processedAt) &&
            payload.timestampSource &&
            payload.timestampSource !== 'backend_received') {
            this.lastCapturedAt = payload.processedAt;
            this.lastProcessedAt = payload.processedAt;
            this.lastTimestampSource = payload.timestampSource;
        }
        else {
            this.lastCapturedAt = null;
            this.lastProcessedAt = now;
            this.lastTimestampSource = 'backend_received';
        }
        for (const item of items) {
            const current = this.slotsMap.get(item.id);
            const nextStatus = item.status === 'Occupied' || item.status === 'Available'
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
    getSnapshot() {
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
};
exports.ParkingService = ParkingService;
exports.ParkingService = ParkingService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [])
], ParkingService);
//# sourceMappingURL=parking.service.js.map