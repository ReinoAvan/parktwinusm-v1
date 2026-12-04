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
var ParkingGateway_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParkingGateway = void 0;
const websockets_1 = require("@nestjs/websockets");
const common_1 = require("@nestjs/common");
const ws_1 = require("ws");
const parking_service_1 = require("./parking.service");
let ParkingGateway = ParkingGateway_1 = class ParkingGateway {
    constructor(parkingService) {
        this.parkingService = parkingService;
        this.logger = new common_1.Logger(ParkingGateway_1.name);
        this.wss = null;
        this.lastHeartbeatAt = 0;
    }
    afterInit() {
        const wss = new ws_1.WebSocketServer({
            host: '0.0.0.0',
            port: 8765,
            path: '/ws',
        });
        this.wss = wss;
        this.logger.log('WebSocket Gateway aktif di ws://0.0.0.0:8765/ws');
        wss.on('connection', (client) => {
            this.sendJson(client, {
                type: 'snapshot',
                data: this.parkingService.getSnapshot(),
            });
            client.on('message', (raw) => {
                try {
                    const text = typeof raw === 'string'
                        ? raw
                        : Buffer.isBuffer(raw)
                            ? raw.toString('utf8')
                            : Array.isArray(raw)
                                ? Buffer.concat(raw).toString('utf8')
                                : Buffer.from(raw).toString('utf8');
                    const parsed = JSON.parse(text);
                    const { changed, snapshot } = this.parkingService.applyTelemetry(parsed);
                    if (changed.length > 0) {
                        this.broadcast({
                            type: 'telemetry',
                            slots: changed.map((s) => ({ id: s.id, status: s.status })),
                            processedAt: snapshot.lastProcessedAt,
                            capturedAt: snapshot.lastCapturedAt,
                            receivedAt: snapshot.lastReceivedAt,
                            timestampSource: snapshot.lastTimestampSource,
                            snapshot,
                        });
                        this.lastHeartbeatAt = Date.now();
                    }
                    else if (snapshot.lastProcessedAt &&
                        Date.now() - this.lastHeartbeatAt >= 1000) {
                        this.broadcast({
                            type: 'heartbeat',
                            processedAt: snapshot.lastProcessedAt,
                            capturedAt: snapshot.lastCapturedAt,
                            receivedAt: snapshot.lastReceivedAt,
                            timestampSource: snapshot.lastTimestampSource,
                        });
                        this.lastHeartbeatAt = Date.now();
                    }
                }
                catch {
                    this.logger.warn('Payload WebSocket tidak valid');
                }
            });
        });
        wss.on('error', (err) => {
            this.logger.error(`Error WebSocket Server: ${err.message}`);
        });
    }
    handleConnection() {
        this.logger.debug('Client terhubung ke WebSocket');
    }
    handleDisconnect() {
        this.logger.debug('Client terputus dari WebSocket');
    }
    broadcast(payload) {
        const clients = this.wss?.clients;
        if (!clients)
            return;
        const raw = JSON.stringify(payload);
        for (const client of clients) {
            if (client.readyState === ws_1.WebSocket.OPEN) {
                client.send(raw);
            }
        }
    }
    sendJson(client, payload) {
        if (client.readyState === ws_1.WebSocket.OPEN) {
            client.send(JSON.stringify(payload));
        }
    }
};
exports.ParkingGateway = ParkingGateway;
exports.ParkingGateway = ParkingGateway = ParkingGateway_1 = __decorate([
    (0, websockets_1.WebSocketGateway)(),
    __metadata("design:paramtypes", [parking_service_1.ParkingService])
], ParkingGateway);
//# sourceMappingURL=parking.gateway.js.map