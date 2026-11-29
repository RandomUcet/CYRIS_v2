// Retired legacy entry point. Never run shell-interpolated dumps or report
// integrity for an incomplete plaintext mirror. Existing data is untouched.
console.error('Legacy backup creation command has been retired. Use the supported operator command: sudo cyrisctl backup (maintenance window)');
console.error('See docs/prirucka-spravce.md. No backup or verification was performed.');
process.exitCode = 1;
export {};
