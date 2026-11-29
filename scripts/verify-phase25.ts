// Retired destructive historical QA entry point. Never disable audit immutability
// or use static credentials against a running deployment. Current verification
// uses the isolated CI database and browser/recovery workflows.
console.error('Legacy Phase 2.5 verification is retired. Use the isolated CI regression and browser release smoke workflows. No database or API operations were performed.');
process.exitCode = 1;
export {};
