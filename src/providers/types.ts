import type { ProgramRecord, ProviderId, StationRecord } from '../shared/types';

export interface RadioProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  fetchStations(signal?: AbortSignal): Promise<StationRecord[]>;
  fetchWeeklyPrograms(stationId: string, signal?: AbortSignal): Promise<ProgramRecord[]>;
  fetchDatePrograms(stationId: string, dateYmd: string, signal?: AbortSignal): Promise<ProgramRecord[]>;
  findProgramByFt(stationId: string, ft: string, signal?: AbortSignal): Promise<ProgramRecord | null>;
  findCurrentLiveProgram(stationId: string, signal?: AbortSignal): Promise<ProgramRecord | null>;
}
