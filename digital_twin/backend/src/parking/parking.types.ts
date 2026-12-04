export type BlockId = 'A' | 'B' | 'C' | 'D';
export type SlotStatus = 'Available' | 'Occupied';
export type TimestampSource =
  | 'camera_osd'
  | 'camera_stream'
  | 'camera_pts'
  | 'backend_received';

export interface SlotUpdateItem {
  id: string;
  status: SlotStatus;
}

export interface TelemetryPayload {
  slots?: SlotUpdateItem[];
  id?: string;
  status?: SlotStatus;
  capturedAt?: string;
  timestampSource?: TimestampSource;
  processedAt?: string;
}

export interface SlotState {
  id: string;
  block: BlockId;
  status: SlotStatus;
  updatedAt: string;
}

export interface BlockSummary {
  block: BlockId;
  total: number;
  occupied: number;
  available: number;
  occupancyRate: number;
}

export interface ParkingSnapshot {
  total: number;
  occupied: number;
  available: number;
  occupancyRate: number;
  blocks: BlockSummary[];
  slots: SlotState[];
  timestamp: string;
  lastProcessedAt: string | null;
  lastCapturedAt: string | null;
  lastReceivedAt: string | null;
  lastTimestampSource: TimestampSource | null;
}
