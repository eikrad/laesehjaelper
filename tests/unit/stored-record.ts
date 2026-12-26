import { openDatabase } from "../../src/db";

/** Put a record on the device past every rule, as an older version of the app or a damaged book can have left it. */
export async function putRecord(store: "books" | "pages", record: object): Promise<void> {
  const tx = (await openDatabase()).transaction(store, "readwrite");
  tx.objectStore(store).put(record);
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
}
