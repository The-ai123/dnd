interface Allowance { limit: number; spent: number; excess: number }

/** Usable balance is limit - spent. Excess never increases the usable balance. */
export function spendAllowance(value: Allowance, amount: number): Allowance {
  const usable = value.limit - value.spent;
  const covered = Math.min(usable, amount);
  return { limit: value.limit, spent: value.spent + covered, excess: value.excess + (amount - covered) };
}
export function freshAllowance(limit: number): Allowance { return { limit, spent: 0, excess: 0 }; }
