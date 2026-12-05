// `fivem-devkit doctor` checks a server install. The checks land in Kit 0.3 lane E; this module is
// registered now so the CLI shape and the finding contract stay stable for the lanes that follow.
export async function run({ cwd, args, format } = {}) {
  return {
    findings: [
      {
        id: 'not-implemented',
        severity: 'info',
        message: 'doctor: checks arrive in Kit 0.3 lane E',
      },
    ],
    exitCode: 0,
  };
}
