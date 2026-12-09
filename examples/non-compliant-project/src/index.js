// A deliberately non-compliant example. Every problem below is intentional and
// is asserted by tests/integration.test.ts. Do not copy this file.

export function chargeCustomer(amount) {
  // TODO: implement real billing before launch
  return undefined;
}

export function calculateTax() {
  throw new Error('not implemented');
}

export function doNothing() {}

export const mockDashboard = { revenue: 1_000_000, users: 'lots' };
export const fakeMetric = 42;
