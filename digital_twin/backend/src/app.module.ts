import { Module } from '@nestjs/common';
import { ParkingController } from './parking/parking.controller';
import { ParkingGateway } from './parking/parking.gateway';
import { ParkingService } from './parking/parking.service';

@Module({
  imports: [],
  controllers: [ParkingController],
  providers: [ParkingService, ParkingGateway],
})
export class AppModule {}
