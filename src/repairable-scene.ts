import { z } from "zod";

const maximumRepairs = 3;

export const errorReportSchema = z.object({ version: z.number(), error: z.string().min(1) });

type ErrorReport = z.infer<typeof errorReportSchema>;

export type Repair = (code: string, error: string) => Promise<string>;

export type RepairStatus =
  | { status: "repairing" }
  | { status: "repaired" }
  | { status: "failed"; reason?: string };

export type RepairableScene = {
  current: () => { code: string; version: number };
  reportError: (report: ErrorReport) => RepairStatus;
};

export const createRepairableScene = (firstCode: string, repair: Repair): RepairableScene => {
  let code = firstCode;
  let version = 1;
  let repairs = 0;
  let repairing = false;
  let failureReason: string | undefined;

  const startRepair = async (error: string): Promise<void> => {
    repairs += 1;
    repairing = true;
    try {
      code = await repair(code, error);
      version += 1;
      failureReason = undefined;
    } catch (failure) {
      failureReason = failure instanceof Error ? failure.message : String(failure);
    } finally {
      repairing = false;
    }
  };

  return {
    current: () => ({ code, version }),
    reportError: (report) => {
      if (report.version !== version) return { status: "repaired" };
      if (repairing) return { status: "repairing" };
      if (repairs === maximumRepairs) return { status: "failed", reason: failureReason };
      void startRepair(report.error);
      return { status: "repairing" };
    },
  };
};
