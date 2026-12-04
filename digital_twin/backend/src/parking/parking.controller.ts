import { Body, Controller, Get, Post } from '@nestjs/common';
import { ParkingGateway } from './parking.gateway';
import { ParkingService } from './parking.service';
import { TelemetryPayload } from './parking.types';

@Controller('api/parking')
export class ParkingController {
  constructor(
    private readonly parkingService: ParkingService,
    private readonly parkingGateway: ParkingGateway,
  ) {}

  @Get('snapshot')
  getSnapshot() {
    return this.parkingService.getSnapshot();
  }

  @Post('telemetry')
  postTelemetry(@Body() payload: TelemetryPayload) {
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
    } else if (snapshot.lastProcessedAt) {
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
}
