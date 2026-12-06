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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParkingController = void 0;
const common_1 = require("@nestjs/common");
const parking_gateway_1 = require("./parking.gateway");
const parking_service_1 = require("./parking.service");
let ParkingController = class ParkingController {
    constructor(parkingService, parkingGateway) {
        this.parkingService = parkingService;
        this.parkingGateway = parkingGateway;
    }
    getSnapshot() {
        return this.parkingService.getSnapshot();
    }
    postTelemetry(payload) {
        const { changed, snapshot } = this.parkingService.applyTelemetry(payload);
        if (changed.length > 0) {
            this.parkingGateway.broadcast({
                type: 'telemetry',
                slots: changed.map((s) => ({ id: s.id, status: s.status })),
                processedAt: snapshot.lastProcessedAt,
                capturedAt: snapshot.lastCapturedAt,
                receivedAt: snapshot.lastReceivedAt,
                timestampSource: snapshot.lastTimestampSource,
                snapshot,
            });
        }
        else if (snapshot.lastProcessedAt) {
            this.parkingGateway.broadcast({
                type: 'heartbeat',
                processedAt: snapshot.lastProcessedAt,
                capturedAt: snapshot.lastCapturedAt,
                receivedAt: snapshot.lastReceivedAt,
                timestampSource: snapshot.lastTimestampSource,
            });
        }
        return { ok: true, updatedCount: changed.length, snapshot };
    }
};
exports.ParkingController = ParkingController;
__decorate([
    (0, common_1.Get)('snapshot'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ParkingController.prototype, "getSnapshot", null);
__decorate([
    (0, common_1.Post)('telemetry'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ParkingController.prototype, "postTelemetry", null);
exports.ParkingController = ParkingController = __decorate([
    (0, common_1.Controller)('api/parking'),
    __metadata("design:paramtypes", [parking_service_1.ParkingService,
        parking_gateway_1.ParkingGateway])
], ParkingController);
//# sourceMappingURL=parking.controller.js.map