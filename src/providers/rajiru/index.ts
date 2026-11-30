import type { ProgramRecord, StationRecord } from '../../shared/types';
import type { RadioProvider } from '../types';

export class RajiruProvider implements RadioProvider {
  readonly id = 'rajiru' as const;
  readonly displayName = 'らじる☆らじる';

  async fetchStations(): Promise<StationRecord[]> {
    return [];
  }

  async fetchWeeklyPrograms(): Promise<ProgramRecord[]> {
    return [];
  }

  async fetchDatePrograms(): Promise<ProgramRecord[]> {
    return [];
  }

  async findProgramByFt(): Promise<ProgramRecord | null> {
    return null;
  }

  async findCurrentLiveProgram(): Promise<ProgramRecord | null> {
    return null;
  }
}
