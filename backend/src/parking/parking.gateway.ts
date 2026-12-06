import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { RawData, WebSocket, WebSocketServer } from 'ws';
import { ParkingService } from './parking.service';
import { TelemetryPayload } from './parking.types';

@WebSocketGateway()
export class ParkingGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(ParkingGateway.name);
  private wss: WebSocketServer | null = null;
  private lastHeartbeatAt = 0;

  constructor(private readonly parkingService: ParkingService) {}

  afterInit(): void {
    const wss = new WebSocketServer({
      host: '0.0.0.0',
      port: 8765,
      path: '/ws',
    });
    this.wss = wss;
    this.logger.log('WebSocket Gateway aktif di ws://0.0.0.0:8765/ws');

    wss.on('connection', (client: WebSocket) => {
      this.sendJson(client, {
        type: 'snapshot',
        data: this.parkingService.getSnapshot(),
      });

      client.on('message', (raw: RawData) => {
        try {
          const text =
            typeof raw === 'string'
              ? raw
              : Buffer.isBuffer(raw)
                ? raw.toString('utf8')
                : Array.isArray(raw)
                  ? Buffer.concat(raw).toString('utf8')
                  : Buffer.from(raw).toString('utf8');

          const parsed = JSON.parse(text) as TelemetryPayload;
          const { changed, snapshot } =
            this.parkingService.applyTelemetry(parsed);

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
          } else if (
            snapshot.lastProcessedAt &&
            Date.now() - this.lastHeartbeatAt >= 1000
          ) {
            // No slot changed, but a fresh CCTV frame was received/processed.
            this.broadcast({
              type: 'heartbeat',
              processedAt: snapshot.lastProcessedAt,
              capturedAt: snapshot.lastCapturedAt,
              receivedAt: snapshot.lastReceivedAt,
              timestampSource: snapshot.lastTimestampSource,
            });
            this.lastHeartbeatAt = Date.now();
          }
        } catch {
          this.logger.warn('Payload WebSocket tidak valid');
        }
      });
    });

    wss.on('error', (err) => {
      this.logger.error(`Error WebSocket Server: ${err.message}`);
    });
  }

  handleConnection(): void {
    this.logger.debug('Client terhubung ke WebSocket');
  }

  handleDisconnect(): void {
    this.logger.debug('Client terputus dari WebSocket');
  }

  broadcast(payload: unknown): void {
    const clients = this.wss?.clients;
    if (!clients) return;
    const raw = JSON.stringify(payload);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }

  private sendJson(client: WebSocket, payload: unknown): void {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
    }
  }
}