export interface VerifyReleaseResult {
  ok: boolean;
  errors: string[];
  checked: Array<{ fileName: string; sha256: string }>;
}

export function verifyReleaseDir(releaseDir: string): VerifyReleaseResult;
