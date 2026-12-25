// What a device can do to a transaction: refuse it, refuse new data, refuse everything, or give up before its first request or after its last.
import "fake-indexeddb/auto";

export type Fault = "unreachable" | "no new data" | "no writes" | "early abort" | "late abort" | null;
export const device: { fault(): Fault } = { fault: () => null };

/** Run `job` while the next `count` transactions fail like this. */
export async function failingNext<T>(count: number, fault: Fault, job: () => Promise<T>): Promise<T> {
  const before = device.fault;
  device.fault = () => (count-- > 0 ? fault : null);
  try { return await job(); } finally { device.fault = before; }
}
/** Run `job` while the device fails like this. */
export async function failing<T>(fault: Fault, job: () => Promise<T>): Promise<T> {
  const before = device.fault;
  device.fault = () => fault;
  try { return await job(); } finally { device.fault = before; }
}

const faults = new WeakMap<IDBTransaction, Fault>(), pending = new WeakMap<IDBTransaction, number>();
const { transaction } = IDBDatabase.prototype;
IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<typeof transaction>) {
  const fault = device.fault();
  if (fault === "unreachable") throw new DOMException("The device cannot be reached", "UnknownError");
  const tx = transaction.apply(this, args);
  faults.set(tx, fault);
  if (fault === "early abort") queueMicrotask(() => tx.abort());
  return tx;
};
for (const method of ["put", "delete"] as const) {
  const original = IDBObjectStore.prototype[method] as (...args: unknown[]) => IDBRequest;
  (IDBObjectStore.prototype as unknown as Record<string, unknown>)[method] = function (this: IDBObjectStore, ...args: unknown[]) {
    const tx = this.transaction, fault = faults.get(tx);
    if (fault === "no writes" || (fault === "no new data" && method === "put")) throw new DOMException("The device is full", "QuotaExceededError");
    const request = original.apply(this, args);
    if (fault === "late abort") {
      pending.set(tx, (pending.get(tx) ?? 0) + 1);
      request.addEventListener("success", () => { pending.set(tx, pending.get(tx)! - 1); if (!pending.get(tx)) tx.abort(); });
    }
    return request;
  };
}
